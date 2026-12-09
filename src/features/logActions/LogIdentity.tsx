import { useState } from "react";

import { useLedgerQuery } from "@/hooks/useLedgerQuery";
import { useLogGroupQuery } from "@/hooks/useLogGroupQuery";
import { useToastContext } from "@/hooks/useToastContext";
import { MAX_LEDGER_TITLE_LENGTH } from "@/utils/ledger";
import { logKindParam, track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";

import Button from "@/components/Button";
import TextButton from "@/components/TextButton";

import type { LogKind } from "./LogActionsModal";

/** Why `title` can't be saved, or undefined when it can. Same limit as the create wizard. */
const renameError = (title: string): string | undefined => {
  const trimmed = title.trim();
  if (!trimmed) return "A log needs a name.";
  if (trimmed.length > MAX_LEDGER_TITLE_LENGTH)
    return `Names are ${MAX_LEDGER_TITLE_LENGTH} characters or fewer.`;
  return undefined;
};

type LogIdentityProps = {
  logId: string;
  logTitle: string;
  kind: LogKind;
  /** "financial log · 3 members · you started it": what it is and where you stand. */
  meta: string;
  /** Only the creator may rename (firestore.rules). */
  canRename: boolean;
  /** Opens the log's invite sheet; given only while the log has room for more members. */
  onInvite?: () => void;
};

/**
 * The top of Manage: the log's name in its own case, a line saying what it is and where
 * you stand in it, "invite people" while there's room, and (for its creator) "rename",
 * which turns the name into a field in place. The new name shows for everyone straight away; things already written under the
 * old name (notifications, a sublog's line in its parent) keep it.
 */
export const LogIdentity = ({
  logId,
  logTitle,
  kind,
  meta,
  canRename,
  onInvite,
}: LogIdentityProps) => {
  const { showToast } = useToastContext();
  const { updateLedgerTitle } = useLedgerQuery();
  const { updateLogGroupTitle } = useLogGroupQuery();
  const rename = kind === "financial" ? updateLedgerTitle : updateLogGroupTitle;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(logTitle);
  const [failed, setFailed] = useState(false);
  // A rename from elsewhere (or this one landing) resets the field to the live name.
  const [shownTitle, setShownTitle] = useState(logTitle);
  if (logTitle !== shownTitle) {
    setShownTitle(logTitle);
    setDraft(logTitle);
  }

  const error = renameError(draft);
  const unchanged = draft.trim() === logTitle.trim();
  const canSave = !error && !unchanged && !rename.isLoading;

  const stopEditing = () => {
    setEditing(false);
    setDraft(logTitle);
    setFailed(false);
  };

  const save = async () => {
    if (!canSave) return;
    const title = draft.trim();
    setFailed(false);
    try {
      if (kind === "financial") await updateLedgerTitle.mutate({ ledgerId: logId, title });
      else await updateLogGroupTitle.mutate({ groupId: logId, title });
      track("rename_log", { log_kind: logKindParam(kind) });
      showToast(`Renamed to ${title}`, "success");
      setEditing(false);
    } catch (err) {
      reportError(err, { feature: "log_actions", action: "rename_log", tags: { kind } });
      setFailed(true);
    }
  };

  return (
    <section className="LogActions__identity">
      {editing ? (
        <div className="LogActions__rename">
          <span className="Field LogActions__nameField">
            <span className="Field__box">
              <input
                className="Field__input keep-case"
                aria-label="log name"
                value={draft}
                maxLength={MAX_LEDGER_TITLE_LENGTH}
                autoComplete="off"
                autoFocus
                disabled={rename.isLoading}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setFailed(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void save();
                  if (e.key === "Escape") {
                    // Escape backs out of the rename, not the whole modal.
                    e.stopPropagation();
                    stopEditing();
                  }
                }}
              />
            </span>
          </span>
          <Button
            text="save"
            size="sm"
            variant="secondary"
            loading={rename.isLoading}
            disabled={!canSave}
            onClick={() => void save()}
          />
        </div>
      ) : (
        <div className="LogActions__nameRow">
          <h3 className="LogActions__name keep-case">{logTitle}</h3>
          {canRename && (
            <TextButton className="LogActions__renameButton" onClick={() => setEditing(true)}>
              rename
            </TextButton>
          )}
        </div>
      )}
      {editing ? (
        <>
          {error && !unchanged && <p className="error-message">{error}</p>}
          {failed && <p className="error-message">Couldn't rename the log. Please try again.</p>}
          <TextButton className="LogActions__renameCancel" onClick={stopEditing}>
            keep the name
          </TextButton>
        </>
      ) : (
        <>
          <p className="LogActions__meta">{meta}</p>
          {onInvite && (
            <TextButton className="LogActions__invite" onClick={onInvite}>
              invite people
            </TextButton>
          )}
        </>
      )}
    </section>
  );
};

export default LogIdentity;
