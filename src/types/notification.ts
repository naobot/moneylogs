import { Timestamp } from "firebase/firestore";

/**
 * A notification lives at `users/{userDocId}/notifications/{id}`. Ids are deterministic,
 * so a writer that runs twice can't produce duplicates. Cloud Functions write the
 * social-activity, timeline and budget ones (functions/src/notifications.ts and
 * friends, log invites). The client writes only the ones whose recipient is the actor (starting or
 * joining a log).
 *
 * Copy, links and default on/off for every type live in src/utils/notificationTypes.ts.
 */
export type NotificationType =
  | "comment"
  | "reaction"
  | "log_created"
  | "log_joined"
  | "log_invite"
  | "log_ending"
  | "log_ended"
  | "log_summary_ready"
  | "sublog_counted"
  | "split_changed"
  | "payment_recorded"
  | "budget_approaching"
  | "budget_exceeded"
  | "budget_projected"
  | "friend_request"
  | "friend_accepted"
  | "gift_received"
  | "milestone_earned"
  | "achievement_earned"
  | "scheduled_logged"
  | "year_review_ready"
  | "goal_ended"
  | "circle_invite"
  | "circle_message"
  | "circle_checkin_due"
  | "circle_ended";

/** Which collection `groupId` points into. Missing on older docs, which are all social. */
export type LogKind = "social" | "ledger";

type Base = {
  id: string;
  /** Log or ledger id. deleteLog cleans up notifications by this field. */
  groupId: string;
  groupName: string;
  logKind?: LogKind;
  /** The estimate is used while a client write is pending, so this is always set when read. */
  createdAt: Timestamp;
  /** null until the recipient has seen it */
  readAt: Timestamp | null;
};

/** Why a post notification reached you. Older docs predate this and leave it out. */
export type PostReason = "author" | "subscriber";

export type CommentNotification = Base & {
  type: "comment";
  postId: string;
  commentId: string;
  actorId: string;
  actorName: string;
  /** plain-text start of the comment */
  excerpt?: string;
  reason?: PostReason;
};

export type ReactionNotification = Base & {
  type: "reaction";
  postId: string;
  actorId: string;
  actorName: string;
  emoji: string;
  reason?: PostReason;
};

export type LogMembershipNotification = Base & {
  type: "log_created" | "log_joined";
};

/** A friend invited you into a log they're in. Links to the log's join page. */
export type LogInviteNotification = Base & {
  type: "log_invite";
  /** The inviter's user doc id. */
  actorId: string;
  actorName: string;
};

/**
 * Your spending in a sublog (groupId) now also counts in another log (parentTitle), whose
 * members may not be in the sublog: on a link, or when you joined either log.
 */
export type SublogCountedNotification = Base & {
  type: "sublog_counted";
  parentId: string;
  parentTitle: string;
  /** The sublog's line in the parent. */
  lineName: string;
  /** "linked": someone made the link (actorName); "joined": a join made you count. */
  reason: "linked" | "joined";
  actorName?: string;
};

/** Another member changed how a log splits costs (functions/src/split.ts). */
export type SplitChangedNotification = Base & {
  type: "split_changed";
  actorName: string;
  change: "on" | "off" | "since" | "proportions";
};

/** Another member recorded a payment with you (split costs; functions/src/split.ts). */
export type PaymentRecordedNotification = Base & {
  type: "payment_recorded";
  actorName: string;
  /** "paid_you": they paid you; "you_paid": they say you paid them. */
  direction: "paid_you" | "you_paid";
  amount: number;
  currency: string;
  entryId: string;
};

export type LogTimelineNotification = Base & {
  /**
   * log_summary_ready goes out when the summary unlocks, only to members whose own end
   * came an hour or more before it; for the rest, log_ended says the summary is ready.
   */
  type: "log_ending" | "log_ended" | "log_summary_ready";
  /** The recipient's own end time (personalEnd). */
  endsAt: Timestamp;
  /** log_ended and log_summary_ready: when the summary unlocks for everyone (absoluteEnd). */
  summaryAt?: Timestamp;
};

export type BudgetNotification = Base & {
  type: "budget_approaching" | "budget_exceeded" | "budget_projected";
  /** "YYYY-MM" */
  month: string;
  currency: string;
  spent: number;
  budget: number;
  /** budget_projected: the month-end total at the current pace */
  projected?: number;
  /** Set when the alert is about one category's budget, not the month's total. */
  categoryId?: string;
  categoryName?: string;
};

/**
 * A scheduled payment on a fixed category was logged for the recipient, who set it up
 * (functions/src/scheduledEntries.ts). They can open the ledger to fix the amount.
 */
export type ScheduledLoggedNotification = Base & {
  type: "scheduled_logged";
  logKind: "ledger";
  entryId: string;
  label: string;
  amount: number;
  currency: string;
  /** "YYYY-MM-DD", the day it was logged on. */
  date: string;
  /** "YYYY-MM" */
  month: string;
  categoryName?: string;
};

/**
 * About a person rather than a log, so no group fields. `actorId` is their user doc id
 * (links to their profile).
 */
export type FriendNotification = Omit<Base, "groupId" | "groupName" | "logKind"> & {
  type: "friend_request" | "friend_accepted";
  actorId: string;
  actorName: string;
  groupId?: undefined;
  groupName?: undefined;
  logKind?: undefined;
};

/** A friend gave you a knick-knack. What it is stays a surprise until you unwrap it. */
export type GiftNotification = Omit<FriendNotification, "type"> & {
  type: "gift_received";
  /** The wrapped find in your drawer. */
  findId: string;
};

/**
 * An achievement that came with a milestone knick-knack. Names the achievement only:
 * the knick-knack stays a surprise for the budget buddy to reveal.
 */
export type MilestoneNotification = Omit<Base, "groupId" | "groupName" | "logKind"> & {
  type: "milestone_earned";
  /** The knick-knack id, which is also the achievement's type. */
  item: string;
  /** The find in your drawer. */
  findId: string;
  groupId?: undefined;
  groupName?: undefined;
  logKind?: undefined;
};

/** A plain achievement (no knick-knack) for a first go at something. */
export type AchievementNotification = Omit<Base, "groupId" | "groupName" | "logKind"> & {
  type: "achievement_earned";
  /** The achievement's type (src/utils/engagementAchievements.ts). */
  achievement: string;
  groupId?: undefined;
  groupName?: undefined;
  logKind?: undefined;
};

/** A year's review is open (functions/src/yearReviewNotice.ts), once per person and year. */
export type YearReviewNotification = Omit<Base, "groupId" | "groupName" | "logKind"> & {
  type: "year_review_ready";
  year: number;
  groupId?: undefined;
  groupName?: undefined;
  logKind?: undefined;
};

/** A goal of yours is over, and how it went (functions/src/goals.ts closeGoals). */
export type GoalEndedNotification = Base & {
  type: "goal_ended";
  logKind: "ledger";
  goalId: string;
  status: "met" | "missed" | "void";
  /**
   * Why a void goal ended so: "log" (its log isn't theirs any more) or "baseline" (its
   * comparison period spent nothing). Absent before it existed: read as "log".
   */
  voidReason?: "log" | "baseline";
  /** What it counted, in words: "Eating out + Coffee", "everyday spending", "“coffee”". */
  what: string;
  spent: number;
  limit: number;
  currency: string;
  /** Its last day, "YYYY-MM-DD". */
  periodEnd: string;
};

/**
 * Goal circles (functions/src/circleNotify.ts, circles.ts). `groupId` is the circle's id
 * and `groupName` its name; there's no logKind: they open /c/:id.
 */
type CircleBase = Omit<Base, "logKind"> & { logKind?: undefined };

/** A friend asked you into a circle: one per circle, gone once you've answered. */
export type CircleInviteNotification = CircleBase & {
  type: "circle_invite";
  actorId: string;
  actorName: string;
};

/**
 * What's been said since you last read the circle's note: one unread note per circle,
 * brought up to date as more is said (only the first is pushed).
 */
export type CircleMessageNotification = CircleBase & {
  type: "circle_message";
  /** Who said the latest. */
  actorId: string;
  actorName: string;
  /** Everyone it covers, latest first. */
  actorIds?: string[];
  count: number;
  /**
   * The latest message's start, or a check-in's "feeling good: …"; empty once that
   * message was deleted.
   */
  excerpt: string;
};

/** Your check-in day, in your evening, and you haven't said how it's going yet. */
export type CircleCheckInDueNotification = CircleBase & {
  type: "circle_checkin_due";
  rhythm: "daily" | "weekly";
  day: string;
};

/** Every member's goal has closed: how the circle came out. */
export type CircleEndedNotification = CircleBase & {
  type: "circle_ended";
  met: number;
  /** Goals that could be counted (ones that ended with their log aren't). */
  counted: number;
  total: number;
  periodEnd: string;
};

export type AppNotification =
  | FriendNotification
  | MilestoneNotification
  | AchievementNotification
  | GiftNotification
  | CommentNotification
  | ReactionNotification
  | LogMembershipNotification
  | LogInviteNotification
  | LogTimelineNotification
  | SublogCountedNotification
  | SplitChangedNotification
  | PaymentRecordedNotification
  | BudgetNotification
  | ScheduledLoggedNotification
  | YearReviewNotification
  | GoalEndedNotification
  | CircleInviteNotification
  | CircleMessageNotification
  | CircleCheckInDueNotification
  | CircleEndedNotification;

/** The notification shape for one type, even where a variant covers several types. */
export type NotificationOf<T extends NotificationType> = AppNotification extends infer N
  ? N extends { type: infer U }
    ? T extends U
      ? N & { type: T }
      : never
    : never
  : never;

/**
 * Keys in `users.notificationPrefs`: each type, plus budget_category, which governs the
 * per-category variants of the budget alerts. They choose what's pushed to the person's
 * phones (and, with emailPrefs, emailed); the in-app inbox always gets everything.
 */
export type NotificationPrefKey = NotificationType | "budget_category";

export type NotificationPrefs = Partial<Record<NotificationPrefKey, boolean>>;

/**
 * `users.emailPrefs`: which types go into the daily email digest. Unset keys use the
 * `email` default in utils/notificationTypes. `users.emailPaused` switches all email off.
 */
export type EmailPrefs = Partial<Record<NotificationType, boolean>>;
