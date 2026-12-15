// scripts/seed-emulator.ts
//
// Fills a fresh emulator session with users, social logs at every stage of their life,
// financial logs with budgets, and a notification inbox. Run it once per emulator
// session (`firebase emulators:start`, then `npm run seed-emulator`), or any time with
// `npm run reseed`, which clears Firestore and Auth first (`--fresh`).
//
// Writes go through the client SDK as the acting user, so the security rules are
// exercised the same way the app exercises them. Derived data comes from the Cloud
// Functions emulator, as in production: post/comment metadata, ledger month summaries,
// and comment, reaction and budget notifications. The two things functions can't produce
// here are written directly with emulator owner access: the hourly "ending soon / has
// ended" notifications (scheduled functions don't fire in the emulator) and the
// "you started / joined a log" ones the app writes at the moment of the action.
import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import {
  collection,
  addDoc,
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
  Timestamp,
  DocumentReference,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { timelineNotificationsFor } from "../functions/src/logTimeline";
import { PRESET_AVATARS } from "../src/features/account/avatar/presets";
import {
  APP_URL,
  PASSWORD,
  auth,
  db,
  functions,
  functionsEmulatorIsUp,
  ownerExists,
  ownerListIds,
  triggersAreRunning,
  usersMissingProfiles,
  waitFor,
  wipeEmulators,
  docPath,
  markEmailVerified,
  ownerWrite,
  ROOMMATES_INVITE_CODE,
  type Value,
} from "./emulator";
import { PERSONAS, PERSONA_KEYS, resetPersona } from "./personas";

/** A premade avatar's grid by id (not position, which changes as presets are added). */
const presetGrid = (id: string): string[] => {
  const preset = PRESET_AVATARS.find((p) => p.id === id);
  if (!preset) throw new Error(`No preset avatar "${id}"`);
  return [...preset.grid];
};

// This script runs under tsx (Node); `process` is provided by the runtime but
// this file is outside the app tsconfig, so declare the bit we use.
declare const process: { exit(code?: number): never; argv: string[] };

// ---------------------------------------------------------------------------
// Time helpers. "Wall clock" strings are timezone-agnostic, like the ones the create
// wizard stores: each member's own timezone decides when the log starts and ends.
// ---------------------------------------------------------------------------
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.now();

const wallClock = (ms: number) => new Date(ms).toISOString().slice(0, 16);
const daysAgo = (days: number) => new Date(NOW - days * DAY);

/** "YYYY-MM-DD" for an instant in a timezone. */
const dateKeyIn = (timeZone: string, ms: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));

const previousMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

// ---------------------------------------------------------------------------
// Users. Alice is the main account to sign in as: she has something in every state.
// Every password is test123.
// ---------------------------------------------------------------------------

const testUsers = [
  {
    key: "alice",
    email: "alice.vancouver@test.com",
    displayName: "Alice Chen",
    location: "Vancouver",
    timezone: "America/Vancouver",
    currency: "CAD",
  },
  {
    key: "bob",
    email: "bob.nyc@test.com",
    displayName: "Bob Rodriguez",
    location: "New York",
    timezone: "America/New_York",
    currency: "USD",
  },
  {
    key: "charlie",
    email: "charlie.london@test.com",
    displayName: "Charlie Williams",
    location: "London",
    timezone: "Europe/London",
    currency: "GBP",
  },
  {
    key: "diana",
    email: "diana.berlin@test.com",
    displayName: "Diana Mueller",
    location: "Berlin",
    timezone: "Europe/Berlin",
    currency: "EUR",
  },
  {
    key: "erik",
    email: "erik.tokyo@test.com",
    displayName: "Erik Tanaka",
    location: "Tokyo",
    timezone: "Asia/Tokyo",
    currency: "JPY",
  },
  {
    key: "fiona",
    email: "fiona.singapore@test.com",
    displayName: "Fiona Lim",
    location: "Singapore",
    timezone: "Asia/Singapore",
    currency: "SGD",
  },
] as const;

type UserKey = (typeof testUsers)[number]["key"];
type SeededUser = (typeof testUsers)[number] & { uid: string; docId: string };

const users = {} as Record<UserKey, SeededUser>;
const userRef = (key: UserKey) => doc(db, "users", users[key].docId);
const userPath = (key: UserKey) => docPath(`users/${users[key].docId}`);

const signInAs = (key: UserKey) => signInWithEmailAndPassword(auth, users[key].email, PASSWORD);

// ---------------------------------------------------------------------------
// Social logs, one for each state the home dashboard and /me tell apart.
// ---------------------------------------------------------------------------
type GroupSeed = {
  key: string;
  title: string;
  /** undefined: like logs from before createdBy existed (exercises the backfill script). */
  creator?: UserKey;
  members: UserKey[];
  startMs: number;
  endMs: number;
};

const testGroups: GroupSeed[] = [
  {
    key: "roommates",
    title: "Roommates - Vancouver House",
    creator: "alice",
    members: ["alice", "bob", "charlie", "diana"],
    startMs: NOW - 30 * DAY,
    endMs: NOW + 30 * DAY,
  },
  {
    // Ends about 9–18 hours from now in each member's own zone: "ending soon".
    key: "asia",
    title: "Asia Trip 2025",
    members: ["charlie", "diana", "erik", "fiona"],
    startMs: NOW - 14 * DAY,
    endMs: NOW + 18 * HOUR,
  },
  {
    // Ended 10–13 hours ago for Alice and Bob, and the summary is unlocked for
    // everyone: "has ended".
    key: "whistler",
    title: "Whistler Weekend",
    creator: "bob",
    members: ["alice", "bob"],
    startMs: NOW - 3 * DAY,
    endMs: NOW - 18 * HOUR,
  },
  {
    key: "lisbon",
    title: "Lisbon Workation",
    creator: "charlie",
    members: ["alice", "charlie", "diana"],
    startMs: NOW - 75 * DAY,
    endMs: NOW - 60 * DAY,
  },
  {
    key: "toronto",
    title: "Toronto Conference",
    creator: "alice",
    members: ["alice", "bob"],
    startMs: NOW - 125 * DAY,
    endMs: NOW - 120 * DAY,
  },
  {
    // A fourth past log, so home's "3 most recent" hands the rest off to /me.
    key: "montreal",
    title: "Montreal Jazz Fest",
    creator: "alice",
    members: ["alice", "charlie"],
    startMs: NOW - 155 * DAY,
    endMs: NOW - 150 * DAY,
  },
  {
    // Archived by Alice (see ALICE_EXTRAS).
    key: "ski",
    title: "Ski Trip",
    creator: "bob",
    members: ["alice", "bob"],
    startMs: NOW - 210 * DAY,
    endMs: NOW - 200 * DAY,
  },
  {
    key: "kyoto",
    title: "Kyoto in Spring",
    creator: "erik",
    members: ["alice", "erik"],
    startMs: NOW + 20 * DAY,
    endMs: NOW + 27 * DAY,
  },
  {
    // Erik's alone in this one: deleting his account purges it, while his posts in
    // "Asia Trip 2025" stay behind as a "deleted user".
    key: "tokyoSolo",
    title: "Tokyo Solo Week",
    creator: "erik",
    members: ["erik"],
    startMs: NOW - 5 * DAY,
    endMs: NOW + 9 * DAY,
  },
];

type PostSeed = {
  key: string;
  group: string;
  author: UserKey;
  daysAgo: number;
  content: string;
  amount: number;
  currency: string;
};

const samplePosts: PostSeed[] = [
  // Roommates. Alice last looked 3 days ago, so the last three count as new on her card.
  {
    key: "groceries",
    group: "roommates",
    author: "alice",
    daysAgo: 4,
    content: "Groceries for the week",
    amount: 85.5,
    currency: "CAD",
  },
  {
    key: "utilities",
    group: "roommates",
    author: "bob",
    daysAgo: 5,
    content: "Utilities bill - electricity",
    amount: 120,
    currency: "USD",
  },
  {
    key: "internet",
    group: "roommates",
    author: "charlie",
    daysAgo: 7,
    content: "Internet bill",
    amount: 45.99,
    currency: "GBP",
  },
  {
    key: "cleaning",
    group: "roommates",
    author: "diana",
    daysAgo: 1,
    content: "Cleaning supplies",
    amount: 32.75,
    currency: "EUR",
  },
  {
    key: "bike",
    group: "roommates",
    author: "charlie",
    daysAgo: 2,
    content: "Bike repair 🚲",
    amount: 40,
    currency: "GBP",
  },
  {
    key: "pizza",
    group: "roommates",
    author: "bob",
    daysAgo: 0.25,
    content: "Pizza night for the house 🍕",
    amount: 64.2,
    currency: "USD",
  },
  // Asia trip
  {
    key: "flight",
    group: "asia",
    author: "fiona",
    daysAgo: 13,
    content: "Flight to Singapore",
    amount: 450,
    currency: "SGD",
  },
  {
    key: "hotel",
    group: "asia",
    author: "erik",
    daysAgo: 10,
    content: "Tokyo hotel booking",
    amount: 15000,
    currency: "JPY",
  },
  {
    key: "train",
    group: "asia",
    author: "diana",
    daysAgo: 8,
    content: "Train tickets in Europe",
    amount: 89.5,
    currency: "EUR",
  },
  {
    key: "dinner",
    group: "asia",
    author: "charlie",
    daysAgo: 3,
    content: "Restaurant dinner in London",
    amount: 125.8,
    currency: "GBP",
  },
  {
    key: "ramen",
    group: "asia",
    author: "erik",
    daysAgo: 1,
    content: "Late-night ramen 🍜",
    amount: 1400,
    currency: "JPY",
  },
  // Whistler
  {
    key: "liftPass",
    group: "whistler",
    author: "alice",
    daysAgo: 2.5,
    content: "Lift passes x2",
    amount: 398,
    currency: "CAD",
  },
  {
    key: "fondue",
    group: "whistler",
    author: "bob",
    daysAgo: 1.5,
    content: "Fondue dinner",
    amount: 142,
    currency: "CAD",
  },
  // Lisbon
  {
    key: "cowork",
    group: "lisbon",
    author: "charlie",
    daysAgo: 74,
    content: "Co-working pass, two weeks",
    amount: 180,
    currency: "EUR",
  },
  {
    key: "pasteis",
    group: "lisbon",
    author: "alice",
    daysAgo: 70,
    content: "Pastéis de nata, purely for research",
    amount: 9.6,
    currency: "EUR",
  },
  {
    key: "tram",
    group: "lisbon",
    author: "diana",
    daysAgo: 66,
    content: "Tram 28 and a castle ticket",
    amount: 21,
    currency: "EUR",
  },
  {
    key: "sardines",
    group: "lisbon",
    author: "alice",
    daysAgo: 62,
    content: "Farewell sardine feast",
    amount: 96.4,
    currency: "EUR",
  },
  // Older past logs
  {
    key: "badge",
    group: "toronto",
    author: "alice",
    daysAgo: 124,
    content: "Conference badge",
    amount: 349,
    currency: "CAD",
  },
  {
    key: "uber",
    group: "toronto",
    author: "bob",
    daysAgo: 122,
    content: "Ride to the venue",
    amount: 28.5,
    currency: "CAD",
  },
  {
    key: "tickets",
    group: "montreal",
    author: "charlie",
    daysAgo: 153,
    content: "Festival tickets",
    amount: 210,
    currency: "CAD",
  },
  {
    key: "bagels",
    group: "montreal",
    author: "alice",
    daysAgo: 151,
    content: "St-Viateur bagels, a dozen",
    amount: 18,
    currency: "CAD",
  },
  {
    key: "rentals",
    group: "ski",
    author: "bob",
    daysAgo: 208,
    content: "Ski rentals",
    amount: 160,
    currency: "CAD",
  },
  // Erik's solo log
  {
    key: "sento",
    group: "tokyoSolo",
    author: "erik",
    daysAgo: 4,
    content: "Sento and a cold milk",
    amount: 650,
    currency: "JPY",
  },
  {
    key: "records",
    group: "tokyoSolo",
    author: "erik",
    daysAgo: 2,
    content: "Record shop haul",
    amount: 8200,
    currency: "JPY",
  },
];

const sampleComments: { post: string; author: UserKey; content: string }[] = [
  { post: "groceries", author: "bob", content: "Thanks for getting these! 🛒" },
  { post: "utilities", author: "charlie", content: "Can we split this evenly?" },
  { post: "utilities", author: "alice", content: "Yes, I'll e-transfer you tonight" },
  { post: "pizza", author: "diana", content: "Save me a slice!!" },
  { post: "hotel", author: "fiona", content: "Perfect timing on the hotel booking!" },
  { post: "dinner", author: "erik", content: "Great choice of restaurant 👍" },
  { post: "sardines", author: "charlie", content: "Best night of the trip" },
  { post: "liftPass", author: "bob", content: "Worth every cent" },
];

// reactions.{userDocId}: the distinct emoji that user added
const sampleReactions: { post: string; by: UserKey; emoji: string[] }[] = [
  { post: "groceries", by: "bob", emoji: ["🔥", "👍"] },
  { post: "groceries", by: "diana", emoji: ["👍"] },
  { post: "utilities", by: "alice", emoji: ["💸"] },
  { post: "pizza", by: "alice", emoji: ["😂", "🔥"] },
  { post: "pizza", by: "charlie", emoji: ["🔥"] },
  { post: "hotel", by: "charlie", emoji: ["👀"] },
  { post: "sardines", by: "charlie", emoji: ["🔥"] },
  { post: "sardines", by: "diana", emoji: ["🔥", "😂"] },
  { post: "liftPass", by: "bob", emoji: ["💸"] },
];

// ---------------------------------------------------------------------------
// Financial logs. Everyone gets a "personal" ledger, as the app makes on first load.
// Alice's personal and shared ledgers carry budgets in different states.
// ---------------------------------------------------------------------------
const CATEGORY_NAMES = [
  "Food",
  "Groceries",
  "Transport",
  "Housing",
  "Utilities",
  "Shopping",
  "Entertainment",
  "Health",
  "Travel",
  "Other",
];

const categoriesWithBudgets = (
  currency: string,
  budgets: Record<string, number> = {},
  names: ReadonlyArray<string> = CATEGORY_NAMES,
) =>
  names.map((name, order) => {
    const id = name.toLowerCase();
    return {
      id,
      name,
      order,
      ...(budgets[id] ? { budget: { [currency]: budgets[id] } } : {}),
    };
  });

type LedgerSeed = {
  key: string;
  owner: UserKey;
  /** Personal ledgers live at personal-<uid>, as ensurePersonalLedger makes them. */
  personal?: boolean;
  title: string;
  maxParticipants: number;
  joiners: UserKey[];
  budgets?: Record<string, number>;
  /** Its own category names, instead of the app's ten defaults. */
  categories?: string[];
  /** Its default currency, if not the owner's. */
  currency?: string;
  /** Split costs on from the 1st of this month (the earliest the rules allow is last month's). */
  split?: boolean;
  /** People without an account (split costs), at fixed ids so entries can name them. */
  people?: { id: string; name: string }[];
};

/** Alice's mum, a person without an account in her personal log. */
const MUM = "p-mum0000000";

const testLedgers: LedgerSeed[] = [
  ...testUsers.map((u): LedgerSeed => ({
    key: `personal:${u.key}`,
    owner: u.key,
    personal: true,
    title: "personal",
    maxParticipants: 1,
    joiners: [],
    // Groceries over budget, entertainment approaching, the total on pace to go over.
    budgets:
      u.key === "alice"
        ? { food: 300, groceries: 250, transport: 120, entertainment: 100 }
        : undefined,
    // Alice splits costs with her mum, who has no account: a loan, part paid back, and a
    // lunch Mum paid for (split costs, docs/design/screens/S15-split.md).
    ...(u.key === "alice" ? { split: true, people: [{ id: MUM, name: "Mum" }] } : {}),
  })),
  {
    key: "home",
    owner: "alice",
    title: "Alice + Bob home",
    maxParticipants: 4,
    joiners: ["bob"],
    // Housing nearly spent, so the month's total is "approaching" (80%+).
    budgets: { housing: 1900, utilities: 150, groceries: 300 },
  },
  // Sublogs (linkSublogs below): Alice's side business counts as one line in her
  // personal log, all its months; the trip she shares with Bob counts there from this
  // month, and only her share, since Bob isn't in her personal log.
  {
    key: "business",
    owner: "alice",
    title: "business",
    maxParticipants: 1,
    joiners: [],
    categories: ["Software", "Travel", "Supplies"],
    budgets: { software: 300, travel: 200 },
  },
  // Splits costs with Bob: equal by default, a lesson just Bob's, a scooter in shares, and
  // a payback from Bob, which leaves him owing Alice USD 80.
  {
    key: "bali",
    owner: "alice",
    title: "bali 2026",
    maxParticipants: 4,
    joiners: ["bob"],
    currency: "USD",
    split: true,
  },
];

type EntrySeed = {
  ledger: string;
  author: UserKey;
  /** Day of this month (clamped to today), or of last month with lastMonth. */
  day: number;
  lastMonth?: boolean;
  amount: number;
  currency: string;
  categoryId: string;
  note?: string;
  /** Split costs: its own split, by user key or person id (absent: the log's default). */
  split?: { parts: Record<string, number>; mode: "equal" | "shares" | "exact" | "mine" };
  /** Split costs: a person without an account paid for it. */
  paidBy?: string;
  /** Split costs: a payment between two participants (user keys or person ids). */
  payment?: { from: string; to: string };
  /** Kept out of budgets ("don't count in my budget"). */
  oneOff?: boolean;
};

/**
 * Alice's year before last month, for the year in review (docs/user-states.md): a few
 * everyday entries most weeks from January on, with repeating notes (her habit is coffee)
 * and the odd quiet week. Deterministic, so every seed gives the same review.
 */
const aliceYearEntries = (thisMonth: string) => {
  const NOTES: [string, string, number][] = [
    ["food", "Coffee", 4.75],
    ["food", "Iced coffee", 5.5],
    ["food", "coffee + bagel", 8.25],
    ["transport", "Bus", 3.15],
    ["groceries", "", 64],
    ["food", "Ramen", 18],
    ["groceries", "Bakery", 9.5],
  ];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [year, month] = thisMonth.split("-").map(Number);
  const entries: {
    date: string;
    month: string;
    categoryId: string;
    note: string;
    amount: number;
  }[] = [];
  // January up to two months ago: last month and this one come from sampleEntries.
  for (let m = 1; m <= month - 2; m++) {
    const key = `${year}-${String(m).padStart(2, "0")}`;
    for (let day = 1; day <= 28; day++) {
      if (rnd() < 0.45) continue;
      const [categoryId, note, base] = NOTES[Math.floor(rnd() * NOTES.length)];
      entries.push({
        date: `${key}-${String(day).padStart(2, "0")}`,
        month: key,
        categoryId,
        note,
        amount: Math.round(base * (0.8 + rnd() * 0.5) * 100) / 100,
      });
    }
  }
  return entries;
};

const sampleEntries: EntrySeed[] = [
  // Alice personal, this month
  {
    ledger: "personal:alice",
    author: "alice",
    day: 1,
    amount: 82.3,
    currency: "CAD",
    categoryId: "groceries",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 2,
    amount: 42,
    currency: "CAD",
    categoryId: "food",
    note: "Dim sum",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 3,
    amount: 3.15,
    currency: "CAD",
    categoryId: "transport",
    note: "Bus",
  },
  // A one-off: counted in the month's total, in no budget.
  {
    ledger: "personal:alice",
    author: "alice",
    day: 4,
    amount: 1450,
    currency: "CAD",
    categoryId: "shopping",
    note: "New laptop",
    oneOff: true,
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 5,
    amount: 96.1,
    currency: "CAD",
    categoryId: "groceries",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 6,
    amount: 61.2,
    currency: "CAD",
    categoryId: "food",
    note: "Birthday dinner",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 7,
    amount: 85,
    currency: "CAD",
    categoryId: "entertainment",
    note: "Concert",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 8,
    amount: 1200,
    currency: "JPY",
    categoryId: "food",
    note: "Onigiri haul",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 9,
    amount: 22.5,
    currency: "CAD",
    categoryId: "transport",
    note: "Compass top-up",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 10,
    amount: 88.6,
    currency: "CAD",
    categoryId: "groceries",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 12,
    amount: 38.75,
    currency: "CAD",
    categoryId: "food",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 31,
    amount: 14.5,
    currency: "CAD",
    categoryId: "food",
    note: "Ramen",
  },
  // Alice personal, last month
  {
    ledger: "personal:alice",
    author: "alice",
    day: 4,
    lastMonth: true,
    amount: 210,
    currency: "CAD",
    categoryId: "groceries",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 11,
    lastMonth: true,
    amount: 120,
    currency: "CAD",
    categoryId: "food",
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 20,
    lastMonth: true,
    amount: 64.99,
    currency: "CAD",
    categoryId: "shopping",
    note: "Rain jacket",
  },
  // Erik personal
  {
    ledger: "personal:erik",
    author: "erik",
    day: 3,
    amount: 980,
    currency: "JPY",
    categoryId: "food",
    note: "Katsu curry",
  },
  {
    ledger: "personal:erik",
    author: "erik",
    day: 9,
    amount: 5400,
    currency: "JPY",
    categoryId: "groceries",
  },
  // Alice's business (a sublog of her personal log, all months)
  {
    ledger: "business",
    author: "alice",
    day: 3,
    amount: 42,
    currency: "CAD",
    categoryId: "software",
    note: "Domain renewal",
  },
  {
    ledger: "business",
    author: "alice",
    day: 9,
    amount: 150,
    currency: "CAD",
    categoryId: "travel",
  },
  {
    ledger: "business",
    author: "alice",
    day: 12,
    amount: 70,
    currency: "CAD",
    categoryId: "supplies",
  },
  {
    ledger: "business",
    author: "alice",
    day: 14,
    lastMonth: true,
    amount: 168,
    currency: "CAD",
    categoryId: "software",
    note: "Design tool, yearly",
  },
  // bali 2026, Alice + Bob (a sublog of Alice's personal log: only her entries count).
  // Splitting is on: Alice is owed 60 + 300, owes 40 + 40, and Bob paid back 200, so Bob
  // owes her USD 80.
  { ledger: "bali", author: "alice", day: 2, amount: 120, currency: "USD", categoryId: "food" },
  {
    ledger: "bali",
    author: "alice",
    day: 2,
    amount: 600,
    currency: "USD",
    categoryId: "travel",
    note: "Villa",
  },
  { ledger: "bali", author: "bob", day: 5, amount: 80, currency: "USD", categoryId: "food" },
  {
    ledger: "bali",
    author: "bob",
    day: 6,
    amount: 150,
    currency: "USD",
    categoryId: "entertainment",
    note: "Surf lesson",
    split: { parts: { bob: 1 }, mode: "mine" },
  },
  {
    ledger: "bali",
    author: "bob",
    day: 7,
    amount: 60,
    currency: "USD",
    categoryId: "transport",
    note: "Scooter, mostly Alice",
    split: { parts: { alice: 2, bob: 1 }, mode: "shares" },
  },
  {
    ledger: "bali",
    author: "bob",
    day: 8,
    amount: 200,
    currency: "USD",
    categoryId: "__payments",
    note: "villa",
    payment: { from: "bob", to: "alice" },
  },
  // Alice's personal log, splitting with Mum: lent her 150, Mum paid back 50, and Mum paid
  // for lunch (half each by default), so Mum owes Alice CAD 77.
  {
    ledger: "personal:alice",
    author: "alice",
    day: 3,
    amount: 150,
    currency: "CAD",
    categoryId: "__payments",
    note: "phone bill",
    payment: { from: "alice", to: MUM },
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 6,
    amount: 46,
    currency: "CAD",
    categoryId: "food",
    note: "Dim sum with Mum",
    paidBy: MUM,
  },
  {
    ledger: "personal:alice",
    author: "alice",
    day: 9,
    amount: 50,
    currency: "CAD",
    categoryId: "__payments",
    payment: { from: MUM, to: "alice" },
  },
  // Shared home ledger
  {
    ledger: "home",
    author: "alice",
    day: 1,
    amount: 1850,
    currency: "CAD",
    categoryId: "housing",
    note: "Rent",
  },
  {
    ledger: "home",
    author: "bob",
    day: 4,
    amount: 96.4,
    currency: "CAD",
    categoryId: "utilities",
    note: "Hydro",
  },
  {
    ledger: "home",
    author: "bob",
    day: 11,
    amount: 120,
    currency: "USD",
    categoryId: "groceries",
    note: "Costco run in Bellingham",
  },
  { ledger: "home", author: "bob", day: 31, amount: 64, currency: "CAD", categoryId: "groceries" },
  {
    ledger: "home",
    author: "alice",
    day: 1,
    lastMonth: true,
    amount: 1850,
    currency: "CAD",
    categoryId: "housing",
    note: "Rent",
  },
  {
    ledger: "home",
    author: "bob",
    day: 6,
    lastMonth: true,
    amount: 88.1,
    currency: "CAD",
    categoryId: "utilities",
    note: "Hydro",
  },
];

const notify = (userKey: UserKey, id: string, data: { [key: string]: Value }) =>
  ownerWrite(`users/${users[userKey].docId}/notifications/${id}`, data);

// ---------------------------------------------------------------------------
// Seeding steps
// ---------------------------------------------------------------------------
async function createUsers() {
  for (const info of testUsers) {
    let uid: string;
    try {
      ({
        user: { uid },
      } = await createUserWithEmailAndPassword(auth, info.email, PASSWORD));
    } catch (error) {
      if ((error as { code?: string })?.code === "auth/email-already-in-use") {
        throw new Error("The emulator is already seeded: `npm run reseed` starts it over.");
      }
      throw error;
    }
    // Long-time users: they confirmed their email long ago.
    await markEmailVerified(uid);
    // Like registration: a random doc id, with the auth uid in `userId`. Doc ids and
    // uids differ in production, so they differ here too.
    const ref = await addDoc(collection(db, "users"), {
      userId: uid,
      email: info.email,
      displayName: info.displayName,
      displayLocation: info.location,
      timezone: info.timezone,
      // Long-time users answered the one-time "your currency" prompt long ago.
      defaultCurrency: info.currency,
      // A couple of users have drawn avatars; the rest show their initial.
      ...(info.key === "alice"
        ? { avatar: presetGrid("smile") }
        : info.key === "erik"
          ? { avatar: presetGrid("cat") }
          : info.key === "bob"
            ? { avatar: presetGrid("dog") }
            : {}),
      createdAt: serverTimestamp(),
      groups: [],
    });
    users[info.key] = { ...info, uid, docId: ref.id };
    console.log(`✅ ${info.displayName} (${info.email})`);
  }
}

/** Made a couple of days before it starts, or a few days ago for upcoming logs. */
const createdAtMs = (group: GroupSeed) => Math.min(group.startMs - 2 * DAY, NOW - 3 * DAY);

const groupsOf = new Map<UserKey, string[]>();

async function createGroups() {
  const ids: Record<string, string> = {};
  // Oldest first, so each user's `groups` ends up newest-first, as the app keeps it.
  const byStart = [...testGroups].sort((a, b) => a.startMs - b.startMs);
  for (const group of byStart) {
    const members = group.members.map(userPath);
    const creator = group.creator ? userPath(group.creator) : undefined;
    const startWallClock = wallClock(group.startMs);
    const endWallClock = wallClock(group.endMs);
    // Owner write: the rules only let a client create a log with themselves in it, at
    // the current time. Seeded logs start full and backdated.
    const id = doc(collection(db, "log_groups")).id;
    await ownerWrite(`log_groups/${id}`, {
      title: group.title,
      // The app prepends joiners, so the creator ends up last; mirror that.
      members: creator ? [...members.filter((m) => m.path !== creator.path), creator] : members,
      createdBy: group.creator ? users[group.creator].uid : undefined,
      max_participants: 10,
      startWallClock,
      endWallClock,
      // As the app stores them: the wall clock read in the creating machine's zone.
      start: new Date(startWallClock),
      end: new Date(endWallClock),
      createdAt: new Date(createdAtMs(group)),
    });
    ids[group.key] = id;
    for (const member of group.members) {
      const existing = groupsOf.get(member) ?? [];
      groupsOf.set(member, [id, ...existing]);
    }
    console.log(`✅ ${group.title}`);
  }
  // User docs are private to their owner, so each member writes their own list.
  for (const [member, groups] of groupsOf) {
    await signInAs(member);
    await updateDoc(userRef(member), { groups });
  }
  return ids;
}

async function createPosts(groupIds: Record<string, string>) {
  // Owner writes, like the logs: posts are backdated, and each one is written whole with
  // the comment subscribers and reactions the comments and reactions below add up to.
  const ids = Object.fromEntries(
    samplePosts.map((post) => [post.key, doc(collection(db, "log_posts")).id]),
  );
  for (const post of samplePosts) {
    const author = users[post.author];
    const group = testGroups.find((g) => g.key === post.group)!;
    const comments = sampleComments.filter((c) => c.post === post.key);
    const subscribers = [...new Set([post.author, ...comments.map((c) => c.author)])];
    const reactions = sampleReactions.filter((r) => r.post === post.key);
    await ownerWrite(`log_posts/${ids[post.key]}`, {
      content: post.content,
      amount: post.amount,
      currency: post.currency,
      author: userPath(post.author),
      authorName: author.displayName,
      group: docPath(`log_groups/${groupIds[post.group]}`),
      groupName: group.title,
      postDate: daysAgo(post.daysAgo),
      createdAt: daysAgo(post.daysAgo),
      commentSubscribers: subscribers.map(userPath),
      commentCount: comments.length || undefined,
      reactions: reactions.length
        ? Object.fromEntries(reactions.map((r) => [users[r.by].docId, r.emoji]))
        : undefined,
    });
  }
  console.log(`✅ ${samplePosts.length} posts`);

  for (const comment of sampleComments) {
    await ownerWrite(`log_posts/${ids[comment.post]}/comments/${doc(collection(db, "x")).id}`, {
      content: comment.content,
      authorId: userPath(comment.author),
      authorName: users[comment.author].displayName,
      createdAt: new Date(),
    });
  }
  console.log(`💬 ${sampleComments.length} comments`);
  console.log(`🔥 ${sampleReactions.length} reactions`);
  return ids;
}

/** A split participant: a user key becomes its uid; a person's id stays as it is. */
const participantId = (key: string) => (key in users ? users[key as UserKey].uid : key);

async function createLedgers() {
  const ids: Record<string, string> = {};
  for (const ledger of testLedgers) {
    const owner = users[ledger.owner];
    await signInAs(ledger.owner);
    const data = {
      title: ledger.title,
      max_participants: ledger.maxParticipants,
      defaultCurrency: ledger.currency ?? owner.currency,
      members: [userRef(ledger.owner)],
      memberUids: [owner.uid],
      createdBy: owner.uid,
      categories: categoriesWithBudgets(
        ledger.currency ?? owner.currency,
        ledger.budgets,
        ledger.categories,
      ),
      createdAt: serverTimestamp(),
      ...(ledger.split
        ? {
            split: {
              on: true,
              since: `${dateKeyIn(owner.timezone, NOW).slice(0, 7)}-01`,
              updatedBy: owner.uid,
              updatedAt: serverTimestamp(),
            },
          }
        : {}),
      ...(ledger.people
        ? {
            people: ledger.people.map((p) => ({ ...p, addedBy: owner.uid })),
            peopleIds: ledger.people.map((p) => p.id),
          }
        : {}),
    };
    let ref: DocumentReference;
    if (ledger.personal) {
      ref = doc(db, "ledgers", `personal-${owner.uid}`);
      await setDoc(ref, data);
      // The marker that stops the app making another one.
      await updateDoc(userRef(ledger.owner), { personalLedgerId: ref.id });
    } else {
      ref = await addDoc(collection(db, "ledgers"), data);
    }
    // Joining goes through joinLedger, as the invite page does (the rules don't let
    // clients add themselves).
    for (const joiner of ledger.joiners) {
      await signInAs(joiner);
      await httpsCallable(functions, "joinLedger")({ ledgerId: ref.id });
    }
    ids[ledger.key] = ref.id;
  }
  console.log(
    `✅ ${testLedgers.length} financial logs (one personal log each, a shared one, two sublogs; bali and Alice's personal log split costs)`,
  );

  for (const entry of sampleEntries) {
    const author = users[entry.author];
    const today = dateKeyIn(author.timezone, NOW);
    const thisMonth = today.slice(0, 7);
    const month = entry.lastMonth ? previousMonth(thisMonth) : thisMonth;
    // This month's entries never land in the future; last month's stay inside it.
    const lastDay = entry.lastMonth ? 28 : Number(today.slice(8));
    const day = String(Math.min(entry.day, lastDay)).padStart(2, "0");
    await signInAs(entry.author);
    await addDoc(collection(db, "ledgers", ids[entry.ledger], "entries"), {
      amount: entry.amount,
      currency: entry.currency,
      categoryId: entry.categoryId,
      date: `${month}-${day}`,
      month,
      ...(entry.note ? { note: entry.note } : {}),
      ...(entry.split
        ? {
            split: {
              parts: Object.fromEntries(
                Object.entries(entry.split.parts).map(([k, n]) => [participantId(k), n]),
              ),
              mode: entry.split.mode,
            },
          }
        : {}),
      ...(entry.paidBy ? { paidBy: entry.paidBy } : {}),
      ...(entry.oneOff ? { oneOff: true } : {}),
      ...(entry.payment
        ? {
            kind: "payment",
            from: participantId(entry.payment.from),
            to: participantId(entry.payment.to),
          }
        : {}),
      author: userRef(entry.author),
      authorUid: author.uid,
      authorName: author.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  console.log(`✅ ${sampleEntries.length} financial entries`);

  // Alice's earlier months, so her year in review has a year in it.
  const alice = users.alice;
  const yearEntries = aliceYearEntries(dateKeyIn(alice.timezone, NOW).slice(0, 7));
  await signInAs("alice");
  for (const e of yearEntries) {
    await addDoc(collection(db, "ledgers", ids["personal:alice"], "entries"), {
      amount: e.amount,
      currency: "CAD",
      categoryId: e.categoryId,
      date: e.date,
      month: e.month,
      ...(e.note ? { note: e.note } : {}),
      author: userRef("alice"),
      authorUid: alice.uid,
      authorName: alice.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  console.log(`✅ ${yearEntries.length} more of Alice's entries, from January on`);
  return ids;
}

/**
 * Make Alice's business and trip logs sublogs of her personal log, through the real
 * linkSublog function, which builds the roll-ups. Needs the Functions emulator.
 */
async function linkSublogs(ledgerIds: Record<string, string>) {
  if (!(await functionsEmulatorIsUp())) {
    console.warn("⚠️  Functions emulator down: sublogs left unlinked");
    return;
  }
  const link = httpsCallable(functions, "linkSublog");
  const alice = users.alice;
  const thisMonth = dateKeyIn(alice.timezone, NOW).slice(0, 7);
  await signInAs("alice");
  const personal = ledgerIds["personal:alice"];
  // Every month of business, so last month's personal stats include it too.
  await link({ childId: ledgerIds.business, parentId: personal, since: "1970-01" });
  await link({ childId: ledgerIds.bali, parentId: personal, name: "bali", since: thisMonth });
  console.log("🔗 business and bali 2026 count in Alice's personal log");
}

/** Alice's own view: last visits (for "new" badges), a pin, an archived log, prefs. */
async function personaliseAlice(
  groupIds: Record<string, string>,
  postIds: Record<string, string>,
  ledgerIds: Record<string, string>,
) {
  await signInAs("alice");
  await updateDoc(userRef("alice"), {
    [`logLastViewedAt.${groupIds.roommates}`]: Timestamp.fromDate(daysAgo(3)),
    [`logLastViewedAt.${ledgerIds.home}`]: Timestamp.fromDate(daysAgo(5)),
    [`pinnedPosts.${groupIds.roommates}.pinnedPost`]: postIds.utilities,
    [`archivedLogs.${groupIds.ski}`]: Timestamp.fromDate(daysAgo(150)),
    // Category budget alerts are off by default; Alice opts in.
    "notificationPrefs.budget_category": true,
  });
  console.log("✅ Alice's visits, pin, archive and notification prefs");
}

/**
 * Alice's personal invite link, at a fixed code so the link is the same every session
 * (and in docs/user-states.md). Like getInviteCode: invites/{code} plus the user doc.
 */
const ALICE_INVITE_CODE = "alice-0001";
/** Fixed friend codes (shown dashed: A11C-E000, ER1K-0000). */
const FRIEND_CODES: Partial<Record<UserKey, string>> = { alice: "A11CE000", erik: "ER1K0000" };

async function createInvites(groupIds: Record<string, string>) {
  await ownerWrite(`invites/${ALICE_INVITE_CODE}`, {
    inviterId: users.alice.docId,
    createdAt: new Date(NOW - 20 * DAY),
  });
  await ownerWrite(
    `users/${users.alice.docId}`,
    { inviteCode: ALICE_INVITE_CODE },
    { merge: true },
  );
  console.log(`✅ Alice's invite link (${ALICE_INVITE_CODE})`);

  // Friend codes, fixed like the invite link: Alice's, and Erik's (not her friend yet) to
  // type into "add by code". Like getFriendCode: friend_codes/{code} plus the user doc.
  for (const [key, code] of Object.entries(FRIEND_CODES) as [UserKey, string][]) {
    await ownerWrite(`friend_codes/${code}`, {
      userDocId: users[key].docId,
      createdAt: new Date(NOW - 20 * DAY),
    });
    await ownerWrite(`users/${users[key].docId}`, { friendCode: code }, { merge: true });
  }
  console.log("✅ Friend codes (Alice A11C-E000, Erik ER1K-0000)");

  // The roommates log's invite link, like getLogInviteCode makes.
  await ownerWrite(`log_invites/${ROOMMATES_INVITE_CODE}`, {
    logId: groupIds.roommates,
    createdBy: users.alice.uid,
    createdAt: new Date(NOW - 20 * DAY),
  });
  console.log(`✅ Roommates invite link (${ROOMMATES_INVITE_CODE})`);
}

// ---------------------------------------------------------------------------
// Friends and knick-knacks: enough to walk the drawer, a reveal, unwrapping a gift,
// giving one, and a friend's shelf. docs/user-states.md lists what each account has.
// ---------------------------------------------------------------------------
type FindSeed = {
  item: string;
  daysAgo: number;
  /** Still waiting for the buddy to reveal it (a find from a log) or to be unwrapped. */
  unseen?: boolean;
  /** "roll" by default: what the buddy found. */
  source?: "roll" | "gift" | "special";
  ledgerId?: string | null;
  giftedBy?: string;
};

/**
 * A find as the server writes it (knickknackFind.ts, knickknackGrants.ts). Rolls are
 * random, so there's no callable to make a given one: these are owner writes, like the
 * seed's other scheduled-job output. Milestone knick-knacks aren't seeded: the server
 * awards them for the seeded activity itself (Alice gets four, waiting to be revealed).
 */
async function writeFind(userKey: UserKey, id: string, find: FindSeed) {
  const foundAt = daysAgo(find.daysAgo);
  const source = find.source ?? "roll";
  await ownerWrite(`users/${users[userKey].docId}/knickknacks/${id}`, {
    item: find.item,
    ledgerId: find.ledgerId ?? null,
    foundAt,
    seenAt: find.unseen ? null : new Date(foundAt.getTime() + HOUR),
    // Roll finds carry no source; everything else says where it came from.
    ...(source === "roll" ? {} : { source }),
    ...(find.giftedBy ? { giftedBy: find.giftedBy, giftedAt: foundAt } : {}),
  });
}

/**
 * Alice and Bob, and Alice and Charlie, are friends; Diana has asked Alice and is
 * waiting. Through the real friend callables, which write the pair docs and the
 * notifications. Then knick-knacks: Alice's drawer has two acorns to give away, a super
 * common, a rare and a special from the forest spirit; a chestnut from her personal log
 * waits for the buddy to reveal (with the server's milestone awards, which can't be
 * given once kept); and a gift from Bob, sent through the real giftKnickKnack, waits to
 * be unwrapped. Bob has a shelf for his profile.
 */
async function createFriendsAndKnickKnacks(ledgerIds: Record<string, string>) {
  const requestFriend = httpsCallable(functions, "requestFriend");
  const respondFriend = httpsCallable(functions, "respondFriend");
  const befriend = async (from: UserKey, to: UserKey, accept: boolean) => {
    await signInAs(from);
    await requestFriend({ otherUserDocId: users[to].docId });
    if (!accept) return;
    await signInAs(to);
    await respondFriend({ otherUserDocId: users[from].docId, accept: true });
  };
  await befriend("alice", "bob", true);
  await befriend("charlie", "alice", true);
  await befriend("diana", "alice", false);
  console.log("✅ Alice is friends with Bob and Charlie; Diana's request is waiting");

  const personal = ledgerIds["personal:alice"];
  const aliceFinds: Record<string, FindSeed> = {
    "seed-acorn-1": { item: "acorn", daysAgo: 21 },
    "seed-acorn-2": { item: "acorn", daysAgo: 9 },
    "seed-pebble": { item: "pebble", daysAgo: 14 },
    "seed-maple": { item: "maple_leaf", daysAgo: 6, ledgerId: personal },
    "seed-cherry": { item: "cherry_blossom", daysAgo: 30 },
    "seed-enoki": { item: "enoki_bunch", daysAgo: 4, source: "gift", giftedBy: "~forest-spirit" },
    // Found in her personal log today: the buddy has it to reveal.
    "seed-chestnut": { item: "chestnut", daysAgo: 0, unseen: true, ledgerId: personal },
  };
  for (const [id, find] of Object.entries(aliceFinds)) await writeFind("alice", id, find);

  const bobFinds: Record<string, FindSeed> = {
    "seed-holly": { item: "holly", daysAgo: 10 },
    "seed-feather": { item: "feather", daysAgo: 8 },
    "seed-dragonfly": { item: "dragonfly", daysAgo: 25 },
    // Bob gives this one to Alice below.
    "seed-persimmon": { item: "persimmon", daysAgo: 5 },
  };
  for (const [id, find] of Object.entries(bobFinds)) await writeFind("bob", id, find);

  await signInAs("bob");
  await httpsCallable(
    functions,
    "giftKnickKnack",
  )({ findId: "seed-persimmon", toUserDocId: users.alice.docId });
  console.log(
    "✅ Alice: 6 knick-knacks kept, a chestnut to reveal, a gift from Bob to unwrap; Bob: 3",
  );
}

async function createPersonas() {
  for (const key of PERSONA_KEYS) {
    await resetPersona(key);
    console.log(`✅ ${key}: ${PERSONAS[key].email}, ${PERSONAS[key].stage}`);
  }
}

async function writeNotifications(
  groupIds: Record<string, string>,
  ledgerIds: Record<string, string>,
) {
  let count = 0;

  // "You started / joined a log", which the app writes as it happens.
  for (const group of testGroups) {
    for (const member of group.members) {
      const type = member === group.creator ? "log_created" : "log_joined";
      const at = new Date(createdAtMs(group));
      await notify(member, `${type}_${groupIds[group.key]}`, {
        type,
        groupId: groupIds[group.key],
        groupName: group.title,
        logKind: "social",
        createdAt: at,
        // Anything older than a week has been seen.
        readAt: NOW - at.getTime() > 7 * DAY ? at : null,
      });
      count++;
    }
  }
  for (const ledger of testLedgers.filter((l) => !l.personal)) {
    for (const member of [ledger.owner, ...ledger.joiners]) {
      const type = member === ledger.owner ? "log_created" : "log_joined";
      await notify(member, `${type}_${ledgerIds[ledger.key]}`, {
        type,
        groupId: ledgerIds[ledger.key],
        groupName: ledger.title,
        logKind: "ledger",
        createdAt: daysAgo(40),
        readAt: daysAgo(40),
      });
      count++;
    }
  }

  // "Ending soon" and "has ended", exactly as the hourly notifyLogTimeline job would.
  for (const group of testGroups) {
    for (const member of group.members) {
      const due = timelineNotificationsFor(
        {
          id: groupIds[group.key],
          title: group.title,
          endWallClock: wallClock(group.endMs),
          endMs: new Date(wallClock(group.endMs)).getTime(),
        },
        { timezone: users[member].timezone },
        NOW,
      );
      for (const n of due) {
        await notify(member, n.id, {
          ...n.data,
          createdAt: new Date(NOW - HOUR),
          readAt: null,
        });
        count++;
      }
    }
  }
  console.log(`🔔 ${count} membership and timeline notifications`);
}

/** Stop before writing anything if the seed couldn't finish properly. */
async function checkEmulators(fresh: boolean) {
  if (!(await functionsEmulatorIsUp())) {
    throw new Error(
      "The Functions emulator isn't answering on :5001. Build the functions " +
        "(cd functions && npm run build), start the emulators, then seed.",
    );
  }
  // Profiles, ledger month totals and notifications come from the Firestore triggers. A
  // seed without them looks fine but leaves profile pages saying "no one here".
  console.log("⏳ Checking the Functions emulator runs the Firestore triggers...");
  if (!(await triggersAreRunning())) {
    throw new Error(
      "The Functions emulator is up but its Firestore triggers didn't run (a users/ write " +
        "wasn't mirrored to profiles/ within 30s). Rebuild the functions " +
        "(cd functions && npm run build), restart the emulators, then seed.",
    );
  }
  if (fresh) {
    console.log("🧹 Clearing Firestore and Auth...");
    await wipeEmulators();
  } else if ((await ownerListIds("users")).length > 0) {
    throw new Error("The emulator already has data: `npm run reseed` clears it and seeds again.");
  }
}

/**
 * Every user doc gets its public profile from the mirrorProfile trigger, and kept
 * knick-knacks a public shelf from mirrorShelf; wait for them.
 */
async function checkProfilesMirrored() {
  let missing: string[] = [];
  const done = await waitFor(async () => {
    missing = await usersMissingProfiles();
    return missing.length === 0;
  }, 30_000);
  if (!done) {
    throw new Error(
      `${missing.length} user(s) have no profiles/ mirror after 30s: ${missing.join(", ")}`,
    );
  }
  for (const key of ["alice", "bob"] as const) {
    const shelf = `shelves/${users[key].docId}`;
    if (!(await waitFor(() => ownerExists(shelf), 30_000))) {
      throw new Error(`${users[key].displayName} has knick-knacks but no ${shelf} after 30s`);
    }
  }
}

async function seedEmulator() {
  const fresh = process.argv.includes("--fresh");
  console.log(fresh ? "🌱 Reseeding the emulators..." : "🌱 Seeding the emulators...");
  try {
    await checkEmulators(fresh);

    console.log("\n👥 Users");
    await createUsers();

    console.log("\n📁 Social logs");
    const groupIds = await createGroups();

    console.log("\n📝 Posts, comments and reactions");
    const postIds = await createPosts(groupIds);

    console.log("\n💰 Financial logs");
    const ledgerIds = await createLedgers();
    await linkSublogs(ledgerIds);

    console.log("\n👤 Personal touches");
    await personaliseAlice(groupIds, postIds, ledgerIds);

    console.log("\n🔔 Notifications");
    await writeNotifications(groupIds, ledgerIds);

    console.log("\n✉️  Invites");
    await createInvites(groupIds);

    console.log("\n🎁 Friends and knick-knacks");
    await createFriendsAndKnickKnacks(ledgerIds);

    console.log("\n🐣 New-user personas (reset any time: npm run reset-persona -- <name|all>)");
    await createPersonas();

    console.log("\n⏳ Waiting for the triggers to mirror every profile...");
    await checkProfilesMirrored();
    console.log("✅ Every user has a public profile, and Alice and Bob their shelves");

    console.log("\n🎉 Done. Sign in as alice.vancouver@test.com / test123 to see:");
    console.log(
      "   - home: an ongoing log with new posts, an upcoming one, the 3 latest past logs",
    );
    console.log("   - /me: a 4th past log and an archived one");
    console.log("   - /notifications: joins, a log that just ended, comments, reactions, budgets");
    console.log("   - financial: a personal log over budget in places, a shared one near budget");
    console.log(
      "   - sublogs: business and bali 2026 (shared with Bob) as lines in her personal log",
    );
    console.log("   - split costs: bali 2026 (Bob owes her USD 80, a payback from him in the");
    console.log("     inbox) and her personal log with Mum (owes her CAD 77); home splits nothing");
    console.log(
      "   - knick-knacks: a drawer to give from, a chestnut to reveal, Bob's gift to unwrap",
    );
    console.log("   - friends: Bob and Charlie; a request from Diana waiting");
    console.log("   Charlie (charlie.london@test.com) sees a log that's ending soon.");
    console.log("   Erik (erik.tokyo@test.com) is good for trying account deletion: one solo");
    console.log('   log to purge, one shared log where his posts become a "deleted user".');
    console.log("\n🐣 New users (same password): fresh@, empty@, lapsed@test.com. Invite links to");
    console.log("   sign up or join through (docs/user-states.md has the flows to walk):");
    console.log(`   - friend: ${APP_URL}/invite/${ALICE_INVITE_CODE}`);
    console.log(
      "   Friend codes to add by (a request, not an invite): Alice A11C-E000, Erik ER1K-0000",
    );
    console.log(
      `   - social log: ${APP_URL}/g/${groupIds.roommates}/join/${ROOMMATES_INVITE_CODE}`,
    );
    console.log(`   - financial log: ${APP_URL}/l/${ledgerIds.home}/invite`);

    console.log("\n🔗 Emulator UI: http://127.0.0.1:1331/");
  } catch (error) {
    console.error("❌ Error seeding emulator:", error);
    process.exit(1);
  }
  process.exit(0);
}

void seedEmulator();
