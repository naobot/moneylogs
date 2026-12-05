import Button from "@/components/Button";
import Modal from "@/components/Modal";
import KnickKnack from "@/features/ledger/buddy/knickknacks/KnickKnack";
import { FACES } from "@/features/ledger/buddy/faces";

import "./YearReview.scss";

/**
 * "your 2026 in review": the dashboard's pop-up from 24 Dec to 31 Jan, once. "take a look"
 * opens the slides; × is an answer too (the stats card and the inbox still lead there).
 */
export const YearReviewTeaser = ({
  year,
  onLook,
  onClose,
}: {
  year: number;
  onLook: () => void;
  onClose: () => void;
}) => (
  <Modal isOpen onClose={onClose} className="YearReviewTeaser">
    <Modal.Header title={`your ${year} in review`} />
    <Modal.Body className="YearReviewTeaser__body">
      <span className="YearReviewTeaser__art">
        <KnickKnack id="holly" size={64} />
      </span>
      <p className="YearReviewTeaser__face keep-case" aria-hidden="true">
        {FACES.delighted.resting[0]}
      </p>
      <p>
        your year is ready to look back on: every log, your finds, your friends. a few slides, then
        a card to share if you like.
      </p>
    </Modal.Body>
    <Modal.Actions>
      <Button text="Take a look" variant="primary" onClick={onLook} />
    </Modal.Actions>
  </Modal>
);

export default YearReviewTeaser;
