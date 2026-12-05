import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { LoadingDots } from "@/components/LoadingDots";
import RowButton from "@/components/RowButton";
import { useCurrentUser } from "@/contexts";
import { useAllLedgerEntries } from "@/hooks/useAllLedgerEntries";
import { useLedgerEntryQuery } from "@/hooks/useLedgerEntryQuery";
import { Ledger, LedgerEntry } from "@/types/ledger";
import { track } from "@/utils/analytics";
import { searchEntries, usesOperators } from "@/utils/entrySearch";
import { formatMonth } from "@/utils/ledger";
import { netSpendingByCurrency } from "@/utils/ledgerEntries";
import EntryList from "./EntryList";
import LedgerShell from "./LedgerShell";
import Totals from "./Totals";

import "./LedgerSearch.scss";

/** How long typing has to pause before the results and the URL follow. */
const DEBOUNCE_MS = 250;
/** Results drawn at a time; "show more" adds as many again. */
const PAGE = 200;

type LedgerSearchProps = { ledger: Ledger };

/** The search view of a financial log (/l/:ledgerId/search?q=). */
export const LedgerSearch = ({ ledger }: LedgerSearchProps) => (
  <LedgerShell ledger={ledger} view="search">
    {({ today }) => <SearchBody ledger={ledger} today={today} />}
  </LedgerShell>
);

/** Results grouped by month (newest first), each month's under its own heading. */
const byMonth = (entries: ReadonlyArray<LedgerEntry>) => {
  const months: { month: string; entries: LedgerEntry[] }[] = [];
  for (const entry of entries) {
    const last = months[months.length - 1];
    if (last?.month === entry.month) last.entries.push(entry);
    else months.push({ month: entry.month, entries: [entry] });
  }
  return months;
};

const SearchBody = ({ ledger, today }: LedgerSearchProps & { today: string }) => {
  const { user } = useCurrentUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  // What's typed; the query (in the URL, so back and a shared link keep it) follows it.
  const [text, setText] = useState(query);
  const [shown, setShown] = useState(PAGE);
  const tracked = useRef(false);
  const trackedOperators = useRef(false);

  // Back/forward to another ?q= puts that search in the box (but the box's own trailing
  // space, mid-word, stays).
  useEffect(() => setText((t) => (t.trim() === query ? t : query)), [query]);

  useEffect(() => {
    if (text.trim() === query.trim()) return;
    const timer = setTimeout(() => {
      setSearchParams(text.trim() ? { q: text.trim() } : {}, { replace: true });
      setShown(PAGE);
      // Counted once a visit: that search was used, not each keystroke.
      if (text.trim() && !tracked.current) {
        tracked.current = true;
        track("log_search", { shared_log: (ledger.memberUids?.length ?? 0) > 1 });
      }
      if (!trackedOperators.current && usesOperators(text)) {
        trackedOperators.current = true;
        track("log_search_operators", { shared_log: (ledger.memberUids?.length ?? 0) > 1 });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, query, setSearchParams, ledger.memberUids]);

  const { entries, isLoading, isError } = useAllLedgerEntries(ledger.id);
  const { editEntry, deleteEntry } = useLedgerEntryQuery();
  const categories = ledger.categories ?? [];
  const results = useMemo(
    () => searchEntries(entries, categories, query),
    [entries, categories, query],
  );
  const months = byMonth(results.slice(0, shown));
  // Spending, as the month totals count it: refunds come off, income is left out.
  const spent = netSpendingByCurrency(results);
  const isShared = (ledger.memberUids?.length ?? 0) > 1;

  return (
    <div className="LedgerSearch">
      <label className="LedgerSearch__box">
        <span aria-hidden="true">&gt;</span>
        <input
          type="search"
          className="keep-case"
          aria-label="Search this log"
          placeholder="search notes, categories, amounts"
          autoComplete="off"
          spellCheck={false}
          // Arriving to search: the box is what you came for.
          autoFocus={!query}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>

      {isError && <p className="error-message">Couldn't load this log's entries.</p>}
      {!isError && isLoading && query && (
        <p className="Ledger__empty">
          looking through every month <LoadingDots label="" />
        </p>
      )}
      {!isError && !query && (
        <>
          <p className="Ledger__empty">
            Every month of this log: notes, categories, amounts
            {isShared ? ", and who logged them" : ""}.
          </p>
          <p className="Ledger__empty LedgerSearch__hint keep-case">
            coffee OR tea · -rent · "veg box" · (bus OR train) -pass
          </p>
        </>
      )}
      {!isError && !isLoading && query && results.length === 0 && (
        <p className="Ledger__empty">
          Nothing matches “<span className="keep-case">{query}</span>”.
        </p>
      )}

      {!isLoading && results.length > 0 && (
        <>
          <p className="LedgerSearch__count" role="status">
            <span>
              {results.length} {results.length === 1 ? "entry" : "entries"}
              {Object.keys(spent).length > 0 && " · spent"}
            </span>
            <Totals totals={spent} />
          </p>
          {months.map(({ month, entries: monthEntries }) => (
            <section key={month} className="LedgerSearch__month">
              <h2 className="LedgerSearch__monthName">{formatMonth(month)}</h2>
              <EntryList
                entries={monthEntries}
                categories={categories}
                currentUid={user?.userId}
                today={today}
                showAuthors={isShared}
                isSavingEdit={editEntry.isLoading}
                isDeleting={deleteEntry.isLoading}
                onEdit={(entryId, input) =>
                  editEntry.mutate({ ledgerId: ledger.id, entryId, input })
                }
                onDelete={(entryId) => deleteEntry.mutate({ ledgerId: ledger.id, entryId })}
              />
            </section>
          ))}
          {results.length > shown && (
            <RowButton onClick={() => setShown((n) => n + PAGE)}>
              show more ({results.length - shown} left)
            </RowButton>
          )}
        </>
      )}
    </div>
  );
};

export default LedgerSearch;
