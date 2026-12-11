import { trackingChoice } from "@/utils/trackedLogs";
import cx from "classnames";
import { ReactNode, useRef, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import { useNavigate } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { FirebaseError } from "firebase/app";

import { useCurrentUser } from "@/contexts";
import { useUserQuery } from "@/hooks/useUserQuery";
import { useToastContext } from "@/hooks/useToastContext";
import { functions } from "@/config/firebase-config";
import { isArchived } from "@/utils/archivedLogs";
import { confirmsDeletion } from "@/utils/logOwnership";
import { useMutation } from "@/hooks/useFirebase";
import { useProfile } from "@/hooks/useProfiles";

import Modal from "@/components/Modal";
import Button from "@/components/Button";
import Field from "@/components/Field";

import Switch from "@/components/Switch";
import { personalLedgerId } from "@/utils/personalLedger";

import LogIdentity from "./LogIdentity";
import LogVisibilitySection from "./LogVisibilitySection";
import LogTrackedSwitch from "./LogTrackedSwitch";
import ManageNav from "./ManageNav";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MEDIUM_UP_QUERY } from "@/utils/mediaQueries";
import type { LogVisibility } from "@/utils/logVisibility";

import { canLeaveLog, leaveSuccessorId } from "./leaveLog";

import "./LogActions.scss";
import { reportError } from "@/utils/reportError";
import { logKindParam, track } from "@/utils/analytics";

export type LogKind = "social" | "financial";

type LogActionsModalProps = {
  isOpen: boolean;
  onClose: () => void;
  logId: string;
  logTitle: string;
  kind: LogKind;
  /** Auth uid of the log's creator, when known (see utils/logOwnership). */
  creatorUid?: string;
  /**
   * Called after a successful delete. Defaults to leaving for Home, which is right when
   * managing from inside the log; list pages pass this to stay where they are.
   */
  onDeleted?: () => void;
  /** Log-specific settings, shown between Archive and Delete (e.g. a ledger's currency). */
  settings?: ReactNode;
  /** A social log's "who can see it" (utils/logVisibility); shown when given. */
  visibility?: LogVisibility;
  /**
   * Members' user doc ids in stored order. When given, members of a shared log can leave
   * it (see ./leaveLog); without it there's no leave option.
   */
  memberIds?: ReadonlyArray<string>;
  /** Called after leaving. Defaults to going to the dashboard, like onDeleted. */
  onLeft?: () => void;
  /** A warning above the rest when leaving (split costs: you still owe or are owed money). */
  leaveWarning?: ReactNode;
  /**
   * Opens the log's invite sheet (from inside the log), as "invite people" under its name.
   * Pass it only while the log has room for more members.
   */
  onInvite?: () => void;
};

const deleteLogCallable = httpsCallable<{ kind: LogKind; id: string }, { deleted: boolean }>(
  functions,
  "deleteLog",
);

const leaveLogCallable = httpsCallable<{ kind: LogKind; id: string }, { left: boolean }>(
  functions,
  "leaveLog",
);

const errorCode = (err: unknown): string =>
  err instanceof FirebaseError ? err.code.replace("functions/", "") : "";

const leaveErrorMessage = (err: unknown): string => {
  switch (errorCode(err)) {
    case "permission-denied":
      return "You're no longer a member of this log.";
    case "not-found":
      return "This log has been deleted.";
    case "failed-precondition":
      return "You're the only member left, so this log can only be deleted.";
    default:
      return "Couldn't leave the log. Nothing has changed, so please try again.";
  }
};

const deleteErrorMessage = (err: unknown): string => {
  const code = err instanceof FirebaseError ? err.code.replace("functions/", "") : "";
  switch (code) {
    case "permission-denied":
      return "Only the person who created this log can delete it.";
    case "not-found":
      return "This log has already been deleted.";
    case "failed-precondition":
      return "This log's creator isn't recorded yet, so it can't be deleted.";
    default:
      return "Couldn't delete the log. Nothing you can see has changed, so please try again.";
  }
};

/**
 * Per-log actions for a member. Archiving is personal: it only hides the log from this
 * member's own lists (nav, Home, /me) and can be undone at any time.
 */
export const LogActionsModal = ({
  isOpen,
  onClose,
  logId,
  logTitle,
  kind,
  creatorUid,
  onDeleted,
  settings,
  leaveWarning,
  visibility,
  memberIds,
  onLeft,
  onInvite,
}: LogActionsModalProps) => {
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  // Wide screens: a wider box with the sections listed down the left (ManageNav).
  const wide = useMediaQuery(MEDIUM_UP_QUERY);
  const column = useRef<HTMLDivElement>(null);
  // Deleting and leaving are two steps: the button here, then a confirm modal that takes
  // this one's place (not stacked, so Escape only backs out one step).
  const [confirming, setConfirming] = useState<false | "delete" | "leave">(false);
  const [confirmText, setConfirmText] = useState("");
  // Some callers keep this mounted while closed: reopening starts back at Manage.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (!isOpen) {
      setConfirming(false);
      setConfirmText("");
    }
  }
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deletion = useMutation(async () => deleteLogCallable({ kind, id: logId }));
  const isCreator = !!user && !!creatorUid && user.userId === creatorUid;
  const canLeave = canLeaveLog(logId, memberIds, user);
  const successor = useProfile(
    canLeave && isCreator && user && memberIds
      ? leaveSuccessorId(kind, memberIds, user.id)
      : undefined,
  ).profile;
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const leaving = useMutation(async () => leaveLogCallable({ kind, id: logId }));

  const handleLeave = async () => {
    if (leaving.isLoading) return;
    setLeaveError(null);
    try {
      await leaving.mutate(undefined);
      track("leave_log", { log_kind: logKindParam(kind) });
      showToast(`Left ${logTitle}`, "success");
      if (onLeft) onLeft();
      else void navigate("/dashboard", { replace: true });
    } catch (err) {
      // Membership that changed under us is explained in the modal; not a bug.
      if (!["permission-denied", "not-found", "failed-precondition"].includes(errorCode(err))) {
        reportError(err, {
          feature: "log_actions",
          action: "leave_log",
          tags: { kind },
          toast: false,
        });
      }
      setLeaveError(leaveErrorMessage(err));
    }
  };
  const canDelete = confirmsDeletion(confirmText, logTitle) && !deletion.isLoading;

  const handleDelete = async () => {
    if (!canDelete) return;
    setDeleteError(null);
    try {
      await deletion.mutate(undefined);
      track("delete_log", { log_kind: logKindParam(kind) });
      showToast(`Deleted ${logTitle}`, "success");
      if (onDeleted) onDeleted();
      else void navigate("/dashboard", { replace: true });
    } catch (err) {
      // Who may delete, or a log already gone, is explained in the modal; not a bug.
      const code = err instanceof FirebaseError ? err.code.replace("functions/", "") : "";
      if (!["permission-denied", "not-found", "failed-precondition"].includes(code)) {
        reportError(err, {
          feature: "log_actions",
          action: "delete_log",
          tags: { kind },
          toast: false,
        });
      }
      setDeleteError(deleteErrorMessage(err));
    }
  };
  const { showToast } = useToastContext();
  const { archiveLog, unarchiveLog } = useUserQuery();
  const [failed, setFailed] = useState(false);

  const archived = isArchived(user, logId);
  const pending =
    archiveLog.isLoading || unarchiveLog.isLoading || deletion.isLoading || leaving.isLoading;
  const noun = kind === "financial" ? "financial log" : "log group";

  const toggleArchive = async () => {
    if (!user) return;
    setFailed(false);
    try {
      if (archived) {
        await unarchiveLog.mutate({ userId: user.id, logId });
        track("archive_log", { log_kind: logKindParam(kind), archived: false });
        showToast(`Unarchived ${logTitle}`, "success");
      } else {
        // Archiving untracks a financial log (utils/trackedLogs), even one chosen on.
        await archiveLog.mutate({
          userId: user.id,
          logId,
          clearTracked: trackingChoice(user, logId) === true,
        });
        track("archive_log", { log_kind: logKindParam(kind), archived: true });
        showToast(`Archived ${logTitle}`, "success");
      }
    } catch (err) {
      reportError(err, {
        feature: "log_actions",
        action: archived ? "unarchive" : "archive",
        tags: { kind },
        toast: false,
      });
      setFailed(true);
    }
  };

  const backToManage = () => {
    setConfirming(false);
    setConfirmText("");
    setDeleteError(null);
    setLeaveError(null);
  };

  if (confirming === "leave") {
    const stillSees =
      kind === "social" && visibility !== "members"
        ? "You can still view it as a spectator, but can't post or comment."
        : "You won't be able to open it any more.";
    return (
      // As delete's: ×, Escape and the backdrop leave altogether; "back" returns to Manage.
      <Modal
        isOpen={isOpen}
        onClose={
          leaving.isLoading
            ? undefined
            : () => {
                backToManage();
                onClose();
              }
        }
        disabled={leaving.isLoading}
        className="LogActions"
      >
        <Modal.Header
          title={`leave ${noun}`}
          back={leaving.isLoading ? undefined : { label: "manage", onClick: backToManage }}
        />
        <Modal.Body>
          <section className="LogActions__section">
            <p>
              Leave <strong className="keep-case">{logTitle}</strong>? It's gone from your lists,
              and you'll need a new invite to rejoin.
            </p>
            {leaveWarning && (
              <p className="LogActions__warning">
                <strong aria-hidden="true">! </strong>
                {leaveWarning}
              </p>
            )}
            <ul>
              <li>{stillSees}</li>
              <li>
                {kind === "financial"
                  ? "Your entries stay in it, under your name. Your scheduled payments in it stop."
                  : "Your posts and comments stay in it, under your name. Your reactions are removed."}
              </li>
              <li>Achievements you earned in it are removed from your profile.</li>
              {isCreator && (
                <li>
                  {successor ? (
                    <strong className="keep-case">{successor.displayName}</strong>
                  ) : (
                    "The longest-standing member"
                  )}{" "}
                  becomes its creator, and can rename or delete it.
                </li>
              )}
            </ul>
            {leaveError && <p className="error-message">{leaveError}</p>}
          </section>
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton text="back" onClick={backToManage} closeOnClick={false} />
          <Button
            text={leaving.isLoading ? "leaving" : `leave ${noun}`}
            size="sm"
            variant="danger"
            loading={leaving.isLoading}
            disabled={leaving.isLoading}
            onClick={() => void handleLeave()}
          />
        </Modal.Actions>
      </Modal>
    );
  }

  if (confirming === "delete") {
    return (
      // ×, Escape and the backdrop leave altogether (S8: the × always leaves); only the
      // footer's "back" returns to Manage.
      <Modal
        isOpen={isOpen}
        onClose={
          deletion.isLoading
            ? undefined
            : () => {
                backToManage();
                onClose();
              }
        }
        disabled={deletion.isLoading}
        className="LogActions"
      >
        <Modal.Header
          title={`delete ${noun}`}
          back={deletion.isLoading ? undefined : { label: "manage", onClick: backToManage }}
        />
        <Modal.Body>
          <section className="LogActions__section">
            <p>
              Delete <strong className="keep-case">{logTitle}</strong>?{" "}
              <strong>This can't be undone.</strong> It's removed for <em>everyone</em> in it:
            </p>
            <ul>
              {kind === "financial" ? (
                <li>every entry, category and monthly stat</li>
              ) : (
                <li>every post, comment and uploaded image</li>
              )}
              <li>it disappears from all members' navigation, lists and history</li>
              <li>any achievements earned in it are removed from members' profiles</li>
            </ul>
            <Field
              className="LogActions__confirm"
              label={
                <>
                  Type <strong className="keep-case">{logTitle}</strong> to confirm:
                </>
              }
              value={confirmText}
              autoComplete="off"
              autoFocus
              disabled={deletion.isLoading}
              onChange={(e) => {
                setConfirmText(e.target.value);
                setDeleteError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleDelete();
              }}
            />
            {deletion.isLoading && (
              <p role="status">
                Removing everything. This can take a few seconds
                <LoadingDots label="" />
              </p>
            )}
            {deleteError && <p className="error-message">{deleteError}</p>}
          </section>
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton text="back" onClick={backToManage} closeOnClick={false} />
          <Button
            text={deletion.isLoading ? "deleting" : `delete ${noun}`}
            size="sm"
            variant="danger"
            loading={deletion.isLoading}
            disabled={!canDelete}
            onClick={() => void handleDelete()}
          />
        </Modal.Actions>
      </Modal>
    );
  }

  const isPersonal = !!user && logId === personalLedgerId(user.userId);
  const memberCount = memberIds?.length;
  const meta = isPersonal
    ? "your personal log"
    : [
        noun,
        memberCount === undefined ? null : memberCount <= 1 ? "just you" : `${memberCount} members`,
        isCreator ? "you started it" : null,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      disabled={pending}
      className={cx("LogActions", { "LogActions--hub": wide })}
    >
      <Modal.Header title={`manage ${noun}`} />
      <Modal.Body className="LogActions__body">
        {wide && <ManageNav column={column} />}
        <div ref={column} className="LogActions__column">
          <LogIdentity
            logId={logId}
            logTitle={logTitle}
            kind={kind}
            meta={meta}
            canRename={isCreator}
            onInvite={onInvite}
          />

          {kind === "social" && visibility && (
            <LogVisibilitySection logId={logId} visibility={visibility} canEdit={isCreator} />
          )}

          {settings}

          <section className="LogActions__section">
            <h4>just for you</h4>
            <Switch
              className="LogActions__archive"
              label="hide from my lists"
              hint={
                archived
                  ? 'Archived. Find it under "my logs" on your profile.'
                  : kind === "financial"
                    ? "Archives it for you only, and untracks it. You can still open it."
                    : "Archives it for you only. You can still open it."
              }
              checked={archived}
              disabled={!user || pending}
              onChange={() => void toggleArchive()}
            />
            {failed && <p className="error-message">Couldn't update that. Please try again.</p>}
            {kind === "financial" && (
              <LogTrackedSwitch
                className="LogActions__tracked"
                logId={logId}
                logTitle={logTitle}
                from="manage"
              />
            )}
          </section>

          {(canLeave || isCreator) && (
            <section className="LogActions__section LogActions__danger">
              <h4>
                <span aria-hidden="true">! </span>
                {canLeave && isCreator ? "leave or delete" : canLeave ? "leave" : "delete"}
              </h4>
              <ul className="LogActions__exits">
                {canLeave && (
                  <li>
                    <button
                      type="button"
                      className="LogActions__exit"
                      disabled={pending}
                      onClick={() => setConfirming("leave")}
                    >
                      <span className="LogActions__exitText">
                        <strong>leave this {noun}</strong>
                        <span>
                          What you added stays, under your name.
                          {isCreator && " Someone else becomes its creator."}
                        </span>
                      </span>
                      <span aria-hidden="true">›</span>
                    </button>
                  </li>
                )}
                {isCreator && (
                  <li>
                    <button
                      type="button"
                      className="LogActions__exit"
                      disabled={pending}
                      onClick={() => setConfirming("delete")}
                    >
                      <span className="LogActions__exitText">
                        <strong>delete this {noun}</strong>
                        <span>
                          Gone for everyone in it, with all its{" "}
                          {kind === "financial" ? "entries" : "posts"}. Can't be undone.
                        </span>
                      </span>
                      <span aria-hidden="true">›</span>
                    </button>
                  </li>
                )}
              </ul>
            </section>
          )}
        </div>
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton text="close" />
      </Modal.Actions>
    </Modal>
  );
};

export default LogActionsModal;
