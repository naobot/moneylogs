import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import type { LedgerPerson } from "@/types/ledger";
import {
  newPersonId,
  namesIn,
  nextSplit,
  openBalance,
  peopleFields,
  sharingIds,
  type PersonError,
  type SplitDraft,
  withPersonAdded,
  withPersonRemoved,
  withPersonRenamed,
  withPersonRestored,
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
      const current = (data.split ?? {}) as Partial<SplitDraft>;
      const split = nextSplit(
        current,
        typeof change === "function" ? change(current) : change,
        sharingIds(data),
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

  /** Adds someone, and gives back their id, so a form can pick them straight away. */
  const addPersonFn = async ({
    ledgerId,
    uid,
    name,
  }: {
    ledgerId: string;
    uid: string;
    name: string;
  }): Promise<string> => {
    const id = newPersonId();
    await changePeople(ledgerId, (people) => withPersonAdded(people, name, uid, id));
    return id;
  };

  const renamePersonFn = ({ ledgerId, id, name }: { ledgerId: string; id: string; name: string }) =>
    changePeople(ledgerId, (people) => withPersonRenamed(people, id, name));

  /** Put someone removed back (their balance reopened): same id, so their entries follow. */
  const restorePersonFn = ({ ledgerId, id }: { ledgerId: string; id: string }) =>
    changePeople(ledgerId, (people) => withPersonRestored(people, id));

  /**
   * Remove someone once they're square (PR #419 review): their balance is read again in
   * the transaction, not trusted from the screen, which may not have loaded it yet. They
   * also leave the log's and categories' proportions, so nothing logged after charges
   * them.
   */
  const removePersonFn = async ({
    ledgerId,
    uid,
    id,
  }: {
    ledgerId: string;
    uid: string;
    id: string;
  }): Promise<void> => {
    const ref = doc(db, "ledgers", ledgerId);
    const balancesRef = doc(db, "ledgers", ledgerId, "balances", "current");
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const balances = await tx.get(balancesRef);
      const net = (balances.data()?.net ?? {}) as Record<string, Record<string, number>>;
      if (Object.keys(openBalance(net, id)).length) throw new PersonChangeError("not-square");
      const data = snap.data() ?? {};
      const people = withPersonRemoved((data.people as LedgerPerson[] | undefined) ?? [], id);
      const update: Record<string, object> = peopleFields(people);
      const current = data.split as Partial<SplitDraft> | undefined;
      if (current && namesIn(current, id)) {
        const split = nextSplit(current, {}, sharingIds({ ...data, people }));
        update.split = { ...split, updatedBy: uid, updatedAt: serverTimestamp() };
      }
      tx.update(ref, update);
    });
  };

  return {
    updateSplit: useMutation(updateSplitFn),
    addPerson: useMutation(addPersonFn),
    renamePerson: useMutation(renamePersonFn),
    removePerson: useMutation(removePersonFn),
    restorePerson: useMutation(restorePersonFn),
  };
};
