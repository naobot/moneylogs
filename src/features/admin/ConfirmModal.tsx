import { ReactNode } from "react";

import Button from "@/components/Button";
import Modal from "@/components/Modal";

/**
 * An admin action's "are you sure": what it does in the body, Cancel and the action in the
 * footer (danger for anything destructive). Leaving (×, Escape, the backdrop, Cancel) is
 * locked while it runs.
 */
export const ConfirmModal = ({
  title,
  children,
  confirmText,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  title: ReactNode;
  children: ReactNode;
  confirmText: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) => (
  <Modal isOpen onClose={busy ? undefined : onClose} disabled={busy} className="Admin__modal">
    <Modal.Header title={title} />
    <Modal.Body>{children}</Modal.Body>
    <Modal.Actions>
      <Modal.CancelButton />
      <Button
        text={confirmText}
        size="sm"
        variant={danger ? "danger" : "primary"}
        loading={busy}
        disabled={busy}
        onClick={onConfirm}
      />
    </Modal.Actions>
  </Modal>
);

export default ConfirmModal;
