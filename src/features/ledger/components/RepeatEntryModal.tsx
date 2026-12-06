import { useState } from "react";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import Segmented from "@/components/Segmented";
import { InlineSelect } from "@/components/Select";
import Switch from "@/components/Switch";
import {
  dayChoices,
  firstBooking,
  formatDueDay,
  MAX_SCHEDULES_PER_CATEGORY,
  MONTH_OPTIONS,
  ordinal,
  repeatOnDate,
  repeatPhrase,
  EntryRepeat,
  ScheduleRepeat,
  withDay,
  withMonth,
} from "@/utils/schedules";
import { FIXED_HELP } from "./CategoryDetail";

type Every = "never" | "month" | "year";

type RepeatEntryModalProps = {
  isOpen: boolean;
  onClose: () => void;
  value: EntryRepeat;
  onDone: (value: EntryRepeat) => void;
  /** The entry's date ("YYYY-MM-DD"): it's logged by hand, so the repeat starts after it. */
  date: string;
  today: string;
  categoryName: string;
  /** The category is a fixed cost already. */
  fixed: boolean;
  /** Scheduled payments the category has; undefined while they load. */
  scheduleCount?: number;
};

/**
 * "Repeat this entry", from the add form's [↻]: monthly or yearly, and the category as a
 * fixed cost (scheduled payments only go in fixed ones). Nothing is saved here: Add logs
 * the entry and then sets the schedule up, so it's one action.
 */
export const RepeatEntryModal = ({ isOpen, onClose, ...rest }: RepeatEntryModalProps) => (
  <Modal isOpen={isOpen} onClose={onClose} className="RepeatEntryModal">
    {/* Mounted per opening, so each starts from what the form holds. */}
    {isOpen && <RepeatEntryForm onClose={onClose} {...rest} />}
  </Modal>
);

const RepeatEntryForm = ({
  onClose,
  value,
  onDone,
  date,
  today,
  categoryName,
  fixed,
  scheduleCount,
}: Omit<RepeatEntryModalProps, "isOpen">) => {
  const [draft, setDraft] = useState(value);
  const { repeat } = draft;
  const every: Every = repeat?.every ?? "never";
  const full = (scheduleCount ?? 0) >= MAX_SCHEDULES_PER_CATEGORY;

  const setEvery = (next: Every) =>
    setDraft((d) =>
      next === "never"
        ? { ...d, repeat: null, dayPicked: false }
        : // A new repeat (or monthly ↔ yearly) falls on the entry's date again.
          { ...d, repeat: repeatOnDate(next, date), dayPicked: false },
    );
  const pick = (next: ScheduleRepeat) => setDraft((d) => ({ ...d, repeat: next, dayPicked: true }));

  const next = repeat && firstBooking(repeat, today, true, date);
  const thisYear = today.slice(0, 4);
  const name = <span className="keep-case">{categoryName}</span>;

  return (
    <>
      <Modal.Header title="Repeat this entry" />
      <Modal.Body className="RepeatEntryModal__body">
        <Segmented<Every>
          aria-label="Repeats"
          weight="sub"
          value={every}
          onChange={setEvery}
          options={[
            { id: "never", label: "never" },
            ...(["month", "year"] as const).map((id) => ({
              id,
              label: id === "month" ? "monthly" : "yearly",
              disabled: full && every !== id,
              hint: `${categoryName} already has ${MAX_SCHEDULES_PER_CATEGORY} scheduled payments.`,
            })),
          ]}
        />

        {repeat && (
          <p className="RepeatEntryModal__on">
            on
            {repeat.every === "year" && (
              <InlineSelect
                aria-label="Month"
                value={String(repeat.month)}
                onChange={(m) => pick(withMonth(repeat, Number(m)))}
                options={MONTH_OPTIONS}
              />
            )}
            <InlineSelect
              aria-label="Day"
              value={String(repeat.day)}
              onChange={(d) => pick(withDay(repeat, Number(d)))}
              options={dayChoices(repeat).map((d) => ({
                value: String(d),
                label: repeat.every === "month" ? ordinal(d) : String(d),
              }))}
            />
          </p>
        )}

        {repeat && next && (
          <p className="RepeatEntryModal__help">
            Add logs this entry now. After that it's logged for you {repeatPhrase(repeat)}, from{" "}
            {formatDueDay(next, thisYear)}, around 8am, with a notification so you can fix the
            amount if it changed. Change or stop it any time under {name} in Categories.
          </p>
        )}

        {/* A switch only while it's yours to flip: a fixed category, or one a repeat makes
            fixed, gets a sentence (a disabled switch would fade the reason too). */}
        {fixed ? (
          <p className="RepeatEntryModal__fixedNote">{name} is a fixed cost.</p>
        ) : repeat ? (
          <p className="RepeatEntryModal__fixedNote">
            {name} becomes a fixed cost: scheduled payments go in fixed costs.
          </p>
        ) : (
          <Switch
            label={<>{name} is a fixed cost</>}
            hint={FIXED_HELP}
            checked={draft.makeFixed}
            onChange={(makeFixed) => setDraft((d) => ({ ...d, makeFixed }))}
          />
        )}
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        <Button
          text="Done"
          size="sm"
          variant="primary"
          onClick={() => {
            // Only the switch's own value: a repeat's need for a fixed category is worked
            // out when it's added, for whichever category the entry is in by then.
            onDone(draft);
            onClose();
          }}
        />
      </Modal.Actions>
    </>
  );
};

export default RepeatEntryModal;
