import cx from "classnames";

import { Currency } from "@/types/user";
import { LedgerCategory } from "@/types/ledger";
import { categoryBarSegments, Share } from "@/utils/ledgerStats";

const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * A monochrome stacked bar: largest categories as distinct fills (drawn in the order set
 * in the Categories panel), the rest grouped at the end.
 */
export const CategoryBar = ({
  shares,
  currency,
  categories,
  sublogs,
}: {
  shares: Share[];
  currency: Currency;
  categories: ReadonlyArray<LedgerCategory>;
  /** Linked categories get the box-in-box mark on their segment. */
  sublogs?: ReadonlyMap<string, unknown>;
}) => {
  const { top, rest } = categoryBarSegments(shares, categories);
  const segments =
    rest > 0 ? [...top, { id: "__rest", name: "Other", share: rest, amount: 0 }] : top;
  const summary = top.map((s) => `${s.name} ${pct(s.share)}`).join(", ");
  return (
    <span
      className="LedgerStats__bar"
      role="img"
      aria-label={`${currency} by category: ${summary}${rest > 0 ? `, others ${pct(rest)}` : ""}`}
    >
      {segments.map((s, i) => (
        <span
          key={s.id}
          className={cx(
            `LedgerStats__bar__seg LedgerStats__bar__seg--${s.id === "__rest" ? "rest" : i}`,
            { "LedgerStats__bar__seg--sublog": sublogs?.has(s.id) },
          )}
          style={{ width: pct(s.share) }}
          title={`${s.name} ${pct(s.share)}`}
        />
      ))}
    </span>
  );
};

export default CategoryBar;
