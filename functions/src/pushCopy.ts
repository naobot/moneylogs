import { engagementTitle } from "./engagement";
import { paymentNoticeWords } from "./paymentNoticePlan";

/**
 * The title and body of a push notification for an inbox notification.
 *
 * Keep in step with the in-app copy in src/utils/notificationTypes.ts (describe/detail)
 * and the email digest's lines (email/digest.ts).
 * Functions is a separate package, so the wording is restated here as plain text; the
 * link a tap opens is not: the app resolves it from the stored notification.
 */
export type PushCopy = { title: string; body: string };

type Data = Record<string, unknown>;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" ? value : 0);
/** A stored Timestamp (or a Date) in ms; null for anything else. */
const ms = (value: unknown): number | null => {
  if (value instanceof Date) return value.getTime();
  const toMillis = (value as { toMillis?: unknown } | null)?.toMillis;
  return typeof toMillis === "function" ? (toMillis.call(value) as number) : null;
};

/**
 * Whether a log_ended notice is also the summary's: the summary opened (near) when the
 * recipient's own window closed, so no log_summary_ready follows (logTimeline.ts).
 */
const SUMMARY_GAP_MS = 3_600_000;
export const summaryOpensWithEnd = (data: Data): boolean => {
  const end = ms(data.endsAt);
  const summary = ms(data.summaryAt);
  return end !== null && summary !== null && summary - end < SUMMARY_GAP_MS;
};

const money = (value: number, currency: string) =>
  `${value.toLocaleString("en", { maximumFractionDigits: 2 })} ${currency}`;

const budgetSubject = (data: Data) =>
  data.categoryName
    ? `the ${str(data.categoryName)} ${str(data.currency)} budget`
    : `your ${str(data.currency)} budget`;

const spentOfBudget = (data: Data) =>
  `${money(num(data.spent), str(data.currency))} of ${money(num(data.budget), str(data.currency))}`;

/** "3 of 4 met their goals" (a goal that ended with its log isn't counted). */
export const circleOutcomeWords = (data: Data): string => {
  const counted = num(data.counted);
  const met = num(data.met);
  if (!counted) return "nobody's goal could be counted";
  if (counted === 1)
    return met ? "the one goal counted was met" : "the one goal counted was missed";
  return met === counted ? `all ${counted} goals met` : `${met} of ${counted} met their goals`;
};

/** What someone did to a log's split costs, after their name (keep in step with the app's). */
export const splitChangeWords = (change: unknown): string => {
  switch (change) {
    case "on":
      return "started splitting costs";
    case "off":
      return "stopped splitting costs";
    case "since":
      return "changed the day splitting starts";
    default:
      return "changed how costs are split";
  }
};

/**
 * Push copy for one notification, or null when it shouldn't be pushed: notes about the
 * recipient's own actions (starting or joining a log) and types this build doesn't know.
 * The log's name is the title (or "moneylogs" for notes that aren't about a log); the
 * body says what happened.
 */
export const pushCopy = (data: Data): PushCopy | null => {
  const title = str(data.groupName) || "moneylogs";
  const actor = str(data.actorName) || "Someone";
  const yourPost = data.reason === "subscriber" ? "a post you follow" : "your post";

  switch (data.type) {
    case "comment": {
      const excerpt = str(data.excerpt);
      const what = `${actor} commented on ${yourPost}`;
      return { title, body: excerpt ? `${what}: ${excerpt}` : what };
    }
    case "reaction":
      return { title, body: `${actor} reacted ${str(data.emoji)} to ${yourPost}` };
    case "log_ending":
      return { title, body: "Ends within a day: last chance to post." };
    case "log_ended":
      return {
        title,
        body: summaryOpensWithEnd(data)
          ? "This log has ended. The summary is ready."
          : "This log has ended.",
      };
    case "log_summary_ready":
      return { title, body: "Everyone's done: the summary is ready." };
    case "budget_approaching": {
      const budget = num(data.budget);
      const pct = budget > 0 ? Math.floor((num(data.spent) / budget) * 100) : 100;
      return { title, body: `${pct}% of ${budgetSubject(data)} used (${spentOfBudget(data)}).` };
    }
    case "budget_exceeded":
      return { title, body: `Over ${budgetSubject(data)} (${spentOfBudget(data)}).` };
    case "budget_projected":
      return { title, body: `On track to go over ${budgetSubject(data)} this month.` };
    case "log_invite":
      return { title, body: `${actor} invited you to join` };
    case "split_changed":
      return { title, body: `${actor} ${splitChangeWords(data.change)}` };
    case "circle_invite":
      return { title, body: `${actor} asked you into a goal circle` };
    case "circle_message": {
      // Only a fresh note is pushed (circleNotify.ts), so this is the first since you read.
      const excerpt = str(data.excerpt);
      return { title, body: excerpt ? `${actor}: ${excerpt}` : `${actor} said something` };
    }
    case "circle_checkin_due":
      return {
        title,
        body:
          data.rhythm === "weekly"
            ? "How's the week going? Tell the circle with a face."
            : "How's it going today? Tell the circle with a face.",
      };
    case "circle_ended":
      return { title, body: `It's over: ${circleOutcomeWords(data)}.` };
    case "goal_ended": {
      const what = str(data.what);
      const figures = `${money(num(data.spent), str(data.currency))} of ${money(num(data.limit), str(data.currency))}`;
      if (data.status === "met") return { title, body: `Goal met: ${what}, ${figures}.` };
      if (data.status === "missed") return { title, body: `Goal missed: ${what}, ${figures}.` };
      if (data.voidReason === "baseline") {
        return { title, body: `A goal ended: ${what} had nothing to compare with.` };
      }
      return { title, body: "A goal ended: its log isn't open to you any more." };
    }
    case "payment_recorded":
      return {
        title,
        body: `${actor} ${paymentNoticeWords(data.direction)}: ${money(num(data.amount), str(data.currency))}`,
      };
    case "sublog_counted":
      return {
        title,
        body: `Your spending here now also counts in ${str(data.parentTitle)}, as one line its members can see.`,
      };
    case "friend_request":
      return { title, body: `${actor} wants to be friends` };
    case "friend_accepted":
      return { title, body: `${actor} accepted your friend request` };
    case "gift_received":
      return {
        title,
        body: `${actor} sent you a gift. It's waiting, wrapped, in your knick-knack drawer.`,
      };
    case "milestone_earned":
      // The achievement's title lives in the app's catalog, so the push (like the email
      // digest) doesn't name it; the knick-knack itself stays a surprise either way.
      return { title, body: "Achievement unlocked: your budget buddy has something for you." };
    case "achievement_earned": {
      const name = engagementTitle(data.achievement);
      return { title, body: name ? `Achievement unlocked: ${name}` : "Achievement unlocked!" };
    }
    case "scheduled_logged":
      return {
        title,
        body: `Logged ${str(data.label)}: ${money(num(data.amount), str(data.currency))}. If it changed, edit the entry.`,
      };
    case "year_review_ready":
      return {
        title,
        body: `Your ${num(data.year) || "year"} in review is ready: a look back at your year.`,
      };
    default:
      return null;
  }
};

/**
 * FCM error codes that mean the token will never work again, so its device is dropped.
 * Not "invalid-argument": a bad payload returns it for every token at once.
 */
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

/** Which of `deviceIds` to delete, given FCM's per-token results (same order). */
export const deadDevices = (
  deviceIds: ReadonlyArray<string>,
  results: ReadonlyArray<{ success: boolean; error?: { code?: string } }>,
): string[] =>
  deviceIds.filter((_, i) => {
    const result = results[i];
    return !!result && !result.success && DEAD_TOKEN_CODES.has(result.error?.code ?? "");
  });

/**
 * Where a tap goes if the notification is gone by then. A split change replaces the
 * log's earlier one in the inbox, so an older push for it still opens the log
 * (PR #419 review); circle notes likewise open their circle.
 */
export const fallbackPath = (data: Record<string, unknown>): { path?: string } => {
  const id =
    typeof data.groupId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(data.groupId)
      ? data.groupId
      : null;
  if (!id) return {};
  if (data.type === "split_changed") return { path: `/l/${id}` };
  // A circle's talk note is replaced as more is said, and its invite note goes once it's
  // answered: an older push still opens the circle.
  if (typeof data.type === "string" && data.type.startsWith("circle_")) return { path: `/c/${id}` };
  return {};
};
