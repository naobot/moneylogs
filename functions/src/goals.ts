import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import {
  DocumentReference,
  FieldValue,
  Firestore,
  getFirestore,
  Timestamp,
} from "firebase-admin/firestore";
import { goalClosesAt } from "./goalClosePlan";
import {
  GoalEntry,
  goalEndedId,
  GoalInput,
  GoalMonth,
  goalMonths,
  goalOutcome,
  goalWhat,
} from "./goalPlan";
import { fixedCategoryIds } from "./ledgerBudget";
import { reportError, withSentry } from "./sentry";

/** Goals closed per hourly run. Anything left over is still due next hour. */
const GOALS_PER_RUN = 200;

const toMillis = (value: unknown): number | undefined =>
  value instanceof Timestamp ? value.toMillis() : undefined;

/**
 * Books when a goal closes (`closesAt`, server-only): midnight after the grace day that
 * follows its last day (GOAL_GRACE_DAYS), in its owner's zone. Rebooked when its owner moves the end; never once it has a
 * result. Writing the same instant again is skipped, so its own write doesn't loop.
 */
export const stampGoalClose = onDocumentWritten(
  "users/{userDocId}/goals/{goalId}",
  withSentry("stampGoalClose", async (event) => {
    const after = event.data?.after;
    if (!after?.exists || after.get("result")) return;
    const end = after.get("period.end");
    if (typeof end !== "string") return;
    const user = await getFirestore().collection("users").doc(event.params.userDocId).get();
    const closesAt = goalClosesAt(end, user.get("timezone"));
    if (toMillis(after.get("closesAt")) === closesAt) return;
    await after.ref.update({ closesAt: Timestamp.fromMillis(closesAt) });
  }),
);

/** The goal as its owner wrote it (the rules checked its shape). */
const goalInput = (data: FirebaseFirestore.DocumentData): GoalInput => ({
  ledgerId: data.ledgerId,
  scope: data.scope,
  currency: data.currency,
  period: data.period,
  target: data.target,
});

/** What the goal's log says it came to: its months' summaries, or a keyword goal's entries. */
const readSpending = async (db: Firestore, ledgerRef: DocumentReference, goal: GoalInput) => {
  const months = goalMonths(goal);
  if (goal.scope.kind === "keyword") {
    const entries = await ledgerRef
      .collection("entries")
      .where("month", ">=", months[0])
      .where("month", "<=", months[months.length - 1])
      .get();
    return { byMonth: {}, entries: entries.docs.map((d) => d.data() as GoalEntry) };
  }
  const snaps = await db.getAll(...months.map((m) => ledgerRef.collection("months").doc(m)));
  const byMonth: Record<string, GoalMonth | null> = {};
  for (const snap of snaps) byMonth[snap.id] = snap.exists ? (snap.data() as GoalMonth) : null;
  return { byMonth, entries: [] as GoalEntry[] };
};

/**
 * Closes one goal that's due: works out how it went from its log, then in one
 * transaction writes `result` (after which it can't change), lets go of `closesAt` and
 * puts goal_ended in its owner's inbox. A goal whose log is gone, or that its owner
 * left, ends "void". Re-checked inside the transaction, so overlapping runs close it once.
 */
export const closeDueGoal = async (db: Firestore, ref: DocumentReference, now: number) => {
  const userRef = ref.parent.parent;
  const snap = await ref.get();
  if (!userRef || !snap.exists) return false;
  if (snap.get("result")) {
    await ref.update({ closesAt: FieldValue.delete() });
    return false;
  }
  const dueAt = toMillis(snap.get("closesAt"));
  if (dueAt === undefined || dueAt > now) return false;

  const goal = goalInput(snap.data()!);
  const [user, ledger] = await Promise.all([
    userRef.get(),
    db.collection("ledgers").doc(String(goal.ledgerId)).get(),
  ]);
  const uid = user.get("userId");
  // Without its owner we can't tell whether they still belong to the log, and a void
  // result would stick: leave it for a later run (a missing user doc heals itself, and
  // deleting an account deletes its goals).
  if (!user.exists || typeof uid !== "string" || !uid) return false;
  const members = ledger.get("memberUids");
  const logAvailable =
    ledger.exists && !ledger.get("deleting") && Array.isArray(members) && members.includes(uid);
  const categories = logAvailable ? (ledger.get("categories") ?? []) : [];
  const spending = logAvailable
    ? await readSpending(db, ledger.ref, goal)
    : { byMonth: {}, entries: [] as GoalEntry[] };
  const names = new Map<string, string>(
    (categories as { id: string; name?: unknown }[]).map((c) => [
      c.id,
      typeof c.name === "string" ? c.name : c.id,
    ]),
  );
  const outcome = goalOutcome({
    goal,
    byMonth: spending.byMonth,
    fixedIds: fixedCategoryIds(categories),
    keyword:
      goal.scope.kind === "keyword"
        ? { entries: spending.entries, categoryName: (id) => names.get(id) ?? id }
        : undefined,
    logAvailable,
  });

  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (!fresh.exists || fresh.get("result")) return false;
    tx.update(ref, {
      result: { ...outcome, closedAt: FieldValue.serverTimestamp() },
      closesAt: FieldValue.delete(),
    });
    tx.set(userRef.collection("notifications").doc(goalEndedId(ref.id)), {
      type: "goal_ended",
      logKind: "ledger",
      groupId: goal.ledgerId,
      groupName: ledger.exists ? (ledger.get("title") ?? "") : "",
      goalId: ref.id,
      status: outcome.status,
      what: goalWhat(goal.scope, categories),
      spent: outcome.spent,
      limit: outcome.limit,
      currency: goal.currency,
      periodEnd: goal.period.end,
      createdAt: FieldValue.serverTimestamp(),
      readAt: null,
    });
    return true;
  });
};

/**
 * Hourly: closes the goals whose last day, and the grace day after it, are over in their
 * owner's zone. Due goals come
 * from one collection-group range on `closesAt` (fieldOverride in firestore.indexes.json),
 * which only open goals carry, capped per run with the rest picked up next hour.
 */
export const closeGoals = onSchedule(
  { schedule: "every 60 minutes", timeoutSeconds: 540 },
  withSentry("closeGoals", async () => {
    const db = getFirestore();
    const now = Date.now();
    const due = await db
      .collectionGroup("goals")
      .where("closesAt", "<=", Timestamp.fromMillis(now))
      .limit(GOALS_PER_RUN)
      .get();
    let closed = 0;
    for (const snap of due.docs) {
      try {
        if (await closeDueGoal(db, snap.ref, now)) closed += 1;
      } catch (err) {
        reportError(err, { action: "close_goal", extra: { path: snap.ref.path } });
      }
    }
    console.log(`closeGoals: ${due.size} due, ${closed} closed`);
  }),
);
