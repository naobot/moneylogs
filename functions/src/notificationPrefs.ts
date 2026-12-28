/**
 * Per-user notification switches, read from `users.notificationPrefs.{key}`. An unset
 * key falls back to its default here. Mirrors src/utils/notificationTypes.ts
 * (NOTIFICATION_PREF_DEFAULTS); a root test keeps the two in step.
 *
 * They choose what reaches the person outside the app: push (sendPush.ts) and the email
 * digest. The in-app inbox always gets every notification, so writers don't check them.
 */

export const NOTIFICATION_PREF_DEFAULTS = {
  comment: true,
  reaction: true,
  log_created: true,
  log_joined: true,
  log_invite: true,
  log_ending: true,
  log_ended: true,
  log_summary_ready: true,
  sublog_counted: true,
  split_changed: true,
  payment_recorded: true,
  budget_approaching: true,
  budget_exceeded: true,
  budget_projected: true,
  friend_request: true,
  friend_accepted: true,
  gift_received: true,
  milestone_earned: true,
  achievement_earned: true,
  scheduled_logged: true,
  year_review_ready: true,
  goal_ended: true,
  circle_invite: true,
  circle_message: true,
  circle_checkin_due: true,
  circle_ended: true,
  // Per-category budget alerts are noisier than the month's total, so they're opt-in.
  budget_category: false,
} as const;

export type NotificationPrefKey = keyof typeof NOTIFICATION_PREF_DEFAULTS;

export const isNotificationEnabled = (
  userData: { notificationPrefs?: unknown } | undefined,
  key: NotificationPrefKey,
): boolean => {
  const prefs = userData?.notificationPrefs;
  const value =
    prefs && typeof prefs === "object" ? (prefs as Record<string, unknown>)[key] : undefined;
  return typeof value === "boolean" ? value : NOTIFICATION_PREF_DEFAULTS[key];
};

/**
 * Whether a budget alert is about one category rather than the month's total. Those
 * always carry the category's id; the name can be empty, so it isn't the signal.
 */
export const isCategoryScoped = (notification: { categoryId?: unknown }): boolean =>
  typeof notification.categoryId === "string" && notification.categoryId !== "";

/**
 * Whether a stored inbox notification is pushed to the person's phones: its type is on,
 * and a per-category budget alert also needs budget_category. Unknown types say no.
 */
export const isPushEnabled = (
  userData: { notificationPrefs?: unknown } | undefined,
  notification: { type?: unknown; categoryId?: unknown; [field: string]: unknown },
): boolean => {
  const type = notification.type;
  if (
    typeof type !== "string" ||
    type === "budget_category" ||
    !Object.prototype.hasOwnProperty.call(NOTIFICATION_PREF_DEFAULTS, type)
  ) {
    return false;
  }
  if (!isNotificationEnabled(userData, type as NotificationPrefKey)) return false;
  return !isCategoryScoped(notification) || isNotificationEnabled(userData, "budget_category");
};

/**
 * Which types go into the daily email digest when the user hasn't chosen
 * (`users.emailPrefs.{type}`). Mirrors EMAIL_PREF_DEFAULTS in
 * src/utils/notificationTypes.ts. Starting or joining a log is the user's own action,
 * so those are never emailed (NEVER_EMAILED).
 */
export const EMAIL_PREF_DEFAULTS = {
  comment: false,
  reaction: false,
  log_created: false,
  log_joined: false,
  log_invite: true,
  log_ending: true,
  log_ended: true,
  log_summary_ready: true,
  // Your spending showing in another log: worth hearing about even away from the app.
  sublog_counted: true,
  split_changed: false,
  // Money changing hands between you and someone: worth an email.
  payment_recorded: true,
  budget_approaching: false,
  budget_exceeded: true,
  budget_projected: false,
  friend_request: true,
  friend_accepted: false,
  gift_received: false,
  milestone_earned: false,
  achievement_earned: false,
  scheduled_logged: false,
  year_review_ready: false,
  // How a goal you set came out: once per goal, worth an email.
  goal_ended: true,
  // A friend asking you into a goal circle: worth hearing about away from the app.
  circle_invite: true,
  // The talk and the evening's "how's it going?" are for now; goal_ended already says
  // how your own goal went.
  circle_message: false,
  circle_checkin_due: false,
  circle_ended: false,
} as const;

export type EmailPrefKey = keyof typeof EMAIL_PREF_DEFAULTS;

export const NEVER_EMAILED: ReadonlySet<string> = new Set(["log_created", "log_joined"]);

export const isEmailPrefKey = (type: unknown): type is EmailPrefKey =>
  typeof type === "string" && Object.prototype.hasOwnProperty.call(EMAIL_PREF_DEFAULTS, type);

/**
 * Whether a notification of this type goes into the user's email digest. Unknown types,
 * paused email, never-emailed types and types switched off all say no.
 */
export const isEmailEnabled = (
  userData:
    | { notificationPrefs?: unknown; emailPrefs?: unknown; emailPaused?: unknown }
    | undefined,
  type: unknown,
): boolean => {
  if (!isEmailPrefKey(type) || NEVER_EMAILED.has(type)) return false;
  if (userData?.emailPaused === true) return false;
  if (!isNotificationEnabled(userData, type)) return false;
  const prefs = userData?.emailPrefs;
  const value =
    prefs && typeof prefs === "object" ? (prefs as Record<string, unknown>)[type] : undefined;
  return typeof value === "boolean" ? value : EMAIL_PREF_DEFAULTS[type];
};
