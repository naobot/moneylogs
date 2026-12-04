import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import type { NoteSuggestion } from "@/types/ledger";
import { reportError } from "@/utils/reportError";

type Suggestions = Readonly<Record<string, NoteSuggestion>>;

const NONE: Suggestions = {};

/**
 * Your past notes in a log, for the entry form's autocomplete: one live doc
 * (ledgers/{id}/noteSuggestions/{uid}, kept by the updateNoteSuggestions function), so a
 * note you've just logged is offered next time. Empty until it loads, when you've never
 * written a note here, and if the read fails: the note field then works as before.
 */
export const useNoteSuggestions = (ledgerId: string, uid: string | undefined): Suggestions => {
  const [state, setState] = useState<{ key: string; notes: Suggestions }>();
  const key = `${ledgerId}/${uid ?? ""}`;

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, "ledgers", ledgerId, "noteSuggestions", uid),
      (snap) => {
        const notes = snap.get("notes") as Suggestions | undefined;
        setState({ key: `${ledgerId}/${uid}`, notes: notes ?? NONE });
      },
      (err) =>
        reportError(err, {
          feature: "ledger_entry",
          action: "load_note_suggestions",
          level: "warning",
        }),
    );
  }, [ledgerId, uid]);

  return state?.key === key ? state.notes : NONE;
};

export default useNoteSuggestions;
