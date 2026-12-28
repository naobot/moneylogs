import type { UserFieldsPatch } from "@/hooks/useUserQuery";
import type { NotificationPrefKey, NotificationType } from "@/types/notification";
import {
  EMAIL_PREF_DEFAULTS,
  EmailPrefsSource,
  isEmailable,
  isNotificationEnabled,
  NOTIFICATION_TYPES,
} from "@/utils/notificationTypes";

/**
 * Where one kind of notification goes besides the in-app inbox, which always gets it:
 * push and the daily email, push only, or neither.
 */
export type Channel = "email" | "push" | "off";

export const CHANNEL_LABELS: Record<Channel, string> = {
  email: "push + email",
  push: "push only",
  off: "off",
};

/** budget_category isn't a type of its own: it lets per-category budget alerts through. */
export const BUDGET_CATEGORY_LABEL = "Per-category budget alerts";

/**
 * The drawer's sections, in reading order. Every pref key appears exactly once, except
 * log_created and log_joined: the person caused those themselves, so they're never
 * pushed or emailed and there's nothing to choose.
 */
export const NOTIFICATION_SETTING_GROUPS: ReadonlyArray<{
  title: string;
  keys: ReadonlyArray<NotificationPrefKey>;
}> = [
  { title: "posts", keys: ["comment", "reaction"] },
  {
    title: "logs",
    keys: [
      "log_invite",
      "log_ending",
      "log_ended",
      "log_summary_ready",
      "sublog_counted",
      "split_changed",
      "payment_recorded",
    ],
  },
  {
    title: "budgets",
    keys: [
      "budget_approaching",
      "budget_exceeded",
      "budget_projected",
      "budget_category",
      "scheduled_logged",
      "goal_ended",
    ],
  },
  {
    title: "circles",
    keys: ["circle_invite", "circle_message", "circle_checkin_due", "circle_ended"],
  },
  {
    title: "friends & finds",
    keys: [
      "friend_request",
      "friend_accepted",
      "gift_received",
      "milestone_earned",
      "achievement_earned",
      "year_review_ready",
    ],
  },
];

const isType = (key: NotificationPrefKey): key is NotificationType => key !== "budget_category";

/** The choices a row offers: email only for types that can be emailed. */
export const channelsFor = (key: NotificationPrefKey): Channel[] =>
  isType(key) && isEmailable(key) ? ["email", "push", "off"] : ["push", "off"];

export const settingLabel = (key: NotificationPrefKey): string =>
  isType(key) ? NOTIFICATION_TYPES[key].label : BUDGET_CATEGORY_LABEL;

/** The row's current choice. Ignores emailPaused, which has its own switch. */
export const channelOf = (
  user: EmailPrefsSource | undefined,
  key: NotificationPrefKey,
): Channel => {
  if (!isNotificationEnabled(user?.notificationPrefs, key)) return "off";
  if (!isType(key) || !isEmailable(key)) return "push";
  return (user?.emailPrefs?.[key] ?? EMAIL_PREF_DEFAULTS[key]) ? "email" : "push";
};

/**
 * The dotted user-doc update for a choice. Turning a type off leaves its email pref
 * alone, so switching it back on restores what the user had.
 */
export const channelPatch = (key: NotificationPrefKey, channel: Channel): UserFieldsPatch => {
  if (channel === "off") return { [`notificationPrefs.${key}`]: false };
  const patch: UserFieldsPatch = { [`notificationPrefs.${key}`]: true };
  if (isType(key) && isEmailable(key)) {
    return { ...patch, [`emailPrefs.${key}`]: channel === "email" };
  }
  return patch;
};

/** How many types the digest would include, ignoring the pause switch. */
export const emailedTypeCount = (user: EmailPrefsSource | undefined): number =>
  (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).filter(
    (type) => channelOf(user, type) === "email",
  ).length;

/** One-line summary for the drawer, e.g. "daily email · 4 types", or "push only". */
export const notificationsSummary = (user: EmailPrefsSource | undefined): string => {
  if (user?.emailPaused) return "email paused";
  const count = emailedTypeCount(user);
  if (!count) return "push only";
  return `daily email · ${count} ${count === 1 ? "type" : "types"}`;
};
