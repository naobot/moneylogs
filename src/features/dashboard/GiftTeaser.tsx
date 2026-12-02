import Modal from "@/components/Modal";
import Button from "@/components/Button";
import Icon from "@/components/Icon";
import { giftTeaserLine } from "@/features/ledger/buddy/knickknacks/gifts";

import "@/features/ledger/buddy/knickknacks/KnickKnackSheet.scss";

/**
 * Pops up on the dashboard while a gift is still wrapped, so it isn't missed behind the
 * drawer's alert (often below the fold on phones). It says who it's from, never what it
 * is: "unwrap" opens the reveal, which is the event. There's no "later": the × closes
 * it for this visit, and it's back on the next one until every gift is open.
 */
export const GiftTeaser = ({
  givers,
  count,
  onUnwrap,
  onClose,
}: {
  /** Distinct givers' names, in the order their gifts came. */
  givers: ReadonlyArray<string>;
  count: number;
  onUnwrap: () => void;
  onClose: () => void;
}) => (
  <Modal isOpen onClose={onClose} className="GiftTeaser">
    <Modal.Header
      title={count > 1 ? `${count.toLocaleString()} gifts are waiting` : "a gift is waiting"}
    />
    <Modal.Body className="KnickKnackSheet__body">
      <span className="KnickKnackSheet__art">
        <Icon type="gift" size={64} />
      </span>
      <p className="KnickKnackSheet__line KnickKnackSheet__line--plain keep-case">
        {giftTeaserLine(givers, count)}
      </p>
    </Modal.Body>
    <Modal.Actions>
      <Button text={count > 1 ? "Unwrap them" : "Unwrap it"} variant="primary" onClick={onUnwrap} />
    </Modal.Actions>
  </Modal>
);

export default GiftTeaser;
