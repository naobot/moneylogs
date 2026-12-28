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
   * The goal circle it was brought into (functions/src/circlePlan.ts), set by the server.
   * Its days are then the circle's, and it can't be deleted until it closes or its owner
   * leaves the circle.
   */
  circleId?: string;
  /** The goal's log, while it's in a circle: how the progress mirror finds it. Server-set. */
  circleLedgerId?: string;
  /** How it came out; set once, after which the goal can't change. */
  result?: GoalOutcome & { closedAt: Timestamp };
};
