import Modal from "@/components/Modal";
import Button from "@/components/Button";
import { KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";
import { CollectionSlot } from "@/features/ledger/buddy/knickknacks/drawer";
import KnickKnackTile, { MysteryTile } from "@/features/ledger/buddy/knickknacks/KnickKnackTile";

// The drawer's grid (KnickKnackDrawer__items) lives with the rest of the dashboard.
import "./Dashboard.scss";
import "./KnickKnackCollection.scss";

/** "12 of 31 found · 19 still out there": how far along the collection is. */
export const collectionProgress = (foundCount: number, total: number) => {
  const left = total - foundCount;
  const found = `${foundCount.toLocaleString()} of ${total.toLocaleString()} found`;
  return left > 0
    ? `${found} · ${left.toLocaleString()} still out there`
    : `${found} · all of them!`;
};

/**
 * Your whole knick-knack collection, from your own drawer only (friends' shelves show
 * just what they keep): the catalog in order, what you have as in the drawer, what
 * you've had but given away dotted with the art faded, and what's still out there as a
 * ? on dots. Kept and had-once things open the closer look (`onView`); ? doesn't.
 */
export const KnickKnackCollection = ({
  slots,
  foundCount,
  total,
  onView,
  onClose,
}: {
  slots: ReadonlyArray<CollectionSlot>;
  foundCount: number;
  total: number;
  onView: (item: KnickKnackId, slot: CollectionSlot) => void;
  onClose: () => void;
}) => (
  <Modal isOpen onClose={onClose} className="KnickKnackCollection">
    <Modal.Header title="The whole collection" showCloseButton />
    <Modal.Body className="KnickKnackCollection__body">
      <p className="KnickKnackCollection__progress">{collectionProgress(foundCount, total)}</p>
      <ul className="KnickKnackDrawer__items KnickKnackCollection__items">
        {slots.map((slot) => (
          <li key={slot.item}>
            {slot.state === "unknown" ? (
              <MysteryTile className="KnickKnackDrawer__item" />
            ) : (
              <KnickKnackTile
                item={slot.item}
                count={slot.state === "kept" ? slot.count : undefined}
                state={slot.state === "hadOnce" ? "hadOnce" : undefined}
                className="KnickKnackDrawer__item"
                onClick={() => onView(slot.item, slot)}
              />
            )}
          </li>
        ))}
      </ul>
    </Modal.Body>
    <Modal.Actions>
      <Button text="Close" onClick={onClose} />
    </Modal.Actions>
  </Modal>
);

export default KnickKnackCollection;
