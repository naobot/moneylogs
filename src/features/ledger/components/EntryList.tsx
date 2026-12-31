import { CSSProperties, HTMLAttributes, ReactNode, useEffect, useRef, useState } from "react";
import cx from "classnames";
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Link } from "react-router-dom";
import { LedgerCategory, LedgerEntry, LedgerEntryInput, LedgerRollup } from "@/types/ledger";
import { resolveCategory } from "@/utils/ledger";
import { Currency } from "@/types/user";
import dayjs from "@/utils/configuredDayjs";
import { formatDate } from "@/utils/dateFormat";
import Marquee from "@/components/Marquee";
import {
  entryBadgeKind,
  formatAmount,
  formatEntryAmount,
  groupEntriesByDay,
  planMove,
} from "@/utils/ledgerEntries";
import Totals from "./Totals";

import Icon from "@/components/Icon";
import Menu, { MenuItem } from "@/components/Menu";
import Modal from "@/components/Modal";
import Button from "@/components/Button";
import SectionLabel from "@/components/SectionLabel";
import EntryForm, { type EntrySplitting } from "./EntryForm";
import EntryBadge from "./EntryBadge";
import { isFixedCategory } from "@/utils/ledgerCategories";
import { isIncome, isPayment, spendingEffect } from "../../../../functions/src/ledgerAggregate";
import { paymentWords, splitMarkWords } from "@/utils/split";
import { reportError } from "@/utils/reportError";
import { SublogDayRow, SublogPaths, withSublogDays } from "@/utils/sublogs";
import { SublogName } from "@/features/ledger/sublogs/SublogName";

/**
 * What a split expense adds to its log's totals (the members' shares: spendingEffect),
 * when that isn't its whole price; null for anything else (not split, all the members',
 * a payment, income). Unsigned: a refund's sign is the row's "+".
 */
export const shareCounted = (
  entry: LedgerEntry,
  splitting: Pick<EntrySplitting, "log"> | undefined,
): number | null => {
  if (!splitting || isPayment(entry) || isIncome(entry)) return null;
  const counted = Math.abs(spendingEffect(entry, splitting.log));
  return Math.round(counted * 100) === Math.round(entry.amount * 100) ? null : counted;
};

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
  /**
   * Drag your own entries within a day. Wider screens: a ⋮⋮ handle on the row's hover.
   * Phones: ⋯ → reorder shows the handles for that day until "done". Unset: no reordering
   * (search results, the landing preview).
   */
  onMove?: (positions: ReadonlyMap<string, number>) => Promise<unknown>;
  /** A log that splits costs: rows say how they were split, and payments read as such. */
  splitting?: EntrySplitting;
  /** List payments (loans and paybacks) among the entries; hidden ones still count in the totals. */
  showPayments?: boolean;
  /** Edit one of your payments (in its own sheet, not the entry form). Unset: no edit. */
  onEditPayment?: (entry: LedgerEntry) => void;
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
  onMove,
  splitting,
  showPayments = true,
  onEditPayment,
}: EntryListProps) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  // Phones: the day whose handles are out (⋯ → reorder).
  const [reorderingDay, setReorderingDay] = useState<string | null>(null);
  // Dropped entries' new positions, shown until their writes settle so the row doesn't
  // jump back while the snapshot catches up.
  const [moving, setMoving] = useState<ReadonlyMap<string, number>>(new Map());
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

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const placed = moving.size
    ? entries.map((e) => (moving.has(e.id) ? { ...e, position: moving.get(e.id) } : e))
    : entries;
  const days = withSublogDays(groupEntriesByDay([...placed], splitting?.log), rollups, categories);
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

  const isMine = (entry: LedgerEntry) => !!currentUid && entry.authorUid === currentUid;
  // A day can be reordered when it has one of your entries and something to move it past.
  const canReorder = (dayEntries: LedgerEntry[]) =>
    !!onMove && dayEntries.length > 1 && dayEntries.some(isMine);

  const moveEntry = (dayEntries: LedgerEntry[], { active, over }: DragEndEvent) => {
    if (!onMove || !over || active.id === over.id) return;
    const from = dayEntries.findIndex((e) => e.id === active.id);
    const to = dayEntries.findIndex((e) => e.id === over.id);
    if (from === -1 || to === -1) return;
    const order = arrayMove(dayEntries, from, to);
    // Usually just the dragged entry; a few of your own around it when there's no room
    // between its neighbours. Null: no room at all, so it stays where it was.
    const positions = planMove(order, to, isMine);
    if (!positions) return;
    setMoving((m) => new Map([...m, ...positions]));
    void onMove(positions)
      .catch((err) => reportError(err, { feature: "ledger_entry", action: "move_entry" }))
      .finally(() =>
        setMoving((m) => {
          const next = new Map(m);
          for (const id of positions.keys()) next.delete(id);
          return next;
        }),
      );
  };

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
      <div className={cx("EntryList", { "EntryList--reorderable": !!onMove })}>
        {days.map((day) => {
          const isToday = day.date === today;
          const note = dayNotes?.notes.get(day.date);
          // A day of hidden payments stays, with a line saying how many are hidden (PR #420
          // review). Payments are never spending, so the day's total is the same either way.
          const dayEntries = showPayments ? day.entries : day.entries.filter((e) => !isPayment(e));
          const hidden = showPayments ? [] : day.entries.filter(isPayment);
          const hiddenPayments = hidden.length;
          const reorderable = canReorder(dayEntries);
          const reordering = reorderable && reorderingDay === day.date;
          const rows = dayEntries.map((entry) => {
            const mine = isMine(entry);
            const payment = isPayment(entry);
            const resolved = resolveCategory(entry.categoryId, categories);
            // A payment reads as who paid whom; the category line says what it is.
            const category = payment
              ? paymentWords(entry, currentUid, (id) => splitting?.nameOf(id) ?? "someone")
              : resolved.name;
            // Who kept it to themselves: a member by their profile (undefined while it
            // loads), anyone else by the name on the entry ("deleted user" once deleted).
            const author = splitting?.participants.find((p) => p.id === entry.authorUid);
            const mark = splitMarkWords(
              entry,
              currentUid,
              author ? author.name : entry.authorName || undefined,
            );
            const paidByName =
              entry.paidBy && splitting ? splitting.nameOf(entry.paidBy) : undefined;
            // Split costs: the row's amount is what it adds to this log's totals, as the
            // day's subtotal counts it: the members' shares (in a personal log, yours),
            // whoever paid. When that isn't the whole price, the price says so beside it.
            const counted = shareCounted(entry, splitting);
            const marks = [
              payment ? "loans & paybacks" : null,
              paidByName ? `paid by ${paidByName}` : null,
              counted !== null ? `of ${formatAmount(entry.amount, entry.currency)}` : null,
              mark,
            ].filter((m): m is string => !!m);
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
                      split: entry.split ?? null,
                      paidBy: entry.paidBy,
                      oneOff: entry.oneOff === true,
                    }}
                    splitting={splitting}
                    scheduled={!!entry.scheduleId}
                    onSubmit={async (input) => {
                      await onEdit(entry.id, input);
                      setEditingId(null);
                    }}
                    onCancel={() => setEditingId(null)}
                  />
                </li>
              );
            }
            // A one-off, scheduled or fixed: its icon right after the note.
            const badge = payment
              ? null
              : entryBadgeKind({
                  oneOff: entry.oneOff,
                  scheduled: !!entry.scheduleId,
                  fixed: entry.kind !== "credit" && isFixedCategory(resolved),
                });
            const hasNote = !!entry.note || !!badge || showAuthors || marks.length > 0;
            return (
              <EntryRow
                key={entry.id}
                id={entry.id}
                sortable={reorderable}
                draggable={mine}
                label={`${category}${entry.note ? `, ${entry.note}` : ""}`}
              >
                <span className="EntryList__what">
                  <strong className="EntryList__category keep-case">
                    {resolved.emoji && <CategoryEmoji emoji={resolved.emoji} />}
                    <Marquee host=".EntryList__row">{category}</Marquee>
                  </strong>
                  {hasNote && (
                    <span className="EntryList__note">
                      {entry.note}
                      {badge && (
                        <>
                          {entry.note ? " " : ""}
                          <EntryBadge kind={badge} iconOnly />
                        </>
                      )}
                      {showAuthors && (
                        <span className="EntryList__author">
                          {entry.note ? " · " : ""}
                          {entry.authorName}
                        </span>
                      )}
                      {marks.map((m, i) => (
                        <span key={m} className="EntryList__splitMark">
                          {entry.note || showAuthors || i > 0 ? " · " : ""}
                          {m}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <strong
                  className={cx("EntryList__amount", {
                    "EntryList__amount--credit":
                      entry.kind === "credit" || (payment && entry.to === currentUid),
                  })}
                  title={entry.kind === "credit" ? "money in" : undefined}
                >
                  {payment && entry.to === currentUid ? "+" : ""}
                  {counted !== null
                    ? `${entry.kind === "credit" ? "+" : ""}${formatAmount(counted, entry.currency)}`
                    : formatEntryAmount(entry)}
                </strong>
                <span className="EntryList__actions">
                  {mine && (
                    <>
                      {/* Wider screens: icon buttons, shown on the row's hover. */}
                      {/* A payment is changed in its own sheet (the settle sheet). */}
                      {(!payment || onEditPayment) && (
                        <button
                          type="button"
                          className="EntryList__icon"
                          aria-label={`Edit ${category}`}
                          title="edit"
                          onClick={() =>
                            payment ? onEditPayment?.(entry) : setEditingId(entry.id)
                          }
                        >
                          <Icon type="pencil" size={20} />
                        </button>
                      )}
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
                        {(!payment || onEditPayment) && (
                          <MenuItem
                            icon="pencil"
                            onSelect={() =>
                              payment ? onEditPayment?.(entry) : setEditingId(entry.id)
                            }
                          >
                            edit
                          </MenuItem>
                        )}
                        {reorderable && (
                          <MenuItem onSelect={() => setReorderingDay(day.date)}>
                            {/* In the icons' 24px slot, so the words line up. */}
                            <span className="EntryList__menuGrip" aria-hidden="true">
                              <span className="GripDots">⋮⋮</span>
                            </span>
                            reorder
                          </MenuItem>
                        )}
                        <MenuItem icon="trash" onSelect={() => setDeletingEntry(entry)}>
                          delete
                        </MenuItem>
                      </Menu>
                    </>
                  )}
                </span>
              </EntryRow>
            );
          });
          return (
            <section
              key={day.date}
              className={cx("EntryList__day", { "EntryList__day--reordering": reordering })}
              aria-label={day.label}
            >
              {/* Today keeps the black bar, once per list; earlier days are section labels. */}
              <SectionLabel
                variant={isToday ? "today" : "default"}
                className="EntryList__day__header"
                aside={
                  reordering ? (
                    <SectionLabel.Action onClick={() => setReorderingDay(null)}>
                      done
                    </SectionLabel.Action>
                  ) : (
                    <Totals totals={day.subtotals} />
                  )
                }
              >
                {isToday ? `today · ${day.label}` : day.label}
              </SectionLabel>
              {note && <div className="EntryList__dayNote">{note}</div>}
              {reorderable ? (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={(event) => moveEntry(dayEntries, event)}
                >
                  <SortableContext
                    items={dayEntries.map((e) => e.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <ul>{rows}</ul>
                  </SortableContext>
                </DndContext>
              ) : (
                <ul>{rows}</ul>
              )}
              {hiddenPayments > 0 && (
                <p className="EntryList__hiddenPayments">
                  {hiddenPayments === 1 ? "1 payment" : `${hiddenPayments} payments`} hidden
                </p>
              )}
              {day.sublogs.map((row) => (
                <SublogRow
                  key={row.categoryId}
                  row={row}
                  to={sublogs?.get(row.categoryId) ?? undefined}
                  emoji={resolveCategory(row.categoryId, categories).emoji}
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
          <Modal.CancelButton />
          <Button
            onClick={() => void confirmDelete()}
            text="Delete"
            variant="danger"
            loading={isDeleting}
          />
        </Modal.Actions>
      </Modal>
    </>
  );
};

/**
 * One entry's row. In a day that can be reordered, a sortable item: your own rows get the
 * ⋮⋮ handle that starts a drag (only the handle, so it can't fight scrolling or taps;
 * Space on a focused handle, then arrows, for keyboards), and everyone's rows make way.
 */
const EntryRow = ({
  id,
  sortable,
  draggable,
  label,
  children,
}: {
  id: string;
  sortable: boolean;
  draggable: boolean;
  label: string;
  children: ReactNode;
}) =>
  sortable ? (
    <SortableEntryRow id={id} draggable={draggable} label={label}>
      {children}
    </SortableEntryRow>
  ) : (
    <li className="EntryList__row">{children}</li>
  );

const SortableEntryRow = ({
  id,
  draggable,
  label,
  children,
}: {
  id: string;
  draggable: boolean;
  label: string;
  children: ReactNode;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: { draggable: !draggable, droppable: false },
  });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition };
  return (
    <li
      ref={setNodeRef}
      className={cx("EntryList__row", "EntryList__row--sortable", {
        "EntryList__row--draggable": draggable,
        "EntryList__row--dragging": isDragging,
      })}
      style={style}
    >
      {draggable ? (
        <span
          className="EntryList__handle"
          {...(attributes as HTMLAttributes<HTMLSpanElement>)}
          {...listeners}
          aria-label={`Move ${label}`}
          title="drag to reorder"
        >
          <span className="GripDots" aria-hidden="true">
            ⋮⋮
          </span>
        </span>
      ) : null}
      {children}
    </li>
  );
};

/**
 * A category's emoji before its name. Decoration: the name beside it says the same. On
 * wider screens it sits in the drag handle's room at the row's left, and makes way for
 * the handle while your own row is hovered (Ledger.scss).
 */
const CategoryEmoji = ({ emoji }: { emoji: string }) => (
  <span className="EntryList__emoji" aria-hidden="true">
    {emoji}
  </span>
);

/**
 * A sublog's spending on one day: its total and how many entries made it, opening the
 * sublog. Read-only here; the entries themselves live in the sublog.
 */
const SublogRow = ({ row, to, emoji }: { row: SublogDayRow; to?: string; emoji?: string }) => {
  const content = (
    <>
      <span className="SublogRow__name">
        {emoji && <CategoryEmoji emoji={emoji} />}
        <SublogName name={row.name} marqueeHost=".SublogRow" />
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
