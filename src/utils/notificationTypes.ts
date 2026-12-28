import dayjs from "@/utils/configuredDayjs";
import type { IconType } from "@/components/Icon";
import { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import { postLinkHref } from "@/utils/postLink";
import { paymentNoticeWords } from "../../functions/src/paymentNoticePlan";
import {
  isMilestoneAchievementType,
  MILESTONE_ACHIEVEMENTS,
} from "@/features/ledger/buddy/knickknacks/milestoneAchievements";
import {
  ENGAGEMENT_ACHIEVEMENTS,
  isEngagementAchievementType,
} from "@/utils/engagementAchievements";
import {
  AppNotification,
  BudgetNotification,
  EmailPrefs,
  NotificationPrefKey,
  NotificationOf,
  NotificationPrefs,
  NotificationType,
} from "@/types/notification";

/** What someone did to a log's split costs (functions/src/pushCopy.ts says the same). */
export const splitChangeWords = (change: string): string =>
  change === "on"
    ? "started splitting costs"
    : change === "off"
      ? "stopped splitting costs"
      : change === "since"
        ? "changed the day splitting starts"
        : "changed how costs are split";

/**
 * A line of notification copy. Plain strings follow the app's lowercase type rules.
 * `{ keep }` parts are user content (names, log titles, excerpts), which keep their own
 * case.
 */
export type CopyPart = string | { keep: string };

type TypeSpec<N extends AppNotification> = {
  /** For a future preferences drawer. */
  label: string;
  /** Whether a user who has never set this preference receives it. */
  defaultEnabled: boolean;
  /**
   * Email digest default: "on" or "off" until the user chooses, "never" for types the
   * user caused themselves (starting or joining a log), which have no email option.
   */
  email: EmailDefault;
  icon: IconType;
  describe: (n: N, now: Date) => CopyPart[];
  /** A quote or other secondary line under the main copy. */
  detail?: (n: N) => string | undefined;
  href: (n: N) => string;
};

export type EmailDefault = "on" | "off" | "never";

type Specs = { [T in NotificationType]: TypeSpec<NotificationOf<T>> };

const logHref = (n: AppNotification) =>
  !n.groupId ? "/notifications" : n.logKind === "ledger" ? `/l/${n.groupId}` : `/g/${n.groupId}`;

/** A gift's own link: the drawer opens it straight away (KnickKnackDrawer). */
export const giftHref = (findId: string) =>
  `/dashboard?unwrap=${encodeURIComponent(findId)}#knickknacks`;

const amount = (value: number, currency: string) => formatAmount(value, currency as Currency);

const budgetSubject = (n: BudgetNotification): CopyPart[] =>
  n.categoryName
    ? ["the ", { keep: n.categoryName }, ` ${n.currency} budget`]
    : [`your ${n.currency} budget`];

const percent = (spent: number, budget: number) =>
  budget > 0 ? Math.floor((spent / budget) * 100) : 100;

export const NOTIFICATION_TYPES: Specs = {
  comment: {
    label: "Comments on posts you wrote or follow",
    defaultEnabled: true,
    email: "off",
    icon: "speech",
    describe: (n) => [
      { keep: n.actorName },
      n.reason === "author"
        ? " commented on your post in "
        : n.reason === "subscriber"
          ? " commented on a post you follow in "
          : " commented in ",
      { keep: n.groupName },
    ],
    detail: (n) => n.excerpt,
    href: (n) => postLinkHref(n.groupId, n.postId, n.commentId),
  },
  reaction: {
    label: "Reactions to your posts",
    defaultEnabled: true,
    email: "off",
    icon: "smiley",
    describe: (n) => [
      { keep: n.actorName },
      ` reacted ${n.emoji} to `,
      n.reason === "subscriber" ? "a post you follow" : "your post",
      " in ",
      { keep: n.groupName },
    ],
    href: (n) => postLinkHref(n.groupId, n.postId),
  },
  log_created: {
    label: "Logs you start",
    defaultEnabled: true,
    email: "never",
    icon: "plus",
    describe: (n) => ["you started ", { keep: n.groupName }],
    href: logHref,
  },
  log_joined: {
    label: "Logs you join",
    defaultEnabled: true,
    email: "never",
    icon: "social",
    describe: (n) => ["you joined ", { keep: n.groupName }],
    href: logHref,
  },
  log_invite: {
    label: "Friends inviting you to a log",
    defaultEnabled: true,
    email: "on",
    icon: "plus",
    describe: (n) => [{ keep: n.actorName }, " invited you to ", { keep: n.groupName }],
    href: (n) => (n.logKind === "ledger" ? `/l/${n.groupId}/invite` : `/g/${n.groupId}/invite`),
  },
  sublog_counted: {
    label: "Your spending counting in another log",
    defaultEnabled: true,
    email: "on",
    icon: "social",
    describe: (n) =>
      n.reason === "linked" && n.actorName
        ? [
            { keep: n.actorName },
            " linked ",
            { keep: n.groupName },
            " to ",
            { keep: n.parentTitle },
          ]
        : ["your spending in ", { keep: n.groupName }, " now counts in ", { keep: n.parentTitle }],
    detail: (n) =>
      `it shows there as one line, ${n.lineName}, which everyone in ${n.parentTitle} can see`,
    href: (n) => `/l/${n.groupId}`,
  },
  split_changed: {
    label: "Members changing how a log splits costs",
    defaultEnabled: true,
    email: "off",
    icon: "dollar",
    describe: (n) => [
      { keep: n.actorName },
      ` ${splitChangeWords(n.change)} in `,
      { keep: n.groupName },
    ],
    detail: (n) =>
      n.change === "proportions" || n.change === "on"
        ? "new entries split the new way; what's logged keeps its split"
        : undefined,
    href: (n) => `/l/${n.groupId}`,
  },
  payment_recorded: {
    label: "Members recording a payment with you",
    defaultEnabled: true,
    email: "on",
    icon: "dollar",
    describe: (n) => [
      { keep: n.actorName },
      ` ${paymentNoticeWords(n.direction)} in `,
      { keep: n.groupName },
    ],
    detail: (n) => amount(n.amount, n.currency),
    href: (n) => `/l/${n.groupId}/balances`,
  },
  log_ending: {
    label: "A log is about to end",
    defaultEnabled: true,
    email: "on",
    icon: "clock",
    describe: (n, now) => [
      { keep: n.groupName },
      ` ends ${dayjs(n.endsAt.toDate()).from(now)}: last chance to post`,
    ],
    href: logHref,
  },
  log_ended: {
    label: "A log has ended",
    defaultEnabled: true,
    email: "on",
    icon: "document",
    describe: (n, now) => {
      const summary = n.summaryAt ? dayjs(n.summaryAt.toDate()) : null;
      return [
        { keep: n.groupName },
        " has ended",
        summary
          ? summary.isAfter(now)
            ? `: summary ready ${summary.from(now)}`
            : ": the summary is ready"
          : "",
      ];
    },
    href: logHref,
  },
  log_summary_ready: {
    label: "A log's summary is ready",
    defaultEnabled: true,
    email: "on",
    icon: "document",
    describe: (n) => ["the summary of ", { keep: n.groupName }, " is ready"],
    detail: () => "everyone's posting window has closed",
    href: logHref,
  },
  budget_approaching: {
    label: "You're approaching a budget",
    defaultEnabled: true,
    email: "off",
    icon: "dollar",
    describe: (n) => [
      `${percent(n.spent, n.budget)}% of `,
      ...budgetSubject(n),
      " used in ",
      { keep: n.groupName },
    ],
    detail: (n) => `${amount(n.spent, n.currency)} of ${amount(n.budget, n.currency)}`,
    href: (n) => `/l/${n.groupId}/stats?month=${n.month}`,
  },
  budget_exceeded: {
    label: "You've gone over a budget",
    defaultEnabled: true,
    email: "on",
    icon: "warning",
    describe: (n) => ["over ", ...budgetSubject(n), " in ", { keep: n.groupName }],
    detail: (n) => `${amount(n.spent, n.currency)} of ${amount(n.budget, n.currency)}`,
    href: (n) => `/l/${n.groupId}/stats?month=${n.month}`,
  },
  friend_request: {
    label: "Friend requests",
    defaultEnabled: true,
    email: "on",
    icon: "user",
    describe: (n) => [{ keep: n.actorName }, " wants to be friends"],
    href: (n) => `/u/${n.actorId}`,
  },
  friend_accepted: {
    label: "Accepted friend requests",
    defaultEnabled: true,
    email: "off",
    icon: "social",
    describe: (n) => [{ keep: n.actorName }, " accepted your friend request"],
    href: (n) => `/u/${n.actorId}`,
  },
  gift_received: {
    label: "Gifts from friends",
    defaultEnabled: true,
    email: "off",
    icon: "gift",
    describe: (n) => [{ keep: n.actorName }, " sent you a gift"],
    detail: () => "it's waiting, wrapped, in your knick-knack drawer",
    // Opens the gift itself (KnickKnackDrawer), not just the drawer it's waiting in.
    href: (n) => giftHref(n.findId),
  },
  milestone_earned: {
    label: "Achievements that come with a knick-knack",
    defaultEnabled: true,
    email: "off",
    icon: "gift",
    describe: (n) => [
      "achievement unlocked: ",
      // An item from a newer catalog still gets a line, just without its title.
      isMilestoneAchievementType(n.item)
        ? { keep: MILESTONE_ACHIEVEMENTS[n.item].title }
        : "something new",
    ],
    detail: () => "your budget buddy has something for you",
    // The buddy banner at the top of home, where waiting finds are revealed (BuddyAlerts).
    href: () => "/dashboard#buddy-news",
  },
  achievement_earned: {
    label: "Other achievements",
    defaultEnabled: true,
    email: "off",
    icon: "star",
    describe: (n) => [
      "achievement unlocked",
      // One from a newer build still gets a line, just without its title.
      ...(isEngagementAchievementType(n.achievement)
        ? [": ", { keep: ENGAGEMENT_ACHIEVEMENTS[n.achievement].title }]
        : []),
    ],
    detail: (n) =>
      isEngagementAchievementType(n.achievement)
        ? ENGAGEMENT_ACHIEVEMENTS[n.achievement].description.toLowerCase()
        : undefined,
    href: () => "/me#achievements",
  },
  budget_projected: {
    label: "You're on track to go over this month's budget",
    defaultEnabled: true,
    email: "off",
    icon: "dollar",
    describe: (n) => [
      "on track to go over ",
      ...budgetSubject(n),
      " in ",
      { keep: n.groupName },
      " this month",
    ],
    detail: (n) =>
      n.projected === undefined
        ? undefined
        : `about ${amount(n.projected, n.currency)} by month end, against ${amount(n.budget, n.currency)}`,
    href: (n) => `/l/${n.groupId}/stats?month=${n.month}`,
  },
  scheduled_logged: {
    label: "Scheduled payments logged for you",
    defaultEnabled: true,
    email: "off",
    icon: "clock",
    describe: (n) => ["logged ", { keep: n.label }, " in ", { keep: n.groupName }],
    detail: (n) => `${amount(n.amount, n.currency)}: if it changed, edit the entry`,
    href: (n) => `/l/${n.groupId}?month=${n.month}`,
  },
  year_review_ready: {
    label: "Your year in review is ready",
    defaultEnabled: true,
    email: "off",
    icon: "star",
    describe: (n) => [`your ${n.year} in review is ready`],
    detail: () => "a look back at your year, from every log",
    // Opens over the dashboard (YearReviewHost).
    href: (n) => `/dashboard?review=${n.year}`,
  },
  goal_ended: {
    label: "How a goal of yours went",
    defaultEnabled: true,
    email: "on",
    icon: "goal",
    describe: (n) =>
      n.status === "void"
        ? n.voidReason === "baseline"
          ? ["a goal ended: ", { keep: n.what }, " had nothing to compare with"]
          : ["a goal ended: its log isn't open to you any more"]
        : [n.status === "met" ? "goal met: " : "goal missed: ", { keep: n.what }],
    detail: (n) =>
      n.status === "void"
        ? undefined
        : `${amount(n.spent, n.currency)} of ${amount(n.limit, n.currency)}`,
    href: () => "/goals",
  },
  circle_invite: {
    label: "Friends asking you into a goal circle",
    defaultEnabled: true,
    email: "on",
    icon: "goal",
    describe: (n) => [{ keep: n.actorName }, " asked you into ", { keep: n.groupName }],
    detail: () => "join with a goal of your own, or say not now",
    href: (n) => `/c/${n.groupId}`,
  },
  circle_message: {
    label: "What's said in your goal circles",
    defaultEnabled: true,
    email: "off",
    icon: "speech",
    describe: (n) =>
      n.count > 1
        ? [`${n.count} new things said in `, { keep: n.groupName }]
        : [{ keep: n.actorName }, " in ", { keep: n.groupName }],
    // No excerpt: the message it quoted was deleted since (circleNotify.ts).
    detail: (n) =>
      !n.excerpt ? undefined : n.count > 1 ? `latest, ${n.actorName}: ${n.excerpt}` : n.excerpt,
    href: (n) => `/c/${n.groupId}`,
  },
  circle_checkin_due: {
    label: "The evening's \u201chow's it going?\u201d in your circles",
    defaultEnabled: true,
    email: "off",
    icon: "smiley",
    describe: (n) => [
      n.rhythm === "weekly" ? "how's the week going? tell " : "how's it going today? tell ",
      { keep: n.groupName },
    ],
    href: (n) => `/c/${n.groupId}`,
  },
  circle_ended: {
    label: "How a goal circle came out",
    defaultEnabled: true,
    email: "off",
    icon: "goal",
    describe: (n) => [{ keep: n.groupName }, " is over"],
    detail: (n) => circleOutcomeWords(n),
    href: (n) => `/c/${n.groupId}`,
  },
};

/** "3 of 4 met their goals" (functions/src/pushCopy.ts says the same). */
export const circleOutcomeWords = (n: { met: number; counted: number }): string =>
  !n.counted
    ? "nobody's goal could be counted"
    : n.counted === 1
      ? n.met
        ? "the one goal counted was met"
        : "the one goal counted was missed"
      : n.met === n.counted
        ? `all ${n.counted} goals met`
        : `${n.met} of ${n.counted} met their goals`;

const specOf = <N extends AppNotification>(n: N) =>
  NOTIFICATION_TYPES[n.type] as unknown as TypeSpec<N> | undefined;

/** Copy for a notification. Unknown types (from a newer build) get a generic line. */
export const describeNotification = (n: AppNotification, now: Date = new Date()): CopyPart[] =>
  specOf(n)?.describe(n, now) ?? ["something happened in ", { keep: n.groupName ?? "a log" }];

export const notificationDetail = (n: AppNotification): string | undefined =>
  specOf(n)?.detail?.(n);

export const notificationHref = (n: AppNotification): string => specOf(n)?.href(n) ?? logHref(n);

export const notificationIcon = (n: AppNotification): IconType => specOf(n)?.icon ?? "notification";

/** Plain text, for aria labels and tests. */
export const notificationText = (n: AppNotification, now: Date = new Date()): string =>
  describeNotification(n, now)
    .map((part) => (typeof part === "string" ? part : part.keep))
    .join("");

/**
 * Per-category budget alerts are the only ones off by default. They're noisier than
 * the month's total.
 */
export const NOTIFICATION_PREF_DEFAULTS: Record<NotificationPrefKey, boolean> = {
  ...(Object.fromEntries(
    Object.entries(NOTIFICATION_TYPES).map(([type, spec]) => [type, spec.defaultEnabled]),
  ) as Record<NotificationType, boolean>),
  budget_category: false,
};

/** Whether `users.notificationPrefs` lets this kind of notification out to push and email. */
export const isNotificationEnabled = (
  prefs: NotificationPrefs | undefined,
  key: NotificationPrefKey,
): boolean => prefs?.[key] ?? NOTIFICATION_PREF_DEFAULTS[key];

/** Email digest defaults: true only for types whose `email` is "on". */
export const EMAIL_PREF_DEFAULTS = Object.fromEntries(
  Object.entries(NOTIFICATION_TYPES).map(([type, spec]) => [type, spec.email === "on"]),
) as Record<NotificationType, boolean>;

/** Whether a type can be emailed at all (not one the user caused themselves). */
export const isEmailable = (type: NotificationType): boolean =>
  NOTIFICATION_TYPES[type].email !== "never";

export type EmailPrefsSource = {
  notificationPrefs?: NotificationPrefs;
  emailPrefs?: EmailPrefs;
  emailPaused?: boolean;
};

/**
 * Whether this type goes into the user's email digest. A type switched off is neither
 * pushed nor emailed.
 */
export const isEmailEnabled = (user: EmailPrefsSource | undefined, type: NotificationType) =>
  !user?.emailPaused &&
  isEmailable(type) &&
  isNotificationEnabled(user?.notificationPrefs, type) &&
  (user?.emailPrefs?.[type] ?? EMAIL_PREF_DEFAULTS[type]);

/** The latest snapshot holds at most this many, so the badge caps out below it. */
export const LATEST_NOTIFICATIONS_LIMIT = 20;
const BADGE_CAP = 9;

export const countUnread = (items: ReadonlyArray<Pick<AppNotification, "readAt">>): number =>
  items.filter((n) => !n.readAt).length;

/** The bell's badge text: nothing when all read, then 1–9, then "9+". */
export const unreadBadge = (count: number): string | null =>
  count <= 0 ? null : count > BADGE_CAP ? `${BADGE_CAP}+` : String(count);
