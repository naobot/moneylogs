import Modal from "@/components/Modal";
import Button from "@/components/Button";
import { BubbleSpeaker } from "@/components/Bubble";
import useMediaQuery from "@/hooks/useMediaQuery";
import { KNICK_KNACK_FACE } from "../faces";
import { KNICK_KNACKS, KnickKnackId } from "./catalog";
import { Rarity } from "./KnickKnackTile";
import KnickKnack from "./KnickKnack";

import "./KnickKnackSheet.scss";
import "./KnickKnackDetails.scss";
import { MEDIUM_UP_QUERY } from "@/utils/mediaQueries";

/** Where the details stop being a sheet and sit as a box: art left, words right. */
const WIDE_QUERY = MEDIUM_UP_QUERY;

/**
 * A closer look at one knick-knack (2026-11 audit, S12): a sheet titled with its name,
 * the art blown up in a frame, its rarity, and what the buddy said on finding one (in a
 * bubble from its face on phones; quoted beside the art on wide screens). Opened from the
 * drawer (your own: how many you have, and the way into gifting) and from anyone's shelf.
 */
export const KnickKnackDetails = ({
  item,
  count,
  onGive,
  stays = false,
  hadOnce = false,
  onClose,
}: {
  item: KnickKnackId;
  /** How many you have; shown as ×N after the name when more than one. */
  count?: number;
  /** Shown as a "give one" button when there's a copy to give and a friend to give it to. */
  onGive?: () => void;
  /** Your own, earned with an achievement: says why it can't be given. */
  stays?: boolean;
  /** From your collection view: you've had one, but none are in your drawer now. */
  hadOnce?: boolean;
  onClose: () => void;
}) => {
  const { name, rarity, found } = KNICK_KNACKS[item];
  const wide = useMediaQuery(WIDE_QUERY);
  return (
    <Modal isOpen onClose={onClose} className="KnickKnackDetails">
      <Modal.Header
        title={
          <>
            {name}
            {count != null && count > 1 && (
              <span className="KnickKnackDetails__count"> ×{count}</span>
            )}
          </>
        }
        showCloseButton
      />
      <Modal.Body className="KnickKnackSheet__body KnickKnackDetails__body">
        <span className="KnickKnackSheet__art">
          <KnickKnack id={item} size={128} />
        </span>
        <div className="KnickKnackDetails__words">
          <Rarity rarity={rarity} className="KnickKnackDetails__rarity" />
          {wide ? (
            <blockquote className="KnickKnackDetails__quote keep-case">“{found}”</blockquote>
          ) : (
            <BubbleSpeaker face={KNICK_KNACK_FACE} className="KnickKnackSheet__line">
              {found}
            </BubbleSpeaker>
          )}
        </div>
      </Modal.Body>
      <Modal.Actions>
        <Button text="Close" onClick={onClose} />
        {onGive ? (
          <Button text="Give one" icon="gift" variant="primary" onClick={onGive} />
        ) : stays ? (
          <p className="KnickKnackSheet__note">earned with an achievement, so it stays with you.</p>
        ) : hadOnce ? (
          <p className="KnickKnackSheet__note">you've had one before. none in your drawer now.</p>
        ) : null}
      </Modal.Actions>
    </Modal>
  );
};

export default KnickKnackDetails;
