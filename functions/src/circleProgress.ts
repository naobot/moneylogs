import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { DocumentReference, Firestore, getFirestore } from "firebase-admin/firestore";
import { GoalEntry, GoalInput, GoalMonth, goalMonths, goalProgress } from "./goalPlan";
import { circleShare, goalCircleIds, goalInputChanged, monthBearsOn } from "./circlePlan";
import { fixedCategoryIds } from "./ledgerBudget";
import { dayIn } from "./knickknacks";
import { reportError, withSentry } from "./sentry";

/**
 * Goal circles' progress mirror: each member doc's `share` (circlePlan.ts) follows its
 * goal. Worked out from the log's stored month summaries, as the goals page shows it
 * (closing a goal reads its entries instead, since a result is final); a keyword goal
 * reads its months' entries, as the page does.
 *
 * Two triggers keep it current: a month summary written (any path that changes what a
 * log spent rewrites its months, sublog roll-ups included), and a goal in a circle made
 * or changed. A goal in any circle carries `circleLedgerId` (its log's id, set and cleared
 * with `circleIds` by the circle callables) so a month write finds that log's circle
 * goals with one indexed query, usually empty. One goal may be in several circles: each
 * of their member docs gets the same share.
 *
 * A keyword goal's matches can also change with a note edit, which leaves the summaries
 * alone; its share then catches up at the next write that touches them.
 */

const goalInput = (data: FirebaseFirestore.DocumentData): GoalInput => ({
  ledgerId: data.ledgerId,
  scope: data.scope,
  currency: data.currency,
  period: data.period,
  target: data.target,
});

const storedSpending = async (db: Firestore, ledgerRef: DocumentReference, goal: GoalInput) => {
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
  months.forEach((m, i) => (byMonth[m] = snaps[i].exists ? (snaps[i].data() as GoalMonth) : null));
  return { byMonth, entries: [] as GoalEntry[] };
};

/**
 * Works out one circle goal's share and writes it to its member doc in each of its
 * circles, where it changed. Only while the goal is open, and on a log its owner is in:
 * a log they've left isn't theirs to measure (its goal ends void), so the share stops there.
 */
export const refreshCircleShare = async (db: Firestore, goalRef: DocumentReference) => {
  const userRef = goalRef.parent.parent;
  const goal = await goalRef.get();
  if (!userRef || !goal.exists || goal.get("result")) return;
  const circleIds = goalCircleIds(goal.data()!);
  if (!circleIds.length) return;
  const input = goalInput(goal.data()!);
  const [user, ledger] = await Promise.all([
    userRef.get(),
    db.collection("ledgers").doc(String(input.ledgerId)).get(),
  ]);
  const uid = user.get("userId");
  const members = ledger.get("memberUids");
  if (!ledger.exists || ledger.get("deleting") || !Array.isArray(members) || !members.includes(uid))
    return;

  const categories = (ledger.get("categories") ?? []) as { id: string; name?: unknown }[];
  const names = new Map(categories.map((c) => [c.id, typeof c.name === "string" ? c.name : c.id]));
  const spending = await storedSpending(db, ledger.ref, input);
  const progress = goalProgress({
    goal: input,
    byMonth: spending.byMonth,
    fixedIds: fixedCategoryIds(categories),
    keyword:
      input.scope.kind === "keyword"
        ? { entries: spending.entries, categoryName: (id) => names.get(id) ?? id }
        : undefined,
    today: dayIn(Date.now(), user.get("timezone")),
  });
  const share = circleShare(progress.spent, progress.limit);

  await db.runTransaction(async (tx) => {
    const memberRefs = circleIds.map((id) =>
      db.collection("circles").doc(id).collection("members").doc(userRef.id),
    );
    const members = await Promise.all(memberRefs.map((ref) => tx.get(ref)));
    for (const member of members) {
      // Gone (they left) or a later goal of theirs (left and joined again): not this one's.
      if (!member.exists || member.get("goalId") !== goalRef.id) continue;
      if (member.get("outcome") !== undefined || member.get("share") === share) continue;
      tx.update(member.ref, { share });
    }
  });
};

/** A month summary written: the circle goals on that log that count the month follow. */
export const circleSharesOnMonth = onDocumentWritten(
  "ledgers/{ledgerId}/months/{month}",
  withSentry("circleSharesOnMonth", async (event) => {
    const { ledgerId, month } = event.params;
    const db = getFirestore();
    let goals: FirebaseFirestore.QuerySnapshot;
    try {
      goals = await db.collectionGroup("goals").where("circleLedgerId", "==", ledgerId).get();
    } catch (err) {
      // FAILED_PRECONDITION: the circleLedgerId index isn't built yet (just deployed).
      // This runs on every month write in the app, so don't flood Sentry meanwhile;
      // shares catch up at the next write once the index is there.
      if ((err as { code?: unknown }).code === 9) {
        console.warn("circleSharesOnMonth: circleLedgerId index not ready");
        return;
      }
      throw err;
    }
    for (const goal of goals.docs) {
      if (goal.get("result") || !monthBearsOn(goalInput(goal.data()), month)) continue;
      try {
        await refreshCircleShare(db, goal.ref);
      } catch (err) {
        reportError(err, { action: "circle_share", extra: { path: goal.ref.path } });
      }
    }
  }),
);

/** A goal brought into a circle, or changed while in any: its share is worked out again. */
export const circleShareOnGoal = onDocumentWritten(
  "users/{userDocId}/goals/{goalId}",
  withSentry("circleShareOnGoal", async (event) => {
    const after = event.data?.after;
    if (!after?.exists || !goalCircleIds(after.data()!).length || after.get("result")) return;
    if (!goalInputChanged(event.data?.before?.data(), after.data()!)) return;
    await refreshCircleShare(getFirestore(), after.ref);
  }),
);
