import { MAX_OPEN_GOALS } from "../../../functions/src/goalPlan";
import { MAX_CIRCLE_MEMBERS, MAX_OPEN_CIRCLES } from "../../../functions/src/circlePlan";

const TEXT: Record<string, string> = {
  ended: "This circle can't be joined any more: it's over, or began before this month.",
  full: `This circle is full: ${MAX_CIRCLE_MEMBERS} people at most.`,
  tooMany: `You're in ${MAX_OPEN_CIRCLES} circles already, the most at once.`,
  goals: `You have ${MAX_OPEN_GOALS} open goals, the most at once. One can go when another ends.`,
  ledger: "That log isn't one you can set a goal on any more. Pick another.",
  period: "Those dates don't work for a circle.",
  start: "A circle starts this month or later.",
  length: "A circle runs for a year at most, ending within two years.",
  title: "Give the circle a name, up to 40 characters.",
  gone: "This invite has gone: the circle may have closed, or it was withdrawn.",
};

/** Why a circle callable refused (its `details.reason`), in words. */
export const circleErrorText = (reason: string | null | undefined): string =>
  (reason && TEXT[reason]) || "Couldn't save it. Try again in a moment.";

/** The refusal reason a circle callable sent back, "gone" for a vanished invite. */
export const circleErrorReason = (err: unknown): string | undefined => {
  const e = err as { code?: string; details?: { reason?: string } } | undefined;
  if (e?.details?.reason) return e.details.reason;
  if (e?.code === "functions/not-found") return "gone";
  return undefined;
};
