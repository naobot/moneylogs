import { createPortal } from "react-dom";
import Disclosure from "@/components/Disclosure";

type StatsInsightsProps = {
  /** One sentence each, already worded. */
  items: ReadonlyArray<string>;
  /** The aside on medium and wide screens: the insights go there, open. */
  aside: HTMLElement | null;
};

/**
 * What stands out this month or period (2026-11 audit): a [-] disclosure, open until the
 * person folds it (remembered per device): inline on phones, in the aside on wider
 * screens.
 */
export const StatsInsights = ({ items, aside }: StatsInsightsProps) => {
  if (items.length === 0) return null;
  const block = (inAside: boolean) => (
    <Disclosure
      id={inAside ? "stats-insights-aside" : "stats-insights"}
      defaultOpen
      title="insights"
      className="StatsInsights"
    >
      <ul className="StatsInsights__list">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </Disclosure>
  );
  return aside ? createPortal(block(true), aside) : block(false);
};

export default StatsInsights;
