// scripts/check-rules.ts
//
// Checks the social-log Firestore rules (log_groups, log_posts, comments, processing),
// plus ledger schedules, scheduled entries, budget snapshots, split costs, the `deleting` guards, the
// server-only buddy caches, blocks + reports, goals and goal circles (their talk photos
// in Storage too),
// against the local emulator: each case is a write the app makes, which must be allowed,
// or a forged one, which must be denied. Run it after changing firestore.rules:
//
//   firebase emulators:start --only firestore,auth,storage
//   npm run check-rules
//
// It signs up throwaway users (*@rules-check.test), so it's safe alongside seeded data.
import {
  createUserWithEmailAndPassword,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  deleteField,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { getApp } from "firebase/app";
import {
  connectStorageEmulator,
  deleteObject,
  getBytes,
  getStorage,
  ref as storageRef,
  uploadBytes,
} from "firebase/storage";
import { auth, db, docPath, ownerWrite } from "./emulator";
import { earliestSplitSince } from "../functions/src/splitPlan";

// Outside the app tsconfig: declare the bit of Node this uses.
declare const process: { exit(code?: number): never };

setLogLevel("silent");

let failures = 0;

async function allowed(label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    console.log(`  ✅ allows ${label}`);
  } catch (e) {
    failures++;
    console.log(`  ❌ should allow ${label}: ${(e as Error).message.split("\n")[0]}`);
  }
}

async function denied(label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    failures++;
    console.log(`  ❌ should deny ${label}: it was allowed`);
  } catch (e) {
    const message = (e as Error).message;
    // The code is the reliable signal: some denials (e.g. a signed-out read) come back
    // from the emulator with only "false for 'get' @ L…" as the message.
    if (
      (e as { code?: string }).code === "permission-denied" ||
      /PERMISSION_DENIED|permission/i.test(message)
    ) {
      console.log(`  ✅ denies ${label}`);
    } else {
      failures++;
      console.log(`  ❌ should deny ${label}: failed another way: ${message.split("\n")[0]}`);
    }
  }
}

const run = Date.now();

async function makeUser(name: string) {
  const email = `${name}-${run}@rules-check.test`;
  const { user } = await createUserWithEmailAndPassword(auth, email, "test123");
  const ref = await addDoc(collection(db, "users"), { userId: user.uid, displayName: name });
  return { email, uid: user.uid, ref, id: ref.id };
}
type User = Awaited<ReturnType<typeof makeUser>>;

const signInAs = (user: User) => signInWithEmailAndPassword(auth, user.email, "test123");

/** What the app writes for a new log (addNewLogGroupFn). */
const logData = (creator: User, overrides: Record<string, unknown> = {}) => ({
  title: "trip",
  max_participants: 3,
  startWallClock: "2026-11-01T00:00",
  endWallClock: "2026-11-30T00:00",
  start: Timestamp.now(),
  end: Timestamp.now(),
  createdAt: serverTimestamp(),
  createdBy: creator.uid,
  members: [creator.ref],
  memberUids: [creator.uid],
  ...overrides,
});

/** A client adding itself to a log, as the invite page did before joinLog. */
const join = (logRef: ReturnType<typeof doc>, user: User, uid = user.uid) =>
  runTransaction(db, async (tx) => {
    const snap = await tx.get(logRef);
    tx.update(logRef, {
      members: [user.ref, ...snap.data()!.members],
      memberUids: [uid, ...(snap.data()!.memberUids ?? [])],
    });
  });

/** Joining as the joinLog callable does (Admin SDK): `members` newest first. */
const serverJoin = (logRef: ReturnType<typeof doc>, members: User[]) =>
  ownerWrite(
    `log_groups/${logRef.id}`,
    {
      members: members.map((m) => docPath(`users/${m.id}`)),
      memberUids: members.map((m) => m.uid),
    },
    { merge: true },
  );

async function main() {
  const alice = await makeUser("alice");
  const bob = await makeUser("bob");
  const mallory = await makeUser("mallory");
  const carol = await makeUser("carol");

  console.log("\nlog_groups");
  await signInAs(alice);
  const logRef = doc(collection(db, "log_groups"));
  await allowed("a new log with only its creator", () => setDoc(logRef, logData(alice)));
  await allowed("a log of the largest size (30)", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { max_participants: 30 })),
  );
  await denied("a log over the largest size (31)", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { max_participants: 31 })),
  );
  await denied("a new log with someone else as its member", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { members: [bob.ref] })),
  );
  await denied("a new log with two members", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { members: [alice.ref, bob.ref] })),
  );
  await denied("a new log created by someone else", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { createdBy: bob.uid })),
  );
  await allowed("a new log without memberUids (old app builds)", () => {
    const { memberUids: _, ...old } = logData(alice);
    return addDoc(collection(db, "log_groups"), old);
  });
  await denied("a new log with someone else's uid in memberUids", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { memberUids: [alice.uid, bob.uid] })),
  );
  await denied("a new log with server fields (analytics)", () =>
    addDoc(collection(db, "log_groups"), logData(alice, { analytics: {} })),
  );
  await allowed("the creator renaming", () => updateDoc(logRef, { title: "trip 2" }));
  await denied("the creator raising the size", () => updateDoc(logRef, { max_participants: 99 }));

  await signInAs(bob);
  await denied("a non-creator renaming", () => updateDoc(logRef, { title: "pwned" }));
  await denied("joining by adding yourself (only joinLog adds members)", () => join(logRef, bob));
  await serverJoin(logRef, [bob, alice]);

  // A guest (anonymous sign-in, src/features/auth/guest.ts) with their own user doc.
  const { user: guestAuth } = await signInAnonymously(auth);
  const guestRef = await addDoc(collection(db, "users"), {
    userId: guestAuth.uid,
    displayName: "guest",
  });
  await denied("a guest joining someone else's log", () =>
    join(logRef, { email: "", uid: guestAuth.uid, ref: guestRef, id: guestRef.id }),
  );
  await signOut(auth);

  await signInAs(mallory);
  await denied("adding someone else as a member", async () => {
    const snap = await getDoc(logRef);
    await updateDoc(logRef, { members: [carol.ref, ...snap.data()!.members] });
  });
  await denied("replacing the member list", () =>
    updateDoc(logRef, { members: [mallory.ref, alice.ref] }),
  );
  await denied("a member deleting the log", () => deleteDoc(logRef));
  await serverJoin(logRef, [mallory, bob, alice]);

  await signInAs(carol);
  // A reference nested under your own user doc ends in someone else's id.
  const nested = (owner: User, victim: User) =>
    doc(db, "users", owner.id, "achievements", victim.id);
  const roomyLog = doc(collection(db, "log_groups"));
  await setDoc(roomyLog, logData(carol, { max_participants: 5 }));
  await denied("joining with a reference nested under your own user doc", () =>
    updateDoc(roomyLog, { members: [nested(carol, alice), carol.ref] }),
  );

  await signOut(auth);
  await allowed("reading a log signed out (spectators)", () => getDoc(logRef));
  await denied("writing a log signed out", () => updateDoc(logRef, { title: "x" }));

  console.log("\nlog_posts");
  /** What the app writes for a new post (addNewLogPostFn). */
  const postData = (author: User, overrides: Record<string, unknown> = {}) => ({
    amount: 5,
    currency: "CAD",
    amounts: { CAD: 5 },
    amountsPrimary: "CAD",
    content: "hi",
    author: author.ref,
    authorName: "x",
    postDate: Timestamp.now(),
    group: logRef,
    groupName: "trip",
    commentSubscribers: [author.ref],
    ...overrides,
  });
  await signInAs(bob);
  const postRef = doc(collection(db, "log_posts"));
  await allowed("a member posting as themselves", () =>
    setDoc(postRef, postData(bob, { timezone: "Asia/Tokyo", timezonePlace: "Tokyo" })),
  );
  await denied("a member posting as someone else", () =>
    addDoc(
      collection(db, "log_posts"),
      postData(bob, { author: alice.ref, commentSubscribers: [alice.ref] }),
    ),
  );
  await denied("a post that arrives with reactions", () =>
    addDoc(collection(db, "log_posts"), postData(bob, { reactions: { [alice.id]: ["🔥"] } })),
  );
  await denied("a post whose group isn't a log", () =>
    addDoc(collection(db, "log_posts"), postData(bob, { group: bob.ref })),
  );
  await denied("a post whose group is nested under a log", () =>
    addDoc(
      collection(db, "log_posts"),
      postData(bob, { group: doc(db, "log_groups", logRef.id, "x", "y") }),
    ),
  );
  await denied("a post by a reference nested under your own user doc", () =>
    addDoc(
      collection(db, "log_posts"),
      postData(bob, { author: nested(bob, alice), commentSubscribers: [nested(bob, alice)] }),
    ),
  );
  await denied("a post without a postDate", () => {
    const { postDate: _postDate, ...rest } = postData(bob);
    return addDoc(collection(db, "log_posts"), rest);
  });
  await denied("a post whose amount isn't a number", () =>
    addDoc(collection(db, "log_posts"), postData(bob, { amount: "5" })),
  );
  await allowed("the author editing", () =>
    updateDoc(postRef, { content: "edited", amounts: { CAD: 6 }, amount: 6 }),
  );
  await denied("the author changing authorship", () => updateDoc(postRef, { author: alice.ref }));
  await denied("the author removing the postDate", () =>
    updateDoc(postRef, { postDate: deleteField() }),
  );

  await signInAs(carol);
  await denied("a non-member posting", () => addDoc(collection(db, "log_posts"), postData(carol)));
  await denied("a non-member reacting", () =>
    updateDoc(postRef, { [`reactions.${carol.id}`]: arrayUnion("🔥") }),
  );

  await signInAs(alice);
  await denied("another member editing the post", () => updateDoc(postRef, { content: "x" }));
  await allowed("a member reacting", () =>
    updateDoc(postRef, { [`reactions.${alice.id}`]: arrayUnion("🔥") }),
  );
  await allowed("a member taking a reaction back", () =>
    updateDoc(postRef, { [`reactions.${alice.id}`]: arrayRemove("🔥") }),
  );
  await denied("reacting as someone else", () =>
    updateDoc(postRef, { [`reactions.${bob.id}`]: arrayUnion("🔥") }),
  );
  await signInAs(bob);
  await allowed("a second reactor (not the first key)", () =>
    updateDoc(postRef, { [`reactions.${bob.id}`]: arrayUnion("👍") }),
  );
  await signInAs(mallory);
  await allowed("a third reactor", () =>
    updateDoc(postRef, { [`reactions.${mallory.id}`]: arrayUnion("👍") }),
  );
  await denied("changing two people's reactions at once", () =>
    updateDoc(postRef, {
      [`reactions.${mallory.id}`]: arrayUnion("🔥"),
      [`reactions.${bob.id}`]: arrayRemove("👍"),
    }),
  );

  console.log("\ncomments");
  await signInAs(alice);
  const commentRef = doc(collection(db, "log_posts", postRef.id, "comments"));
  await allowed("a member commenting (with the count, like the app)", async () => {
    const batch = writeBatch(db);
    batch.set(commentRef, {
      authorId: alice.ref,
      authorName: "alice",
      content: "nice",
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, {
      commentCount: increment(1),
      commentSubscribers: arrayUnion(alice.ref),
    });
    await batch.commit();
  });
  await denied("a comment by a reference nested under your own user doc", async () => {
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "log_posts", postRef.id, "comments")), {
      authorId: nested(alice, bob),
      authorName: "bob",
      content: "x",
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, { commentCount: increment(1) });
    await batch.commit();
  });
  await denied("a comment without the count going up", () =>
    addDoc(collection(db, "log_posts", postRef.id, "comments"), {
      authorId: alice.ref,
      authorName: "alice",
      content: "x",
      createdAt: serverTimestamp(),
    }),
  );
  await denied("subscribing someone else to the comments", () =>
    updateDoc(postRef, { commentCount: increment(1), commentSubscribers: arrayUnion(carol.ref) }),
  );

  await signInAs(carol);
  await denied("a non-member commenting", async () => {
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "log_posts", postRef.id, "comments")), {
      authorId: carol.ref,
      authorName: "carol",
      content: "x",
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, {
      commentCount: increment(1),
      commentSubscribers: arrayUnion(carol.ref),
    });
    await batch.commit();
  });
  await denied("deleting someone else's comment", () => deleteDoc(commentRef));
  await denied("a non-member subscribing to the comments", () =>
    updateDoc(postRef, { commentCount: increment(1), commentSubscribers: arrayUnion(carol.ref) }),
  );

  await signInAs(alice);
  await allowed("the commenter deleting (with the count)", async () => {
    const batch = writeBatch(db);
    batch.delete(commentRef);
    batch.update(postRef, { commentCount: increment(-1) });
    await batch.commit();
  });
  await denied("another member deleting the post", () => deleteDoc(postRef));

  await signOut(auth);
  await allowed("reading a post signed out", () => getDoc(postRef));
  await denied("editing a post signed out", () => updateDoc(postRef, { content: "x" }));

  console.log("\nprocessing");
  await ownerWrite(`processing/${logRef.id}`, { step: "x", percentage: 10 });
  await allowed("reading analytics progress signed out", () =>
    getDoc(doc(db, "processing", logRef.id)),
  );
  await signInAs(alice);
  await denied("a client writing progress", () =>
    setDoc(doc(db, "processing", logRef.id), { step: "x" }),
  );

  console.log("\nclosed logs");
  const HOUR = 3_600_000;
  const closingLog = async (endMsAgo: number, wallClock: boolean) => {
    const ref = doc(collection(db, "log_groups"));
    await ownerWrite(`log_groups/${ref.id}`, {
      title: "old trip",
      max_participants: 3,
      endWallClock: wallClock ? "2026-11-01T00:00" : undefined,
      end: new Date(Date.now() - endMsAgo),
      members: [docPath(`users/${bob.id}`)],
    });
    return ref;
  };
  const stillOpenLater = await closingLog(20 * HOUR, true);
  const closedEverywhere = await closingLog(27 * HOUR, true);
  const olderClosed = await closingLog(HOUR, false);
  await signInAs(bob);
  await allowed("posting 20h after a wall-clock log's end (later timezones still open)", () =>
    addDoc(collection(db, "log_posts"), postData(bob, { group: stillOpenLater })),
  );
  await denied("posting 27h after a wall-clock log's end", () =>
    addDoc(collection(db, "log_posts"), postData(bob, { group: closedEverywhere })),
  );
  await denied("posting after an older log's end", () =>
    addDoc(collection(db, "log_posts"), postData(bob, { group: olderClosed })),
  );
  await ownerWrite(
    `log_groups/${logRef.id}`,
    { analytics: { isCalculated: true } },
    { merge: true },
  );
  await denied("posting once the log's summary is saved", () =>
    addDoc(collection(db, "log_posts"), postData(bob)),
  );
  await denied("changing an amount once the summary is saved", () =>
    updateDoc(postRef, { amount: 7, amounts: { CAD: 7 } }),
  );
  await denied("changing the date once the summary is saved", () =>
    updateDoc(postRef, { postDate: Timestamp.now() }),
  );
  await allowed("fixing the words once the summary is saved", () =>
    updateDoc(postRef, { content: "typo fixed" }),
  );

  await allowed("the author deleting their post", () => deleteDoc(postRef));

  console.log("\na social log being deleted (purgeLog)");
  await signInAs(alice);
  const doomedLog = doc(collection(db, "log_groups"));
  await setDoc(doomedLog, logData(alice));
  const doomedPost = doc(collection(db, "log_posts"));
  await setDoc(doomedPost, postData(alice, { group: doomedLog }));
  // What purgeLog sets (Admin SDK) before removing the posts.
  await ownerWrite(`log_groups/${doomedLog.id}`, { deleting: true }, { merge: true });
  await denied("a new post in it", () =>
    addDoc(collection(db, "log_posts"), postData(alice, { group: doomedLog })),
  );
  await denied("a new comment in it", async () => {
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "log_posts", doomedPost.id, "comments")), {
      authorId: alice.ref,
      authorName: "alice",
      content: "x",
      createdAt: serverTimestamp(),
    });
    batch.update(doomedPost, {
      commentCount: increment(1),
      commentSubscribers: arrayUnion(alice.ref),
    });
    await batch.commit();
  });
  await signOut(auth);

  console.log("\nledger schedules + scheduled entries");
  await signInAs(alice);
  const ledgerRef = doc(collection(db, "ledgers"));
  await allowed("a new ledger", () =>
    setDoc(ledgerRef, {
      title: "home",
      max_participants: 3,
      members: [alice.ref],
      memberUids: [alice.uid],
      categories: [{ id: "housing", name: "Housing", order: 0 }],
      defaultCurrency: "CAD",
      createdAt: serverTimestamp(),
      createdBy: alice.uid,
    }),
  );
  await signInAs(bob);
  await denied("joining a ledger by adding yourself (only joinLedger adds members)", () =>
    updateDoc(ledgerRef, { members: arrayUnion(bob.ref), memberUids: arrayUnion(bob.uid) }),
  );
  // Joining as the joinLedger callable does (Admin SDK): appended, creator stays first.
  await ownerWrite(
    `ledgers/${ledgerRef.id}`,
    {
      members: [alice, bob].map((m) => docPath(`users/${m.id}`)),
      memberUids: [alice.uid, bob.uid],
    },
    { merge: true },
  );
  await signInAs(bob);
  await denied("leaving a ledger by removing yourself (only leaveLog does)", () =>
    updateDoc(ledgerRef, { members: [alice.ref], memberUids: [alice.uid] }),
  );
  const scheduleData = (owner: User, overrides: Record<string, unknown> = {}) => ({
    categoryId: "housing",
    label: "rent",
    amount: 1200,
    currency: "CAD",
    repeat: { every: "month", day: 1 },
    ownerUid: owner.uid,
    ownerDocId: owner.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  });
  const schedules = collection(db, "ledgers", ledgerRef.id, "schedules");
  await signInAs(alice);
  const scheduleRef = doc(schedules);
  await allowed("a member scheduling a payment of their own", () =>
    setDoc(scheduleRef, scheduleData(alice)),
  );
  await allowed("a yearly schedule", () =>
    addDoc(schedules, scheduleData(alice, { repeat: { every: "year", month: 3, day: 12 } })),
  );
  await denied("a schedule owned by someone else", () =>
    addDoc(schedules, scheduleData(alice, { ownerUid: bob.uid, ownerDocId: bob.id })),
  );
  await denied("a schedule naming someone else's user doc", () =>
    addDoc(schedules, scheduleData(alice, { ownerDocId: bob.id })),
  );
  await denied("a schedule that sets its own booking", () =>
    addDoc(schedules, scheduleData(alice, { nextDue: "2026-12-01", nextDueAt: Timestamp.now() })),
  );
  await denied("a schedule with a bad repeat", () =>
    addDoc(schedules, scheduleData(alice, { repeat: { every: "week", day: 1 } })),
  );
  await denied("a schedule with no amount", () =>
    addDoc(schedules, scheduleData(alice, { amount: 0 })),
  );
  await allowed("a schedule starting after a day logged by hand", () =>
    addDoc(schedules, scheduleData(alice, { after: "2026-12-06" })),
  );
  await denied("a schedule with a malformed after", () =>
    addDoc(schedules, scheduleData(alice, { after: "tomorrow" })),
  );
  await allowed("the owner changing the amount and pausing", () =>
    updateDoc(scheduleRef, { amount: 1250, paused: true, updatedAt: serverTimestamp() }),
  );
  await denied("the owner moving the booking", () =>
    updateDoc(scheduleRef, { nextDue: "2026-12-02", updatedAt: serverTimestamp() }),
  );
  await denied("the owner moving it to another category", () =>
    updateDoc(scheduleRef, { categoryId: "food", updatedAt: serverTimestamp() }),
  );
  await denied("the owner setting after later", () =>
    updateDoc(scheduleRef, { after: "2026-12-30", updatedAt: serverTimestamp() }),
  );
  await signInAs(bob);
  await allowed("another member reading it", () => getDoc(scheduleRef));
  await denied("another member editing it", () =>
    updateDoc(scheduleRef, { amount: 1, updatedAt: serverTimestamp() }),
  );
  await denied("another member deleting it", () => deleteDoc(scheduleRef));
  await signOut(auth);
  await denied("a stranger reading it", () => getDoc(scheduleRef));

  await signInAs(alice);
  const entryData = (overrides: Record<string, unknown> = {}) => ({
    amount: 1200,
    currency: "CAD",
    categoryId: "housing",
    date: "2026-11-01",
    month: "2026-11",
    note: "rent",
    author: alice.ref,
    authorUid: alice.uid,
    authorName: "alice",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  });
  const entries = collection(db, "ledgers", ledgerRef.id, "entries");
  await denied("a client logging an entry as scheduled", () =>
    addDoc(entries, entryData({ scheduleId: scheduleRef.id })),
  );
  const scheduledEntry = doc(entries, `${scheduleRef.id}_2026-11-01`);
  // What logScheduledEntries writes (Admin SDK, past the rules).
  await ownerWrite(`ledgers/${ledgerRef.id}/entries/${scheduledEntry.id}`, {
    amount: 1200,
    currency: "CAD",
    categoryId: "housing",
    date: "2026-11-01",
    month: "2026-11",
    note: "rent",
    author: docPath(`users/${alice.id}`),
    authorUid: alice.uid,
    authorName: "alice",
    scheduleId: scheduleRef.id,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await allowed("the owner fixing a scheduled entry's amount", () =>
    updateDoc(scheduledEntry, { amount: 1300, updatedAt: serverTimestamp() }),
  );
  await denied("unmarking a scheduled entry", () =>
    updateDoc(scheduledEntry, { scheduleId: deleteField(), updatedAt: serverTimestamp() }),
  );
  // "Repeat this entry": the entry logged by hand is marked as its new schedule's.
  const handEntry = await addDoc(entries, entryData());
  await denied("marking an entry with a schedule on another category", async () => {
    const other = await addDoc(entries, entryData({ categoryId: "food", note: "lunch" }));
    await updateDoc(other, { scheduleId: scheduleRef.id, updatedAt: serverTimestamp() });
  });
  await denied("marking an entry while changing it", () =>
    updateDoc(handEntry, { scheduleId: scheduleRef.id, amount: 1, updatedAt: serverTimestamp() }),
  );
  await denied("marking an entry with a schedule that doesn't exist", () =>
    updateDoc(handEntry, { scheduleId: "nope", updatedAt: serverTimestamp() }),
  );
  await allowed("the owner marking their entry with their own schedule", () =>
    updateDoc(handEntry, { scheduleId: scheduleRef.id, updatedAt: serverTimestamp() }),
  );
  await denied("moving a marked entry to another schedule", () =>
    updateDoc(handEntry, { scheduleId: "s-other", updatedAt: serverTimestamp() }),
  );
  await signInAs(bob);
  await denied("another member marking their entry with someone else's schedule", async () => {
    const bobs = await addDoc(
      entries,
      entryData({ author: bob.ref, authorUid: bob.uid, authorName: "bob" }),
    );
    await updateDoc(bobs, { scheduleId: scheduleRef.id, updatedAt: serverTimestamp() });
  });
  await signInAs(alice);
  await allowed("the owner deleting a scheduled entry", () => deleteDoc(scheduledEntry));
  await allowed("the owner deleting their schedule", () => deleteDoc(scheduleRef));

  console.log("\nany ISO currency (not only the common ones)");
  await allowed("a schedule in THB", () =>
    addDoc(schedules, scheduleData(alice, { currency: "THB" })),
  );
  await denied("a schedule in a lowercase code", () =>
    addDoc(schedules, scheduleData(alice, { currency: "thb" })),
  );
  await allowed("an entry in THB", () => addDoc(entries, entryData({ currency: "THB" })));
  await denied("an entry in a 4-letter code", () =>
    addDoc(entries, entryData({ currency: "BAHT" })),
  );
  await allowed("monthly totals in THB and JPY", () =>
    updateDoc(ledgerRef, { monthlyBudget: { THB: 5000, JPY: 30000 } }),
  );
  await denied("a monthly total of 0 in a less common currency", () =>
    updateDoc(ledgerRef, { monthlyBudget: { JPY: 30000, THB: 0 } }),
  );
  await denied("a monthly total keyed by a word", () =>
    updateDoc(ledgerRef, { monthlyBudget: { baht: 5000 } }),
  );
  const thirteen = Object.fromEntries(
    "AED ARS BRL CHF CZK DKK HKD HUF IDR INR MXN NZD PHP".split(" ").map((c) => [c, 1]),
  );
  await denied("monthly totals in 13 currencies", () =>
    updateDoc(ledgerRef, { monthlyBudget: thirteen }),
  );
  await allowed("clearing the monthly totals", () => updateDoc(ledgerRef, { monthlyBudget: {} }));

  console.log("\nledger settings still save beside the totals (PR #402 review)");
  await allowed("totals in all 11 common currencies (the most the old rules allowed)", () =>
    updateDoc(ledgerRef, {
      monthlyBudget: Object.fromEntries(
        "JPY USD CAD KRW CNY SGD EUR GBP NTD AUD MYR".split(" ").map((c) => [c, 100]),
      ),
    }),
  );
  await allowed("a member editing categories while those totals are saved", () =>
    updateDoc(ledgerRef, {
      categories: [{ id: "housing", name: "Housing", order: 0, budget: { CAD: 1200, THB: 9000 } }],
    }),
  );
  await allowed("a member changing the default currency to a less common one", () =>
    updateDoc(ledgerRef, { defaultCurrency: "THB" }),
  );
  await allowed("a member changing the member cap", () =>
    updateDoc(ledgerRef, { max_participants: 4 }),
  );
  await allowed("totals in 12 currencies, decimals included", () =>
    updateDoc(ledgerRef, {
      monthlyBudget: Object.fromEntries(
        "AED ARS BRL CHF CZK DKK HKD HUF IDR INR MXN NZD".split(" ").map((c) => [c, 10.5]),
      ),
    }),
  );
  await denied("a 12th currency's amount over the cap", () =>
    updateDoc(ledgerRef, {
      monthlyBudget: Object.fromEntries(
        "AED ARS BRL CHF CZK DKK HKD HUF IDR INR MXN NZD"
          .split(" ")
          .map((c, i) => [c, i === 11 ? 2_000_000_000 : 1]),
      ),
    }),
  );
  // Totals are set after creation; creating takes only the settings below.
  await allowed("a new ledger in THB", () =>
    setDoc(doc(collection(db, "ledgers")), {
      title: "bangkok",
      max_participants: 1,
      members: [alice.ref],
      memberUids: [alice.uid],
      categories: [],
      defaultCurrency: "THB",
      createdAt: serverTimestamp(),
      createdBy: alice.uid,
    }),
  );
  await allowed("clearing the totals again", () => updateDoc(ledgerRef, { monthlyBudget: {} }));

  console.log("\nledger credits (refunds + income)");
  await allowed("a refund against a category", () =>
    addDoc(entries, entryData({ kind: "credit", note: "returned shoes" })),
  );
  const income = doc(entries);
  await allowed("income under the reserved category", () =>
    setDoc(income, entryData({ kind: "credit", categoryId: "__income" })),
  );
  await denied("spending under the income category", () =>
    addDoc(entries, entryData({ categoryId: "__income" })),
  );
  await denied("an entry of another kind", () => addDoc(entries, entryData({ kind: "debit" })));
  await denied("turning income back into spending", () =>
    updateDoc(income, { kind: deleteField(), updatedAt: serverTimestamp() }),
  );
  await allowed("the author deleting income", () => deleteDoc(income));

  console.log("\nsplit costs (splits, people without an account, payments)");
  // Alice and Bob share ledgerRef. Settings are stamped with who changed them.
  // "Split from" goes back to the 1st of last month at most (earliestSplitSince).
  const now = new Date();
  const earliest = earliestSplitSince(now.toISOString().slice(0, 10));
  const tooEarly = new Date(Date.parse(earliest) - 86_400_000).toISOString().slice(0, 10);
  const splitSettings = (who: User, extra: Record<string, unknown> = {}) => ({
    on: true,
    since: earliest,
    updatedBy: who.uid,
    updatedAt: serverTimestamp(),
    ...extra,
  });
  await allowed("a member turning splitting on", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice) }),
  );
  await denied("split settings stamped as someone else", () =>
    updateDoc(ledgerRef, { split: splitSettings(bob) }),
  );
  await denied("splitting from before the 1st of last month", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice, { since: tooEarly }) }),
  );
  // A log that started splitting before the cut-off keeps its day through other changes.
  await ownerWrite(
    `ledgers/${ledgerRef.id}`,
    { split: { on: true, since: "2025-06-01", updatedBy: alice.uid, updatedAt: new Date() } },
    { merge: true },
  );
  await allowed("an older start day kept while turning splitting off", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice, { since: "2025-06-01", on: false }) }),
  );
  await denied("moving an older start day to another one before the cut-off", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice, { since: "2025-07-01" }) }),
  );
  await allowed("moving it into the window", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice) }),
  );
  await denied("split settings with a bad start day", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice, { since: "Nov 1" }) }),
  );
  await denied("log proportions naming a stranger", () =>
    updateDoc(ledgerRef, { split: splitSettings(alice, { weights: { "not-a-member": 1 } }) }),
  );
  await allowed("a new ledger that starts splitting costs (create wizard)", () =>
    setDoc(doc(collection(db, "ledgers")), {
      title: "trip",
      max_participants: 3,
      members: [alice.ref],
      memberUids: [alice.uid],
      categories: [],
      defaultCurrency: "JPY",
      createdAt: serverTimestamp(),
      createdBy: alice.uid,
      split: splitSettings(alice, { since: "2026-12-10" }),
    }),
  );
  const mum = "p-mum00001";
  await allowed("adding a person without an account", () =>
    updateDoc(ledgerRef, {
      people: [{ id: mum, name: "Mum", addedBy: alice.uid }],
      peopleIds: [mum],
    }),
  );
  await denied("a person whose id looks like a uid", () =>
    updateDoc(ledgerRef, {
      people: [{ id: bob.uid, name: "Bob?", addedBy: alice.uid }],
      peopleIds: [bob.uid],
    }),
  );
  await denied("people out of step with their ids", () =>
    updateDoc(ledgerRef, { people: [], peopleIds: [mum] }),
  );
  await denied("a person whose record isn't theirs (PR #420 review)", () =>
    updateDoc(ledgerRef, {
      people: [{ id: "p-other0001", name: "Mum", addedBy: alice.uid }],
      peopleIds: [mum],
    }),
  );
  await denied("a person who isn't a record at all", () =>
    updateDoc(ledgerRef, { people: ["Mum"], peopleIds: [mum] }),
  );
  await denied("a person with no name", () =>
    updateDoc(ledgerRef, { people: [{ id: mum, name: "", addedBy: alice.uid }], peopleIds: [mum] }),
  );
  await denied("deleting a person (past entries keep their names)", () =>
    updateDoc(ledgerRef, { people: [], peopleIds: [] }),
  );
  await ownerWrite(`ledgers/${ledgerRef.id}/balances/current`, {
    byMonth: {},
    net: { [mum]: { JPY: -4500 }, [alice.uid]: { JPY: 4500 } },
  });
  await denied("removing a person who isn't square", () =>
    updateDoc(ledgerRef, {
      people: [{ id: mum, name: "Mum", addedBy: alice.uid, removed: true }],
      peopleIds: [mum],
    }),
  );
  await allowed("renaming a person who isn't square", () =>
    updateDoc(ledgerRef, {
      people: [{ id: mum, name: "Mum (Ottawa)", addedBy: alice.uid }],
      peopleIds: [mum],
    }),
  );
  await ownerWrite(`ledgers/${ledgerRef.id}/balances/current`, { byMonth: {}, net: {} });
  await allowed("removing a person and their proportions in one write", () =>
    updateDoc(ledgerRef, {
      people: [{ id: mum, name: "Mum", addedBy: alice.uid, removed: true }],
      peopleIds: [mum],
      split: splitSettings(alice),
    }),
  );
  await allowed("putting them back (for the cases below)", () =>
    updateDoc(ledgerRef, {
      people: [{ id: mum, name: "Mum", addedBy: alice.uid }],
      peopleIds: [mum],
    }),
  );
  await allowed("log proportions naming members and a person", () =>
    updateDoc(ledgerRef, {
      split: splitSettings(alice, { weights: { [alice.uid]: 2, [bob.uid]: 1, [mum]: 1 } }),
    }),
  );
  await allowed("an entry split between members and a person", () =>
    addDoc(
      entries,
      entryData({ split: { parts: { [alice.uid]: 1, [bob.uid]: 1, [mum]: 1 }, mode: "equal" } }),
    ),
  );
  await denied("an entry split with a stranger", () =>
    addDoc(entries, entryData({ split: { parts: { stranger: 1 }, mode: "equal" } })),
  );
  await allowed("an entry kept as logged while splitting was paused", () =>
    addDoc(entries, entryData({ split: { parts: { [alice.uid]: 1 }, mode: "paused" } })),
  );
  await denied("an entry split in an unknown mode", () =>
    addDoc(entries, entryData({ split: { parts: { [alice.uid]: 1 }, mode: "whatever" } })),
  );
  await allowed("an entry paid by a person without an account", () =>
    addDoc(entries, entryData({ paidBy: mum })),
  );
  await denied("an entry paid by another member", () =>
    addDoc(entries, entryData({ paidBy: bob.uid })),
  );
  const payment = (extra: Record<string, unknown>) =>
    entryData({ kind: "payment", categoryId: "__payments", note: "payback", ...extra });
  await allowed("a payment you made to a member", () =>
    addDoc(entries, payment({ from: alice.uid, to: bob.uid })),
  );
  await allowed("a payment a person made you", () =>
    addDoc(entries, payment({ from: mum, to: alice.uid })),
  );
  await denied("a payment between two others", () =>
    addDoc(entries, payment({ from: bob.uid, to: mum })),
  );
  await denied("a payment to yourself", () =>
    addDoc(entries, payment({ from: alice.uid, to: alice.uid })),
  );
  await denied("a payment outside the payments category", () =>
    addDoc(entries, payment({ from: alice.uid, to: bob.uid, categoryId: "housing" })),
  );
  await denied("spending under the payments category", () =>
    addDoc(entries, entryData({ categoryId: "__payments" })),
  );
  await denied("a payment with a split", () =>
    addDoc(
      entries,
      payment({ from: alice.uid, to: bob.uid, split: { parts: { [bob.uid]: 1 }, mode: "mine" } }),
    ),
  );
  await denied("sides on an expense", () =>
    addDoc(entries, entryData({ from: alice.uid, to: bob.uid })),
  );
  // Someone who left with a balance can still be settled with: the balances name them.
  const leaver = "left-member-uid";
  await denied("a payment to someone not in the log", () =>
    addDoc(entries, payment({ from: alice.uid, to: leaver })),
  );
  await ownerWrite(`ledgers/${ledgerRef.id}/balances/current`, {
    byMonth: {},
    net: { [leaver]: { JPY: 500 }, [alice.uid]: { JPY: -500 } },
  });
  await allowed("a payment to a former member the balances still hold", () =>
    addDoc(entries, payment({ from: alice.uid, to: leaver })),
  );
  await denied("an expense split with a former member", () =>
    addDoc(
      entries,
      entryData({ split: { parts: { [alice.uid]: 1, [leaver]: 1 }, mode: "equal" } }),
    ),
  );
  const balances = doc(db, "ledgers", ledgerRef.id, "balances", "current");
  await allowed("a member reading the balances", () => getDoc(balances));
  await denied("a member writing the balances", () => setDoc(balances, { net: {} }));
  await signInAs(bob);
  await allowed("another member changing the proportions", () =>
    updateDoc(ledgerRef, {
      split: splitSettings(bob, { weights: { [alice.uid]: 1, [bob.uid]: 1 } }),
    }),
  );
  await signInAs(alice);
  // The most people a log can have: the rules check each one, within the 1000-expression cap.
  const crowd = Array.from({ length: 19 }, (_, i) => ({
    id: `p-crowd${String(i).padStart(3, "0")}`,
    name: `Friend ${i}`,
    addedBy: alice.uid,
  }));
  const full = [{ id: mum, name: "Mum", addedBy: alice.uid }, ...crowd];
  // One at a time, as addPerson does: each new record is checked in full, so many in one
  // write would run past the cap.
  for (let n = 2; n < full.length; n++) {
    const some = full.slice(0, n);
    await updateDoc(ledgerRef, { people: some, peopleIds: some.map((p) => p.id) });
  }
  await allowed("filling the log with 20 people, one at a time", () =>
    updateDoc(ledgerRef, { people: full, peopleIds: full.map((p) => p.id) }),
  );
  await ownerWrite(`ledgers/${ledgerRef.id}/balances/current`, {
    byMonth: {},
    net: { [full[19].id]: { JPY: 100 } },
  });
  const removing = (at: number) => full.map((p, i) => (i === at ? { ...p, removed: true } : p));
  await denied("changing two people in one write", () =>
    updateDoc(ledgerRef, {
      people: full.map((p, i) => (i < 2 ? { ...p, name: `${p.name}!` } : p)),
      peopleIds: full.map((p) => p.id),
    }),
  );
  await denied("swapping an owed person's id out from under them", () =>
    updateDoc(ledgerRef, {
      people: removing(19),
      peopleIds: [...full.slice(0, 19).map((p) => p.id), "p-decoy0001"],
    }),
  );
  await denied("removing the 20th person while they're owed", () =>
    updateDoc(ledgerRef, { people: removing(19), peopleIds: full.map((p) => p.id) }),
  );
  await allowed("removing the 19th person, who is square", () =>
    updateDoc(ledgerRef, { people: removing(18), peopleIds: full.map((p) => p.id) }),
  );
  // An entry naming them was changed after they were removed: their balance reopened, and
  // Manage offers "put back" (PR #420 review).
  await ownerWrite(`ledgers/${ledgerRef.id}/balances/current`, {
    byMonth: {},
    net: { [full[18].id]: { JPY: 250 }, [full[19].id]: { JPY: 100 } },
  });
  await allowed("putting back a removed person whose balance reopened", () =>
    updateDoc(ledgerRef, { people: full, peopleIds: full.map((p) => p.id) }),
  );

  console.log("\nledger entry order (drag within a day)");
  const moved = doc(entries);
  await allowed("logging an entry to move", () => setDoc(moved, entryData()));
  await allowed("the author dragging their entry", () =>
    updateDoc(moved, { position: 1764633600000.5, updatedAt: serverTimestamp() }),
  );
  await denied("a position that isn't a number", () =>
    updateDoc(moved, { position: "top", updatedAt: serverTimestamp() }),
  );
  await signInAs(bob);
  await denied("another member dragging it", () =>
    updateDoc(moved, { position: 1, updatedAt: serverTimestamp() }),
  );
  await signInAs(alice);
  await allowed("the author deleting the moved entry", () => deleteDoc(moved));

  console.log("\nledger one-offs (don't count in my budget)");
  const oneOff = doc(entries);
  await allowed("logging a one-off", () =>
    setDoc(oneOff, entryData({ categoryId: "food", note: "laptop", oneOff: true })),
  );
  await allowed("a one-off refund", () =>
    addDoc(entries, entryData({ kind: "credit", oneOff: true })),
  );
  await denied("one-off income", () =>
    addDoc(entries, entryData({ kind: "credit", categoryId: "__income", oneOff: true })),
  );
  await denied("oneOff stored as false", () => addDoc(entries, entryData({ oneOff: false })));
  await allowed("the author unmarking it", () =>
    updateDoc(oneOff, { oneOff: deleteField(), updatedAt: serverTimestamp() }),
  );
  await signInAs(bob);
  await denied("another member marking it", () =>
    updateDoc(oneOff, { oneOff: true, updatedAt: serverTimestamp() }),
  );
  await signInAs(alice);
  await allowed("the author deleting the one-off", () => deleteDoc(oneOff));

  console.log("\nledger budget snapshots");
  const snapshotData = () => ({
    budgets: { housing: { CAD: 1200 } },
    names: { housing: "Housing" },
    snapshotAt: serverTimestamp(),
  });
  await allowed("a member keeping a finished month's budgets", () =>
    setDoc(doc(db, "ledgers", ledgerRef.id, "budgetSnapshots", "2026-10"), snapshotData()),
  );
  await allowed("a kept month with monthly totals in THB and CAD", () =>
    setDoc(doc(db, "ledgers", ledgerRef.id, "budgetSnapshots", "2026-08"), {
      ...snapshotData(),
      monthlyBudget: { THB: 30000, CAD: 2500 },
    }),
  );
  await denied("a kept month with a malformed total", () =>
    setDoc(doc(db, "ledgers", ledgerRef.id, "budgetSnapshots", "2026-07"), {
      ...snapshotData(),
      monthlyBudget: { thb: 30000 },
    }),
  );
  await denied("rewriting a kept month", () =>
    setDoc(doc(db, "ledgers", ledgerRef.id, "budgetSnapshots", "2026-10"), snapshotData()),
  );
  console.log("\nledger note suggestions");
  // What updateNoteSuggestions writes (Admin SDK).
  for (const member of [alice, bob]) {
    await ownerWrite(`ledgers/${ledgerRef.id}/noteSuggestions/${member.uid}`, { notes: {} });
  }
  await allowed("a member reading their own note suggestions", () =>
    getDoc(doc(db, "ledgers", ledgerRef.id, "noteSuggestions", alice.uid)),
  );
  await denied("a member reading another member's note suggestions", () =>
    getDoc(doc(db, "ledgers", ledgerRef.id, "noteSuggestions", bob.uid)),
  );
  await denied("a member writing their own note suggestions", () =>
    setDoc(doc(db, "ledgers", ledgerRef.id, "noteSuggestions", alice.uid), { notes: {} }),
  );

  // What purgeLog sets (Admin SDK) before removing the ledger.
  await ownerWrite(`ledgers/${ledgerRef.id}`, { deleting: true }, { merge: true });
  await denied("a snapshot while the ledger is being deleted", () =>
    setDoc(doc(db, "ledgers", ledgerRef.id, "budgetSnapshots", "2026-09"), snapshotData()),
  );
  await denied("an entry while the ledger is being deleted", () => addDoc(entries, entryData()));

  console.log("\nwho can see a social log (visibility)");
  const visibleLog = async (visibility?: string) => {
    const ref = doc(collection(db, "log_groups"));
    await ownerWrite(`log_groups/${ref.id}`, {
      title: "secret trip",
      max_participants: 5,
      end: new Date(Date.now() + 24 * 3_600_000),
      createdBy: alice.uid,
      members: [docPath(`users/${alice.id}`), docPath(`users/${bob.id}`)],
      memberUids: [alice.uid, bob.uid],
      ...(visibility ? { visibility } : {}),
    });
    const post = doc(collection(db, "log_posts"));
    await ownerWrite(`log_posts/${post.id}`, {
      group: docPath(`log_groups/${ref.id}`),
      author: docPath(`users/${alice.id}`),
      content: "hi",
    });
    const comment = doc(collection(db, "log_posts", post.id, "comments"));
    await ownerWrite(`log_posts/${post.id}/comments/${comment.id}`, {
      authorId: docPath(`users/${bob.id}`),
      content: "nice",
    });
    await ownerWrite(`processing/${ref.id}`, { step: "x", percentage: 10 });
    return { ref, comment };
  };
  type Reader = { name: string; signIn: () => Promise<unknown> };
  const readers: Reader[] = [
    { name: "signed out", signIn: () => signOut(auth) },
    { name: "a guest", signIn: () => signInAnonymously(auth) },
    { name: "an account", signIn: () => signInAs(mallory) },
    { name: "a member", signIn: () => signInAs(bob) },
  ];
  const sees: Record<string, string[]> = {
    unset: ["signed out", "a guest", "an account", "a member"],
    link: ["signed out", "a guest", "an account", "a member"],
    signed_in: ["an account", "a member"],
    members: ["a member"],
  };
  for (const visibility of ["unset", "link", "signed_in", "members"]) {
    const { ref, comment } = await visibleLog(visibility === "unset" ? undefined : visibility);
    for (const reader of readers) {
      await reader.signIn();
      const check = sees[visibility].includes(reader.name) ? allowed : denied;
      const label = `${visibility}: ${reader.name}`;
      await check(`${label} reading the log`, () => getDoc(ref));
      await check(`${label} reading its posts`, () =>
        getDocs(query(collection(db, "log_posts"), where("group", "==", ref))),
      );
      await check(`${label} reading a comment`, () => getDoc(comment));
      await check(`${label} reading analytics progress`, () =>
        getDoc(doc(db, "processing", ref.id)),
      );
    }
  }
  await signInAs(bob);
  await allowed("a member listing their logs by memberUids", () =>
    getDocs(query(collection(db, "log_groups"), where("memberUids", "array-contains", bob.uid))),
  );
  await signInAs(mallory);
  await denied("querying posts without saying which log", () =>
    getDocs(query(collection(db, "log_posts"), where("content", "==", "hi"))),
  );
  await denied("a non-member listing logs that include members-only ones", () =>
    getDocs(query(collection(db, "log_groups"), where("title", "==", "secret trip"))),
  );
  await signOut(auth);
  await allowed("reading a log that doesn't exist (shows not found)", () =>
    getDoc(doc(db, "log_groups", "no-such-log")),
  );

  const { ref: settingLog } = await visibleLog();
  await signInAs(bob);
  await denied("a member who isn't the creator changing who can see it", () =>
    updateDoc(settingLog, { visibility: "members" }),
  );
  await signInAs(alice);
  await allowed("the creator limiting it to members", () =>
    updateDoc(settingLog, { visibility: "members" }),
  );
  await signInAs(carol);
  await denied("an account joining a members-only log by its id", () => join(settingLog, carol));
  await signInAs(alice);
  await allowed("the creator opening it to anyone with the link again", () =>
    updateDoc(settingLog, { visibility: "link" }),
  );
  await denied("a visibility that doesn't exist", () =>
    updateDoc(settingLog, { visibility: "public" }),
  );
  await denied("the creator rewriting memberUids", () =>
    updateDoc(settingLog, { memberUids: [alice.uid] }),
  );
  await signInAs(bob);
  await denied("a member leaving by removing themselves (only leaveLog does)", () =>
    updateDoc(settingLog, { members: arrayRemove(bob.ref) }),
  );
  await signInAs(alice);

  console.log("\nlog invite codes");
  await ownerWrite("log_invites/abcdefghij", { logId: settingLog.id });
  await denied("a member reading an invite code", () =>
    getDoc(doc(db, "log_invites", "abcdefghij")),
  );
  await denied("a client making an invite code", () =>
    setDoc(doc(db, "log_invites", "zzzzzzzzzz"), { logId: settingLog.id }),
  );

  console.log("\nfriend codes");
  await ownerWrite("friend_codes/K7QM3XPD", { userDocId: bob.ref.id });
  await denied("reading a friend code", () => getDoc(doc(db, "friend_codes", "K7QM3XPD")));
  await denied("a client making a friend code", () =>
    setDoc(doc(db, "friend_codes", "ZZZZ0000"), { userDocId: alice.ref.id }),
  );

  // The buddy's weather and holiday caches are server-only (functions/src/buddyLocal.ts).
  await denied("reading the weather cache", () => getDoc(doc(db, "weather_cache", "35.0_135.8")));
  await denied("writing the weather cache", () =>
    setDoc(doc(db, "weather_cache", "35.0_135.8"), { fetchedAt: 0, days: [] }),
  );
  await denied("reading the holiday cache", () => getDoc(doc(db, "holiday_cache", "JP_2026")));
  await denied("writing the holiday cache", () =>
    setDoc(doc(db, "holiday_cache", "JP_2026"), { fetchedAt: 0, holidays: [] }),
  );
  await denied("raising the weather budget", () =>
    setDoc(doc(db, "weather_budget", "2026-12-03"), { count: 0 }),
  );

  // Blocks and reports (functions/src/moderation.ts): blocks are owner-read, server-written;
  // reports and their per-day counters are server-only.
  console.log("\nblocks + reports");
  await ownerWrite(`users/${alice.id}/blocks/${mallory.id}`, { uid: mallory.uid });
  await signInAs(alice);
  await allowed("reading your own blocks", () =>
    getDocs(collection(db, "users", alice.id, "blocks")),
  );
  await denied("blocking someone yourself (only blockUser writes)", () =>
    setDoc(doc(db, "users", alice.id, "blocks", bob.id), { uid: bob.uid }),
  );
  await denied("unblocking yourself (only unblockUser deletes)", () =>
    deleteDoc(doc(db, "users", alice.id, "blocks", mallory.id)),
  );
  await denied("filing a report directly", () =>
    addDoc(collection(db, "reports"), { targetType: "post", reason: "spam" }),
  );
  await denied("reading reports", () => getDocs(collection(db, "reports")));
  await denied("resetting your report count", () =>
    setDoc(doc(db, "report_counts", alice.uid), { day: "2026-12-03", count: 0 }),
  );
  await signInAs(mallory);
  await denied("reading who someone else blocked", () =>
    getDoc(doc(db, "users", alice.id, "blocks", mallory.id)),
  );

  // Goals (functions/src/goalPlan.ts): the owner's own, on a log they're in; closesAt and
  // result are the server's.
  console.log("\ngoals");
  await signInAs(alice);
  const goalLog = doc(collection(db, "ledgers"));
  await setDoc(goalLog, {
    title: "goals",
    max_participants: 3,
    members: [alice.ref],
    memberUids: [alice.uid],
    categories: [{ id: "food", name: "Food", order: 0 }],
    defaultCurrency: "JPY",
    createdAt: serverTimestamp(),
    createdBy: alice.uid,
  });
  const goalData = (overrides: Record<string, unknown> = {}) => ({
    ledgerId: goalLog.id,
    scope: { kind: "categories", categoryIds: ["food"] },
    currency: "JPY",
    period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
    target: { kind: "amount", amount: 30000 },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  });
  const goals = collection(db, "users", alice.id, "goals");
  const goalRef = doc(goals);
  await allowed("setting a goal on your own log", () => setDoc(goalRef, goalData()));
  await allowed("a relative goal on everyday spending", () =>
    addDoc(
      goals,
      goalData({
        scope: { kind: "total", everydayOnly: true },
        target: { kind: "relative", percent: 80, baseline: "previous" },
      }),
    ),
  );
  await allowed("a keyword goal", () =>
    addDoc(goals, goalData({ scope: { kind: "keyword", query: "coffee OR cafe -beans" } })),
  );
  await denied("a keyword goal with nothing to look for", () =>
    addDoc(goals, goalData({ scope: { kind: "keyword", query: "" } })),
  );
  await allowed("reading your goals", () => getDocs(goals));
  await allowed("changing a goal's amount", () =>
    updateDoc(goalRef, { target: { kind: "amount", amount: 25000 }, updatedAt: serverTimestamp() }),
  );
  await denied("a goal on a log you're not in", () =>
    addDoc(goals, goalData({ ledgerId: "missing-log" })),
  );
  await denied("a relative goal on days of your own", () =>
    addDoc(
      goals,
      goalData({
        period: { kind: "custom", start: "2027-01-01", end: "2027-02-14" },
        target: { kind: "relative", percent: 80, baseline: "previous" },
      }),
    ),
  );
  await denied("a goal that ends before it starts", () =>
    addDoc(goals, goalData({ period: { kind: "custom", start: "2027-02-01", end: "2027-01-01" } })),
  );
  await denied("a goal with no categories", () =>
    addDoc(goals, goalData({ scope: { kind: "categories", categoryIds: [] } })),
  );
  await denied("a goal with its own result", () =>
    addDoc(goals, goalData({ result: { status: "met", spent: 0, limit: 1 } })),
  );
  await denied("moving a goal to another log", () =>
    updateDoc(goalRef, { ledgerId: "elsewhere", updatedAt: serverTimestamp() }),
  );
  await denied("pushing back when a goal closes", () =>
    updateDoc(goalRef, { closesAt: Timestamp.now(), updatedAt: serverTimestamp() }),
  );
  await denied("marking your own goal met", () =>
    updateDoc(goalRef, {
      result: { status: "met", spent: 0, limit: 1 },
      updatedAt: serverTimestamp(),
    }),
  );
  const closedRef = doc(goals);
  await ownerWrite(closedRef.path, {
    ledgerId: goalLog.id,
    scope: { kind: "total" },
    currency: "JPY",
    period: { kind: "month", start: "2026-11-01", end: "2026-11-30" },
    target: { kind: "amount", amount: 1 },
    createdAt: new Date(),
    updatedAt: new Date(),
    result: { status: "missed", spent: 2, limit: 1, closedAt: new Date() },
  });
  await denied("changing a goal once it's closed", () =>
    updateDoc(closedRef, { target: { kind: "amount", amount: 5 }, updatedAt: serverTimestamp() }),
  );
  await allowed("deleting a closed goal", () => deleteDoc(closedRef));
  await signInAs(mallory);
  await denied("reading someone else's goals", () => getDocs(goals));
  await denied("setting a goal for someone else", () =>
    addDoc(collection(db, "users", alice.id, "goals"), goalData()),
  );
  await signInAs(alice);
  await allowed("deleting a goal", () => deleteDoc(goalRef));

  // Goal circles (functions/src/circlePlan.ts): circles, members and invites are the
  // callables'; members write messages, react, and change their own label.
  console.log("\ncircles");
  const circlePath = `circles/rules-${run}`;
  await ownerWrite(circlePath, {
    title: "january, gently",
    period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
    rhythm: "weekly",
    weekday: 7,
    memberUids: [alice.uid, bob.uid],
    members: [alice.id, bob.id],
    createdBy: alice.id,
    createdAt: new Date(),
  });
  const circleGoalRef = doc(collection(db, "users", alice.id, "goals"));
  for (const [who, label, goalId] of [
    [alice, "less eating out", circleGoalRef.id],
    [bob, "no taxis", "bobs-goal"],
  ] as const) {
    await ownerWrite(`${circlePath}/members/${who.id}`, {
      userDocId: who.id,
      uid: who.uid,
      label,
      goalId,
      share: 29,
      joinedAt: new Date(),
    });
  }
  await ownerWrite(`${circlePath}/circleInvites/${carol.id}`, {
    userDocId: carol.id,
    uid: carol.uid,
    circleId: circlePath.split("/")[1],
    title: "january, gently",
    invitedBy: alice.id,
    invitedByName: "alice",
    createdAt: new Date(),
  });
  await ownerWrite(circleGoalRef.path, {
    ledgerId: goalLog.id,
    scope: { kind: "total" },
    currency: "JPY",
    period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
    target: { kind: "amount", amount: 30000 },
    circleIds: [circlePath.split("/")[1], "another-circle"],
    circleLedgerId: goalLog.id,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  // From before goals could be in several circles: one circleId.
  const legacyGoalRef = doc(collection(db, "users", alice.id, "goals"));
  await ownerWrite(legacyGoalRef.path, {
    ledgerId: goalLog.id,
    scope: { kind: "total" },
    currency: "JPY",
    period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
    target: { kind: "amount", amount: 30000 },
    circleId: circlePath.split("/")[1],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  // Out of every circle it was in.
  const unlinkedGoalRef = doc(collection(db, "users", alice.id, "goals"));
  await ownerWrite(unlinkedGoalRef.path, {
    ledgerId: goalLog.id,
    scope: { kind: "total" },
    currency: "JPY",
    period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
    target: { kind: "amount", amount: 30000 },
    circleIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const circleRef = doc(db, circlePath);
  const circleMembers = collection(db, circlePath, "members");
  const messages = collection(db, circlePath, "messages");
  const message = (author: User, fields: Record<string, unknown>) => ({
    authorUid: author.uid,
    authorDocId: author.id,
    reactions: {},
    createdAt: serverTimestamp(),
    ...fields,
  });

  await signInAs(alice);
  await allowed("a member reading their circle", () => getDoc(circleRef));
  await allowed("listing the circles you're in", () =>
    getDocs(query(collection(db, "circles"), where("memberUids", "array-contains", alice.uid))),
  );
  await allowed("reading the circle's members", () => getDocs(circleMembers));
  await allowed("changing your own label", () =>
    updateDoc(doc(circleMembers, alice.id), { label: "eating in" }),
  );
  await denied("an empty label", () => updateDoc(doc(circleMembers, alice.id), { label: "  " }));
  await denied("setting your own share", () =>
    updateDoc(doc(circleMembers, alice.id), { share: 5 }),
  );
  await allowed("muting a circle", () => updateDoc(doc(circleMembers, alice.id), { muted: true }));
  await denied("muting with something that isn't true or false", () =>
    updateDoc(doc(circleMembers, alice.id), { muted: "yes" }),
  );
  await denied("muting a circle for someone else", () =>
    updateDoc(doc(circleMembers, bob.id), { muted: true }),
  );
  await denied("writing your own lastCheckIn", () =>
    updateDoc(doc(circleMembers, alice.id), { lastCheckIn: { mood: "great", day: "2027-01-03" } }),
  );
  await denied("changing someone else's label", () =>
    updateDoc(doc(circleMembers, bob.id), { label: "lol" }),
  );
  await denied("renaming a circle yourself", () => updateDoc(circleRef, { title: "mine" }));
  await denied("adding someone to a circle yourself", () =>
    updateDoc(circleRef, { memberUids: arrayUnion(mallory.uid) }),
  );
  await denied("making a circle yourself", () =>
    setDoc(doc(collection(db, "circles")), {
      title: "x",
      memberUids: [alice.uid],
      members: [alice.id],
    }),
  );
  const said = doc(messages);
  await allowed("saying something", () =>
    setDoc(said, message(alice, { kind: "text", text: "hi!" })),
  );
  await allowed("how it's going, with a line", () =>
    addDoc(messages, message(alice, { kind: "checkIn", mood: "good", text: "cooked all week" })),
  );
  await allowed("how it's going, with no line", () =>
    addDoc(messages, message(alice, { kind: "checkIn", mood: "rough" })),
  );
  await allowed("cheering a member on", () =>
    addDoc(messages, message(alice, { kind: "cheer", cheer: "one_day", to: bob.id })),
  );
  await allowed("cheering everyone on", () =>
    addDoc(messages, message(alice, { kind: "cheer", cheer: "rooting", to: "all" })),
  );
  await denied("a mood that isn't one of the moods", () =>
    addDoc(messages, message(alice, { kind: "checkIn", mood: "meh" })),
  );
  await denied("a message over 280 characters", () =>
    addDoc(messages, message(alice, { kind: "text", text: "x".repeat(281) })),
  );
  await denied("an empty message", () =>
    addDoc(messages, message(alice, { kind: "text", text: "   " })),
  );
  const photo = (uid: string) => ({
    path: `circles/${circlePath.split("/")[1]}/${uid}/1767225600000.jpg`,
    width: 1200,
    height: 900,
  });
  await allowed("sending a photo", () =>
    addDoc(messages, message(alice, { kind: "text", image: photo(alice.uid) })),
  );
  await allowed("sending a photo with a caption", () =>
    addDoc(messages, message(alice, { kind: "text", text: "soup night", image: photo(alice.uid) })),
  );
  await denied("a photo from someone else's folder", () =>
    addDoc(messages, message(alice, { kind: "text", image: photo(bob.uid) })),
  );
  await denied("a photo from another circle", () =>
    addDoc(
      messages,
      message(alice, {
        kind: "text",
        image: { ...photo(alice.uid), path: `circles/elsewhere/${alice.uid}/1.jpg` },
      }),
    ),
  );
  await denied("a photo that isn't a JPEG in the folder", () =>
    addDoc(
      messages,
      message(alice, {
        kind: "text",
        image: { ...photo(alice.uid), path: `${photo(alice.uid).path.slice(0, -4)}.svg` },
      }),
    ),
  );
  await denied("a photo carrying a link of its own", () =>
    addDoc(
      messages,
      message(alice, {
        kind: "text",
        image: { ...photo(alice.uid), url: "https://example.com/x.jpg" },
      }),
    ),
  );
  await denied("a photo with no size", () =>
    addDoc(
      messages,
      message(alice, { kind: "text", image: { path: photo(alice.uid).path, width: 0, height: 9 } }),
    ),
  );
  await denied("a text message with neither words nor a photo", () =>
    addDoc(messages, message(alice, { kind: "text" })),
  );
  await denied("a photo on a check-in", () =>
    addDoc(messages, message(alice, { kind: "checkIn", mood: "good", image: photo(alice.uid) })),
  );
  await denied("a message with an amount tucked in", () =>
    addDoc(messages, message(alice, { kind: "text", text: "hi", spent: 8700 })),
  );
  await denied("saying something as someone else", () =>
    addDoc(messages, { ...message(alice, { kind: "text", text: "hi" }), authorDocId: bob.id }),
  );
  await denied("cheering yourself", () =>
    addDoc(messages, message(alice, { kind: "cheer", cheer: "proud", to: alice.id })),
  );
  await denied("cheering someone who isn't in it", () =>
    addDoc(messages, message(alice, { kind: "cheer", cheer: "proud", to: mallory.id })),
  );
  await denied("a cheer of your own words", () =>
    addDoc(messages, message(alice, { kind: "cheer", cheer: "you smell", to: bob.id })),
  );
  await denied("a message that comes with reactions", () =>
    addDoc(messages, message(alice, { kind: "text", text: "hi", reactions: { [bob.uid]: "♡" } })),
  );
  await denied("backdating a message", () =>
    addDoc(messages, message(alice, { kind: "text", text: "hi", createdAt: Timestamp.now() })),
  );
  await allowed("changing a circle goal's amount", () =>
    updateDoc(circleGoalRef, {
      target: { kind: "amount", amount: 28000 },
      updatedAt: serverTimestamp(),
    }),
  );
  await denied("changing a circle goal's days", () =>
    updateDoc(circleGoalRef, {
      period: { kind: "month", start: "2027-02-01", end: "2027-02-28" },
      updatedAt: serverTimestamp(),
    }),
  );
  await denied("taking a goal out of its circles yourself", () =>
    updateDoc(circleGoalRef, { circleIds: [], updatedAt: serverTimestamp() }),
  );
  await denied("adding a goal to another circle yourself", () =>
    updateDoc(circleGoalRef, {
      circleIds: arrayUnion("third-circle"),
      updatedAt: serverTimestamp(),
    }),
  );
  await denied("deleting a goal that's in circles", () => deleteDoc(circleGoalRef));
  await denied("changing an old one-circle goal's days", () =>
    updateDoc(legacyGoalRef, {
      period: { kind: "month", start: "2027-02-01", end: "2027-02-28" },
      updatedAt: serverTimestamp(),
    }),
  );
  await denied("taking an old one-circle goal out yourself", () =>
    updateDoc(legacyGoalRef, { circleId: deleteField(), updatedAt: serverTimestamp() }),
  );
  await denied("deleting an old one-circle goal", () => deleteDoc(legacyGoalRef));
  await allowed("changing the days of a goal that's left its circles", () =>
    updateDoc(unlinkedGoalRef, {
      period: { kind: "month", start: "2027-02-01", end: "2027-02-28" },
      updatedAt: serverTimestamp(),
    }),
  );
  await allowed("deleting a goal that's left its circles", () => deleteDoc(unlinkedGoalRef));
  await denied("putting a new goal into a circle yourself", () =>
    addDoc(collection(db, "users", alice.id, "goals"), goalData({ circleIds: [circleRef.id] })),
  );
  await denied("putting a new goal into a circle the old way", () =>
    addDoc(collection(db, "users", alice.id, "goals"), goalData({ circleId: circleRef.id })),
  );

  await signInAs(bob);
  await allowed("reacting to a message", () => updateDoc(said, { [`reactions.${bob.uid}`]: "♡" }));
  await allowed("taking your reaction back", () =>
    updateDoc(said, { [`reactions.${bob.uid}`]: deleteField() }),
  );
  await denied("reacting for someone else", () =>
    updateDoc(said, { [`reactions.${alice.uid}`]: "♡" }),
  );
  await denied("a reaction that's an essay", () =>
    updateDoc(said, { [`reactions.${bob.uid}`]: "x".repeat(17) }),
  );
  await denied("editing someone else's message", () => updateDoc(said, { text: "bye" }));
  await denied("deleting someone else's message", () => deleteDoc(said));
  await signInAs(alice);
  await allowed("deleting your own message", () => deleteDoc(said));

  await signInAs(carol);
  await allowed("an invitee listing their invites", () =>
    getDocs(query(collectionGroup(db, "circleInvites"), where("uid", "==", carol.uid))),
  );
  await denied("an invitee reading the circle before joining", () => getDoc(circleRef));
  await denied("an invitee reading members' shares", () => getDocs(circleMembers));
  await denied("accepting an invite yourself", () =>
    updateDoc(circleRef, { memberUids: arrayUnion(carol.uid), members: arrayUnion(carol.id) }),
  );
  await denied("writing your own invite", () =>
    setDoc(doc(db, circlePath, "circleInvites", carol.id), { uid: carol.uid }),
  );
  await signInAs(mallory);
  await denied("an outsider reading a circle", () => getDoc(circleRef));
  await denied("an outsider reading its talk", () => getDocs(messages));
  await denied("an outsider reading someone's invites", () =>
    getDocs(query(collectionGroup(db, "circleInvites"), where("uid", "==", carol.uid))),
  );
  await denied("an outsider posting as a member", () =>
    addDoc(messages, message(alice, { kind: "text", text: "hi" })),
  );
  await denied("an outsider posting as themselves", () =>
    addDoc(messages, message(mallory, { kind: "text", text: "hi" })),
  );

  // Talk photos in Storage (storage.rules): members only, each into their own folder.
  console.log("\ncircle photos (storage)");
  const storage = getStorage(getApp());
  connectStorageEmulator(storage, "localhost", 9199);
  const circleId = circlePath.split("/")[1];
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const asJpeg = { contentType: "image/jpeg" };
  const sent = storageRef(storage, `circles/${circleId}/${alice.uid}/${run}.jpg`);
  await signInAs(alice);
  await allowed("a member sending a JPEG into their folder", () => uploadBytes(sent, jpeg, asJpeg));
  await allowed("a member seeing it", () => getBytes(sent));
  await denied("a PNG", () =>
    uploadBytes(storageRef(storage, `circles/${circleId}/${alice.uid}/${run}.png`), jpeg, {
      contentType: "image/png",
    }),
  );
  await denied("a .jpg that isn't image/jpeg", () =>
    uploadBytes(storageRef(storage, `circles/${circleId}/${alice.uid}/${run}b.jpg`), jpeg, {
      contentType: "text/html",
    }),
  );
  await denied("a photo in someone else's folder", () =>
    uploadBytes(storageRef(storage, `circles/${circleId}/${bob.uid}/${run}.jpg`), jpeg, asJpeg),
  );
  await denied("a photo over 2 MB", () =>
    uploadBytes(
      storageRef(storage, `circles/${circleId}/${alice.uid}/${run}c.jpg`),
      new Uint8Array(2 * 1024 * 1024 + 1),
      asJpeg,
    ),
  );
  await denied("swapping a sent photo for another", () => uploadBytes(sent, jpeg, asJpeg));
  await signInAs(mallory);
  await denied("an outsider seeing a talk photo", () => getBytes(sent));
  await denied("an outsider sending one", () =>
    uploadBytes(storageRef(storage, `circles/${circleId}/${mallory.uid}/${run}.jpg`), jpeg, asJpeg),
  );
  await denied("someone else deleting it", () => deleteObject(sent));
  await signInAs(alice);
  await allowed("the sender deleting it", () => deleteObject(sent));

  console.log(failures ? `\n❌ ${failures} case(s) failed` : "\n🎉 every case passed");
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error("❌ check-rules stopped:", error);
  process.exit(1);
});
