/**
 * Pure planning for sublogs: a ledger (the child) that also counts as one category of
 * another ledger (the parent).
 *
 * The child's entries stay the single source of truth. For each month, the spending of
 * people who are also members of the parent (their shares, split costs) is aggregated into
 * ledgers/{parent}/rollups/{YYYY-MM}__{linkId}, under the parent's linked category. The
 * parent's months/ summary is its own aggregate merged with that month's roll-ups.
 *
 * Each link has a random id, and only the server-only sublogLinks/{linkId} record names
 * both ledgers. What either side's members can read (the child's parentLink, the parent's
 * category marker and roll-ups) carries the link id, never the other ledger's id: a
 * ledger id is enough to join a ledger with room, so it must not leak across a link.
 *
 * Shared by the Cloud Functions and the web app; keep it dependency-free apart from
 * ledgerAggregate and ledgerBudget (both pure).
 */
import {
  aggregateMonth,
  AggregatableEntry,
  Amounts,
  isAggregatable,
  isIncome,
  isOneOff,
  isPayment,
  memberEffects,
  MonthAggregate,
  ONE_OFF_LINE,
  SUBLOG_FIXED_LINE,
} from "./ledgerAggregate";
import { fixedCategoryIds } from "./ledgerBudget";
import type { SplitLog } from "./splitPlan";

/** Same cap as MAX_CATEGORIES in src/utils/ledgerCategories.ts (and firestore.rules). */
export const MAX_LEDGER_CATEGORIES = 50;
/** Same cap as category names in src/utils/ledgerCategories.ts. */
export const MAX_CATEGORY_NAME = 20;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonthKey = (m: unknown): m is string => typeof m === "string" && MONTH_RE.test(m);

/**
 * ledgers/{child}.parentLink, written only by the linkSublog / unlinkSublog functions.
 * No parent id: members of the child who aren't in the parent mustn't learn it.
 */
export type ParentLink = {
  linkId: string;
  /** The parent's line for it (opaque: `sublog-{linkId}`). */
  categoryId: string;
  /** "YYYY-MM": the first month that rolls up. Earlier months stay in the child only. */
  since: string;
  linkedBy: string;
};

/** sublogLinks/{linkId}: the one record naming both ledgers. Server-only. */
export type SublogLink = ParentLink & {
  childId: string;
  parentId: string;
  /** Set when the link ended: its roll-ups are frozen (or removed, for later months). */
  endedAt?: unknown;
};

/**
 * A parent category's `sublog` marker. No child id, for the same reason. `unlinkedAt`
 * set: past months only, now frozen.
 */
export type SublogMarker = { linkId: string; linkedAt?: unknown; unlinkedAt?: unknown };

export type LinkableCategory = {
  id: string;
  name: string;
  order: number;
  archived?: boolean;
  sublog?: SublogMarker;
};

export type LinkableLedger = {
  id: string;
  title?: string;
  memberUids?: string[];
  categories?: LinkableCategory[];
  parentLink?: ParentLink;
  deleting?: boolean;
};

/**
 * A month's roll-up: the aggregate, how many entries fell on each day ("DD"), and the
 * counted authors' names (so the parent can show people who only spent in the sublog).
 */
export type RollupAggregate = MonthAggregate & {
  countByDay: { [day: string]: number };
  /** One-offs per day ("DD"), already in byDay; absent when there are none (see mergeRollups). */
  oneOffByDay?: { [day: string]: Amounts };
  /** One-offs per member, already in byMember, so graphs can leave them out by person too. */
  oneOffByMember?: { [uid: string]: Amounts };
  /**
   * Spending in the sublog's own fixed categories (one-offs not included), per day and per
   * member, already in byDay and byMember; its total is sublogFixedByCategory. Absent when
   * there's none.
   */
  fixedByDay?: { [day: string]: Amounts };
  fixedByMember?: { [uid: string]: Amounts };
  /**
   * Set on every roll-up worked out with the sublog's fixed categories (Dec 2026 on), so
   * an older one, whose fixed costs still count as everyday spending in the parent, can
   * be told from one with none (isStaleRollup, backfill-sublog-fixed.ts).
   */
  fixedSplit: true;
  names: { [uid: string]: string };
};

export type RollupDoc = RollupAggregate & {
  month: string;
  linkId: string;
  categoryId: string;
  /** Set when the link ended: the month keeps its totals and is never rebuilt. */
  frozen?: boolean;
};

export const rollupDocId = (month: string, linkId: string) => `${month}__${linkId}`;

/** The parent's line for a link. Opaque, like the link id it's made from. */
export const linkedCategoryId = (linkId: string) => `sublog-${linkId}`;

const monthOfMs = (ms: number) => new Date(ms).toISOString().slice(0, 7);

/**
 * The latest month that is "now" somewhere on Earth (UTC+14 is the furthest ahead).
 * Ending a link keeps (freezes) months up to this one and drops later ones: those only
 * hold future-dated entries, which are no longer counted once the link has ended.
 */
export const latestCurrentMonth = (nowMs: number): string => monthOfMs(nowMs + 14 * 3600_000);

/** The categories that are (or were) sublogs, i.e. whether this ledger may have roll-ups. */
export const hasSublogCategories = (categories: unknown): boolean =>
  Array.isArray(categories) &&
  categories.some((c) => !!c && typeof c === "object" && "sublog" in c && !!c.sublog);

/** A category linked to a sublog right now (not unlinked). */
export const isActiveSublog = (c: Pick<LinkableCategory, "sublog">): boolean =>
  !!c.sublog && !c.sublog.unlinkedAt;

/**
 * Aggregate one child month for the parent: only the spending of people also in the
 * parent, all filed under the parent's linked category. A split expense brings each such
 * member's share of it, whoever paid (memberEffects, with the child's split settings in
 * `childLog`). What was spent in the child's own fixed categories (`childFixedIds`,
 * fixedCategoryIds of the child) is kept apart, as one-offs are: the parent's line is one
 * category, so only the roll-up can say how much of it was fixed. A one-off in a fixed
 * category counts as a one-off only.
 */
export const rollupFor = (
  entries: ReadonlyArray<Partial<AggregatableEntry> & { authorName?: unknown }>,
  parentMemberUids: ReadonlyArray<string>,
  categoryId: string,
  childFixedIds: ReadonlySet<string> = new Set(),
  childLog: SplitLog | null = null,
): RollupAggregate => {
  const members = new Set(parentMemberUids);
  const options = { log: childLog, members };
  // A sublog's income and its payments (split costs: loans and paybacks) are its own:
  // only its spending (refunds netted) rolls up, and only what's a parent member's.
  const inParent = entries
    .filter((e) => !isIncome(e) && !isPayment(e))
    .filter(
      (e) =>
        isAggregatable(e) &&
        memberEffects(e, childLog).some(([uid, n]) => members.has(uid) && n !== 0),
    );
  const fixed = aggregateMonth(
    inParent.filter(
      (e) => typeof e.categoryId === "string" && childFixedIds.has(e.categoryId) && !isOneOff(e),
    ),
    options,
  );
  const counted = inParent.map((e) => ({ ...e, categoryId }));
  const countByDay: { [day: string]: number } = {};
  const names: { [uid: string]: string } = {};
  for (const e of counted) {
    const { authorName } = e;
    if (!isAggregatable(e)) continue;
    const day = e.date.slice(8, 10);
    countByDay[day] = (countByDay[day] ?? 0) + 1;
    if (typeof authorName === "string" && authorName && members.has(e.authorUid))
      names[e.authorUid] = authorName;
  }
  // Every entry is under the one category, so byDayCategory would only repeat byDay: the
  // parent's merge files byDay under it (mergeRollups), less the one-offs, kept apart.
  const { byDayCategory, ...aggregate } = aggregateMonth(counted, options);
  const oneOffByDay: { [day: string]: Amounts } = {};
  for (const [day, lines] of Object.entries(byDayCategory ?? {})) {
    if (lines[ONE_OFF_LINE]) oneOffByDay[day] = lines[ONE_OFF_LINE];
  }
  const oneOffByMember: { [uid: string]: Amounts } = {};
  for (const e of counted) {
    if (!isAggregatable(e) || !isOneOff(e)) continue;
    for (const [uid, n] of memberEffects(e, childLog)) {
      if (!members.has(uid)) continue;
      addAmounts((oneOffByMember[uid] = oneOffByMember[uid] ?? {}), { [e.currency]: n });
    }
  }
  return {
    ...aggregate,
    countByDay,
    names,
    fixedSplit: true,
    ...(Object.keys(oneOffByDay).length ? { oneOffByDay } : {}),
    ...(Object.keys(oneOffByMember).length ? { oneOffByMember } : {}),
    ...(Object.keys(fixed.totals).length
      ? {
          sublogFixedByCategory: { [categoryId]: fixed.totals },
          fixedByDay: fixed.byDay,
          fixedByMember: fixed.byMember,
        }
      : {}),
  };
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const addAmounts = (into: Amounts, from: Amounts | undefined) => {
  for (const [currency, amount] of Object.entries(from ?? {})) {
    if (typeof amount !== "number" || !isFinite(amount)) continue;
    into[currency] = round2((into[currency] ?? 0) + amount);
  }
};

const addBuckets = (
  into: { [key: string]: Amounts },
  from: { [key: string]: Amounts } | undefined,
) => {
  for (const [key, amounts] of Object.entries(from ?? {})) {
    addAmounts((into[key] = into[key] ?? {}), amounts);
  }
};

export type MergedMonth = MonthAggregate & {
  /** Entries that came in from sublogs, per linked category. Not in entryCount. */
  rolledUp: { [categoryId: string]: number };
};

/**
 * The parent's month: its own aggregate plus every roll-up for the month. `entryCount`
 * stays the parent's own entries; sublog entries are counted in `rolledUp`.
 */
export const mergeRollups = (
  own: MonthAggregate,
  rollups: ReadonlyArray<Partial<RollupDoc>>,
): MergedMonth => {
  const merged: MergedMonth = {
    entryCount: own.entryCount,
    totals: { ...own.totals },
    byCategory: Object.fromEntries(Object.entries(own.byCategory).map(([k, v]) => [k, { ...v }])),
    byMember: Object.fromEntries(Object.entries(own.byMember).map(([k, v]) => [k, { ...v }])),
    byDay: Object.fromEntries(Object.entries(own.byDay).map(([k, v]) => [k, { ...v }])),
    // Income stays the parent's own: roll-ups carry spending only (see rollupFor).
    ...(own.income ? { income: { ...own.income } } : {}),
    // Payments stay the parent's own too, as roll-ups never carry any.
    ...(own.paymentsByDay ? { paymentsByDay: own.paymentsByDay } : {}),
    ...(own.oneOffByCategory
      ? {
          oneOffByCategory: Object.fromEntries(
            Object.entries(own.oneOffByCategory).map(([k, v]) => [k, { ...v }]),
          ),
        }
      : {}),
    rolledUp: {},
  };
  const byDayCategory = Object.fromEntries(
    Object.entries(own.byDayCategory ?? {}).map(([day, cats]) => [
      day,
      Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, { ...v }])),
    ]),
  );
  for (const r of rollups) {
    if (!r.categoryId || !r.entryCount) continue;
    addAmounts(merged.totals, r.totals);
    addBuckets(merged.byCategory, r.byCategory);
    addBuckets(merged.byMember, r.byMember);
    addBuckets(merged.byDay, r.byDay);
    // Each roll-up's days go under its line in the parent, its one-offs and fixed costs
    // under theirs.
    if (r.oneOffByCategory) {
      addBuckets((merged.oneOffByCategory = merged.oneOffByCategory ?? {}), r.oneOffByCategory);
    }
    if (r.sublogFixedByCategory) {
      addBuckets(
        (merged.sublogFixedByCategory = merged.sublogFixedByCategory ?? {}),
        r.sublogFixedByCategory,
      );
    }
    for (const [day, amounts] of Object.entries(r.byDay ?? {})) {
      const oneOff = r.oneOffByDay?.[day];
      const fixed = r.fixedByDay?.[day];
      const everyday: Amounts = { ...amounts };
      for (const apart of [oneOff, fixed]) {
        for (const [currency, n] of Object.entries(apart ?? {})) {
          everyday[currency] = round2((everyday[currency] ?? 0) - n);
        }
      }
      addBuckets((byDayCategory[day] = byDayCategory[day] ?? {}), {
        [r.categoryId]: everyday,
        ...(oneOff ? { [ONE_OFF_LINE]: oneOff } : {}),
        ...(fixed ? { [SUBLOG_FIXED_LINE]: fixed } : {}),
      });
    }
    merged.rolledUp[r.categoryId] = (merged.rolledUp[r.categoryId] ?? 0) + r.entryCount;
  }
  if (Object.keys(byDayCategory).length) merged.byDayCategory = byDayCategory;
  return merged;
};

/**
 * A live roll-up from before roll-ups split out the sublog's fixed costs (no fixedSplit):
 * the parent counts those as everyday spending until it's rebuilt. Frozen ones (ended
 * links) are never rebuilt, so they're not stale, just as they were.
 */
export const isStaleRollup = (doc: { fixedSplit?: unknown; frozen?: unknown }): boolean =>
  doc.fixedSplit !== true && doc.frozen !== true;

/**
 * Whether a ledger update changes what its parent counts as fixed (rollupFor's
 * childFixedIds): it's a sublog (`parentLink`) and its fixed categories (fixedCategoryIds,
 * defaults and archived ones included) aren't the same set. A rename, a budget or a new
 * plain category doesn't; marking one fixed, unmarking one, or adding a default fixed
 * one (housing) does.
 */
export const sublogFixedChanged = (
  before: { categories?: unknown } | undefined,
  after: { categories?: unknown; parentLink?: unknown } | undefined,
): boolean => {
  if (!after?.parentLink) return false;
  const ids = (doc: { categories?: unknown } | undefined) =>
    fixedCategoryIds(
      Array.isArray(doc?.categories)
        ? (doc.categories as Parameters<typeof fixedCategoryIds>[0])
        : [],
    );
  const a = ids(before);
  const b = ids(after);
  return a.size !== b.size || [...a].some((id) => !b.has(id));
};

export type LinkError =
  | "same-log"
  | "not-member"
  | "deleting"
  | "personal-child"
  | "child-already-linked"
  | "child-is-parent"
  | "parent-is-sublog"
  | "too-many-categories";

/** Why `child` can't become a sublog of `parent` for this caller, or null if it can. */
export const validateLink = ({
  parent,
  child,
  callerUid,
}: {
  parent: LinkableLedger;
  child: LinkableLedger;
  callerUid: string;
}): LinkError | null => {
  if (parent.id === child.id) return "same-log";
  if (!parent.memberUids?.includes(callerUid) || !child.memberUids?.includes(callerUid)) {
    return "not-member";
  }
  if (parent.deleting || child.deleting) return "deleting";
  // A personal log is everyone's top level; it can be a parent, never a sublog.
  if (child.id.startsWith("personal-")) return "personal-child";
  if (child.parentLink) return "child-already-linked";
  // One level only: a sublog has no sublogs, and a parent is never itself a sublog.
  if ((child.categories ?? []).some(isActiveSublog)) return "child-is-parent";
  if (parent.parentLink) return "parent-is-sublog";
  if ((parent.categories ?? []).length >= MAX_LEDGER_CATEGORIES) return "too-many-categories";
  return null;
};

export const LINK_ERROR_MESSAGES: Record<LinkError, string> = {
  "same-log": "A log can't be its own sublog.",
  "not-member": "You need to be a member of both logs.",
  deleting: "One of these logs is being deleted.",
  "personal-child": "Your personal log can't be a sublog.",
  "child-already-linked": "This log is already part of another log.",
  "child-is-parent": "This log has sublogs of its own, so it can't be a sublog.",
  "parent-is-sublog": "That log is itself a sublog.",
  "too-many-categories": "That log already has the most categories it can hold.",
};

/** The linked category's name: what the user typed, else the child's title, trimmed. */
export const linkedCategoryName = (name: unknown, childTitle: string | undefined): string => {
  const chosen = typeof name === "string" && name.trim() ? name.trim() : (childTitle ?? "").trim();
  return (chosen || "sublog").slice(0, MAX_CATEGORY_NAME);
};

/**
 * The parent's categories with the linked one added at the end of the active list, under
 * an id made from the (new, random) link id.
 */
export const addLinkedCategory = (
  categories: ReadonlyArray<LinkableCategory>,
  {
    linkId,
    name,
    linkedAt,
  }: {
    linkId: string;
    name: string;
    linkedAt: unknown;
  },
): { categories: LinkableCategory[]; categoryId: string } => {
  const categoryId = linkedCategoryId(linkId);
  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);
  const added: LinkableCategory = {
    id: categoryId,
    name,
    order: 0,
    sublog: { linkId, linkedAt },
  };
  const next = [...active, added, ...archived].map((c, order) => ({ ...c, order }));
  return { categories: next, categoryId };
};

/** The parent's categories with this link's line marked as ended. */
export const markCategoryUnlinked = (
  categories: ReadonlyArray<LinkableCategory>,
  linkId: string,
  unlinkedAt: unknown,
): LinkableCategory[] =>
  categories.map((c) =>
    c.sublog?.linkId === linkId && !c.sublog.unlinkedAt
      ? { ...c, sublog: { ...c.sublog, unlinkedAt } }
      : c,
  );

/** The months a link covers, from a child's month keys. */
export const monthsSince = (months: ReadonlyArray<string>, since: string): string[] =>
  months.filter((m) => isMonthKey(m) && m >= since).sort();

export type LinkRequest = {
  childId: string;
  parentId: string;
  name?: string;
  since: string;
};

export const parseLinkRequest = (data: unknown): LinkRequest | null => {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.childId !== "string" || !d.childId) return null;
  if (typeof d.parentId !== "string" || !d.parentId) return null;
  if (!isMonthKey(d.since)) return null;
  if (d.name !== undefined && typeof d.name !== "string") return null;
  return {
    childId: d.childId,
    parentId: d.parentId,
    since: d.since,
    ...(typeof d.name === "string" ? { name: d.name } : {}),
  };
};

/** People whose spending in the sublog counts in the parent: members of both logs. */
export const countedUids = (
  childUids: ReadonlyArray<string> | undefined,
  parentUids: ReadonlyArray<string> | undefined,
): string[] => {
  const parent = new Set(parentUids ?? []);
  return [...new Set(childUids ?? [])].filter((uid) => parent.has(uid));
};

/**
 * Who a membership change starts counting: in both logs after it, not before. They're
 * told (a `sublog_counted` notification), since their spending now shows in a log whose
 * other members may not be in the sublog.
 */
export const newlyCountedUids = (
  before: { child?: ReadonlyArray<string>; parent?: ReadonlyArray<string> },
  after: { child?: ReadonlyArray<string>; parent?: ReadonlyArray<string> },
): string[] => {
  const was = new Set(countedUids(before.child, before.parent));
  return countedUids(after.child, after.parent).filter((uid) => !was.has(uid));
};

/**
 * One per link. A new link gets a new notice (so it's pushed and emailed like any new
 * one), and the writer removes the recipient's notice from an earlier link between the
 * same two logs, so they don't stack.
 */
export const sublogCountedNotificationId = (linkId: string) => `sublog_counted_${linkId}`;

/** A link request to end: by link id, which members of either log can see. */
export const parseUnlinkRequest = (data: unknown): { linkId: string } | null => {
  const linkId = (data as { linkId?: unknown } | null)?.linkId;
  return typeof linkId === "string" && /^[A-Za-z0-9]{1,40}$/.test(linkId) ? { linkId } : null;
};

/**
 * What ending a link does to its months: the ones up to `horizon` (see latestCurrentMonth)
 * that have a roll-up or entries in the sublog are kept, rebuilt from those entries and
 * frozen; roll-ups after it are dropped. Reads only what's there, so an interrupted
 * clean-up can simply run again.
 */
export const planLinkCleanup = ({
  rollupMonths,
  entryMonths,
  since,
  horizon,
}: {
  rollupMonths: ReadonlyArray<string>;
  entryMonths: ReadonlyArray<string>;
  since: string;
  horizon: string;
}): { keep: string[]; drop: string[] } => {
  const all = [...new Set([...rollupMonths, ...entryMonths])].sort();
  return {
    keep: all.filter((m) => m >= since && m <= horizon),
    drop: [...new Set(rollupMonths)].filter((m) => m > horizon).sort(),
  };
};
