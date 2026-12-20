/**
 * Arranges a user's logs for the Home dashboard:
 *  - now:      ongoing social groups (ending soonest first), then groups that ended for
 *              everyone in the last JUST_ENDED_DAYS (most recent first: their summary
 *              is new), then financial logs (which never end; newest first, as
 *              useGetMyLedgers sorts them)
 *  - upcoming: groups not started yet, starting soonest first
 *  - recent:   the few most recently ended groups after those; the full history lives
 *              on /me
 * Logs the user archived are left out entirely. A sublog sits under its parent when the
 * parent is on the dashboard too; otherwise (a parent they're not in, or archived) it's a
 * card of its own.
 *
 * The order deliberately ignores new-activity counts: they arrive a moment after the
 * page renders, and re-sorting then would make cards jump under the user's cursor.
 */
import type { Dayjs } from "dayjs";
import dayjs from "./configuredDayjs";
import { absoluteEnd, partitionByTime, personalEnd, personalStart } from "./groupBoundaries";
import { ArchivedLogsMap, partitionArchived } from "./archivedLogs";
import { formatDate } from "./dateFormat";
import { socialLogDay } from "./socialStatus";
import { budgetSummary } from "./ledgerStats";
import { formatAmount, orderedCurrencies } from "./ledgerEntries";
import { fixedCategoryIds, totalsLessFixed } from "../../functions/src/ledgerBudget";
import type { Currency, Group } from "@/types/user";
import type { CurrencyAmounts, Ledger, LedgerMonth } from "@/types/ledger";

export const RECENT_LIMIT = 3;

/**
 * How long a social log stays among the "now" cards once it has ended for everyone
 * (absoluteEnd, when its summary opens), so the summary is easy to find.
 */
export const JUST_ENDED_DAYS = 3;

/** Whether a group ended for everyone, and so has its summary, within JUST_ENDED_DAYS. */
export const isJustEnded = (group: Group, now: Dayjs = dayjs()): boolean => {
  // In ms: a day diff would count the zone offset absoluteEnd carries (UTC-12).
  const since = now.valueOf() - absoluteEnd(group).valueOf();
  return since >= 0 && since < JUST_ENDED_DAYS * 86_400_000;
};

export type DashboardItem =
  | {
      kind: "social";
      id: string;
      group: Group;
      /** Ended for everyone a moment ago (isJustEnded): its card points at the summary. */
      ended?: boolean;
    }
  | {
      kind: "financial";
      id: string;
      ledger: Ledger;
      /** Its sublogs the user is in, shown under it (in the parent's category order). */
      sublogs: Ledger[];
    };

export type Dashboard = {
  now: DashboardItem[];
  upcoming: Group[];
  recent: Group[];
  /** How many ended groups there are in total, so Home can say "see all N". */
  pastCount: number;
};

export const arrangeDashboard = ({
  groups,
  ledgers,
  user,
  now = dayjs(),
}: {
  groups: ReadonlyArray<Group>;
  ledgers: ReadonlyArray<Ledger>;
  user: { archivedLogs?: ArchivedLogsMap } | null | undefined;
  now?: Dayjs;
}): Dashboard => {
  // Same split and ordering as /me's My logs, so the two pages always agree.
  const { ongoing, upcoming, past } = partitionByTime(partitionArchived(groups, user).active, now);
  const activeLedgers = partitionArchived(ledgers, user).active;
  const { top, sublogsOf } = nestSublogs(activeLedgers);
  // past is most recently ended first, so the just-ended ones lead it.
  const justEnded = past.filter((group) => isJustEnded(group, now));
  const earlier = past.slice(justEnded.length);

  return {
    now: [
      ...ongoing.map((group) => ({ kind: "social" as const, id: group.id, group })),
      ...justEnded.map((group) => ({ kind: "social" as const, id: group.id, group, ended: true })),
      ...top.map((ledger) => ({
        kind: "financial" as const,
        id: ledger.id,
        ledger,
        sublogs: sublogsOf.get(ledger.id) ?? [],
      })),
    ],
    upcoming,
    recent: earlier.slice(0, RECENT_LIMIT),
    // Every ended group, just-ended ones too: /me lists them all as past.
    pastCount: past.length,
  };
};

/**
 * Split ledgers into the top level and each parent's sublogs. A sublog nests only when
 * its parent is in the list; its siblings follow the parent's category order.
 */
export const nestSublogs = (
  ledgers: ReadonlyArray<Ledger>,
): { top: Ledger[]; sublogsOf: Map<string, Ledger[]> } => {
  // A sublog names only its link; its parent is the listed log whose line has that link.
  const parentOfLink = new Map<string, string>();
  for (const ledger of ledgers) {
    for (const c of ledger.categories ?? []) {
      if (c.sublog && !c.sublog.unlinkedAt) parentOfLink.set(c.sublog.linkId, ledger.id);
    }
  }
  const sublogsOf = new Map<string, Ledger[]>();
  const top: Ledger[] = [];
  for (const ledger of ledgers) {
    const parentId = ledger.parentLink && parentOfLink.get(ledger.parentLink.linkId);
    if (parentId) {
      sublogsOf.set(parentId, [...(sublogsOf.get(parentId) ?? []), ledger]);
    } else {
      top.push(ledger);
    }
  }
  for (const parent of top) {
    const kids = sublogsOf.get(parent.id);
    if (!kids) continue;
    const order = new Map((parent.categories ?? []).map((c) => [c.id, c.order]));
    const rank = (l: Ledger) => order.get(l.parentLink!.categoryId) ?? Infinity;
    kids.sort((a, b) => rank(a) - rank(b));
  }
  return { top, sublogsOf };
};

/**
 * The timing line on a group's card, in the viewer's own timezone:
 * "ends in 3 days", "starts in 2 weeks", "ended 5 Jun 2024", or "posting closed" for
 * the hours when the viewer's day is over but later timezones are still logging.
 */
export const groupTiming = (
  group: Group,
  stage: "ongoing" | "upcoming" | "past",
  timezone: string | null | undefined,
  now: Dayjs = dayjs(),
): string => {
  if (stage === "upcoming") return `starts ${personalStart(group, timezone).from(now)}`;
  if (stage === "past")
    return `ended ${formatDate(personalEnd(group, timezone), { weekday: false })}`;
  const end = personalEnd(group, timezone);
  return end.isAfter(now) ? `ends ${end.from(now)}` : "posting closed";
};

/**
 * The small line over a social log's card on Home (2026-11 audit, S5): "social · day 3
 * of 7", in the viewer's own days; "social · posting closed" once their window is over
 * while later timezones are still logging; "social · summary ready" once it has ended
 * for everyone (a just-ended card).
 */
export const socialCardKind = (
  group: Group,
  timezone: string | null | undefined,
  now: Dayjs = dayjs(),
): string => {
  if (!absoluteEnd(group).isAfter(now)) return "social · summary ready";
  // All three in the viewer's zone, so the days are theirs.
  const here = (d: Dayjs) => (timezone ? d.tz(timezone) : d);
  const start = here(personalStart(group, timezone));
  const end = here(personalEnd(group, timezone));
  if (!end.isAfter(now)) return "social · posting closed";
  const { day, total } = socialLogDay({ start, end, now: here(now) });
  return `social · day ${day} of ${total}`;
};

/**
 * The currency a financial log's month is told in on Home: its default currency when it
 * was used (or nothing was), else the first one spent.
 */
export const mainCurrency = (
  ledger: Pick<Ledger, "defaultCurrency">,
  totals: CurrencyAmounts,
): Currency => {
  const spentIn = orderedCurrencies(totals);
  return spentIn.length === 0 || spentIn.includes(ledger.defaultCurrency)
    ? ledger.defaultCurrency
    : spentIn[0];
};

/**
 * The fact beside a financial log's month total on Home: "62% of budget", "over budget",
 * or null without a budget in the month's main currency (mainCurrency). Like the log's
 * meter, it's the discretionary budget (fixed costs set aside, an unbudgeted one at last
 * month's cost: pass `previous` when needsLastMonth says so; one-offs never count).
 */
export const budgetFact = ({
  ledger,
  month,
  today,
  totals,
  byCategory,
  oneOffByCategory,
  sublogFixedByCategory,
  previous,
}: {
  ledger: Pick<Ledger, "categories" | "monthlyBudget" | "defaultCurrency">;
  month: string;
  today: string;
  totals: CurrencyAmounts;
  byCategory: Record<string, CurrencyAmounts>;
  /** One-offs, which no budget counts. */
  oneOffByCategory?: Record<string, CurrencyAmounts>;
  /** Sublogs' fixed costs, set aside like fixed categories. */
  sublogFixedByCategory?: Record<string, CurrencyAmounts>;
  /** Last month's summary, when needsLastMonth says the budget needs it. */
  previous?: Pick<LedgerMonth, "byCategory" | "oneOffByCategory" | "sublogFixedByCategory"> | null;
}): string | null => {
  const currency = mainCurrency(ledger, totals);
  const budget = budgetSummary({
    month,
    today,
    currency,
    agg: { byCategory, oneOffByCategory, sublogFixedByCategory },
    categories: ledger.categories ?? [],
    totals: ledger.monthlyBudget,
    previous,
  });
  if (!budget) return null;
  // As the log's own meter: the discretionary budget, fixed costs set aside.
  const { over, used } = budget.discretionary;
  return over ? "over budget" : `${Math.round(used * 100)}% of budget`;
};

/**
 * The smaller line under a financial log's month total on Home: what was spent outside
 * fixed costs (rent, bills) and one-offs so far, in the main currency (mainCurrency):
 * "45,210 JPY without fixed costs". Null when those took none of it, so the line would
 * only repeat the total.
 */
export const everydaySpent = ({
  ledger,
  totals,
  byCategory,
  oneOffByCategory,
  sublogFixedByCategory,
}: {
  ledger: Pick<Ledger, "categories" | "defaultCurrency">;
  totals: CurrencyAmounts;
  byCategory: Record<string, CurrencyAmounts>;
  oneOffByCategory?: Record<string, CurrencyAmounts>;
  /** Sublogs' fixed costs: fixed costs too. */
  sublogFixedByCategory?: Record<string, CurrencyAmounts>;
}): string | null => {
  const main = mainCurrency(ledger, totals);
  const spent = totals[main];
  if (spent === undefined) return null;
  const fixed = fixedCategoryIds(ledger.categories ?? []);
  const everyday =
    totalsLessFixed(totals, byCategory, fixed, oneOffByCategory, sublogFixedByCategory)[main] ?? 0;
  if (everyday === spent) return null;
  const hadFixed =
    [...fixed].some((id) => (byCategory[id]?.[main] ?? 0) !== 0) ||
    Object.values(sublogFixedByCategory ?? {}).some((a) => (a?.[main] ?? 0) !== 0);
  const hadOneOff = Object.values(oneOffByCategory ?? {}).some((a) => (a?.[main] ?? 0) !== 0);
  const without =
    hadFixed && hadOneOff ? "fixed costs and one-offs" : hadOneOff ? "one-offs" : "fixed costs";
  return `${formatAmount(everyday, main)} without ${without}`;
};

export const memberLabel = (count: number): string =>
  count <= 1 ? "just you" : `${count} members`;

/**
 * The financial logs for the top bar, in dashboard order, each sublog straight after its
 * parent (so it always sits to the parent's right). A sublog whose parent isn't listed
 * is an ordinary entry of its own.
 */
export const navLedgers = (
  now: ReadonlyArray<DashboardItem>,
): Array<{ ledger: Ledger; sublog: boolean }> =>
  now.flatMap((item) =>
    item.kind === "financial"
      ? [
          { ledger: item.ledger, sublog: false },
          ...item.sublogs.map((ledger) => ({ ledger, sublog: true })),
        ]
      : [],
  );
