import { Link } from "react-router-dom";

import Modal from "@/components/Modal";
import SectionLabel from "@/components/SectionLabel";

import { AddByCode } from "./AddByCode";
import { FriendCode } from "./FriendCode";
import "./friendCodes.scss";

type AddFriendSheetProps = {
  isOpen: boolean;
  onClose: () => void;
};

/**
 * "add a friend" from the dashboard's dashed + tile: type someone's friend code (to send
 * them a request), or give them yours. Someone not on moneylogs yet needs the invite
 * link instead, which lives on /me with the full friends list.
 */
export const AddFriendSheet = ({ isOpen, onClose }: AddFriendSheetProps) => (
  <Modal isOpen={isOpen} onClose={onClose} className="AddFriendSheet">
    <Modal.Header title="add a friend" />
    <Modal.Body>
      {isOpen && (
        <>
          <section className="AddFriendSheet__section" aria-labelledby="add-by-code">
            <SectionLabel as="h3" id="add-by-code">
              add by friend code
            </SectionLabel>
            <AddByCode />
          </section>
          <section className="AddFriendSheet__section" aria-labelledby="your-friend-code">
            <SectionLabel as="h3" id="your-friend-code">
              your friend code
            </SectionLabel>
            <FriendCode />
          </section>
          <p className="AddFriendSheet__invite">
            Not on moneylogs yet?{" "}
            <Link to="/me#friends" onClick={onClose}>
              Send them your invite link ›
            </Link>
          </p>
        </>
      )}
    </Modal.Body>
    <Modal.Actions>
      <Modal.CancelButton text="close" />
    </Modal.Actions>
  </Modal>
);

export default AddFriendSheet;
