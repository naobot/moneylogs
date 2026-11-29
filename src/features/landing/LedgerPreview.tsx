import type { Ledger } from "@/types/ledger";
import { formatMonth } from "@/utils/ledger";
import TitleBar from "@/components/TitleBar";
import { EntryForm } from "@/features/ledger/components/EntryForm";
import { EntryList } from "@/features/ledger/components/EntryList";
import { LedgerSummary } from "@/features/ledger/components/LedgerSummary";
import { PeriodNav } from "@/features/ledger/components/PeriodNav";
import { FACES } from "@/features/ledger/buddy/faces";

import {
  SAMPLE_LEDGER,
  SAMPLE_LEDGER_CURRENCY,
  SAMPLE_LEDGER_ENTRIES,
  SAMPLE_LEDGER_MONTH,
  SAMPLE_LEDGER_TODAY,
} from "./landingSamples";

import "@/features/ledger/components/Ledger.scss";
import "@/features/ledger/buddy/BudgetBuddy.scss";

const ledger = SAMPLE_LEDGER as Ledger;
const nothing = async () => undefined;
// The month's totals count every entry, but the list stops after the latest three days,
// like a screen you'd scroll, so the picture stays a sensible height on phones.
const SHOWN_DAYS = new Set(
  [...new Set(SAMPLE_LEDGER_ENTRIES.map((e) => e.date))].sort().reverse().slice(0, 3),
);
const SHOWN_ENTRIES = SAMPLE_LEDGER_ENTRIES.filter((e) => SHOWN_DAYS.has(e.date));

/**
 * A personal financial log as it looks in use, for the landing page: the real title bar,
 * month total and budget meter, add form and entry list, filled with the sample month. It's a picture,
 * so the whole thing is inert: nothing in it can be clicked, focused or typed into.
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
      <div className="Ledger__head">
        <TitleBar title={<span className="keep-case">{ledger.title}</span>} meta="financial">
          <TitleBar.Action label="manage" icon="gear" />
          <TitleBar.Action label="categories" icon="pencil" />
          <TitleBar.Action label="import" icon="document" />
        </TitleBar>
      </div>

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

        <EntryForm
          mode="add"
          categories={ledger.categories}
          isSaving={false}
          initial={{
            amount: "",
            currency: SAMPLE_LEDGER_CURRENCY,
            categoryId: "food",
            date: SAMPLE_LEDGER_TODAY,
            note: "",
          }}
          onSubmit={nothing}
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
