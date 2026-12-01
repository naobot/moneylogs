import { ReactNode, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import RowButton from "@/components/RowButton";
import Menu, { MenuItem } from "@/components/Menu";
import Segmented from "@/components/Segmented";
import TitleBar from "@/components/TitleBar";
import PeriodNav from "./PeriodNav";
import { ledgerNavLinks } from "./ledgerNavLinks";
import { useCurrentUser } from "@/contexts";
import { useLedgerCategoryQuery } from "@/hooks/useLedgerCategoryQuery";
import { Ledger } from "@/types/ledger";
import { Currency } from "@/types/user";
import { hourInTz, LedgerView, monthKeyOf, shiftMonth, spotsLeft, todayInTz } from "@/utils/ledger";
import { useLedgerMonthSummaries } from "@/hooks/useLedgerMonthTotals";
import {
  currentPeriodLabel,
  formatPeriod,
  monthWithin,
  parsePeriod,
  Period,
  periodOf,
  periodSearchParams,
  samePeriod,
  ledgerPeriodPath,
  shiftPeriod,
} from "@/utils/ledgerPeriods";
import CategoryManager from "./CategoryManager";
import ScheduledPayments from "./ScheduledPayments";
import { useLedgerSchedules } from "@/hooks/useLedgerSchedules";
import { schedulesByCategory } from "@/utils/schedules";
import BudgetManager from "./BudgetManager";
import MonthlyTotalModal from "./MonthlyTotalModal";
import { budgetChangeNote } from "@/utils/budgetHistory";
import ImportModal from "@/features/ledger/import/ImportModal";
import LogActionsModal from "@/features/logActions/LogActionsModal";
import LedgerCurrencySection from "./LedgerCurrencySection";
import SublogSection from "@/features/ledger/sublogs/SublogSection";
import SublogIntro, { SublogIntroFrom } from "@/features/ledger/sublogs/SublogIntro";
import { isActiveSublog, shouldAutoOpenSublogIntro } from "@/utils/sublogs";
import LedgerSidebar from "./LedgerSidebar";
import useMediaQuery from "@/hooks/useMediaQuery";
import { creatorUid } from "@/utils/logOwnership";
import { shareUrl } from "@/utils/shareUrl";
import InviteSheet from "@/features/invites/InviteSheet";
import { BudgetBuddy } from "@/features/ledger/buddy/BudgetBuddy";
import { LedgerTourProvider, useLedgerTour } from "@/features/ledger/tour/LedgerTour";
import { track } from "@/utils/analytics";
import ShareCardModal from "@/features/share/ShareCardModal";
import { shareDayOf } from "@/features/share/shareLines";

import "./Ledger.scss";

/**
 * When the right-hand column shows (Ledger.scss hides it at max-width: md, 768px, where
 * the layout stacks). One pixel past md so the two never disagree at exactly 768px.
 */
const ASIDE_QUERY = "(min-width: 769px)";

export type LedgerShellContext = {
  /** The month shown on the entries view, or the month within the stats period. */
  month: string;
  /** What the stats view covers: a month, a quarter or a year. Always a month on entries. */
  period: Period;
  today: string;
  setMonth: (month: string) => void;
  /** The period stepper, for a view that places it itself (entries, beside the total). */
  periodNav: ReactNode;
  /** The budget buddy where the view should show it (phones); null when the aside has it. */
  buddy: ReactNode;
  /** The aside on medium and wide screens, for the view to portal into; null on phones. */
  aside: HTMLElement | null;
  /** Opens the categories window (from the entry form's picker). */
  openCategories: () => void;
  /** Opens the categories window from stats ("manage" on its categories section). */
  manageCategories: () => void;
  /** Opens the monthly budgets editor. */
  openBudgets: () => void;
  /**
   * Opens the budgets editor for the month review: `onSaved` runs after the first budget
   * change saved in this visit (to the categories or the monthly total), so closing the
   * editor without a change leaves the review open.
   */
  openBudgetsForReview: (onSaved: () => void) => void;
  /** Opens the month's total budget, on one currency. */
  openTotal: (currency: Currency) => void;
};

type LedgerShellProps = {
  ledger: Ledger;
  view: LedgerView;
  children: (ctx: LedgerShellContext) => ReactNode;
};

/**
 * Shared frame for a ledger's pages: header (title, categories, invite), the sidebar that
 * switches between entries and stats and picks the stats period, and the period switcher.
 * The viewed period lives in ?month= / ?quarter= / ?year= so refresh, back and switching
 * views keep your place.
 */
export const LedgerShell = (props: LedgerShellProps) => (
  // The first-run tour points at the add form, so it only runs on the entries view.
  <LedgerTourProvider ledger={props.ledger} enabled={props.view === "entries"}>
    <LedgerShellFrame {...props} />
  </LedgerTourProvider>
);

const LedgerShellFrame = ({ ledger, view, children }: LedgerShellProps) => {
  const { user } = useCurrentUser();
  const { tip, activeTarget } = useLedgerTour();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // One buddy, never two (each would ask its own questions): in the right-hand column
  // on wide screens, at the end of the period row below that.
  const wide = useMediaQuery(ASIDE_QUERY);
  const [aside, setAside] = useState<HTMLDivElement | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [showBudgets, setShowBudgets] = useState(false);
  const [totalCurrency, setTotalCurrency] = useState<Currency | null>(null);
  // Set while the month review has the budget editors open (see openBudgetsForReview).
  // It survives moving between the two editors; any other way in clears it.
  const [reviewSaved, setReviewSaved] = useState<{ run: () => void } | null>(null);
  const afterBudgetSave = <T,>(saving: Promise<T>): Promise<T> =>
    saving.then((result) => {
      if (reviewSaved) {
        reviewSaved.run();
        setReviewSaved(null);
      }
      return result;
    });
  const [showManageModal, setShowManageModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showShareToday, setShowShareToday] = useState(false);
  const { saveCategoryOps, isCategoryUsed } = useLedgerCategoryQuery();
  // Read only while the Categories window is open: it's the one place they're shown.
  const { schedules } = useLedgerSchedules(showCategories ? ledger.id : undefined);
  const scheduled = schedulesByCategory(schedules ?? []);

  // A log that's part of a family (a sublog, or a parent): someone arriving who hasn't
  // met the idea yet gets the intro once, after the ledger tour if that's running.
  const inFamily = !!ledger.parentLink || (ledger.categories ?? []).some(isActiveSublog);
  const [introClosed, setIntroClosed] = useState(false);
  const introAuto = inFamily && shouldAutoOpenSublogIntro(user) && !activeTarget && !introClosed;
  // Or on request, from the categories window or the sidebar's "+ sublog".
  const [introAsked, setIntroAsked] = useState<SublogIntroFrom | null>(null);
  // A sublog can't have sublogs of its own, so only other logs offer to start one.
  const canHaveSublogs = !ledger.parentLink;

  const openCategories = (from: "header" | "entry_picker" | "stats") => {
    track("categories_opened", { from });
    setShowCategories(true);
  };

  const spots = spotsLeft(ledger);
  const isShared = (ledger.memberUids?.length ?? 0) > 1;

  const today = todayInTz(user?.timezone);
  const currentMonth = monthKeyOf(today);
  const period = parsePeriod(searchParams, currentMonth, view);
  const month = monthWithin(period, currentMonth);
  const currentPeriod = periodOf(period.kind === "week" ? today : currentMonth, period.kind);
  const setPeriod = (next: Period) => setSearchParams(periodSearchParams(next, currentMonth));
  const setMonth = (next: string) => setPeriod({ kind: "month", key: next });
  // Last month's spending, for reference while setting budgets: read on opening an editor.
  const lastMonth = shiftMonth(currentMonth, -1);
  const editingBudgets = showBudgets || totalCurrency !== null;
  const lastMonthSummary = useLedgerMonthSummaries(editingBudgets ? [ledger.id] : [], lastMonth)[
    ledger.id
  ];
  const lastMonthSpent = lastMonthSummary ? { month: lastMonth, summary: lastMonthSummary } : null;
  // Budget edits from a finished month's page say they apply from this month on.
  const budgetNote = period.kind === "month" ? budgetChangeNote(month, currentMonth) : null;

  // Always about this month, whichever period is being browsed.
  const buddy = (
    <div className="Ledger__buddy">
      {tip("buddy")}
      <BudgetBuddy
        ledger={ledger}
        // In the column its bubble stays in the column; on phones it may use the screen.
        bubbleBounds={wide ? aside : null}
        onStartReview={(m) =>
          navigate(ledgerPeriodPath(ledger.id, "stats", { kind: "month", key: m }, currentMonth))
        }
      />
      <RowButton className="Ledger__share" onClick={() => setShowShareToday(true)}>
        share {shareDayOf(today, hourInTz(user?.timezone)).word}
      </RowButton>
    </div>
  );

  const kind = isShared ? `financial · ${ledger.memberUids.length} members` : "financial";
  const meta = spots > 0 ? `${kind} · ${spots} spot${spots > 1 ? "s" : ""} left` : kind;
  const { views, periods, activePeriod } = ledgerNavLinks({
    ledgerId: ledger.id,
    view,
    period,
    currentMonth,
    today,
  });

  const periodNav = (
    <PeriodNav
      label={formatPeriod(period)}
      kind={period.kind}
      onPrevious={() => setPeriod(shiftPeriod(period, -1))}
      onNext={() => setPeriod(shiftPeriod(period, 1))}
      current={
        samePeriod(period, currentPeriod)
          ? undefined
          : { label: currentPeriodLabel(period.kind), onClick: () => setPeriod(currentPeriod) }
      }
      tip={tip("month", ".PeriodNav__label")}
    />
  );

  const invite = spots > 0 && (
    <TitleBar.Action
      label="invite"
      icon="plus"
      className="Ledger__invite"
      onClick={() => setShowInviteModal(true)}
    />
  );

  return (
    <>
      <div className="Ledger">
        {/* The title bar with the view toggle flush under it on phones: one unit. */}
        <div className="Ledger__head">
          <TitleBar
            title={<span className="keep-case">{ledger.title}</span>}
            titleText={ledger.title}
            meta={meta}
          >
            {wide ? (
              <>
                <TitleBar.Action
                  label="manage"
                  icon="gear"
                  onClick={() => setShowManageModal(true)}
                />
                <TitleBar.Action
                  label="categories"
                  icon="pencil"
                  onClick={() => openCategories("header")}
                />
                {view === "entries" && (
                  <TitleBar.Action
                    label="import"
                    icon="document"
                    onClick={() => setShowImport(true)}
                  />
                )}
                {invite}
                {tip("categories", '[aria-label="categories"]')}
              </>
            ) : (
              <>
                {invite}
                {/* Phones: the rarer tools behind one ⋯. */}
                <Menu
                  aria-label="Log actions"
                  align="end"
                  trigger={(trigger) => (
                    <TitleBar.Action
                      {...trigger}
                      label="log actions"
                      glyph="⋯"
                      className={`${trigger.className} Ledger__more`}
                    />
                  )}
                >
                  <MenuItem icon="gear" onSelect={() => setShowManageModal(true)}>
                    manage
                  </MenuItem>
                  <MenuItem icon="pencil" onSelect={() => openCategories("header")}>
                    categories
                  </MenuItem>
                  {view === "entries" && (
                    <MenuItem icon="document" onSelect={() => setShowImport(true)}>
                      import
                    </MenuItem>
                  )}
                </Menu>
                {tip("categories", ".Ledger__more")}
              </>
            )}
          </TitleBar>
          {!wide && (
            <div className="Ledger__views">
              {tip("stats", ".Segmented__option:last-child")}
              <Segmented
                flush
                aria-label="View"
                value={view}
                options={views.map((v) => ({ id: v.id, label: v.label, to: v.to }))}
              />
            </div>
          )}
        </div>

        <div className="Ledger__layout">
          {wide && (
            <LedgerSidebar
              ledgerId={ledger.id}
              categories={ledger.categories ?? []}
              view={view}
              period={period}
              currentMonth={currentMonth}
              today={today}
              onAddSublog={canHaveSublogs ? () => setIntroAsked("sidebar") : undefined}
            />
          )}
          <div className="Ledger__body">
            {/* Phones: the stats period is a sub-choice on the stats view. */}
            {!wide && view === "stats" && (
              <Segmented
                weight="sub"
                aria-label="Period"
                value={activePeriod}
                options={periods.map((p) => ({ id: p.id, label: p.label, to: p.to }))}
                onChange={(kind) => track("stats_period", { period: kind })}
              />
            )}

            {children({
              month,
              period,
              today,
              setMonth,
              periodNav,
              buddy: wide ? null : buddy,
              aside: wide ? aside : null,
              openCategories: () => openCategories("entry_picker"),
              manageCategories: () => openCategories("stats"),
              openBudgets: () => {
                setReviewSaved(null);
                setShowBudgets(true);
              },
              openBudgetsForReview: (onSaved) => {
                setReviewSaved({ run: onSaved });
                setShowBudgets(true);
              },
              openTotal: (currency) => {
                setReviewSaved(null);
                setTotalCurrency(currency);
              },
            })}
          </div>
          {/* The right-hand column: the buddy and, on the entries view, the breakdown. */}
          <div ref={setAside} className="Ledger__aside">
            {wide && buddy}
          </div>
        </div>
      </div>
      <SublogIntro
        isOpen={introAuto || introAsked !== null}
        from={introAsked ?? "visit"}
        onClose={() => {
          setIntroClosed(true);
          setIntroAsked(null);
        }}
        // From a log that can be a parent, start one already picked as its sublog.
        onStart={() => navigate(canHaveSublogs ? `/create?parent=${ledger.id}&step=1` : "/create")}
      />
      {showShareToday && (
        <ShareCardModal
          card="daily"
          ledger={ledger}
          today={today}
          onClose={() => setShowShareToday(false)}
        />
      )}
      <LogActionsModal
        isOpen={showManageModal}
        onClose={() => setShowManageModal(false)}
        logId={ledger.id}
        logTitle={ledger.title}
        kind="financial"
        creatorUid={creatorUid(ledger, "financial")}
        settings={
          <>
            <LedgerCurrencySection ledger={ledger} />
            {showManageModal && <SublogSection ledger={ledger} />}
          </>
        }
      />
      <CategoryManager
        isOpen={showCategories}
        categories={ledger.categories ?? []}
        defaultCurrency={ledger.defaultCurrency}
        onClose={() => setShowCategories(false)}
        onSave={(ops) => saveCategoryOps.mutate({ ledgerId: ledger.id, ops, month: currentMonth })}
        checkInUse={(categoryId) => isCategoryUsed.mutate({ ledgerId: ledger.id, categoryId })}
        onSublogHelp={canHaveSublogs ? () => setIntroAsked("categories") : undefined}
        scheduleCounts={new Map([...scheduled].map(([id, list]) => [id, list.length]))}
        renderSchedules={(category) => (
          <ScheduledPayments
            ledgerId={ledger.id}
            category={category}
            schedules={scheduled.get(category.id) ?? []}
            defaultCurrency={ledger.defaultCurrency}
          />
        )}
      />
      <BudgetManager
        isOpen={showBudgets}
        categories={ledger.categories ?? []}
        defaultCurrency={ledger.defaultCurrency}
        onClose={() => setShowBudgets(false)}
        onSave={(ops) =>
          afterBudgetSave(saveCategoryOps.mutate({ ledgerId: ledger.id, ops, month: currentMonth }))
        }
        totals={ledger.monthlyBudget}
        note={budgetNote}
        lastMonth={lastMonthSpent}
        onEditTotal={(currency) => {
          setShowBudgets(false);
          setTotalCurrency(currency);
        }}
      />
      <MonthlyTotalModal
        isOpen={totalCurrency !== null}
        currency={totalCurrency ?? ledger.defaultCurrency}
        totals={ledger.monthlyBudget}
        categories={ledger.categories ?? []}
        onClose={() => setTotalCurrency(null)}
        onSave={(totalOps) =>
          afterBudgetSave(
            saveCategoryOps.mutate({ ledgerId: ledger.id, ops: [], totalOps, month: currentMonth }),
          )
        }
        onEditCategories={() => setShowBudgets(true)}
        note={budgetNote}
        lastMonth={lastMonthSpent}
      />
      <ImportModal isOpen={showImport} ledger={ledger} onClose={() => setShowImport(false)} />
      {showInviteModal && (
        <InviteSheet
          isOpen
          onClose={() => setShowInviteModal(false)}
          logId={ledger.id}
          logKind="ledger"
          logTitle={ledger.title}
          memberIds={ledger.members.map((ref) => ref.id)}
          spotsLeft={spots}
          url={shareUrl(`/l/${ledger.id}/invite`)}
          linkNotes={
            <>
              <p>Send it to anyone you want to share this financial log with.</p>
              <p>Members can see every entry in this log, and add their own.</p>
            </>
          }
        />
      )}
    </>
  );
};

export default LedgerShell;
