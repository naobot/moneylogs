import { useCurrentUser } from "@/contexts";
import Button from "@/components/Button";
import { FreshCard } from "@/components/FreshNotice";
import { saveMonthReview, useMonthReview } from "@/hooks/useMonthReview";
import { Ledger } from "@/types/ledger";
import { monthKeyOf } from "@/utils/ledger";
import { hasAnyBudget } from "@/utils/ledgerCategories";
import { formatAmount } from "@/utils/ledgerEntries";
import { BudgetSummary, budgetSummary } from "@/utils/ledgerStats";
import { Currency } from "@/types/user";

import { track } from "@/utils/analytics";
import { monthName, reviewedMonth } from "@/features/ledger/buddy/monthReview";

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type MonthReviewCardProps = {
  ledger: Pick<Ledger, "id" | "categories" | "monthlyBudget">;
  /** The month the stats view shows. */
  month: string;
  today: string;
  /** How the reviewed month did against its budget, in the stats' currency. */
  budget?: BudgetSummary | null;
  currency?: Currency;
  /** Opens the budget editors; `onSaved` runs once a change is saved there. */
  onEditBudget: (onSaved: () => void) => void;
};

/**
 * The second half of the buddy's month-start review: shown above last month's stats
 * once "let's look" was picked, asking whether to change the budgets for the new month.
 * Either answer ends the review. Budgets are standing amounts, so a change now applies
 * from this month on; last month keeps its own (see utils/budgetHistory).
 */
export const MonthReviewCard = ({
  ledger,
  month,
  today,
  budget,
  currency,
  onEditBudget,
}: MonthReviewCardProps) => {
  const { user } = useCurrentUser();
  const active = reviewedMonth(today) === month;
  const { state } = useMonthReview(user?.id, ledger.id, active ? month : null);
  if (!active || !user?.id || state?.status !== "reviewing") return null;

  const hasBudgets = hasAnyBudget(ledger.categories ?? [], ledger.monthlyBudget);
  const thisMonthKey = monthKeyOf(today);
  const thisMonth = monthName(thisMonthKey);
  // What this month's budget stands at now, to offer keeping it.
  const standing =
    currency &&
    budgetSummary({
      month: thisMonthKey,
      today,
      currency,
      agg: { byCategory: {} },
      categories: ledger.categories ?? [],
      totals: ledger.monthlyBudget,
    })?.budget;
  // "October came in 4,700 JPY under budget. Keep 78,000 JPY for november?"
  const offer =
    hasBudgets && budget && currency && standing
      ? `${capitalise(monthName(month))} came in ${formatAmount(Math.abs(budget.remaining), currency)} ${
          budget.over ? "over" : "under"
        } budget. Keep ${formatAmount(standing, currency)} for ${thisMonth}?`
      : null;

  // A failed save only means the card stays (reported in saveMonthReview).
  const finish = () => {
    void saveMonthReview(user.id, ledger.id, month, { status: "done" }).catch(() => undefined);
  };

  const answer = (action: "adjust" | "keep") => {
    track("month_review", { action });
    // Changing ends the review only once a change is saved: backing out of the editor
    // leaves the card here to answer again.
    if (action === "adjust") onEditBudget(finish);
    else finish();
  };

  const [main, other] = offer
    ? [
        { text: "keep", action: "keep" as const },
        { text: "change", action: "adjust" as const },
      ]
    : [
        { text: hasBudgets ? "adjust budgets" : "set a budget", action: "adjust" as const },
        { text: hasBudgets ? "keep them" : "not now", action: "keep" as const },
      ];

  // Fresh news that needs an answer: the 4px edge, the main answer taking the room.
  return (
    <FreshCard
      className="MonthReview"
      title={`${monthName(month)} in review`}
      aria-label={`${monthName(month)} in review`}
    >
      <p className="MonthReview__text keep-case">
        {offer ??
          (hasBudgets
            ? `here's how ${monthName(month)} went. want to change the budgets for ${thisMonth}?`
            : `here's how ${monthName(month)} went. want to set a budget for ${thisMonth}?`)}
      </p>
      <div className="MonthReview__actions">
        <Button text={main.text} variant="primary" onClick={() => answer(main.action)} />
        <Button text={other.text} variant="secondary" onClick={() => answer(other.action)} />
      </div>
    </FreshCard>
  );
};

export default MonthReviewCard;
