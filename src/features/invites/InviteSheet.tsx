import { ReactNode, useState } from "react";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import SectionLabel from "@/components/SectionLabel";
import { useConfirmEmail } from "@/features/account/confirmEmail/confirmEmailContext";
import { useToastContext } from "@/hooks/useToastContext";
import type { LogKind } from "@/types/notification";
import { logKindParam, track } from "@/utils/analytics";
import { isEmailUnconfirmedError } from "@/utils/confirmedEmail";
import { reportError } from "@/utils/reportError";

import { FriendPicker } from "./FriendPicker";
import { InviteLinkField } from "./InviteLinkField";
import { inviteFriendsToLog } from "./logInvites";
import "./invites.scss";

type InviteSheetProps = {
  isOpen: boolean;
  onClose: () => void;
  logId: string;
  logKind: LogKind;
  logTitle: string;
  /** Already in the log: left out of the friends list. */
  memberIds: ReadonlyArray<string>;
  spotsLeft: number;
  /** The join link to share; undefined while it's being fetched. */
  url?: string;
  /** The link couldn't be fetched. */
  linkFailed?: boolean;
  /** Retire the link for a new one (a social log's creator); omit to not offer it. */
  onResetLink?: () => void;
  resettingLink?: boolean;
  /** What the link is for and who should get it, under "or share a link". */
  linkNotes: ReactNode;
  /**
   * Opened from another window (the log's Manage): a "‹" before the title and "back" in
   * the footer return there, while the × still leaves altogether.
   */
  back?: { label: string; onClick: () => void };
};

/**
 * Invite to a log (2026-11 audit, S9): friends as [x] rows under a label saying how many
 * spots are left, then "or share a link" as a read-only field with copy (and the system
 * share sheet where there is one). The footer's main button says how many it invites.
 */
export const InviteSheet = ({
  isOpen,
  onClose,
  logId,
  logKind,
  logTitle,
  memberIds,
  spotsLeft,
  url,
  linkFailed = false,
  onResetLink,
  resettingLink = false,
  linkNotes,
  back,
}: InviteSheetProps) => {
  const { showToast } = useToastContext();
  const { ensureConfirmed, showConfirmEmail } = useConfirmEmail();
  const [selected, setSelected] = useState<string[]>([]);
  const [invited, setInvited] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const left = Math.max(0, spotsLeft - invited.length);

  const send = async () => {
    if (!selected.length || sending) return;
    setSending(true);
    try {
      if (!(await ensureConfirmed())) return;
      const result = await inviteFriendsToLog(logId, logKind, selected);
      setInvited((prev) => [...prev, ...result.invited]);
      setSelected([]);
      const n = result.invited.length;
      if (n)
        track("invite_friends_to_log", { log_kind: logKindParam(logKind), invited_friends: n });
      showToast(n ? `Invite${n > 1 ? "s" : ""} sent` : "Nobody new to invite", "success");
    } catch (err) {
      if (isEmailUnconfirmedError(err)) return showConfirmEmail();
      reportError(err, { feature: "log_invites", action: "invite_friends", tags: { logKind } });
      showToast("Couldn't send those invites. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="InviteSheet">
      <Modal.Header
        title={
          <>
            invite to <span className="keep-case">{logTitle}</span>
          </>
        }
        back={back}
      />
      <Modal.Body>
        {isOpen && (
          <section className="InviteSheet__section" aria-labelledby="invite-friends">
            <SectionLabel
              as="h3"
              id="invite-friends"
              aside={
                <span className="InviteSheet__aside">
                  {left} spot{left === 1 ? "" : "s"} left
                </span>
              }
            >
              friends
            </SectionLabel>
            <FriendPicker
              selected={selected}
              onChange={setSelected}
              excludeIds={memberIds}
              invitedIds={invited}
              max={left}
            />
          </section>
        )}
        <section className="InviteSheet__section" aria-labelledby="invite-link">
          <SectionLabel as="h3" id="invite-link">
            or share a link
          </SectionLabel>
          <div className="InviteSheet__notes">{linkNotes}</div>
          <InviteLinkField
            url={url}
            failed={linkFailed}
            logTitle={logTitle}
            onReset={onResetLink}
            resetting={resettingLink}
          />
        </section>
      </Modal.Body>
      <Modal.Actions>
        {back ? (
          <Modal.CancelButton text="back" onClick={back.onClick} closeOnClick={false} />
        ) : (
          <Modal.CancelButton text="close" />
        )}
        <Button
          text={sending ? "sending" : selected.length ? `invite ${selected.length}` : "invite"}
          variant="primary"
          disabled={!selected.length}
          loading={sending}
          onClick={() => void send()}
        />
      </Modal.Actions>
    </Modal>
  );
};

export default InviteSheet;
