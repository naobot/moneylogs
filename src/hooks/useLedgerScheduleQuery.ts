import { FirebaseError } from "firebase/app";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { reportError } from "@/utils/reportError";
import { repeatSetup, resumeSkips, ScheduleInput, schedulerToday } from "@/utils/schedules";
import { useMutation } from "./useFirebase";

export type ScheduleOwner = { uid: string; userDocId: string };

/** What the owner can change; categoryId stays put (rules). */
export type ScheduleChanges = Partial<Omit<ScheduleInput, "categoryId">> & { paused?: boolean };

/**
 * Scheduled payments on a fixed category. Writes only what the owner sets: the functions
 * book its next due day (nextDue / nextDueAt) and log its entries.
 */
/** Mark the entry a schedule repeats as its own (see repeatEntry). Never throws. */
const markEntryScheduled = async (ledgerId: string, entryId: string, scheduleId: string) => {
  try {
    await updateDoc(doc(db, "ledgers", ledgerId, "entries", entryId), {
      scheduleId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Rules from before this refuse it: the entry stays a plain fixed cost.
    if (err instanceof FirebaseError && err.code === "permission-denied") return;
    reportError(err, { feature: "ledger", action: "mark_entry_scheduled", level: "warning" });
  }
};

export const useLedgerScheduleQuery = () => {
  const addScheduleFn = async ({
    ledgerId,
    input,
    owner,
    after,
    paused,
  }: {
    ledgerId: string;
    input: ScheduleInput;
    owner: ScheduleOwner;
    /** A day already logged by hand ("YYYY-MM-DD"): nothing is booked on or before it. */
    after?: string;
    /** Created paused: booked only once it's resumed. */
    paused?: boolean;
  }): Promise<string> => {
    const res = await addDoc(collection(db, "ledgers", ledgerId, "schedules"), {
      categoryId: input.categoryId,
      label: input.label.trim(),
      amount: input.amount,
      currency: input.currency,
      repeat: input.repeat,
      ownerUid: owner.uid,
      ownerDocId: owner.userDocId,
      ...(after ? { after } : {}),
      ...(paused ? { paused: true } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return res.id;
  };

  const updateScheduleFn = async ({
    ledgerId,
    scheduleId,
    changes,
  }: {
    ledgerId: string;
    scheduleId: string;
    changes: ScheduleChanges;
  }): Promise<boolean> => {
    await updateDoc(doc(db, "ledgers", ledgerId, "schedules", scheduleId), {
      ...changes,
      ...(changes.label !== undefined ? { label: changes.label.trim() } : {}),
      updatedAt: serverTimestamp(),
    });
    return true;
  };

  const deleteScheduleFn = async ({
    ledgerId,
    scheduleId,
  }: {
    ledgerId: string;
    scheduleId: string;
  }): Promise<boolean> => {
    await deleteDoc(doc(db, "ledgers", ledgerId, "schedules", scheduleId));
    return true;
  };

  /**
   * A schedule repeating an entry the user just logged by hand on `date`: it must never
   * log that day again, and it mustn't depend on rules and functions being deployed
   * before the client. It always carries `after` where the rules take it; where a plain
   * booking could still land on `date` (judged by the scheduler's today, see
   * schedulerToday), it's also created paused and resumed, which every backend books
   * after today. "paused" when it had to be left paused: the deployed rules don't know
   * `after` yet, and a resume would still land on `date`.
   *
   * `entryId`, the entry it repeats, is then marked as the schedule's (scheduleId), so it
   * shows as scheduled like the ones the schedule logs next. Best-effort: where the rules
   * don't take it yet, or it fails, the entry just keeps showing as a fixed cost.
   */
  const repeatEntryFn = async ({
    ledgerId,
    input,
    owner,
    date,
    timezone,
    entryId,
  }: {
    ledgerId: string;
    input: ScheduleInput;
    owner: ScheduleOwner;
    date: string;
    /** The owner's saved timezone: the scheduler's, so the decision matches it. */
    timezone?: string | null;
    /** The entry logged by hand that this repeats. */
    entryId?: string;
  }): Promise<"set" | "paused"> => {
    const today = schedulerToday(timezone);
    const resume = repeatSetup(input.repeat, today, date) === "resume";
    const create = (after?: string) =>
      addScheduleFn({ ledgerId, input, owner, ...(after ? { after } : {}), paused: resume });
    let scheduleId: string;
    let knowsAfter = true;
    try {
      scheduleId = await create(date);
    } catch (err) {
      // Rules from before `after` refuse it: so would its functions, so go without.
      if (!(err instanceof FirebaseError && err.code === "permission-denied")) throw err;
      knowsAfter = false;
      scheduleId = await create();
    }
    if (entryId) await markEntryScheduled(ledgerId, entryId, scheduleId);
    if (!resume) return "set";
    if (!knowsAfter && !resumeSkips(input.repeat, today, date)) return "paused";
    await updateScheduleFn({ ledgerId, scheduleId, changes: { paused: false } });
    return "set";
  };

  return {
    addSchedule: useMutation(addScheduleFn),
    repeatEntry: useMutation(repeatEntryFn),
    updateSchedule: useMutation(updateScheduleFn),
    deleteSchedule: useMutation(deleteScheduleFn),
  };
};
