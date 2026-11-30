import type { Ledger } from "@/types/ledger";
import { formatMonth } from "@/utils/ledger";
import { EntryList } from "@/features/ledger/components/EntryList";
import { LedgerSummary } from "@/features/ledger/components/LedgerSummary";
import { PeriodNav } from "@/features/ledger/components/PeriodNav";
import { FACES } from "@/features/ledger/buddy/faces";

import {
  SAMPLE_LEDGER,
  SAMPLE_LEDGER_ENTRIES,
  SAMPLE_LEDGER_MONTH,
  SAMPLE_LEDGER_TODAY,
} from "./landingSamples";

import "@/features/ledger/components/Ledger.scss";
import "@/features/ledger/buddy/BudgetBuddy.scss";

const ledger = SAMPLE_LEDGER as Ledger;
const nothing = async () => undefined;
// The month's totals count every entry, but the list shows today's only (S11: a few items
// per example, today's black bar among them).
const SHOWN_ENTRIES = SAMPLE_LEDGER_ENTRIES.filter((e) => e.date === SAMPLE_LEDGER_TODAY);

/**
 * A personal financial log as it looks in use, for the landing page: the real month total,
 * buddy and budget meter, and today's entries, filled with the sample month (the window
 * around it carries the title). It's a picture, so the whole thing is inert: nothing in it
 * can be clicked, focused or typed into.
 */
export const LedgerPreview = () => (
  <div
    className="Landing__ledger"
    ref={(el) => {
      // React 18 doesn't know the inert attribute, so it's set on the element.
      if (el) el.inert = true;
    }}
  >
    <div className="Ledger">
      <div className="Ledger__body">
        <LedgerSummary
          ledger={ledger}
          month={SAMPLE_LEDGER_MONTH}
          today={SAMPLE_LEDGER_TODAY}
          entries={SAMPLE_LEDGER_ENTRIES}
          isLoading={false}
          periodNav={<PeriodNav label={formatMonth(SAMPLE_LEDGER_MONTH)} kind="month" />}
          buddy={
            <span className="BudgetBuddy BudgetBuddy--happy keep-case">
              {FACES.happy.resting[0]}
            </span>
          }
          aside={null}
          onEditBudget={() => undefined}
        />

        <EntryList
          entries={SHOWN_ENTRIES}
          categories={ledger.categories}
          today={SAMPLE_LEDGER_TODAY}
          showAuthors={false}
          isSavingEdit={false}
          isDeleting={false}
          onEdit={nothing}
          onDelete={nothing}
        />
      </div>
    </div>
  </div>
);

export default LedgerPreview;
