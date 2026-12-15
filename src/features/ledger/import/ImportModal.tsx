import cx from "classnames";
import { useEffect, useMemo, useRef, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";

import Modal from "@/components/Modal";
import Button from "@/components/Button";
import Check from "@/components/Check";
import SectionLabel from "@/components/SectionLabel";
import Select, { InlineSelect } from "@/components/Select";
import CurrencySelect from "@/components/CurrencySelect";
import { useToastContext } from "@/hooks/useToastContext";
import { Ledger } from "@/types/ledger";
import { Currency } from "@/types/user";
import { entryCategories, formatMonth } from "@/utils/ledger";
import dayjs from "@/utils/configuredDayjs";
import { formatDate } from "@/utils/dateFormat";
import { formatAmount, formatTotals } from "@/utils/ledgerEntries";
import { splitOn } from "@/utils/split";
import { useEntrySplitting } from "@/features/ledger/split/useEntrySplitting";
import { reportError, trackStep } from "@/utils/reportError";
import { parseCsv } from "./csv";
import { DateOrder } from "./dates";
import { ImportErrorCode, ImportFormatError } from "./errors";
import { ImportProgress, checkImport, importEntries } from "./importEntries";
import { ParsedImportFile, detectSource, parseImportFile } from "./parseImportFile";
import {
  CategoryMapping,
  INCOME,
  ImportCheck,
  SKIP,
  SourceCategory,
  initialMapping,
  loanTarget,
  isPlainSpending,
  mapRows,
  mappedKinds,
  previewByMonth,
  readSavedMapping,
  readSavedShared,
  saveMapping,
  saveShared,
  sourceCategories,
  splitChecked,
  splittableSources,
} from "./plan";
import { decodeBytes } from "./text";
import { ImportSource, SkipReason } from "./types";

import "./ImportModal.scss";
import { track } from "@/utils/analytics";

const SOURCE_LABELS: Record<ImportSource, string> = {
  moneyforward: "MoneyForward ME",
  ynab: "YNAB",
};

type ParseError = ImportErrorCode | "unexpected";

const ERROR_MESSAGES: Record<Exclude<ParseError, "ambiguous-dates">, string> = {
  empty: "That file has no rows to import.",
  unexpected: "Something went wrong reading that file.",
  "unknown-format": "That doesn't look like a MoneyForward ME or YNAB export.",
  "missing-columns":
    "Some columns the importer needs are missing. Export the file again and import it without editing.",
};

const SKIP_LABELS: Record<SkipReason, string> = {
  zero: "zero amounts",
  excluded: "excluded",
  invalid: "unreadable",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "(12)", or "(12 · 3 in)" when some of a source category's rows are money in. */
const countLabel = ({ count, moneyIn }: SourceCategory) =>
  moneyIn === 0 ? `(${count})` : moneyIn === count ? `(${count} in)` : `(${count} · ${moneyIn} in)`;

type ImportModalProps = {
  isOpen: boolean;
  ledger: Ledger;
  onClose: () => void;
};

type Parsed = { file: ParsedImportFile } | { error: ParseError; cause?: unknown };

/** The duplicate check's outcome for one parse of the file (a re-parse re-checks). */
type Checked = { file: ParsedImportFile; result: ImportCheck | "failed" };

/** Column labels only (never row data), trimmed, to spot an export format that changed. */
const headerColumns = (text: string): string[] =>
  (parseCsv(text.slice(0, 2000))[0] ?? []).slice(0, 20).map((h) => h.trim().slice(0, 30));

/**
 * Import spending from a MoneyForward ME or YNAB CSV export into this ledger as the
 * current user's entries: pick a file, map its categories, check the preview, import.
 */
export const ImportModal = (props: ImportModalProps) =>
  // Remount on open so each import starts from a clean slate.
  props.isOpen ? <ImportDialog {...props} /> : null;

const ImportDialog = ({ ledger, onClose }: ImportModalProps) => {
  const { showToast } = useToastContext();
  const [text, setText] = useState<string>();
  const [fileName, setFileName] = useState("");
  const [readFailed, setReadFailed] = useState(false);
  const [currency, setCurrency] = useState<Currency>(ledger.defaultCurrency);
  const [dateOrder, setDateOrder] = useState<DateOrder>();
  // Only the rows the user changed; the rest come from initialMapping.
  const [picked, setPicked] = useState<CategoryMapping>({});
  // Split costs: source categories the user ticked (true) or unticked (false) as shared;
  // the rest come from what this device saved last time, else just mine.
  const [sharedPicked, setSharedPicked] = useState<Record<string, boolean>>({});
  const [progress, setProgress] = useState<ImportProgress>();
  const [importFailed, setImportFailed] = useState(false);
  const [checked, setChecked] = useState<Checked>();
  // Flagged rows the user ticked to import anyway.
  const [included, setIncluded] = useState<ReadonlySet<string>>(new Set());

  const categories = useMemo(() => ledger.categories ?? [], [ledger.categories]);
  const active = entryCategories(categories);
  const splits = splitOn(ledger);
  // Loans and paybacks: with the log's other members and people, once it has splitting
  // set up (on or paused), as the server allows (importCounterparts).
  const splitting = useEntrySplitting(ledger);
  const others = useMemo(() => (splitting?.participants ?? []).filter((p) => !p.you), [splitting]);
  const loanWithIds = useMemo(() => others.map((p) => p.id), [others]);
  const isImporting = progress !== undefined && !importFailed;

  const parsed = useMemo<Parsed | undefined>(() => {
    if (text === undefined) return undefined;
    try {
      return { file: parseImportFile(text, { currency, dateOrder }) };
    } catch (err) {
      if (err instanceof ImportFormatError) return { error: err.code };
      return { error: "unexpected", cause: err };
    }
  }, [text, currency, dateOrder]);

  // Tell Sentry when a supported app's export no longer reads cleanly (its format may have
  // changed) or parsing broke. Once per file and date order; never a user's wrong file.
  const reportedFor = useRef<string>();
  useEffect(() => {
    if (!parsed || text === undefined) return;
    const key = `${fileName}|${text.length}|${dateOrder ?? ""}`;
    if (reportedFor.current === key) return;
    reportedFor.current = key;

    if ("file" in parsed) {
      const { source, rows, skipped } = parsed.file;
      trackStep("ledger_import", "Import file read", { source, rows: rows.length, ...skipped });
      if (skipped.invalid > 0) {
        reportError(new Error("Import file had unreadable rows"), {
          feature: "ledger_import",
          action: "parse_file",
          level: "warning",
          tags: { source },
          extra: { invalid: skipped.invalid, kept: rows.length, columns: headerColumns(text) },
        });
      }
    } else if (parsed.error === "missing-columns") {
      const columns = headerColumns(text);
      reportError(new Error("Import file is missing expected columns"), {
        feature: "ledger_import",
        action: "parse_file",
        level: "warning",
        tags: { source: detectSource(columns) ?? "unknown" },
        extra: { columns },
      });
    } else if (parsed.error === "unexpected") {
      reportError(parsed.cause, {
        feature: "ledger_import",
        action: "parse_file",
        extra: { columns: headerColumns(text) },
      });
    } else {
      trackStep("ledger_import", "Import file not usable", { reason: parsed.error });
    }
  }, [parsed, text, fileName, dateOrder]);

  const file = parsed && "file" in parsed ? parsed.file : undefined;

  // Before anything is mapped, ask which rows are already in the ledger.
  useEffect(() => {
    if (!file || file.rows.length === 0) return;
    let cancelled = false;
    checkImport({ ledgerId: ledger.id, source: file.source, rows: file.rows }).then(
      (result) => {
        if (cancelled) return;
        trackStep("ledger_import", "Import checked", {
          alreadyImported: result.alreadyImported.size,
          possibleDuplicates: Object.keys(result.possibleDuplicates).length,
        });
        setChecked({ file, result });
      },
      (err: unknown) => {
        if (cancelled) return;
        reportError(err, {
          feature: "ledger_import",
          action: "check_duplicates",
          level: "warning",
          tags: { source: file.source },
          extra: { rows: file.rows.length },
        });
        setChecked({ file, result: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [file, ledger.id]);

  const checkResult = checked && checked.file === file ? checked.result : undefined;
  const isChecking = !!file && file.rows.length > 0 && checkResult === undefined;
  const check = checkResult && checkResult !== "failed" ? checkResult : undefined;
  const split = useMemo(
    () => (file ? splitChecked(file.rows, check, included) : undefined),
    [file, check, included],
  );
  const sources = useMemo(() => (split ? sourceCategories(split.fresh) : []), [split]);
  const mapping = useMemo<CategoryMapping>(
    () =>
      file
        ? {
            ...initialMapping(
              sources,
              categories,
              readSavedMapping(ledger.id, file.source),
              loanWithIds,
            ),
            ...picked,
          }
        : {},
    [file, sources, categories, ledger.id, picked, loanWithIds],
  );
  const splittable = useMemo(
    () =>
      split && splits
        ? splittableSources(sources, split.toImport, mapping, ledger.split?.since)
        : [],
    [split, splits, sources, mapping, ledger.split?.since],
  );
  const savedShared = useMemo(
    () => (file && splits ? readSavedShared(ledger.id, file.source) : new Set<string>()),
    [file, splits, ledger.id],
  );
  const isShared = (name: string) => sharedPicked[name] ?? savedShared.has(name);
  const shared = useMemo(
    () =>
      splits
        ? new Set(sources.map((s) => s.name).filter((n) => sharedPicked[n] ?? savedShared.has(n)))
        : undefined,
    [splits, sources, sharedPicked, savedShared],
  );
  const mapped = useMemo(
    () => (split ? mapRows(split.toImport, mapping, shared) : []),
    [split, mapping, shared],
  );
  // Refunds, income and loans go only to a server that writes them right (the check says
  // so); without one (functions not deployed yet, or the check failed) they stay out.
  const canMoneyIn = check?.moneyIn === true;
  const rows = useMemo(
    () => (canMoneyIn ? mapped : mapped.filter(isPlainSpending)),
    [mapped, canMoneyIn],
  );
  const heldBack = mapped.length - rows.length;
  const months = useMemo(() => previewByMonth(rows), [rows]);
  const kinds = useMemo(() => mappedKinds(rows), [rows]);
  const kindsSummary = [
    kinds.refunds > 0 && plural(kinds.refunds, "refund", "refunds"),
    kinds.income > 0 && `${kinds.income} income`,
    kinds.payments > 0 && plural(kinds.payments, "loan or payback", "loans and paybacks"),
  ]
    .filter(Boolean)
    .join(", ");
  const targetOptions = (source: SourceCategory) => [
    { value: SKIP, label: "skip" },
    ...active.map((c) => ({ value: c.id, label: c.name })),
    ...(source.moneyIn === source.count ? [{ value: INCOME, label: "income" }] : []),
    ...others.map((p) => ({
      value: loanTarget(p.id),
      // The name first: a narrow select cuts the end off.
      label: `${p.name ?? "…"} · loans & paybacks`,
    })),
  ];
  const skippedByMapping = (split?.toImport.length ?? 0) - rows.length;

  const toggleIncluded = (externalId: string) =>
    setIncluded((prev) => {
      const next = new Set(prev);
      if (!next.delete(externalId)) next.add(externalId);
      return next;
    });

  const handleFile = async (chosen: File | undefined) => {
    setReadFailed(false);
    setPicked({});
    setSharedPicked({});
    setIncluded(new Set());
    setDateOrder(undefined);
    if (!chosen) {
      setText(undefined);
      return;
    }
    setFileName(chosen.name);
    try {
      setText(decodeBytes(await chosen.arrayBuffer()));
    } catch (err) {
      reportError(err, { feature: "ledger_import", action: "read_file" });
      setText(undefined);
      setReadFailed(true);
    }
  };

  const handleImport = async () => {
    if (!file || rows.length === 0 || isChecking) return;
    setImportFailed(false);
    saveMapping(ledger.id, file.source, mapping);
    if (splits) {
      // Keep what was saved for categories this file doesn't have.
      const next = new Set(savedShared);
      for (const [name, on] of Object.entries(sharedPicked)) {
        if (on) next.add(name);
        else next.delete(name);
      }
      saveShared(ledger.id, file.source, next);
    }
    const mappedCategories = Object.values(mapping).filter((id) => id !== SKIP).length;
    trackStep("ledger_import", "Import started", {
      source: file.source,
      rows: rows.length,
      alreadyImported: split?.alreadyImported ?? 0,
      duplicatesIncluded: included.size,
      mappedCategories,
      skippedCategories: sources.length - mappedCategories,
      ...kinds,
      ...(splits ? { sharedRows: rows.filter((r) => !r.mine).length } : {}),
    });
    const reached: ImportProgress = { done: 0, total: rows.length };
    try {
      const { created, skippedDuplicates } = await importEntries(
        { ledgerId: ledger.id, source: file.source, rows },
        (next) => {
          Object.assign(reached, next);
          setProgress(next);
        },
      );
      trackStep("ledger_import", "Import finished", { created, skippedDuplicates });
      track("import_entries", { source: file.source, created });
      showToast(
        skippedDuplicates > 0
          ? `Imported ${created} entries. ${skippedDuplicates} were already here.`
          : `Imported ${created} entries.`,
        "success",
      );
      onClose();
    } catch (err) {
      // The first `reached.done` rows were saved; a retry skips them.
      reportError(err, {
        feature: "ledger_import",
        action: "import_entries",
        tags: { source: file.source },
        extra: { done: reached.done, total: reached.total },
      });
      setImportFailed(true);
    }
  };

  const skippedSummary = file
    ? (Object.entries(file.skipped) as Array<[SkipReason, number]>)
        .filter(([, n]) => n > 0)
        .map(([reason, n]) => `${n} ${SKIP_LABELS[reason]}`)
        .join(", ")
    : "";

  return (
    <Modal isOpen onClose={isImporting ? undefined : onClose} className="ImportModal">
      <Modal.Header title="import spending" />
      <Modal.Body>
        <p className="ImportModal__hint">
          Bring in spending and refunds from a MoneyForward ME or YNAB CSV export
          {others.length > 0 && ", and loans and paybacks with people in this log"}. Entries are
          added as yours; importing the same file again skips rows that are already here.
        </p>

        <label className={cx("ImportModal__file", { "ImportModal__file--chosen": !!fileName })}>
          <strong className="ImportModal__fileName keep-case">
            {fileName || "choose a .csv file"}
          </strong>
          {fileName && (
            <span className="ImportModal__fileNote">
              {file ? `${file.rows.length} rows · ` : ""}change
            </span>
          )}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={isImporting}
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </label>

        {readFailed && <p className="error-message">Couldn't read that file.</p>}
        {parsed && "error" in parsed && parsed.error !== "ambiguous-dates" && (
          <p className="error-message">{ERROR_MESSAGES[parsed.error]}</p>
        )}
        {parsed && "error" in parsed && parsed.error === "ambiguous-dates" && (
          <Select
            className="ImportModal__question"
            label="which way round are the dates?"
            value=""
            placeholder="pick one"
            onChange={(order) => setDateOrder(order as DateOrder)}
            options={[
              { value: "DMY", label: "day / month / year" },
              { value: "MDY", label: "month / day / year" },
            ]}
          />
        )}

        {file && (
          <>
            <p className="ImportModal__summary" role="status">
              {plural(file.rows.length, "row", "rows")} from {SOURCE_LABELS[file.source]}
              {skippedSummary && ` (left out: ${skippedSummary})`}.
            </p>
            {isChecking && (
              <p className="ImportModal__hint" role="status">
                checking which rows are already in this log
                <LoadingDots label="" />
              </p>
            )}
            {split && split.alreadyImported > 0 && (
              <p className="ImportModal__hint">
                {split.alreadyImported} already imported, so{" "}
                {split.alreadyImported === 1 ? "it'll be" : "they'll be"} left out.{" "}
                {split.fresh.length === 0
                  ? "Nothing new in this file."
                  : `${split.fresh.length} new.`}
              </p>
            )}
            {checkResult === "failed" && (
              <p className="ImportModal__hint">
                Couldn't check this log for duplicates. Rows you imported before will still be
                skipped.
              </p>
            )}

            {file.source === "ynab" && (
              <CurrencySelect
                id="import-currency"
                label="currency of this budget"
                value={currency}
                onChange={setCurrency}
                disabled={isImporting}
              />
            )}

            {check && split && split.flagged.length > 0 && (
              <>
                <SectionLabel
                  as="h3"
                  className="ImportModal__heading"
                  aside={<span className="ImportModal__aside">{split.flagged.length}</span>}
                >
                  already logged?
                </SectionLabel>
                <p className="ImportModal__hint">
                  These match an entry in this log on the same day and amount, so they're left out.
                  Tick any that are separate purchases.
                </p>
                <div className="ImportModal__list" role="group" aria-label="Possible duplicates">
                  {split.flagged.map((row) => {
                    const match = check.possibleDuplicates[row.externalId];
                    return (
                      <Check
                        key={row.externalId}
                        className="ImportModal__checkRow"
                        checked={included.has(row.externalId)}
                        disabled={isImporting}
                        onChange={() => toggleIncluded(row.externalId)}
                      >
                        <span className="ImportModal__dupe keep-case">
                          <span>
                            {formatDate(dayjs(row.date), { year: false }).toLowerCase()}
                            {row.note && ` · ${row.note}`}
                          </span>
                          <small>
                            matches {match.note ? `“${match.note}”` : "an entry"}
                            {match.authorName && ` by ${match.authorName}`}
                          </small>
                        </span>
                        <strong className="ImportModal__amount">
                          {formatAmount(row.amount, row.currency)}
                        </strong>
                      </Check>
                    );
                  })}
                </div>
              </>
            )}

            {sources.length > 0 && (
              <>
                <SectionLabel
                  as="h3"
                  className="ImportModal__heading"
                  aside={<span className="ImportModal__aside">{sources.length} from the file</span>}
                >
                  categories
                </SectionLabel>
                <ul className="ImportModal__list" aria-label="Category mapping">
                  {sources.map((source) => (
                    <li key={source.name} className="ImportModal__row ImportModal__row--map">
                      <span className="ImportModal__name keep-case">
                        {source.name} <small>{countLabel(source)}</small>
                      </span>
                      <span aria-hidden="true">→</span>
                      <InlineSelect
                        aria-label={`Ledger category for ${source.name}`}
                        value={mapping[source.name] ?? SKIP}
                        disabled={isImporting}
                        onChange={(value) => setPicked((p) => ({ ...p, [source.name]: value }))}
                        options={targetOptions(source)}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}

            {splittable.length > 0 && (
              <>
                <SectionLabel
                  as="h3"
                  className="ImportModal__heading"
                  aside={
                    <span className="ImportModal__aside">
                      {splittable.filter((c) => isShared(c.name)).length} of {splittable.length}
                    </span>
                  }
                >
                  split with the log
                </SectionLabel>
                <p className="ImportModal__hint">
                  This log splits costs. Imported spending is just yours (nobody owes anything for
                  it) unless you tick its category: those split the log&apos;s usual way.
                </p>
                <div className="ImportModal__list" role="group" aria-label="Split with the log">
                  {splittable.map((source) => {
                    const { name } = source;
                    const target = active.find((c) => c.id === mapping[name]);
                    return (
                      <Check
                        key={name}
                        className="ImportModal__checkRow"
                        checked={isShared(name)}
                        disabled={isImporting}
                        onChange={(on) => setSharedPicked((p) => ({ ...p, [name]: on }))}
                      >
                        <span className="ImportModal__dupe keep-case">
                          <span>
                            {name} <small>{countLabel(source)}</small>
                          </span>
                          {target && <small>into {target.name}</small>}
                        </span>
                        <span className="ImportModal__aside">
                          {isShared(name) ? "split" : "just mine"}
                        </span>
                      </Check>
                    );
                  })}
                </div>
              </>
            )}

            {months.length > 0 && (
              <>
                <SectionLabel as="h3" className="ImportModal__heading">
                  preview
                </SectionLabel>
                <ul className="ImportModal__list" aria-label="Preview by month">
                  {months.map(({ month, count, totals }) => (
                    <li key={month} className="ImportModal__row">
                      <span>{formatMonth(month)}</span>
                      <span className="keep-case">
                        {count} · {formatTotals(totals)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {kindsSummary && (
              <p className="ImportModal__hint">
                Totals are spending only. Also coming in: {kindsSummary}.
              </p>
            )}
            {skippedByMapping > 0 && (
              <p className="ImportModal__hint">
                {skippedByMapping} row{skippedByMapping === 1 ? "" : "s"} in skipped categories
                won't be imported.
              </p>
            )}
          </>
        )}

        {file && heldBack > 0 && (
          <p className="ImportModal__hint" role="status">
            Refunds, income and loans can&apos;t be imported right now, so{" "}
            {plural(heldBack, "row is", "rows are")} left out. Try again later.
          </p>
        )}

        {isImporting && progress && (
          <p className="ImportModal__progress" role="status">
            importing {progress.done} / {progress.total}
            <LoadingDots label="" />
          </p>
        )}
        {importFailed && (
          <p className="error-message">
            The import stopped partway. Try again: rows already imported will be skipped.
          </p>
        )}
      </Modal.Body>
      <Modal.Actions>
        <Button text="cancel" variant="secondary" disabled={isImporting} onClick={onClose} />
        <Button
          text={
            rows.length > 0
              ? `import ${rows.length} ${rows.length === 1 ? "entry" : "entries"}`
              : "import"
          }
          variant="primary"
          disabled={rows.length === 0 || isImporting || isChecking}
          loading={isImporting}
          onClick={() => void handleImport()}
        />
      </Modal.Actions>
    </Modal>
  );
};

export default ImportModal;
