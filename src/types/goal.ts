import { Timestamp } from "firebase/firestore";
import type { GoalInput, GoalOutcome } from "../../functions/src/goalPlan";

export type {
  GoalBaseline,
  GoalInput,
  GoalOutcome,
  GoalPeriod,
  GoalPeriodKind,
  GoalScope,
  GoalStatus,
  GoalTarget,
} from "../../functions/src/goalPlan";

/**
 * users/{userDocId}/goals/{goalId}: a one-time spending target on one log, private to its
 * owner (functions/src/goalPlan.ts has the rules it follows). The owner writes what's in
 * GoalInput; the server stamps `closesAt` and, once the period is over, `result`.
 */
export type Goal = GoalInput & {
  id: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** When the server closes it: the start of the day after `period.end`, in the owner's zone. */
  closesAt?: Timestamp;
  /**
   * The goal circles it's in (functions/src/circlePlan.ts), set by the server; read with
   * goalCircleIds. While it's in any, its days are theirs and it can't be deleted until it
   * closes or its owner leaves them. Kept after it closes, as history.
   */
  circleIds?: string[];
  /** Before goals could be in several circles: the one it was in, until the backfill. */
  circleId?: string;
  /** The goal's log, while it's in any circle: how the progress mirror finds it. Server-set. */
  circleLedgerId?: string;
  /** How it came out; set once, after which the goal can't change. */
  result?: GoalOutcome & { closedAt: Timestamp };
};
