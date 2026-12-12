import { useMemo, useState } from "react";

import Button from "@/components/Button";
import Field from "@/components/Field";
import PickerText from "@/components/PickerText";
import RowButton from "@/components/RowButton";
import Segmented from "@/components/Segmented";
import Switch from "@/components/Switch";
import { useCurrentUser } from "@/contexts";
import { useLedgerBalances } from "@/hooks/useLedgerBalances";
import { PersonChangeError, useLedgerSplitQuery } from "@/hooks/useLedgerSplitQuery";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import { useToastContext } from "@/hooks/useToastContext";
import type { Ledger, LedgerPerson } from "@/types/ledger";
import { track } from "@/utils/analytics";
import { todayInTz } from "@/utils/ledger";
import { reportError } from "@/utils/reportError";
import {
  activePeople,
  balanceWords,
  isEqualParts,
  isSharedLedger,
  MAX_PEOPLE,
  MAX_PERSON_NAME,
  openBalance,
  PERSON_ERROR_TEXT,
  type Participant,
  partsLabel,
  splitOn,
  splitParticipants,
  weightsForEditor,
  earliestSplitSince,
  peopleToShow,
} from "@/utils/split";
import SplitIntro from "./intro/SplitIntro";
import "./split.scss";

const failed = (err: unknown, action: string) => {
  if (err instanceof PersonChangeError) return PERSON_ERROR_TEXT[err.reason];
  reportError(err, { feature: "split", action, toast: false });
  return "Couldn't save that. Please try again.";
};

/**
 * "split costs" in a financial log's Manage modal, for every log (2026-12, split costs
 * epic): turn it on and pick the day it starts, the log's default proportions, and the
 * people without an account who can share costs. Any member can change these; the others
 * hear about it (split_changed).
 */
export const SplitSection = ({ ledger }: { ledger: Ledger }) => {
  const { user } = useCurrentUser();
  const { showToast } = useToastContext();
  const { updateSplit } = useLedgerSplitQuery();
  const [error, setError] = useState<string | null>(null);
  const [introOpen, setIntroOpen] = useState(false);
  const memberDocIds = useMemo(() => (ledger.members ?? []).map((m) => m.id), [ledger.members]);
  const profiles = useProfiles(memberDocIds);
  const participants = splitParticipants(
    ledger,
    (docId) => profileName(profiles, docId),
    user?.userId,
  );
  const on = splitOn(ledger);
  const shared = isSharedLedger(ledger);
  const others = participants.filter((p) => p.kind === "member" && !p.you);

  if (!user) return null;

  const save = async (change: Parameters<typeof updateSplit.mutate>[0]["change"]) => {
    setError(null);
    try {
      await updateSplit.mutate({ ledgerId: ledger.id, uid: user.userId, change });
      return true;
    } catch (err) {
      setError(failed(err, "update_split"));
      return false;
    }
  };

  // "Split from" goes back to the 1st of last month at most (the rules check it too). A
  // log that already splits from earlier keeps its day until it's moved.
  const earliestSince = earliestSplitSince(todayInTz(user.timezone));

  const toggle = async (next: boolean) => {
    const since = ledger.split?.since || todayInTz(user.timezone);
    if (await save({ on: next, since })) {
      track("split_toggled", { on: next, shared });
      showToast(next ? "Splitting costs from now on" : "Stopped splitting costs", "success");
    }
  };

  return (
    <section className="LogActions__section SplitSection">
      <h4>split costs</h4>
      <Switch
        className="SplitSection__switch"
        label={shared ? "split costs between members" : "split costs and lend money"}
        hint={
          shared
            ? "Keeps track of who owes whom. Whoever logs an entry paid for it."
            : "With people who aren't on moneylogs. Only you see them."
        }
        checked={on}
        disabled={updateSplit.isLoading}
        onChange={(next) => void toggle(next)}
      />
      <p className="LogActions__note">
        <button type="button" className="SublogHelp" onClick={() => setIntroOpen(true)}>
          how splitting works
        </button>
      </p>
      <SplitIntro isOpen={introOpen} from="manage" onClose={() => setIntroOpen(false)} />
      {on && (
        <>
          <div className="SplitSection__row">
            <span>split from</span>
            <PickerText
              type="date"
              aria-label="split from"
              value={ledger.split?.since ?? ""}
              min={earliestSince}
              disabled={updateSplit.isLoading}
              onChange={(since) => {
                if (since && since !== ledger.split?.since) void save({ since });
              }}
            />
          </div>
          <p className="LogActions__note">
            Entries before this day never count. It can go back to the 1st of last month, to include
            what&apos;s already logged; for anything older, record what&apos;s owed as a payment.
          </p>
          {participants.length > 1 && (
            <ProportionsEditor
              key={JSON.stringify(ledger.split?.weights ?? {})}
              participants={participants}
              weights={ledger.split?.weights}
              busy={updateSplit.isLoading}
              onSave={async (weights) => {
                if (await save({ weights })) {
                  track("split_defaults_changed", { level: "log", equal: isEqualParts(weights) });
                  showToast("New entries use these proportions", "success");
                }
              }}
            />
          )}
          {others.length > 0 && (
            <p className="LogActions__note">
              {listNames(others.map((o) => o.name ?? "someone"))} get
              {others.length === 1 ? "s" : ""} a notification when this changes.
            </p>
          )}
        </>
      )}
      {error && <p className="error-message">{error}</p>}
      {(on || activePeople(ledger).length > 0) && <PeopleEditor ledger={ledger} />}
    </section>
  );
};

const listNames = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const nameOf = (p: Participant) => (p.you ? "you" : (p.name ?? "…"));

/**
 * The log's default proportions: equal, or a number for each participant (0 leaves them
 * out). Applies to entries logged from then on.
 */
export const ProportionsEditor = ({
  participants,
  weights,
  busy,
  onSave,
  label = "proportions",
  note = "Applies to new entries only. What's logged keeps its split.",
  unset,
}: {
  participants: ReadonlyArray<Participant>;
  weights: Record<string, number> | undefined;
  busy: boolean;
  onSave: (weights: Record<string, number> | undefined) => Promise<void> | void;
  label?: string;
  note?: string;
  /**
   * For a category: what having no proportions of its own means ("the log's", with the
   * log's label), offered instead of "equal".
   */
  unset?: { label: string; summary: string };
}) => {
  const saved = weightsForEditor(weights, participants);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"equal" | "shares">(
    weights && Object.keys(weights).length ? "shares" : "equal",
  );
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(participants.map((p) => [p.id, String(saved[p.id] ?? 0)])),
  );
  const numbers = Object.fromEntries(
    Object.entries(draft).map(([id, v]) => [id, Number(v.replace(",", "."))]),
  );
  const invalid =
    mode === "shares" &&
    (Object.values(numbers).some((n) => !Number.isFinite(n) || n < 0 || n > 1000) ||
      Object.values(numbers).every((n) => n === 0));
  const next =
    mode === "equal"
      ? undefined
      : Object.fromEntries(Object.entries(numbers).filter(([, n]) => n > 0));
  const changed = JSON.stringify(next ?? null) !== JSON.stringify(weights ?? null);

  return (
    <div className="SplitSection__proportions">
      <button
        type="button"
        className="SplitSection__row SplitSection__toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{label}</span>
        <span>
          {unset && !weights ? unset.summary : partsLabel(weights, participants)}{" "}
          <span aria-hidden="true">{open ? "▴" : "›"}</span>
        </span>
      </button>
      {open && (
        <div className="SplitSection__editor">
          <Segmented
            weight="sub"
            aria-label={label}
            value={mode}
            onChange={setMode}
            options={[
              { id: "equal", label: unset?.label ?? "equal" },
              { id: "shares", label: "shares" },
            ]}
          />
          {mode === "equal" && unset ? (
            <p className="LogActions__note">Uses the log&apos;s proportions: {unset.summary}.</p>
          ) : mode === "equal" ? (
            <p className="LogActions__note">
              {participants.some((p) => p.kind === "person")
                ? "Split evenly between members. People without an account are left out unless you use shares."
                : "Split evenly between everyone in the log."}
            </p>
          ) : (
            <ul className="SplitSection__weights">
              {participants.map((p) => (
                <li key={p.id}>
                  <label htmlFor={`weight-${p.id}`} className="keep-case">
                    {nameOf(p)}
                  </label>
                  <input
                    id={`weight-${p.id}`}
                    className="LineInput SplitSection__weight"
                    inputMode="decimal"
                    value={draft[p.id] ?? "0"}
                    onChange={(e) => setDraft({ ...draft, [p.id]: e.target.value })}
                  />
                </li>
              ))}
            </ul>
          )}
          {invalid && (
            <p className="error-message">Use numbers from 0 to 1000, at least one above 0.</p>
          )}
          <p className="LogActions__note">{note}</p>
          {changed && (
            <Button
              text="Save"
              size="sm"
              loading={busy}
              disabled={invalid}
              onClick={() => void onSave(next)}
            />
          )}
        </div>
      )}
    </div>
  );
};

/** People without an account: add, rename, remove (once they're square). */
const PeopleEditor = ({ ledger }: { ledger: Ledger }) => {
  const { user } = useCurrentUser();
  const { addPerson } = useLedgerSplitQuery();
  const { balances, isLoading: balancesLoading } = useLedgerBalances(ledger.id);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const people = activePeople(ledger);
  const listed = peopleToShow(ledger, balances?.net);
  const full = (ledger.people?.length ?? 0) >= MAX_PEOPLE;

  const add = async () => {
    if (!user) return;
    setError(null);
    try {
      await addPerson.mutate({ ledgerId: ledger.id, uid: user.userId, name });
      track("person_added", { count: people.length + 1, from: "manage" });
      setName("");
    } catch (err) {
      setError(failed(err, "add_person"));
    }
  };

  return (
    <div className="SplitSection__people">
      <div className="SplitSection__row SplitSection__peopleHead">
        <span>people without an account</span>
        <span className="SplitSection__count">
          {ledger.people?.length ?? 0} of {MAX_PEOPLE}
        </span>
      </div>
      {listed.length > 0 && (
        <ul className="SplitSection__personList">
          {listed.map((p) => (
            <PersonRow
              key={p.id}
              ledgerId={ledger.id}
              person={p}
              balance={openBalance(balances?.net, p.id)}
              balanceKnown={!balancesLoading}
            />
          ))}
        </ul>
      )}
      <form
        className="SplitSection__add"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void add();
        }}
      >
        <Field
          label="name"
          className="SplitSection__addField"
          placeholder="e.g. Grandpa"
          value={name}
          maxLength={MAX_PERSON_NAME}
          disabled={full || addPerson.isLoading}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          text="Add"
          size="sm"
          loading={addPerson.isLoading}
          disabled={full || !name.trim()}
          onClick={() => void add()}
        />
      </form>
      {error && <p className="error-message">{error}</p>}
      <p className="LogActions__note">
        {full
          ? PERSON_ERROR_TEXT.full
          : "Someone who still owes or is owed can't be removed until they're square."}
      </p>
    </div>
  );
};

const PersonRow = ({
  ledgerId,
  person,
  balance,
  balanceKnown,
}: {
  ledgerId: string;
  person: LedgerPerson;
  balance: Record<string, number>;
  /** Balances have loaded: until then, nobody counts as square. */
  balanceKnown: boolean;
}) => {
  const { user } = useCurrentUser();
  const { renamePerson, removePerson, restorePerson } = useLedgerSplitQuery();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(person.name);
  const [error, setError] = useState<string | null>(null);
  const square = balanceKnown && Object.keys(balance).length === 0;
  const busy = renamePerson.isLoading || removePerson.isLoading || restorePerson.isLoading;

  const restore = async () => {
    setError(null);
    try {
      await restorePerson.mutate({ ledgerId, id: person.id });
      track("person_restored");
    } catch (err) {
      setError(failed(err, "restore_person"));
    }
  };

  const rename = async () => {
    setError(null);
    try {
      await renamePerson.mutate({ ledgerId, id: person.id, name });
      setRenaming(false);
    } catch (err) {
      setError(failed(err, "rename_person"));
    }
  };

  const remove = async () => {
    setError(null);
    try {
      if (!user) return;
      await removePerson.mutate({ ledgerId, uid: user.userId, id: person.id });
      track("person_removed");
    } catch (err) {
      setError(failed(err, "remove_person"));
    }
  };

  return (
    <li className="SplitSection__person">
      {renaming ? (
        <form
          className="SplitSection__add"
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <Field
            label={`rename ${person.name}`}
            className="SplitSection__addField"
            value={name}
            maxLength={MAX_PERSON_NAME}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            text="Save"
            size="sm"
            loading={busy}
            disabled={!name.trim()}
            onClick={() => void rename()}
          />
          <RowButton type="button" onClick={() => setRenaming(false)}>
            cancel
          </RowButton>
        </form>
      ) : (
        <>
          <span className="SplitSection__personName">
            <span className="keep-case">{person.name}</span>
            <span className="SplitSection__balance">
              {person.removed && "removed, but "}
              {balanceKnown ? balanceWords(balance) : "…"}
            </span>
          </span>
          {person.removed ? (
            // Removed while square, owing or owed again since: back in the list until
            // they're square, with the way to bring them back (PR #420 review).
            <span className="SplitSection__personActions">
              <RowButton
                onClick={() => void restore()}
                disabled={busy}
                aria-label={`put ${person.name} back`}
              >
                put back
              </RowButton>
            </span>
          ) : (
            <span className="SplitSection__personActions">
              <RowButton onClick={() => setRenaming(true)} aria-label={`rename ${person.name}`}>
                rename
              </RowButton>
              <RowButton
                onClick={() => void remove()}
                disabled={!square || busy}
                title={square || !balanceKnown ? undefined : "Settle up first"}
                aria-label={`remove ${person.name}`}
              >
                remove
              </RowButton>
            </span>
          )}
        </>
      )}
      {error && <p className="error-message">{error}</p>}
    </li>
  );
};

export default SplitSection;
