import { ReactNode, useEffect, useRef, useState } from "react";
import cx from "classnames";

import { Link } from "react-router-dom";
import { LedgerCategory, LedgerEntry, LedgerEntryInput, LedgerRollup } from "@/types/ledger";
import { resolveCategory } from "@/utils/ledger";
import { Currency } from "@/types/user";
import dayjs from "@/utils/configuredDayjs";
import { formatDate } from "@/utils/dateFormat";
import { formatEntryAmount, groupEntriesByDay } from "@/utils/ledgerEntries";
import Totals from "./Totals";

import Icon from "@/components/Icon";
import Menu, { MenuItem } from "@/components/Menu";
import Modal from "@/components/Modal";
import Button from "@/components/Button";
import SectionLabel from "@/components/SectionLabel";
import EntryForm from "./EntryForm";
import { reportError } from "@/utils/reportError";
import { SublogDayRow, SublogPaths, withSublogDays } from "@/utils/sublogs";
import { SublogMark, SublogName } from "@/features/ledger/sublogs/SublogName";

type EntryListProps = {
  entries: ReadonlyArray<LedgerEntry>;
  categories: ReadonlyArray<LedgerCategory>;
  /** Each sublog's month here: one row per sublog per day, never its entries. */
  rollups?: ReadonlyArray<LedgerRollup>;
  /** Linked category id → path into its sublog (null: the viewer can't open it). */
  sublogs?: SublogPaths;
  currentUid?: string;
  /** Today (YYYY-MM-DD): its day header is the list's one black bar. */
  today?: string;
  /**
   * Something for under a day's header, by day (the no-spend checks). Each of those days
   * gets its place in the list even with nothing logged, at 0 in `currency`.
   */
  dayNotes?: { notes: ReadonlyMap<string, ReactNode>; currency: Currency };
  showAuthors: boolean;
  isSavingEdit: boolean;
  isDeleting: boolean;
  onEdit: (entryId: string, input: LedgerEntryInput) => Promise<unknown>;
  onDelete: (entryId: string) => Promise<unknown>;
};

export const EntryList = ({
  entries,
  categories,
  rollups = [],
  sublogs,
  currentUid,
  today,
  dayNotes,
  showAuthors,
  isSavingEdit,
  isDeleting,
  onEdit,
  onDelete,
}: EntryListProps) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<LedgerEntry | null>(null);
  const editingRowRef = useRef<HTMLLIElement>(null);

  // Bring the entry being edited to the top of the log. scrollIntoView stops wherever the
  // scroller runs out of room, so near the bottom of a short list it only dims.
  useEffect(() => {
    if (!editingId) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    editingRowRef.current?.scrollIntoView?.({
      block: "start",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [editingId]);

  const days = withSublogDays(groupEntriesByDay([...entries]), rollups, categories);
  for (const date of dayNotes?.notes.keys() ?? []) {
    if (days.some((d) => d.date === date)) continue;
    const at = days.findIndex((d) => d.date < date);
    days.splice(at === -1 ? days.length : at, 0, {
      date,
      label: formatDate(dayjs(date), { year: false }),
      entries: [],
      subtotals: { [dayNotes!.currency]: 0 },
      sublogs: [],
    });
  }

  const confirmDelete = async () => {
    if (!deletingEntry) return;
    try {
      await onDelete(deletingEntry.id);
      setDeletingEntry(null);
    } catch (err) {
      reportError(err, { feature: "ledger_entry", action: "delete_entry" });
    }
  };

  return (
    <>
      {/* While editing, dim everything but the entry, so the add form above doesn't
          read as a second editor. Clicking the dimmed area cancels, like a modal. */}
      {editingId && (
        <div
          className="EntryList__scrim"
          aria-hidden="true"
          onClick={() => !isSavingEdit && setEditingId(null)}
        />
      )}
      <div className="EntryList">
        {days.map((day) => {
          const isToday = day.date === today;
          const note = dayNotes?.notes.get(day.date);
          return (
            <section key={day.date} className="EntryList__day" aria-label={day.label}>
              {/* Today keeps the black bar, once per list; earlier days are section labels. */}
              <SectionLabel
                variant={isToday ? "today" : "default"}
                className="EntryList__day__header"
                aside={<Totals totals={day.subtotals} />}
              >
                {isToday ? `today · ${day.label}` : day.label}
              </SectionLabel>
              {note && <div className="EntryList__dayNote">{note}</div>}
              <ul>
                {day.entries.map((entry) => {
                  const isMine = !!currentUid && entry.authorUid === currentUid;
                  const category = resolveCategory(entry.categoryId, categories).name;
                  if (editingId === entry.id) {
                    return (
                      <li
                        key={entry.id}
                        ref={editingRowRef}
                        className="EntryList__row EntryList__row--editing"
                      >
                        <EntryForm
                          mode="edit"
                          categories={categories}
                          isSaving={isSavingEdit}
                          initial={{
                            kind: entry.kind ?? "spend",
                            amount: String(entry.amount),
                            currency: entry.currency,
                            categoryId: entry.categoryId,
                            date: entry.date,
                            note: entry.note ?? "",
                          }}
                          onSubmit={async (input) => {
                            await onEdit(entry.id, input);
                            setEditingId(null);
                          }}
                          onCancel={() => setEditingId(null)}
                        />
                      </li>
                    );
                  }
                  const hasNote = !!entry.note || !!entry.scheduleId || showAuthors;
                  return (
                    <li key={entry.id} className="EntryList__row">
                      <span className="EntryList__what">
                        <strong className="EntryList__category keep-case">{category}</strong>
                        {hasNote && (
                          <span className="EntryList__note">
                            {entry.scheduleId && (
                              <span
                                className="EntryList__scheduled"
                                role="img"
                                aria-label="scheduled"
                                title="logged by a scheduled payment"
                              >
                                ↻{" "}
                              </span>
                            )}
                            {entry.note}
                            {showAuthors && (
                              <span className="EntryList__author">
                                {entry.note ? " · " : ""}
                                {entry.authorName}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                      <strong
                        className={cx("EntryList__amount", {
                          "EntryList__amount--credit": entry.kind === "credit",
                        })}
                        title={entry.kind === "credit" ? "money in" : undefined}
                      >
                        {formatEntryAmount(entry)}
                      </strong>
                      <span className="EntryList__actions">
                        {isMine && (
                          <>
                            {/* Wider screens: icon buttons, shown on the row's hover. */}
                            <button
                              type="button"
                              className="EntryList__icon"
                              aria-label={`Edit ${category}`}
                              title="edit"
                              onClick={() => setEditingId(entry.id)}
                            >
                              <Icon type="pencil" size={20} />
                            </button>
                            <button
                              type="button"
                              className="EntryList__icon"
                              aria-label={`Delete ${category}`}
                              title="delete"
                              onClick={() => setDeletingEntry(entry)}
                            >
                              <Icon type="trash" size={20} />
                            </button>
                            {/* Phones: one ⋯ that opens them as a menu. */}
                            <Menu
                              aria-label={`Actions for ${category}`}
                              align="end"
                              trigger={(trigger) => (
                                <button
                                  type="button"
                                  {...trigger}
                                  aria-label={`Actions for ${category}`}
                                  className={`EntryList__more ${trigger.className}`}
                                >
                                  ⋯
                                </button>
                              )}
                            >
                              <MenuItem icon="pencil" onSelect={() => setEditingId(entry.id)}>
                                edit
                              </MenuItem>
                              <MenuItem icon="trash" onSelect={() => setDeletingEntry(entry)}>
                                delete
                              </MenuItem>
                            </Menu>
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {day.sublogs.map((row) => (
                <SublogRow
                  key={row.categoryId}
                  row={row}
                  to={sublogs?.get(row.categoryId) ?? undefined}
                />
              ))}
            </section>
          );
        })}
      </div>
      <Modal isOpen={!!deletingEntry} onClose={() => setDeletingEntry(null)} disabled={isDeleting}>
        <Modal.Header title={"Delete entry"}>Delete entry</Modal.Header>
        <Modal.Body>
          {deletingEntry && (
            <p>
              Delete{" "}
              <strong>
                {formatEntryAmount(deletingEntry)} ·{" "}
                {resolveCategory(deletingEntry.categoryId, categories).name}
              </strong>
              {deletingEntry.note ? ` (${deletingEntry.note})` : ""}?
            </p>
          )}
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton text="Nevermind" />
          <Button
            onClick={() => void confirmDelete()}
            text="Delete"
            variant="primary"
            loading={isDeleting}
          />
        </Modal.Actions>
      </Modal>
    </>
  );
};

/**
 * A sublog's spending on one day: its total and how many entries made it, opening the
 * sublog. Read-only here; the entries themselves live in the sublog.
 */
const SublogRow = ({ row, to }: { row: SublogDayRow; to?: string }) => {
  const content = (
    <>
      <span className="SublogRow__name">
        <SublogMark />
        <SublogName name={row.name} />
      </span>
      <span className="SublogRow__count">
        {row.count} {row.count === 1 ? "entry" : "entries"} · logged in its own log
      </span>
      <span className="SublogRow__amount">
        <Totals totals={row.amounts} />
      </span>
      <span className="SublogRow__open" aria-hidden="true">
        {to ? "›" : ""}
      </span>
    </>
  );
  return to ? (
    <Link className="SublogRow" to={to} aria-label={`${row.name}: open this sublog`}>
      {content}
    </Link>
  ) : (
    <div className="SublogRow">{content}</div>
  );
};

export default EntryList;
