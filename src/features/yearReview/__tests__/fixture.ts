import type { YearReview } from "@/types/yearReview";

// A made-up full year for slide and card tests: every slide has something to show.
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export const FULL_YEAR: YearReview = {
  year: 2026,
  mainCurrency: "CAD",
  totals: [
    { currency: "CAD", amount: 18240.55 },
    { currency: "JPY", amount: 84200 },
  ],
  income: null,
  entryCount: 1146,
  daysLogged: 298,
  longestLoggingRun: 41,
  firstEntryDate: "2026-01-02",
  calendar: Array.from({ length: 365 }, () => {
    const r = rnd();
    return r < 0.82 ? "L" : r < 0.92 ? "N" : ".";
  }).join(""),
  // Everyday spending: rent and bills (fixedSpend) aren't in the months or categories.
  months: [955, 815, 1525, 1085, 1145, 1245, 1875, 1115, 1025, 1055, 985, 1035],
  monthEntryCounts: [90, 84, 101, 95, 96, 99, 110, 93, 92, 94, 95, 97],
  biggestMonth: 6,
  quietestMonth: 1,
  weekdays: [148, 139, 151, 160, 182, 214, 152],
  busiestWeekday: 5,
  weekendShare: 0.34,
  categorySpend: 13860.55,
  topCategories: [
    {
      key: "flat:food",
      name: "Groceries",
      logTitle: "Flat",
      amount: 4120,
      share: 0.3,
      entryCount: 210,
      fixed: false,
    },
    {
      key: "me:out",
      name: "Eating out",
      logTitle: "My spending",
      amount: 2210,
      share: 0.16,
      entryCount: 140,
      fixed: false,
    },
    {
      key: "me:transport",
      name: "Transport",
      logTitle: "My spending",
      amount: 1340,
      share: 0.1,
      entryCount: 190,
      fixed: false,
    },
    {
      key: "me:travel",
      name: "Travel",
      logTitle: "My spending",
      amount: 1120,
      share: 0.08,
      entryCount: 9,
      fixed: false,
    },
    {
      key: "me:home",
      name: "Household",
      logTitle: "My spending",
      amount: 980,
      share: 0.07,
      entryCount: 48,
      fixed: false,
    },
  ],
  categoryCount: 9,
  fixedSpend: 4380,
  fixedShare: 0.24,
  habits: [
    { term: "coffee", count: 142, examples: ["iced coffee", "coffee w/ Sam", "coffee + bagel"] },
    { term: "bus", count: 96, examples: [] },
    { term: "bakery", count: 41, examples: [] },
  ],
  biggestEntry: { amount: 1480, note: "flights to Osaka", date: "2026-07-03", category: "Travel" },
  logsUsed: 2,
  logsStarted: 1,
  noSpendDays: 37,
  longestNoSpendRun: 4,
  knickKnacks: {
    found: 23,
    kinds: 6,
    rarest: { item: "snowdrop", rarity: "rare" },
    items: ["snowdrop", "apple", "acorn", "maple_leaf", "feather", "pebble"],
    giftsReceived: 3,
    giftsGiven: 4,
  },
  achievements: ["first_gift"],
  friendsMade: 5,
  friendCount: 12,
  friends: Array.from({ length: 12 }, (_, i) => ({ id: `friend${i}`, isNew: i < 5 })),
  sharedLogs: [
    { title: "Flat", memberIds: ["friend1", "friend2"], memberCount: 3, entries: 412, mine: 187 },
    { title: "Trip to Osaka", memberIds: ["friend3"], memberCount: 2, entries: 96, mine: 51 },
  ],
  posts: { count: 18, socialLogs: 2, reactionsReceived: 64, comments: 27 },
  final: false,
  computedAtMs: 0,
};
