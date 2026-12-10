import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import type { LedgerPerson } from "@/types/ledger";
import {
  nextSplit,
  peopleFields,
  type PersonError,
  type SplitDraft,
  withPersonAdded,
  withPersonRemoved,
  withPersonRenamed,
} from "@/utils/split";
import { useMutation } from "./useFirebase";

/** A people change the rules or the list refused, with the reason to show. */
export class PersonChangeError extends Error {
  constructor(readonly reason: PersonError) {
    super(reason);
  }
}

/**
 * Split costs settings and people without an account (Ledger.split / people). Every write
 * reads the ledger in a transaction first: two members editing at once each change only
 * what they meant to, on top of the other's change.
 */
export const useLedgerSplitQuery = () => {
  /**
   * Apply a change to the split settings. Weights for anyone who can no longer share
   * (left the log, or removed) are dropped; the write is stamped with who made it, which
   * tells the others (split_changed).
   */
  const updateSplitFn = async ({
    ledgerId,
    uid,
    change,
  }: {
    ledgerId: string;
    uid: string;
    /** The fields to change, or a function of the settings as they are now (read in the
     * transaction), for a change to one category's proportions. */
    change: Partial<SplitDraft> | ((current: Partial<SplitDraft>) => Partial<SplitDraft>);
  }): Promise<void> => {
    const ref = doc(db, "ledgers", ledgerId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data() ?? {};
      const ids = [
        ...((data.memberUids as string[] | undefined) ?? []),
        ...((data.peopleIds as string[] | undefined) ?? []),
      ];
      const current = (data.split ?? {}) as Partial<SplitDraft>;
      const split = nextSplit(
        current,
        typeof change === "function" ? change(current) : change,
        ids,
      );
      tx.update(ref, { split: { ...split, updatedBy: uid, updatedAt: serverTimestamp() } });
    });
  };

  const changePeople = async (
    ledgerId: string,
    change: (people: LedgerPerson[]) => LedgerPerson[] | PersonError,
  ): Promise<void> => {
    const ref = doc(db, "ledgers", ledgerId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const next = change(((snap.data()?.people as LedgerPerson[] | undefined) ?? []).slice());
      if (typeof next === "string") throw new PersonChangeError(next);
      tx.update(ref, peopleFields(next));
    });
  };

  const addPersonFn = ({ ledgerId, uid, name }: { ledgerId: string; uid: string; name: string }) =>
    changePeople(ledgerId, (people) => withPersonAdded(people, name, uid));

  const renamePersonFn = ({ ledgerId, id, name }: { ledgerId: string; id: string; name: string }) =>
    changePeople(ledgerId, (people) => withPersonRenamed(people, id, name));

  const removePersonFn = ({ ledgerId, id }: { ledgerId: string; id: string }) =>
    changePeople(ledgerId, (people) => withPersonRemoved(people, id));

  return {
    updateSplit: useMutation(updateSplitFn),
    addPerson: useMutation(addPersonFn),
    renamePerson: useMutation(renamePersonFn),
    removePerson: useMutation(removePersonFn),
  };
};
