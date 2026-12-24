import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { LedgerEntryInput } from "@/types/ledger";
import { monthKeyOf } from "@/utils/ledger";
import { useMutation } from "./useFirebase";

export type EntryAuthor = {
  uid: string;
  userDocId: string;
  displayName: string;
};

/** Normalise user input into the stored entry fields (month derived, note trimmed). */
import { forgetShortCount } from "@/features/yearReview/reviewCounts";

export const entryFields = (input: LedgerEntryInput) => {
  const note = input.note?.trim();
  return {
    amount: input.amount,
    currency: input.currency,
    categoryId: input.categoryId,
    date: input.date,
    month: monthKeyOf(input.date),
    ...(note ? { note } : {}),
    ...(input.kind === "credit" ? { kind: "credit" as const } : {}),
    ...(input.kind === "payment" && input.from && input.to
      ? { kind: "payment" as const, from: input.from, to: input.to }
      : {}),
    ...(input.split ? { split: { parts: { ...input.split.parts }, mode: input.split.mode } } : {}),
    ...(input.paidBy ? { paidBy: input.paidBy } : {}),
    ...(input.oneOff && input.kind !== "payment" ? { oneOff: true as const } : {}),
  };
};

export const useLedgerEntryQuery = () => {
  const addEntryFn = async ({
    ledgerId,
    input,
    author,
  }: {
    ledgerId: string;
    input: LedgerEntryInput;
    author: EntryAuthor;
  }): Promise<string> => {
    const res = await addDoc(collection(db, "ledgers", ledgerId, "entries"), {
      ...entryFields(input),
      author: doc(db, "users", author.userDocId),
      authorUid: author.uid,
      authorName: author.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // A year that counted short for its review may have just reached enough.
    forgetShortCount(author.userDocId, input.date);
    return res.id;
  };

  const editEntryFn = async ({
    ledgerId,
    entryId,
    input,
  }: {
    ledgerId: string;
    entryId: string;
    input: LedgerEntryInput;
  }): Promise<boolean> => {
    const fields = entryFields(input);
    await updateDoc(doc(db, "ledgers", ledgerId, "entries", entryId), {
      ...fields,
      // Clearing the note removes the field rather than storing "".
      ...(fields.note ? {} : { note: deleteField() }),
      // Spending is stored without a kind, so a credit switched back drops it.
      ...("kind" in fields ? {} : { kind: deleteField() }),
      // Back to the log's default (the server stamps it again), or paid by you after all.
      ...("split" in fields ? {} : { split: deleteField() }),
      ...("paidBy" in fields ? {} : { paidBy: deleteField() }),
      // Counted in the budget again.
      ...("oneOff" in fields ? {} : { oneOff: deleteField() }),
      updatedAt: serverTimestamp(),
    });
    return true;
  };

  /**
   * Drag an entry within its day: only positions change (see planMove), usually the
   * dragged entry's alone. One batch, so a re-spaced day never lands half-written.
   */
  const moveEntryFn = async ({
    ledgerId,
    positions,
  }: {
    ledgerId: string;
    positions: ReadonlyMap<string, number>;
  }): Promise<boolean> => {
    const batch = writeBatch(db);
    for (const [entryId, position] of positions) {
      batch.update(doc(db, "ledgers", ledgerId, "entries", entryId), {
        position,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return true;
  };

  const deleteEntryFn = async ({
    ledgerId,
    entryId,
  }: {
    ledgerId: string;
    entryId: string;
  }): Promise<boolean> => {
    await deleteDoc(doc(db, "ledgers", ledgerId, "entries", entryId));
    return true;
  };

  return {
    addEntry: useMutation(addEntryFn),
    editEntry: useMutation(editEntryFn),
    moveEntry: useMutation(moveEntryFn),
    deleteEntry: useMutation(deleteEntryFn),
  };
};
