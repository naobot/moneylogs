import { useEffect, useMemo } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/config/firebase-config";
import type { Goal, GoalInput } from "@/types/goal";
import type { Ledger, LedgerEntry } from "@/types/ledger";
import { arrangeGoals } from "@/utils/goals";
import { fixedIdsOf } from "@/utils/fixedCosts";
import { resolveCategory } from "@/utils/ledger";
import { reportError } from "@/utils/reportError";
import { track } from "@/utils/analytics";
import { useFirebaseCollection, useMutation } from "./useFirebase";
import { useLedgerMonths } from "./useLedgerMonths";
import { goalMonths, goalProgress, GoalProgress, GoalScope } from "../../functions/src/goalPlan";

/** The signed-in person's goals (users/{userDocId}/goals), open and past. */
export const useGoals = (userDocId: string | undefined) => {
  const result = useFirebaseCollection<Goal>({
    queryBuilder: () => (userDocId ? collection(db, "users", userDocId, "goals") : null),
    dataTransformer: (docs) => docs.map((d) => ({ id: d.id, ...d.data() }) as Goal),
    dependencies: [userDocId],
    enabled: !!userDocId,
  });

  useEffect(() => {
    if (result.isError) reportError(result.error, { feature: "goals", action: "load_goals" });
  }, [result.isError, result.error]);

  const arranged = useMemo(() => arrangeGoals(result.data), [result.data]);
  const isLoading = result.isLoading || (!!userDocId && !result.isSuccess && !result.isError);
  return { ...arranged, goals: result.data, isLoading, isError: result.isError };
};

/** Only the fields the person sets: the server keeps closesAt and result. */
const goalFields = (input: GoalInput) => ({
  scope: cleanScope(input.scope),
  currency: input.currency,
  period: { kind: input.period.kind, start: input.period.start, end: input.period.end },
  target:
    input.target.kind === "amount"
      ? { kind: "amount", amount: input.target.amount }
      : { kind: "relative", percent: input.target.percent, baseline: input.target.baseline },
});

const cleanScope = (scope: GoalScope): GoalScope =>
  scope.kind === "total"
    ? scope.everydayOnly
      ? { kind: "total", everydayOnly: true }
      : { kind: "total" }
    : scope.kind === "categories"
      ? { kind: "categories", categoryIds: [...scope.categoryIds] }
      : { kind: "keyword", query: scope.query.trim() };

const params = (input: GoalInput) => ({
  scope: input.scope.kind,
  period: input.period.kind,
  target: input.target.kind,
});

export const useGoalMutations = (userDocId: string | undefined) => {
  const goals = () => {
    if (!userDocId) throw new Error("Not signed in");
    return collection(db, "users", userDocId, "goals");
  };
  const create = async (input: GoalInput) => {
    const ref = await addDoc(goals(), {
      ledgerId: input.ledgerId,
      ...goalFields(input),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    track("goal_created", params(input));
    return ref.id;
  };
  const update = async ({ id, input }: { id: string; input: GoalInput }) => {
    await updateDoc(doc(goals(), id), { ...goalFields(input), updatedAt: serverTimestamp() });
    track("goal_edited", params(input));
  };
  const remove = async ({ id, open }: { id: string; open: boolean }) => {
    await deleteDoc(doc(goals(), id));
    track("goal_deleted", { open });
  };
  return {
    createGoal: useMutation(create),
    updateGoal: useMutation(update),
    deleteGoal: useMutation(remove),
  };
};

/**
 * Entries of a log in a range of months ("YYYY-MM", inclusive), for keyword goals: they
 * count what a search finds, which the month summaries can't say. One read per entry.
 */
export const useLedgerEntriesBetween = ({
  ledgerId,
  from,
  to,
  enabled = true,
}: {
  ledgerId?: string;
  from: string;
  to: string;
  enabled?: boolean;
}) => {
  const result = useFirebaseCollection<LedgerEntry>({
    queryBuilder: () =>
      ledgerId
        ? query(
            collection(db, "ledgers", ledgerId, "entries"),
            where("month", ">=", from),
            where("month", "<=", to),
          )
        : null,
    dataTransformer: (docs) => docs.map((d) => ({ id: d.id, ...d.data() }) as LedgerEntry),
    dependencies: [ledgerId, from, to],
    enabled: enabled && !!ledgerId,
  });
  useEffect(() => {
    if (result.isError)
      reportError(result.error, { feature: "goals", action: "load_keyword_entries" });
  }, [result.isError, result.error]);
  return result;
};

/**
 * How a goal is going, live: its months' summaries (and its baseline's), or for a keyword
 * goal those months' entries. Undefined while they load; null when the log can't be read.
 */
export const useGoalProgress = (
  goal: GoalInput,
  ledger: Ledger | undefined,
  today: string,
): GoalProgress | null | undefined => {
  const months = goalMonths(goal);
  const from = months[0];
  const to = months[months.length - 1];
  const keyword = goal.scope.kind === "keyword";
  const summaries = useLedgerMonths({ ledgerId: keyword ? undefined : ledger?.id, from, to });
  const entries = useLedgerEntriesBetween({ ledgerId: ledger?.id, from, to, enabled: keyword });
  const categories = ledger?.categories;

  if (!ledger) return null;
  const source = keyword ? entries : summaries;
  if (source.isError) return null;
  if (!source.isSuccess) return undefined;
  return goalProgress({
    goal,
    byMonth: keyword ? {} : summaries.byMonth,
    fixedIds: fixedIdsOf(categories ?? []),
    keyword: keyword
      ? {
          entries: entries.data,
          categoryName: (id) => resolveCategory(id, categories ?? []).name,
        }
      : undefined,
    today,
  });
};
