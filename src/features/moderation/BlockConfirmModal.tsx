import { useState } from "react";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import { useToastContext } from "@/hooks/useToastContext";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { blockUser } from "./moderationApi";
import "./moderation.scss";

type BlockConfirmModalProps = {
  userDocId: string;
  name: string;
  onClose: () => void;
  onBlocked?: () => void;
};

/**
 * Block someone, after saying what that does. They aren't told. Render it only while
 * open.
 */
export const BlockConfirmModal = ({
  userDocId,
  name,
  onClose,
  onBlocked,
}: BlockConfirmModalProps) => {
  const { showToast } = useToastContext();
  const [pending, setPending] = useState(false);

  const confirm = async () => {
    setPending(true);
    try {
      await blockUser(userDocId);
      track("block_user", { action: "block" });
      showToast(`Blocked ${name}.`, "success");
      onClose();
      onBlocked?.();
    } catch (err) {
      reportError(err, { feature: "moderation", action: "block_user" });
      setPending(false);
    }
  };

  return (
    <Modal isOpen onClose={pending ? undefined : onClose} disabled={pending} className="BlockModal">
      <Modal.Header
        title={
          <>
            Block <span className="keep-case">{name}</span>?
          </>
        }
      />
      <Modal.Body className="BlockModal__body">
        <ul>
          <li>you won't be friends any more</li>
          <li>
            they can't send you friend requests, gifts, pokes or log invites, or join your logs
          </li>
          <li>their posts and comments are hidden for you in shared logs</li>
          <li>they aren't told. You can unblock them in settings → friends</li>
        </ul>
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        <Button
          text={pending ? "blocking" : "block"}
          variant="danger"
          loading={pending}
          onClick={() => void confirm()}
        />
      </Modal.Actions>
    </Modal>
  );
};

export default BlockConfirmModal;
