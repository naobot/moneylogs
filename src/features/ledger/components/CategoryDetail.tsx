import { FormEvent, ReactNode, useState } from "react";

import Button from "@/components/Button";
import Field from "@/components/Field";
import SectionLabel from "@/components/SectionLabel";
import Switch from "@/components/Switch";
import { LedgerCategory } from "@/types/ledger";
import { Currency } from "@/types/user";
import { MAX_CATEGORY_NAME_LENGTH } from "@/utils/ledger";
import {
  BudgetDrafts,
  categoryEmoji,
  categoryNameError,
  CategoryOp,
  isFixedCategory,
} from "@/utils/ledgerCategories";
import CategoryBudget from "./CategoryBudget";
import { isActiveSublog } from "@/utils/sublogs";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import { LastMonthSpent, spentText, fullMonthName } from "./lastMonthSpent";

export const FIXED_HELP =
  "Fixed costs like rent and bills still count toward the budget, but the buddy won't fuss over them or judge the month's pace by them.";

type CategoryDetailProps = {
  category: LedgerCategory;
  /** Every category, for name clashes. */
  all: ReadonlyArray<LedgerCategory>;
  /** The only active category left: it can't be archived or deleted. */
  lastActive: boolean;
  defaultCurrency: Currency;
  save: (op: CategoryOp) => void;
  budgetDrafts: BudgetDrafts;
  onBudgetChange: (currency: Currency, raw: string) => void;
  /** Saves this category's typed budget fields (when one is left). */
  onBudgetCommit: () => void;
  /** Removes one budget straight away, dropping anything typed into its field. */
  onBudgetRemove: (currency: Currency) => void;
  /** Asks to archive or delete it (the manager confirms, explaining what happens). */
  onArchive: () => void;
  onDelete: () => void;
  /** The scheduled payments section (a fixed, active category only). */
  scheduled?: ReactNode;
  /** Last month's spending, to set the budget against; null until read. */
  lastMonth?: LastMonthSpent | null;
};

/**
 * One category's settings: each title on the line with its input, and any fine print
 * written out at the end of its section (not in a hover tip, which touch screens never
 * show). Remounted per category (keyed by id), so a half-typed rename doesn't leak.
 */
export const CategoryDetail = ({
  category,
  all,
  lastActive,
  defaultCurrency,
  save,
  budgetDrafts,
  onBudgetChange,
  onBudgetCommit,
  onBudgetRemove,
  onArchive,
  onDelete,
  scheduled,
  lastMonth,
}: CategoryDetailProps) => {
  const { id, name, archived } = category;
  const [renaming, setRenaming] = useState<string | null>(null);

  const renameError = renaming !== null ? categoryNameError(renaming, all, id) : undefined;
  const commitRename = () => {
    if (renaming === null) return;
    if (!renameError && renaming.trim() !== name) save({ type: "rename", id, name: renaming });
    setRenaming(null);
  };

  const fixed = isFixedCategory(category);
  const linked = isActiveSublog(category);
  const sublogLinks = useSublogLinks(all);
  const sublogId = sublogLinks.get(id);

  return (
    <div className="CategoryDetail">
      <Section>
        <form
          className="CategoryDetail__field"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            commitRename();
          }}
        >
          <Field
            label="name"
            className="CategoryDetail__nameField"
            aria-label={`Rename ${name}`}
            value={renaming ?? name}
            maxLength={MAX_CATEGORY_NAME_LENGTH + 5}
            onChange={(e) => setRenaming(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Escape" && renaming !== null) {
                // Revert the typing without also closing the modal.
                e.stopPropagation();
                setRenaming(null);
              }
            }}
          />
          {renameError && <small className="CategoryManager__error">{renameError}</small>}
        </form>
        <EmojiField category={category} save={save} />
      </Section>

      {/* A sublog says so first, with the way into its log (PR #298 review). */}
      {linked && (
        <Section help="To stop counting it here, unlink it in that log's actions; past months keep their totals.">
          <SectionLabel
            as="h3"
            aside={
              sublogId && (
                <SectionLabel.Action to={`/l/${sublogId}`} aria-label={`Open the ${name} log`}>
                  open ›
                </SectionLabel.Action>
              )
            }
          >
            sublog
          </SectionLabel>
          <p className="CategoryDetail__sublog">
            This line is the <strong className="keep-case">{name}</strong> log&apos;s spending:
            entries by people who are in both logs. You log them there, and this line shows their
            total.
          </p>
        </Section>
      )}

      {!archived && (
        <Section>
          <SectionLabel as="h3">spending</SectionLabel>
          <Switch
            label="fixed cost"
            hint={FIXED_HELP}
            checked={fixed}
            onChange={(on) => save({ type: "setFixed", id, fixed: on })}
          />
        </Section>
      )}

      {!archived && fixed && !linked && scheduled}

      {!archived && (
        <CategoryBudget
          spentLastMonth={
            lastMonth &&
            `Spent in ${fullMonthName(lastMonth.month)}: ${spentText(lastMonth.summary.byCategory[id])}.`
          }
          category={category}
          defaultCurrency={defaultCurrency}
          budgetDrafts={budgetDrafts}
          onBudgetChange={onBudgetChange}
          onBudgetCommit={onBudgetCommit}
          onBudgetRemove={onBudgetRemove}
        />
      )}

      {!linked && (
        <Section
          help={
            lastActive
              ? "A log needs at least one category, so this one has to stay."
              : category.sublog
                ? "This line was a sublog, and its past months still hold that log's totals, so it can be archived but not deleted."
                : undefined
          }
        >
          <div className="CategoryDetail__buttons">
            {archived ? (
              <Button
                text="restore"
                size="sm"
                variant="secondary"
                aria-label={`Restore ${name}`}
                onClick={() => save({ type: "unarchive", id })}
              />
            ) : (
              <Button
                text="archive"
                size="sm"
                variant="secondary"
                className="CategoryDetail__archive"
                aria-label={`Archive ${name}`}
                disabled={lastActive}
                onClick={onArchive}
              />
            )}
            <Button
              text="delete…"
              size="sm"
              variant="danger"
              aria-label={`Delete ${name}`}
              disabled={lastActive || !!category.sublog}
              onClick={onDelete}
            />
          </div>
        </Section>
      )}
    </div>
  );
};

/**
 * The category's emoji, saved as soon as one is typed or picked (a second one replaces
 * the first); emptying the field removes it. Anything that isn't an emoji stays in the
 * field with a note, unsaved, until the field is left.
 */
const EmojiField = ({
  category,
  save,
}: {
  category: LedgerCategory;
  save: (op: CategoryOp) => void;
}) => {
  const { id, name, emoji } = category;
  const [typed, setTyped] = useState<string | null>(null);
  const set = (next: string | null) => {
    if (next !== (emoji ?? null)) save({ type: "setEmoji", id, emoji: next });
  };
  return (
    <Field
      label="emoji"
      className="CategoryDetail__emojiField"
      aria-label={`Emoji for ${name}`}
      value={typed ?? emoji ?? ""}
      hint="Shown beside the name in the log. On a computer, Ctrl+Cmd+Space (Mac) or Win+. (Windows) opens the emoji picker."
      error={typed !== null ? "Just one emoji." : undefined}
      autoComplete="off"
      onChange={(e) => {
        const raw = e.target.value;
        // Backspace (or cut) that shortens the field clears it, so deleting part of a
        // joined emoji (👩‍👩‍👧) doesn't leave a different one behind.
        if (!raw.trim() || (emoji && raw.length < emoji.length && emoji.startsWith(raw))) {
          setTyped(null);
          set(null);
          return;
        }
        const picked = categoryEmoji(raw);
        if (picked) {
          setTyped(null);
          set(picked);
        } else setTyped(raw);
      }}
      onBlur={() => setTyped(null)}
    />
  );
};

/** A block of settings, with its fine print (if any) at the end. */
const Section = ({ help, children }: { help?: ReactNode; children: ReactNode }) => (
  <section className="CategoryDetail__section">
    {children}
    {help && <p className="CategoryDetail__help">{help}</p>}
  </section>
);

export default CategoryDetail;
