import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";

import Button from "@/components/Button";
import { RadioRows } from "@/components/Check";
import Modal from "@/components/Modal";
import TextArea from "@/components/TextArea";
import { useToastContext } from "@/hooks/useToastContext";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { REPORT_REASONS, reportContent, ReportReason, ReportTarget } from "./moderationApi";
import "./moderation.scss";

const NOTE_MAX = 500;

const WHAT: Record<ReportTarget["targetType"], string> = {
  post: "post",
  comment: "comment",
  profile: "profile",
  circleMessage: "message",
};

type ReportModalProps = {
  target: ReportTarget;
  onClose: () => void;
  /** Offered after reporting, when blocking the author makes sense. */
  onBlock?: () => void;
};

/**
 * Report a post, comment or profile (App Store guideline 1.2). The report goes to the
 * admin queue and is reviewed within 24 hours; the person reported isn't told. Render it
 * only while open, so the form starts empty each time.
 */
export const ReportModal = ({ target, onClose, onBlock }: ReportModalProps) => {
  const { showToast } = useToastContext();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const what = WHAT[target.targetType];

  const submit = async () => {
    if (!reason || pending) return;
    setPending(true);
    try {
      await reportContent(target, reason, note);
      track("report_content", { content_type: target.targetType });
      setSent(true);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "functions/resource-exhausted" || code === "functions/not-found") {
        showToast((err as Error).message, "error");
      } else {
        reportError(err, { feature: "moderation", action: "report_content" });
      }
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  if (sent) {
    return (
      <Modal isOpen onClose={onClose} className="ReportModal">
        <Modal.Header title="Thanks for telling us" />
        <Modal.Body>
          <p>
            We'll review this {what} within 24 hours and remove anything that breaks the{" "}
            <Link to="/terms" onClick={onClose}>
              terms
            </Link>
            . They won't know who reported it.
          </p>
          {onBlock && <p>If you'd rather not see anything from this person, you can block them.</p>}
        </Modal.Body>
        <Modal.Actions>
          {onBlock && (
            <Button
              text="block them"
              variant="secondary"
              onClick={() => {
                onClose();
                onBlock();
              }}
            />
          )}
          <Modal.ConfirmButton text="done" />
        </Modal.Actions>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen
      onClose={pending ? undefined : onClose}
      disabled={pending}
      className="ReportModal"
    >
      <Modal.Header title={`Report ${what}`} />
      <form onSubmit={handleSubmit}>
        <Modal.Body className="ReportModal__body">
          <p className="ReportModal__lede">What's wrong with it?</p>
          <RadioRows
            name="report-reason"
            aria-label="Reason"
            value={reason}
            onChange={setReason}
            options={REPORT_REASONS.map((r) => ({ id: r.id, label: r.label }))}
          />
          <TextArea
            label="Anything else? (optional)"
            value={note}
            maxLength={NOTE_MAX}
            counter="near-limit"
            minRows={2}
            disabled={pending}
            onChange={(e) => setNote(e.target.value)}
          />
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton />
          <Button
            text={pending ? "sending" : "report"}
            variant="danger"
            disabled={!reason}
            loading={pending}
            onClick={() => void submit()}
          />
        </Modal.Actions>
      </form>
    </Modal>
  );
};

export default ReportModal;
