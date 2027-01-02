import { Timestamp } from "firebase/firestore";
import type {
  CircleDoc,
  CircleMemberDoc,
  CircleMessageKind,
  CircleMood,
  CirclePhoto,
} from "../../functions/src/circlePlan";

export type {
  CircleGoalChoice,
  CircleGoalInput,
  CircleInput,
  CircleMood,
  CirclePhoto,
  CircleRhythm,
} from "../../functions/src/circlePlan";

/** circles/{circleId}: a goal circle (functions/src/circlePlan.ts). Server-written. */
export type Circle = CircleDoc & {
  id: string;
  createdAt: Timestamp;
  /** Set once the talk was cleared, CIRCLE_TALK_KEEP_DAYS after the end (circleNotify.ts). */
  talkClearedAt?: Timestamp;
};

/** circles/{id}/members/{userDocId}: what members see of each other. */
export type CircleMember = CircleMemberDoc & { id: string; joinedAt: Timestamp };

/** circles/{id}/messages/{messageId}: talk, check-ins and cheers, written by members. */
export type CircleMessage = {
  id: string;
  kind: CircleMessageKind;
  authorUid: string;
  authorDocId: string;
  /** A text message (or a photo's caption), or a check-in's optional line. */
  text?: string;
  /** Text messages only: a photo, with or without words. */
  image?: CirclePhoto;
  /** Check-ins only. */
  mood?: CircleMood;
  /** Cheers only: a key from src/features/nudges/cheers.ts, to a member doc id or "all". */
  cheer?: string;
  to?: string;
  /** uid → reaction. */
  reactions: Record<string, string>;
  createdAt: Timestamp;
};

/** circles/{id}/circleInvites/{userDocId}: an invite, readable by its invitee. */
export type CircleInvite = {
  userDocId: string;
  uid: string;
  circleId: string;
  title: string;
  invitedBy: string;
  invitedByName: string;
  createdAt: Timestamp;
};
