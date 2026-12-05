import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Disclosure from "@/components/Disclosure";
import Field from "@/components/Field";
import { LoadingDots } from "@/components/LoadingDots";
import RowButton from "@/components/RowButton";
import { useCurrentUser } from "@/contexts";
import { useAllLedgerEntries } from "@/hooks/useAllLedgerEntries";
import { useLedgerEntryQuery } from "@/hooks/useLedgerEntryQuery";
import { Ledger, LedgerEntry } from "@/types/ledger";
import { track } from "@/utils/analytics";
import {
  AdvancedFields,
  buildQuery,
  EMPTY_FIELDS,
  fieldsFromQuery,
  searchEntries,
  usesOperators,
} from "@/utils/entrySearch";
import { formatMonth } from "@/utils/ledger";
import {
  formatSearchPeriod,
  inSearchPeriod,
  parseSearchPeriod,
  SearchPeriod,
  searchPeriodParams,
} from "@/utils/searchPeriod";
import { netSpendingByCurrency } from "@/utils/ledgerEntries";
import EntryList from "./EntryList";
import SearchPeriodPicker from "./SearchPeriodPicker";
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
  const trackedPeriod = useRef(false);
  // The advanced form shows the box's search, read back from it, except while the form
  // is what wrote it: then its boxes as typed (reading back would drop a trailing space).
  const [fromForm, setFromForm] = useState<{ built: string; fields: AdvancedFields } | null>(null);
  const formWroteIt = fromForm?.built === text;
  const readBack = formWroteIt ? null : fieldsFromQuery(text);
  const fields = formWroteIt ? fromForm.fields : (readBack ?? EMPTY_FIELDS);
  const formCantShow = !formWroteIt && !readBack;
  const usedForm = useRef(false);

  const setField = (key: keyof AdvancedFields, value: string) => {
    const next = { ...fields, [key]: value };
    const built = buildQuery(next);
    usedForm.current = true;
    setFromForm({ built, fields: next });
    setText(built);
  };

  // Back/forward to another ?q= puts that search in the box (but the box's own trailing
  // space, mid-word, stays).
  useEffect(() => setText((t) => (t.trim() === query ? t : query)), [query]);

  useEffect(() => {
    if (text.trim() === query.trim()) return;
    const timer = setTimeout(() => {
      // The dates searched stay as they are.
      setSearchParams(
        (params) => {
          const next = new URLSearchParams(params);
          if (text.trim()) next.set("q", text.trim());
          else next.delete("q");
          return next;
        },
        { replace: true },
      );
      setShown(PAGE);
      // Counted once a visit: that search was used, not each keystroke.
      if (text.trim() && !tracked.current) {
        tracked.current = true;
        track("log_search", { shared_log: (ledger.memberUids?.length ?? 0) > 1 });
      }
      if (!trackedOperators.current && usesOperators(text)) {
        trackedOperators.current = true;
        track("log_search_operators", {
          shared_log: (ledger.memberUids?.length ?? 0) > 1,
          via_form: usedForm.current,
        });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, query, setSearchParams, ledger.memberUids]);

  const { entries, isLoading, isError } = useAllLedgerEntries(ledger.id);
  const { editEntry, deleteEntry } = useLedgerEntryQuery();
  const categories = ledger.categories ?? [];
  const period = useMemo(() => parseSearchPeriod(searchParams), [searchParams]);
  const setPeriod = (next: SearchPeriod) => {
    // Counted once the dates actually narrow the search: picking "dates" isn't yet.
    const narrows =
      next.kind === "year" ||
      next.kind === "month" ||
      (next.kind === "range" && !!(next.from || next.to));
    if (!trackedPeriod.current && narrows) {
      trackedPeriod.current = true;
      track("log_search_period", { period: next.kind });
    }
    // The search itself stays as it is.
    setSearchParams(
      (params) => {
        const q = params.get("q");
        return { ...(q ? { q } : {}), ...searchPeriodParams(next) };
      },
      { replace: true },
    );
  };
  // The log's first day, so a year or month steps back no further.
  const earliest = useMemo(
    () =>
      entries.reduce<string | undefined>(
        (min, e) => (!min || e.date < min ? e.date : min),
        undefined,
      ),
    [entries],
  );
  const results = useMemo(
    () =>
      searchEntries(
        entries.filter((e) => inSearchPeriod(e.date, period)),
        categories,
        query,
      ),
    [entries, categories, query, period],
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

      <Disclosure
        id="ledger-search-advanced"
        title="advanced search"
        className="LedgerSearch__advanced"
      >
        <div className="LedgerSearch__form">
          {formCantShow && (
            <p className="LedgerSearch__note" role="status">
              Your search is more than these boxes can show. Typing in one starts it again from the
              boxes.
            </p>
          )}
          <Field
            label="All of these words"
            hint="Each one has to be there."
            value={fields.all}
            onChange={(e) => setField("all", e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <Field
            label="This exact phrase"
            hint="Together, in this order, in one note or name."
            value={fields.phrase}
            onChange={(e) => setField("phrase", e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <Field
            label="Any of these words"
            hint="At least one has to be there."
            value={fields.any}
            onChange={(e) => setField("any", e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <Field
            label="None of these words"
            hint="Leaves out entries with any of them."
            value={fields.none}
            onChange={(e) => setField("none", e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <p className="LedgerSearch__note">
            These work typed straight into the search too:{" "}
            <span className="keep-case">
              <code>"veg box"</code> for a phrase, <code>tea OR juice</code> (or{" "}
              <code>tea | juice</code>) for either, <code>-rent</code> or <code>NOT rent</code> to
              leave out, and <code>( )</code> to group: <code>(bus OR train) -pass</code>.
            </span>{" "}
            Words side by side all have to match.
          </p>
        </div>
      </Disclosure>

      {/* Before a search, the page stays as quiet as it was; a link with dates shows them. */}
      {(query || period.kind !== "all") && (
        <SearchPeriodPicker
          period={period}
          onChange={setPeriod}
          today={today}
          earliest={earliest}
        />
      )}

      {isError && <p className="error-message">Couldn't load this log's entries.</p>}
      {!isError && isLoading && query && (
        <p className="Ledger__empty">
          looking through every month <LoadingDots label="" />
        </p>
      )}
      {!isError && !query && (
        <p className="Ledger__empty">
          Every month of this log: notes, categories, amounts
          {isShared ? ", and who logged them" : ""}.
        </p>
      )}
      {!isError && !isLoading && query && results.length === 0 && (
        <p className="Ledger__empty">
          Nothing matches “<span className="keep-case">{query}</span>”
          {period.kind === "year" || period.kind === "month"
            ? ` in ${formatSearchPeriod(period)}`
            : period.kind === "range" && (period.from || period.to)
              ? " in these dates"
              : ""}
          .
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
