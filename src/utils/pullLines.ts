import { CurrencyAmounts, Ledger, LedgerEntry } from "@/types/ledger";
import { Currency, LogPost } from "@/types/user";
import { formatAmount, orderedCurrencies, sumByCurrency } from "@/utils/ledgerEntries";
import { categoryEmoji } from "@/utils/ledgerCategories";
import {
  SplitLog,
  defaultParts,
  entryShares,
  inSplitScope,
  splitLogOf,
  storedParts,
} from "@/utils/split";

/**
 * Pulling your own financial-log spending into a social post.
 *
 * It's a one-time copy: the chosen entries become ordinary markdown lines in the post
 * (which the author can reword, reorder or delete) and their totals are added to the
 * post's amount rows. Nothing links back to the ledger except the pull keys in
 * `pulledEntryIds`, kept only to grey out entries already pulled. Never ledger ids:
 * posts are public and a ledger id is enough to join a ledger.
 */

/**
 * `amount` is what the entry cost the puller: the whole of it, or for a split expense
 * their share, with the whole in `of`.
 */
export type PullEntry = Pick<LedgerEntry, "amount" | "currency" | "note"> & {
  /** The entry's pull key (see `pullKey`), not its document id. */
  id: string;
  /** A split expense's whole amount, when `amount` is only the puller's share of it. */
  of?: number;
  categoryName: string;
  /** The category's emoji, when it has one. */
  categoryEmoji?: string;
};

export type PullGroup = {
  ledgerId: string;
  title: string;
  entries: PullEntry[];
};

export type LogSelection = "all" | "some" | "none";

const UNCATEGORISED = "uncategorised";

/**
 * What an entry cost `uid`, to pull into a post, or null when it cost them nothing.
 *
 * A post's amounts are the author's share of what things cost, so that a social log's
 * members add up to what was spent: a dinner one member paid and split with another
 * shows half in each one's post. So:
 * - an expense their log splits (a stored split, or the log's default while splitting
 *   is on, as the balances read it): their share, whoever paid, the whole in `of`;
 * - anything else: the whole amount, if they paid it themselves (a cost a person without
 *   an account paid and nobody split is no one's here);
 * - money in (refunds, income) and payments between people (paying back a share isn't
 *   a new purchase): nothing (PR #420 review).
 */
export const pullShare = (
  log: SplitLog,
  e: LedgerEntry,
  uid: string,
): { amount: number; of?: number } | null => {
  if (e.kind === "credit" || e.kind === "payment") return null;
  if (!(typeof e.amount === "number" && e.amount > 0)) return null;
  if (inSplitScope(log.split, e)) {
    const parts = storedParts(e) ?? (log.split?.on === true ? defaultParts(log, e) : null);
    if (parts) {
      const share = entryShares(e.amount, parts, e.currency)[uid] ?? 0;
      if (share <= 0) return null;
      return share < e.amount ? { amount: share, of: e.amount } : { amount: e.amount };
    }
  }
  return e.authorUid === uid && typeof e.paidBy !== "string" ? { amount: e.amount } : null;
};

/**
 * An entry's identity for pulling: its document id qualified by its ledger, since the
 * same CSV row imported into two logs gets the same document id in both. Hashed, so a
 * public post's `pulledEntryIds` never reveal the ledger id (cyrb53, 53 bits: plenty
 * against collisions among one author's entries, and not reversible to a ledger id).
 */
export const pullKey = (ledgerId: string, entryId: string): string => {
  const text = `${ledgerId}/${entryId}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `p${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
};

/**
 * Text from a ledger (a note, a category or log name, possibly another member's) shown
 * as itself, not as markdown: no images, links or HTML loading before the author posts.
 */
export const escapeMarkdown = (text: string): string =>
  text
    .replace(/[\\`*_{}[\]()<>#+!|~]/g, "\\$&")
    .replace(/\s+/g, " ")
    .trim();

/**
 * What a ledger's entries on a day cost `uid` (pullShare; the rest left out), with
 * category names (and emoji) resolved, newest-added order kept. The emoji is checked
 * again here: another member's write could hold any text.
 */
export const toPullGroup = (
  ledger: Pick<Ledger, "id" | "title" | "categories" | "split" | "memberUids" | "people">,
  entries: ReadonlyArray<LedgerEntry>,
  uid: string,
): PullGroup => {
  const byId = new Map(ledger.categories.map((c) => [c.id, c]));
  const log = splitLogOf(ledger);
  return {
    ledgerId: ledger.id,
    title: ledger.title,
    entries: entries.flatMap((entry) => {
      const cost = pullShare(log, entry, uid);
      if (!cost) return [];
      const { id, currency, note, categoryId } = entry;
      const category = byId.get(categoryId);
      const emoji = category?.emoji && categoryEmoji(category.emoji);
      return [
        {
          id: pullKey(ledger.id, id),
          amount: cost.amount,
          ...(cost.of !== undefined ? { of: cost.of } : {}),
          currency,
          ...(note ? { note } : {}),
          categoryName: category?.name ?? UNCATEGORISED,
          ...(emoji ? { categoryEmoji: emoji } : {}),
        },
      ];
    }),
  };
};

/** Everything ticked except entries already pulled into one of your posts. */
export const initialSelection = (
  groups: ReadonlyArray<PullGroup>,
  alreadyPulled: ReadonlySet<string>,
): Set<string> =>
  new Set(groups.flatMap((g) => g.entries.map((e) => e.id)).filter((id) => !alreadyPulled.has(id)));

export const logSelection = (group: PullGroup, selected: ReadonlySet<string>): LogSelection => {
  const ticked = group.entries.filter((e) => selected.has(e.id)).length;
  return ticked === 0 ? "none" : ticked === group.entries.length ? "all" : "some";
};

/** The log's own checkbox: a fully ticked log unticks; otherwise every entry ticks. */
export const toggleLog = (group: PullGroup, selected: ReadonlySet<string>): Set<string> => {
  const next = new Set(selected);
  const untick = logSelection(group, selected) === "all";
  for (const { id } of group.entries) {
    if (untick) next.delete(id);
    else next.add(id);
  }
  return next;
};

export const toggleEntry = (id: string, selected: ReadonlySet<string>): Set<string> => {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

const chosen = (groups: ReadonlyArray<PullGroup>, selected: ReadonlySet<string>) =>
  groups
    .map((g) => ({ ...g, entries: g.entries.filter((e) => selected.has(e.id)) }))
    .filter((g) => g.entries.length > 0);

export const selectedTotals = (
  groups: ReadonlyArray<PullGroup>,
  selected: ReadonlySet<string>,
): CurrencyAmounts => sumByCurrency(chosen(groups, selected).flatMap((g) => g.entries));

export const selectedIds = (
  groups: ReadonlyArray<PullGroup>,
  selected: ReadonlySet<string>,
): string[] => chosen(groups, selected).flatMap((g) => g.entries.map((e) => e.id));

/** "my share of 3,000 JPY" for a split expense, else nothing. */
export const shareLabel = ({ of, currency }: Pick<PullEntry, "of" | "currency">): string | null =>
  of !== undefined ? `my share of ${formatAmount(of, currency)}` : null;

/** "🍜 food", or "food" when the category has no emoji; as the log shows it. */
export const categoryLabel = ({ categoryName, categoryEmoji }: PullEntry): string =>
  categoryEmoji ? `${categoryEmoji} ${categoryName}` : categoryName;

/**
 * "- ramen · 🍜 food — 1,200 JPY", or "- 🍜 food — 1,200 JPY" when there's no note (the
 * emoji only when the category has one); a split expense adds "· my share of 3,000 JPY"
 * before the dash. The em dash marks the line as pulled: the calculator counts only the
 * amount after it, so a note like "paid $5", or the whole of a split, isn't counted again.
 */
export const entryLine = (entry: PullEntry): string =>
  `- ${[entry.note, categoryLabel(entry), shareLabel(entry)]
    .filter(Boolean)
    .map((t) => escapeMarkdown(t!))
    .join(" · ")} — ${formatAmount(entry.amount, entry.currency)}`;

/**
 * The markdown inserted into the post: a bold line per log, then a list line per
 * entry. Amounts use the "1,200 JPY" form the editor's calculator reads.
 */
export const buildPulledMarkdown = (
  groups: ReadonlyArray<PullGroup>,
  selected: ReadonlySet<string>,
): string =>
  chosen(groups, selected)
    .map((g) => [`**${escapeMarkdown(g.title)}**`, ...g.entries.map(entryLine)].join("\n"))
    .join("\n\n");

/** Put pulled lines into the post body: appended after a blank line, or alone. */
export const appendPulled = (content: string, markdown: string): string =>
  content.trim() === "" ? markdown : `${content.replace(/\s+$/, "")}\n\n${markdown}`;

/** Pull keys already pulled into the given author's posts. */
export const pulledIdsIn = (
  posts: ReadonlyArray<Pick<LogPost, "author"> & { pulledEntryIds?: string[] }>,
  authorDocId: string | undefined,
): Set<string> =>
  new Set(
    authorDocId
      ? posts.filter((p) => p.author?.id === authorDocId).flatMap((p) => p.pulledEntryIds ?? [])
      : [],
  );

type Row = { currency: Currency; amount: number };

/**
 * Add pulled totals into the editor's amount rows: onto a row in the same currency, or
 * as a new row. A lone untouched row (0, in a currency nothing was pulled in) is
 * replaced rather than left as a 0 primary.
 */
export const mergeIntoRows = (rows: ReadonlyArray<Row>, totals: CurrencyAmounts): Row[] => {
  const pulled = orderedCurrencies(totals);
  if (pulled.length === 0) return [...rows];
  const base =
    rows.length === 1 && rows[0].amount === 0 && totals[rows[0].currency] === undefined
      ? []
      : rows.map((r) => ({ ...r }));
  for (const currency of pulled) {
    const add = totals[currency]!;
    const row = base.find((r) => r.currency === currency);
    if (row) row.amount = Math.round((row.amount + add) * 100) / 100;
    else base.push({ currency, amount: add });
  }
  return base;
};
