import { Link } from "react-router-dom";

import { LedgerCategory } from "@/types/ledger";
import { LedgerView } from "@/utils/ledger";
import { isActiveSublog } from "@/utils/sublogs";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import cx from "classnames";
import { Period } from "@/utils/ledgerPeriods";
import { ledgerNavLinks } from "./ledgerNavLinks";
import { track } from "@/utils/analytics";
import { useLedgerTour } from "@/features/ledger/tour/LedgerTour";

type LedgerSidebarProps = {
  ledgerId: string;
  /** The log's categories: its live sublogs are listed under the periods. */
  categories?: ReadonlyArray<LedgerCategory>;
  view: LedgerView;
  period: Period;
  currentMonth: string;
  /** YYYY-MM-DD, to find this week. */
  today: string;
  /** When set and the log has no sublogs, a "+ sublog" item that calls it. */
  onAddSublog?: () => void;
  /** Offer the balances view (split costs on). */
  balances?: boolean;
};

const NO_CATEGORIES: ReadonlyArray<LedgerCategory> = [];

/**
 * The financial log's left column on medium and wide screens (2026-11 audit): the views,
 * the stats periods and the sublogs as joined stacks with no headings, 18px apart. Views
 * are the page's main choice (2px), periods and sublogs a sub-choice (1px). A parent log
 * lists its sublogs, each opening the sublog when you're in it; a log that could have
 * sublogs but has none gets a dashed "+ sublog" instead, so the idea is findable. Phones
 * use the entries | stats toggle under the title bar instead.
 */
export const LedgerSidebar = ({
  ledgerId,
  categories = NO_CATEGORIES,
  view,
  period,
  currentMonth,
  today,
  onAddSublog,
  balances,
}: LedgerSidebarProps) => {
  const { tip } = useLedgerTour();
  const sublogs = categories.filter(isActiveSublog);
  const sublogIds = useSublogLinks(categories);
  const { views, periods, activePeriod } = ledgerNavLinks({
    ledgerId,
    view,
    period,
    currentMonth,
    today,
    balances,
  });

  const item = (active: boolean, extra?: string) =>
    cx("LedgerSidebar__item", { "LedgerSidebar__item--active": active }, extra);

  return (
    <nav className="LedgerSidebar" aria-label="Log views">
      <div
        className="LedgerSidebar__stack LedgerSidebar__stack--views"
        role="group"
        aria-label="View"
      >
        {views.map((v) => (
          <Link
            key={v.id}
            className={item(view === v.id)}
            to={v.to}
            aria-current={view === v.id ? "page" : undefined}
          >
            {v.label}
            {v.id === "stats" && tip("stats")}
          </Link>
        ))}
      </div>
      <div className="LedgerSidebar__stack" role="group" aria-label="Period">
        {periods.map((p) => {
          const active = p.id === activePeriod;
          return (
            <Link
              key={p.id}
              className={item(active)}
              to={p.to}
              aria-current={active ? "true" : undefined}
              onClick={() => {
                if (!active) track("stats_period", { period: p.id });
              }}
            >
              {p.label}
            </Link>
          );
        })}
      </div>
      {sublogs.length > 0 && (
        <div className="LedgerSidebar__stack" role="group" aria-label="Sublogs">
          {sublogs.map((c) => {
            const childId = sublogIds.get(c.id);
            const label = (
              <>
                <span className="LedgerSidebar__glyph" aria-hidden="true">
                  ↳
                </span>{" "}
                <span className="LedgerSidebar__name keep-case">{c.name}</span>
              </>
            );
            return childId ? (
              <Link key={c.id} className={item(false)} to={`/l/${childId}`} title={c.name}>
                {label}
              </Link>
            ) : (
              // A sublog you're not in: its line counts here, but there's nothing to open.
              <span
                key={c.id}
                className={item(false, "LedgerSidebar__item--closed")}
                title="A sublog you're not a member of"
              >
                {label}
              </span>
            );
          })}
        </div>
      )}
      {sublogs.length === 0 && onAddSublog && (
        <div className="LedgerSidebar__stack" role="group" aria-label="Sublogs">
          <button
            type="button"
            className={item(false, "LedgerSidebar__item--add")}
            onClick={onAddSublog}
          >
            + sublog
          </button>
        </div>
      )}
    </nav>
  );
};

export default LedgerSidebar;
