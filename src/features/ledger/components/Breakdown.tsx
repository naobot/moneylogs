import cx from "classnames";

import Disclosure from "@/components/Disclosure";
import { LedgerCategory } from "@/types/ledger";
import { categoryBarSegments, Share } from "@/utils/ledgerStats";
import { monthName } from "@/features/ledger/buddy/monthReview";
import { SublogMark } from "@/features/ledger/sublogs/SublogName";

type BreakdownProps = {
  /** Remembers whether it's open on this device. */
  id: string;
  /** Open until folded: the aside has room for it, a phone doesn't. */
  defaultOpen?: boolean;
  month: string;
  /** This month's spending by category, largest first (categoryShares). */
  shares: ReadonlyArray<Share>;
  categories: ReadonlyArray<LedgerCategory>;
  /** Linked categories (sublogs) get the box-in-box mark instead of a swatch. */
  sublogs?: ReadonlyMap<string, unknown>;
  /** The muted note at the right: how many lines (folded, on phones) or the month. */
  note?: "count" | "month";
};

const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Where the month went, behind [+] (2026-11 audit): one line per category in the meter's
 * fills, then the rest grouped. It is the meter's key, so it lists exactly its segments.
 * Names are the owner's and can be any length: they're cut short, with the full name in
 * the tooltip.
 */
export const Breakdown = ({
  id,
  defaultOpen = false,
  month,
  shares,
  categories,
  sublogs,
  note = "month",
}: BreakdownProps) => {
  const { top, rest } = categoryBarSegments(shares, categories);
  const lines = [
    ...top.map((s, i) => ({ id: s.id, name: s.name, share: s.share, slot: String(i) })),
    ...(rest > 0 ? [{ id: "__rest", name: "other categories", share: rest, slot: "rest" }] : []),
  ];
  return (
    <Disclosure
      id={id}
      defaultOpen={defaultOpen}
      title="breakdown"
      note={note === "count" ? `${lines.length} lines` : monthName(month)}
      className="Breakdown"
    >
      <ul className="Breakdown__list">
        {lines.map((line) => (
          <li key={line.id} className="Breakdown__line">
            {sublogs?.has(line.id) ? (
              <SublogMark className="Breakdown__swatch" />
            ) : (
              <span
                className={cx("Breakdown__swatch", `chart-fill-${line.slot}`)}
                aria-hidden="true"
              />
            )}
            <span
              className={cx("Breakdown__name", { "keep-case": line.id !== "__rest" })}
              title={line.name}
            >
              {sublogs?.has(line.id) && (
                <span className="SublogName__glyph" aria-hidden="true">
                  ↳{" "}
                </span>
              )}
              {line.name}
            </span>
            <strong className="Breakdown__share">{pct(line.share)}</strong>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
};

export default Breakdown;
