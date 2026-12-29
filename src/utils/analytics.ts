import { matchPath } from "react-router-dom";
import type { LogKind } from "@/types/notification";

/**
 * Aggregate usage analytics (Google Analytics 4 via Firebase).
 *
 * Every event the app sends is listed in `AnalyticsEvents`, so each action is its own
 * row in GA's Events report. Params are deliberately low-cardinality (a kind, a source,
 * a count): never user, log, post or comment ids, names, amounts or free text. We want
 * "how much is X used", not "what did this person do".
 *
 * Params other than GA's own (`method`, `content_type`) only show in standard reports
 * once registered as event-scoped custom dimensions; see docs/analytics.md.
 *
 * This module doesn't import Firebase: firebase-config hands it a sink at startup. So
 * shared components (Drawer, CopyTextArea) can call `track` without pulling Firebase
 * into their own imports, e.g. in visual tests where there's no API key. Until a sink
 * is set (native apps, tests), events are dropped.
 */
export type AnalyticsEvents = {
  // Accounts (GA recommended event names)
  /** `guest`: a guest saved their account (src/features/auth/guest.ts). */
  sign_up: { method: "email" | "guest" };
  /** Started as a guest, without an account. */
  try_as_guest: Record<string, never>;
  login: { method: "email" };
  tutorial_complete: { tutorial: "welcome" | "ledger_tour" | "first_post" };
  /** The "confirm your email" modal: shown before reaching out, link resent, confirmed. */
  confirm_email: { action: "prompt" | "resend" | "confirmed" };

  // Logs
  create_log: { log_kind: LogKindParam; invited_friends: number };
  join_log: { log_kind: LogKindParam };
  archive_log: { log_kind: LogKindParam; archived: boolean };
  /** A financial log turned on or off for the buddy and year review (utils/trackedLogs). */
  set_log_tracked: { tracked: boolean; from: "manage" | "tracking" | "my_logs" };
  delete_log: { log_kind: LogKindParam };
  /** A member left a shared log (a creator hands it to the longest-standing member). */
  leave_log: { log_kind: LogKindParam };
  rename_log: { log_kind: LogKindParam };
  /** A social log's creator changed who can see it (utils/logVisibility). */
  change_log_visibility: { visibility: "link" | "signed_in" | "members" };
  invite_friends_to_log: { log_kind: LogKindParam; invited_friends: number };
  /** A social log's creator retired its invite link for a new one. */
  reset_log_invite: Record<string, never>;

  // Social logs
  add_post: { travelling: boolean };
  /** Financial-log entries pulled into a social post: how many logs and entries. */
  pull_ledger_spending: { ledgers: number; entries: number };
  open_comments: { has_comments: boolean };
  add_comment: Record<string, never>;
  add_reaction: Record<string, never>;

  // Financial logs (ledgers)
  /** kind: spending, or money in as a refund against a category or as income. */
  /** repeats: set to repeat from the add form (a scheduled payment set up with it). */
  add_entry: {
    shared_log: boolean;
    has_note: boolean;
    kind: "spend" | "refund" | "income";
    repeats: boolean;
  };
  /** Dragged an entry to another place within its day. */
  reorder_entry: { shared_log: boolean };
  /** Searched a financial log (once a visit to its search view). */
  log_search: { shared_log: boolean };
  /**
   * Used OR, NOT / -, or a "phrase" in a log search (once a visit to its search view);
   * via_form when the advanced search form had been used.
   */
  log_search_operators: { shared_log: boolean; via_form: boolean };
  /** Narrowed a log search to a year, a month or dates (once a visit to its search view). */
  log_search_period: { period: "year" | "month" | "range" };
  /** Narrowed a log search to a category (once a visit); with_words when words were typed too. */
  log_search_category: { with_words: boolean };
  /** A past note picked from the entry form's note autocomplete. */
  note_suggestion_used: { shared_log: boolean };
  import_entries: { source: string; created: number };
  /** past_day: confirmed for an earlier day of the month, not today. */
  no_spend_day: { past_day: boolean };
  delete_category: Record<string, never>;
  // Goals (src/features/goals): what counts, the period's kind and the limit's kind only.
  goal_created: GoalParams;
  goal_edited: GoalParams;
  goal_deleted: { open: boolean };
  // Goal circles (src/features/circles): how often they check in and how many were asked,
  // what kind of message; never a circle, name, label or what was said.
  circle_created: {
    rhythm: "daily" | "weekly";
    invited_friends: number;
    /** Brought a goal they had, or set a new one. */
    goal: "existing" | "new";
  };
  circle_joined: { goal: "existing" | "new" };
  circle_left: Record<string, never>;
  circle_invite_declined: Record<string, never>;
  circle_invited: { invited_friends: number };
  circle_message_sent: { kind: "text" | "checkIn" | "cheer" };
  circle_reacted: Record<string, never>;
  /** Muted or unmuted a circle's notifications. */
  circle_muted: { muted: boolean };
  /** A scheduled payment on a fixed category: set up, paused or resumed, removed. */
  schedule_payment: { action: "create" | "pause" | "resume" | "delete"; repeat: "month" | "year" };
  remove_budget: Record<string, never>;
  monthly_total: { action: "set" | "remove" };
  stats_period: { period: "week" | "month" | "quarter" | "year" };
  stats_sort: { sort: "order" | "amount" | "pace" };
  /** Fixed costs (rent, bills) put back into, or left out of, the stats graphs. */
  stats_fixed: { shown: boolean };
  /** An entry logged as, or changed to, a one-off ("don't count in my budget"). */
  entry_one_off: { mode: "add" | "edit" };
  month_review: { action: "start" | "snooze" | "dismiss" | "adjust" | "keep" };
  /** The buddy banner acted on: a find opened, or a month review answered. */
  buddy_alert: { kind: "find" | "review"; from: "home" | "log" };
  /** The buddy's weather, holiday and season lines turned on or off in /me. */
  buddy_local: { on: boolean };
  /** The categories window opened: from the header's pencil, the entry form's picker or stats. */
  categories_opened: { from: CategoriesOpenedFrom };
  /** A log made a sublog of another: from the create wizard or its log actions. */
  sublog_linked: { from: "wizard" | "log_actions"; include_past: boolean; shared_parent: boolean };
  /** A sublog link ended, from the sublog's side or the parent's. */
  sublog_unlinked: { from: "sublog" | "parent" };
  /** The "what's a sublog?" slides closed: where they opened, and whether read to the end. */
  /** The one-time "new: category emoji" pop-up closed: to pick emojis, or just closed. */
  category_emoji_intro: { result: "pick" | "closed" };
  sublog_intro: {
    from: "home" | "wizard" | "link_form" | "visit" | "help" | "categories" | "sidebar";
    result: "finished" | "skipped";
  };
  /** The "split costs" slides closed: opened by themselves on Home, or from Manage. */
  split_intro: { from: "home" | "manage"; result: "finished" | "skipped" };
  /** The "one-offs" slides closed: opened by themselves on Home, or from a one-off's tip. */
  one_off_intro: { from: "home" | "badge"; result: "finished" | "skipped" };
  /** The "goals" slides closed (they open by themselves on Home, once). */
  goals_intro: { from: "home"; result: "finished" | "skipped" };

  // Social / profile
  update_profile: Record<string, never>;
  /** A currency added to your own by picking it from a picker's search. */
  add_currency: Record<string, never>;
  /** The one-time "every currency" pop-up: saved the list, or closed it (kept as it was). */
  currencies_intro: { result: "save" | "closed" };
  send_friend_request: Record<string, never>;
  accept_friend: Record<string, never>;
  /** A friend code typed in and looked up: someone's, your own, or no one's. */
  find_by_friend_code: { result: "found" | "self" | "not_found" };
  /** Where the gift was given from: the dashboard drawer, or the modal on a friend's profile. */
  gift_knickknack: { from: "drawer" | "profile" };
  /** The "a gift is waiting" pop-up on the dashboard answered: unwrapped, or closed (×). */
  gift_popup: { action: "unwrap" | "close" };
  /** The dashboard's "your 2026 in review" pop-up answered. */
  year_review_popup: { action: "look" | "close" };
  /** The whole knick-knack collection (found, had once, still out there) opened from the drawer. */
  open_knickknack_collection: Record<string, never>;
  send_nudge: { kind: "poke" | "cheer" };
  read_nudge: Record<string, never>;
  /** A post, comment, profile or circle message reported (src/features/moderation). */
  report_content: { content_type: "post" | "comment" | "profile" | "circleMessage" };
  block_user: { action: "block" | "unblock" };
  share: { method: "copy"; content_type: ShareContent };
  share_card: {
    card: ShareCardName;
    format: "story" | "square";
    result: ShareCardResult;
    /** How many photos the sharer added (0–3). */
    photos: number;
    amounts: boolean;
  };

  /**
   * The year in review: opened (from where), read to the end, or left before it, with how
   * many slides the person's year had.
   */
  year_review:
    | { action: "open"; from: YearReviewFrom; slides: number }
    | { action: "finish" | "leave"; slides: number };

  // Split costs (shared costs, people without an account)
  /** Split costs turned on or off in a log's Manage; shared: the log has other members. */
  split_toggled: { on: boolean; shared: boolean };
  /** Default proportions saved, for the whole log or one category. */
  split_defaults_changed: { level: "log" | "category"; equal: boolean };
  /**
   * A person without an account added; count: how many the log has now. From Manage, or
   * from the entry form's split sheet (paid by, or "+ someone new").
   */
  person_added: { count: number; from: "manage" | "entry_form" };
  person_removed: Record<string, never>;
  /** A removed person put back (their balance reopened). */
  person_restored: Record<string, never>;
  /** An entry logged with its own split, or paid by a person without an account. */
  split_custom_entry: {
    mode: "equal" | "shares" | "exact" | "mine" | "default" | "paused";
    paid_by_person: boolean;
  };
  /** Payments shown or hidden in a log's entries list (this device). */
  payments_visibility: { shown: boolean };
  /**
   * A payment recorded (a payback or a loan) or edited: "in" someone paid you, "out" you
   * paid them; with whom (a member, a person without an account, someone no longer in the
   * log); where the sheet was opened; and whether it was an edit of a saved one.
   */
  payment_recorded: {
    direction: "in" | "out";
    with: "member" | "person" | "former";
    from: "balances" | "entries";
    edited: boolean;
  };
  /** The balances view opened (once a visit); shared: the log has other members. */
  balances_opened: { shared: boolean; square: boolean };
  /** Loans and paybacks shown or left out of the stats graphs (this device). */
  stats_payments: { shown: boolean };

  // Display
  chart_colours: { charts: "colour" | "mono" };
  /** Winter snow switched on or off in /me Display. */
  snow: { on: boolean };
  /** UI size switched in /me Display, or the nav's quick display settings. */
  ui_size: { size: "s" | "m" | "l"; from: DisplayFrom };
  /** Text size switched in /me Display, or the nav's quick display settings. */
  text_size: { size: "s" | "m" | "l"; from: DisplayFrom };
  /** The quick display settings opened from the nav's menu. */
  quick_display: { signed_in: boolean };

  // Navigation
  open_me_section: { section: string };
};

export type AnalyticsEvent = keyof AnalyticsEvents;
type GoalParams = {
  scope: "total" | "categories" | "keyword";
  period: "month" | "quarter" | "year" | "rest" | "custom";
  target: "amount" | "relative";
};
/** Where a display setting was changed: the /me drawer or the nav menu's quick panel. */
export type DisplayFrom = "me" | "nav";
export type ShareContent = "log_invite" | "friend_invite" | "friend_code" | "profile" | "log";
/** How a share card left the app: the share sheet, dismissed, or saved as a download. */
/** Where the Categories window (also the budget editor) was opened from. */
export type CategoriesOpenedFrom =
  | "header"
  | "entry_picker"
  | "stats"
  | "budget"
  | "month_review"
  | "total"
  | "emoji_intro";

export type ShareCardResult = "shared" | "cancelled" | "downloaded";
/** Which share card: a log's day or month, or one of the year in review's. */
export type ShareCardName =
  | "daily"
  | "breakdown"
  | "year_everything"
  | "year_categories"
  | "year_months"
  | "year_rhythm"
  | "year_days"
  | "year_habit"
  | "year_shelf";

/**
 * Where the year in review was opened: any stats view, the dashboard's row or pop-up, or a
 * link (a notification).
 */
export type YearReviewFrom = "stats" | "dashboard" | "popup" | "link";

/** Log kinds as the app names them: notifications say "ledger", the UI "financial". */
export type LogKindParam = "social" | "financial";
export const logKindParam = (kind: LogKind | LogKindParam): LogKindParam =>
  kind === "social" ? "social" : "financial";

type ParamValue = string | number | boolean;
export type GaParams = Record<string, string | number>;
export type AnalyticsSink = (event: string, params?: GaParams) => void;

let sink: AnalyticsSink | null = null;

/** Where events go; set once by firebase-config when Analytics is available. */
export const setAnalyticsSink = (next: AnalyticsSink | null): void => {
  sink = next;
};

/** GA stores strings and numbers; booleans become "true"/"false" so reports read cleanly. */
export const toGaParams = (params: Record<string, ParamValue> | undefined): GaParams | undefined =>
  params &&
  Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k, typeof v === "boolean" ? String(v) : v]),
  );

type ParamArgs<E extends AnalyticsEvent> =
  AnalyticsEvents[E] extends Record<string, never> ? [] : [params: AnalyticsEvents[E]];

/**
 * Record one occurrence of `event`. Never throws: analytics is best-effort and must not
 * break the action it describes (and does nothing in the native apps, where GA can't run).
 */
export const track = <E extends AnalyticsEvent>(event: E, ...[params]: ParamArgs<E>): void => {
  try {
    sink?.(event, toGaParams(params as Record<string, ParamValue> | undefined));
  } catch {
    // Best-effort.
  }
};

/**
 * Route patterns, most specific first, with the readable name used as the page title.
 * Page views report the pattern, not the real path, so `/g/abc` and `/g/xyz` both
 * count towards "/g/:groupId" and no ids reach GA.
 */
export const PAGE_ROUTES: ReadonlyArray<{ pattern: string; title: string }> = [
  { pattern: "/", title: "landing" },
  { pattern: "/dashboard", title: "dashboard" },
  { pattern: "/login", title: "login" },
  { pattern: "/auth/action", title: "auth action" },
  { pattern: "/about", title: "about" },
  { pattern: "/privacy", title: "privacy" },
  { pattern: "/terms", title: "terms" },
  { pattern: "/create", title: "create log" },
  { pattern: "/welcome", title: "welcome" },
  { pattern: "/me", title: "me" },
  { pattern: "/notifications", title: "notifications" },
  { pattern: "/goals", title: "goals" },
  { pattern: "/c/:circleId", title: "goal circle" },
  { pattern: "/admin", title: "admin" },
  { pattern: "/u/:userDocId", title: "profile" },
  { pattern: "/invite/:code", title: "friend invite" },
  { pattern: "/g/:groupId/invite", title: "social log invite" },
  { pattern: "/g/:groupId/join/:code", title: "social log invite link" },
  { pattern: "/g/:groupId", title: "social log" },
  { pattern: "/l/:ledgerId/stats", title: "financial log stats" },
  { pattern: "/l/:ledgerId/search", title: "financial log search" },
  { pattern: "/l/:ledgerId/balances", title: "financial log balances" },
  { pattern: "/l/:ledgerId/invite", title: "financial log invite" },
  { pattern: "/l/:ledgerId", title: "financial log" },
];

export type PageInfo = { path: string; title: string };

/** The route pattern and title for a pathname; unknown paths share one bucket. */
export const pageInfo = (pathname: string): PageInfo => {
  for (const { pattern, title } of PAGE_ROUTES) {
    if (matchPath({ path: pattern, end: true }, pathname)) return { path: pattern, title };
  }
  return { path: "(not found)", title: "not found" };
};

/**
 * Send a page view for the route pattern of `pathname` (no ids, query or hash).
 * `/` for a signed-in user only redirects (to the dashboard or the last page, which
 * records its own view), so it isn't counted; signed out, `/` is the landing page.
 */
export const trackPageView = (pathname: string, signedIn: boolean): void => {
  const { path, title } = pageInfo(pathname);
  if (signedIn && path === "/") return;
  try {
    sink?.("page_view", {
      page_location: `${window.location.origin}${path}`,
      page_path: path,
      page_title: title,
      signed_in: String(signedIn),
    });
  } catch {
    // Best-effort.
  }
};
