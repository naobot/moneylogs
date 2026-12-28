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
import { recomputeMonth } from "./ledgerMonths";
import { handoverPending, syncLiveRollups } from "./sublogs";
import { reportError, withSentry } from "./sentry";

/** Goals closed per hourly run. Anything left over is still due next hour. */
const GOALS_PER_RUN = 200;

const toMillis = (value: unknown): number | undefined =>
  value instanceof Timestamp ? value.toMillis() : undefined;

/**
 * Books when a goal closes (`closesAt`, server-only): midnight after the grace day that
 * follows its last day (GOAL_GRACE_DAYS), in its owner's zone. Rebooked when its owner
 * moves the end; never once it has a result. It books from the goal and user as they are
 * now (in a transaction), not from the event, so an event delivered late can't put back
 * an older booking; writing the same instant again is skipped, so its own write doesn't
 * loop. closeDueGoal checks the deadline again before closing (a timezone change doesn't
 * fire this).
 */
export const stampGoalClose = onDocumentWritten(
  "users/{userDocId}/goals/{goalId}",
  withSentry("stampGoalClose", async (event) => {
    if (!event.data?.after?.exists) return;
    const db = getFirestore();
    const ref = event.data.after.ref;
    const userRef = db.collection("users").doc(event.params.userDocId);
    await db.runTransaction(async (tx) => {
      const [goal, user] = await Promise.all([tx.get(ref), tx.get(userRef)]);
      if (!goal.exists || goal.get("result")) return;
      const end = goal.get("period.end");
      if (typeof end !== "string") return;
      const closesAt = goalClosesAt(end, user.get("timezone"));
      if (toMillis(goal.get("closesAt")) === closesAt) return;
      tx.update(ref, { closesAt: Timestamp.fromMillis(closesAt) });
    });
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

/**
 * What the goal's log came to, read from its entries rather than the stored summaries: a
 * result is final, and a summary can lag an entry written moments before (the month
 * triggers run after the write), or still count one just deleted. Each month is rebuilt
 * the way recomputeLedgerMonth does (one-offs, refunds, fixed costs and payments kept
 * apart), after first rebuilding its sublogs' roll-ups from their own entries. A keyword
 * goal reads its months' entries.
 */
const readSpending = async (db: Firestore, ledgerRef: DocumentReference, goal: GoalInput) => {
  const months = goalMonths(goal);
  if (goal.scope.kind === "keyword") {
    const entries = await ledgerRef
      .collection("entries")
      .where("month", ">=", months[0])
      .where("month", "<=", months[months.length - 1])
      .get();
    return {
      byMonth: {},
      entries: entries.docs.map((d) => d.data() as GoalEntry),
      settled: true,
    };
  }
  const byMonth: Record<string, GoalMonth | null> = {};
  for (const month of months) {
    await syncLiveRollups(db, ledgerRef.id, month);
    const aggregate = await recomputeMonth(db, ledgerRef, month);
    // A relink part-way through its handover counts the sublog twice: wait for it.
    if (await handoverPending(db, ledgerRef.id, month)) {
      return { byMonth, entries: [] as GoalEntry[], settled: false };
    }
    byMonth[month] = aggregate as GoalMonth;
  }
  return { byMonth, entries: [] as GoalEntry[], settled: true };
};

/**
 * Closes one goal that's due: works out how it went from its log, then in one
 * transaction writes `result` (after which it can't change), lets go of `closesAt` and
 * puts goal_ended in its owner's inbox. A goal whose log is gone, or that its owner
 * left, ends "void".
 *
 * A result is final, so it waits (returning false, for a later run) unless:
 * - its deadline, worked out again from its period and its owner's zone now, has passed
 *   (a moved end or a new zone the booking hasn't caught up with is rebooked instead);
 * - the goal hasn't changed since it was scored (checked in the transaction, which also
 *   makes overlapping runs close it once).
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
  const deadline = goalClosesAt(goal.period.end, user.get("timezone"));
  if (deadline > now) {
    if (deadline !== dueAt) await ref.update({ closesAt: Timestamp.fromMillis(deadline) });
    return false;
  }
  const members = ledger.get("memberUids");
  const logAvailable =
    ledger.exists && !ledger.get("deleting") && Array.isArray(members) && members.includes(uid);
  const categories = logAvailable ? (ledger.get("categories") ?? []) : [];
  const spending = logAvailable
    ? await readSpending(db, ledger.ref, goal)
    : { byMonth: {}, entries: [] as GoalEntry[], settled: true };
  if (!spending.settled) return false;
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
    const [fresh, owner, log] = await Promise.all([
      tx.get(ref),
      tx.get(userRef),
      tx.get(ledger.ref),
    ]);
    if (!fresh.exists || fresh.get("result")) return false;
    // Scored as theirs but no longer is (they left, or it's being deleted): what was read
    // isn't theirs to keep. A later run scores it again, as void.
    const stillMember =
      log.exists && !log.get("deleting") && (log.get("memberUids") ?? []).includes(uid);
    if (logAvailable && !stillMember) return false;
    // Edited (or rebooked) since it was scored: score it again on a later run.
    if (!fresh.updateTime || !snap.updateTime || !fresh.updateTime.isEqual(snap.updateTime)) {
      return false;
    }
    if (goalClosesAt(goal.period.end, owner.get("timezone")) > now) return false;
    tx.update(ref, {
      result: { ...outcome, closedAt: FieldValue.serverTimestamp() },
      closesAt: FieldValue.delete(),
    });
    tx.set(userRef.collection("notifications").doc(goalEndedId(ref.id)), {
      type: "goal_ended",
      logKind: "ledger",
      groupId: goal.ledgerId,
      // Only from a log they still belong to: one they left may have been renamed since.
      groupName: logAvailable ? (ledger.get("title") ?? "") : "",
      goalId: ref.id,
      status: outcome.status,
      ...(outcome.voidReason ? { voidReason: outcome.voidReason } : {}),
      what: logAvailable ? goalWhat(goal.scope, categories) : "",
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
