import { useMemo, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";

import { useCurrentUser } from "@/contexts";
import { useFriendships } from "@/hooks/useFriendships";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import { useToastContext } from "@/hooks/useToastContext";
import { reportError } from "@/utils/reportError";
import { isEmailUnconfirmedError } from "@/utils/confirmedEmail";
import { useConfirmEmail } from "@/features/account/confirmEmail/confirmEmailContext";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import Select from "@/components/Select";
import { KNICK_KNACKS, KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";
import { giftableByItem, giftKnickKnack } from "@/features/ledger/buddy/knickknacks/gifts";
import KnickKnack from "@/features/ledger/buddy/knickknacks/KnickKnack";
import { useKnickKnackFinds } from "@/features/ledger/buddy/knickknacks/useUnseenFinds";

import { chooseFriend } from "./chooseFriend";
import { giftLeftLine } from "./giftCopy";
import "@/features/ledger/buddy/knickknacks/KnickKnackSheet.scss";
import "./GiftModal.scss";
import { track } from "@/utils/analytics";

type GiftModalProps = {
  /** The knick-knack picked in the drawer; one copy of it is given. */
  item: KnickKnackId;
  onClose: () => void;
  /** Called after the gift went through. */
  onGiven?: () => void;
  /** Preselect the friend (when giving from their profile). */
  toUserDocId?: string;
};

/**
 * Confirm giving one copy of a knick-knack to a friend. That copy leaves your drawer
 * and arrives wrapped in theirs; your oldest opened copy is the one that goes. Render it only
 * while open, so it starts fresh each time. A sheet (2026-11 audit, S12): the art in a frame
 * at the left, who it goes to and how many you keep beside it.
 */
export const GiftModal = ({ item, onClose, onGiven, toUserDocId }: GiftModalProps) => {
  const { user } = useCurrentUser();
  const { showToast } = useToastContext();
  const { ensureConfirmed, showConfirmEmail } = useConfirmEmail();
  const { data: finds, isLoading: findsLoading } = useKnickKnackFinds(user?.id);
  const { friends, isLoading: friendsLoading } = useFriendships();
  // Until both are in, "open it first" or "add a friend first" would be a guess.
  const isLoading = findsLoading || friendsLoading;
  const profiles = useProfiles(friends);

  // The friend picked in the dropdown, if any. The preselection is applied at render
  // (chooseFriend), not as initial state: this modal's friends list loads after it
  // mounts, so checking it up front missed and fell back to the first friend.
  const [friend, setFriend] = useState("");
  const [pending, setPending] = useState(false);

  const owned = finds.filter((f) => f.item === item && f.seenAt).length;
  const giftable = useMemo(
    () => giftableByItem(finds).find((g) => g.item === item)?.finds ?? [],
    [finds, item],
  );
  const chosenFriend = chooseFriend(friend, toUserDocId, friends);
  const nameOf = (id: string) => profileName(profiles, id) ?? "…";
  const itemName = KNICK_KNACKS[item].name.toLowerCase();

  const give = async () => {
    const find = giftable[0];
    if (!find || !chosenFriend || pending) return;
    setPending(true);
    try {
      if (!(await ensureConfirmed())) return;
      await giftKnickKnack(find.id, chosenFriend);
      track("gift_knickknack");
      showToast(`Gave 1 ${itemName} to ${nameOf(chosenFriend)}`, "success");
      onGiven?.();
      onClose();
    } catch (err) {
      if (isEmailUnconfirmedError(err)) return showConfirmEmail();
      reportError(err, { feature: "friends", action: "gift_knickknack" });
      const message = (err as { message?: string })?.message;
      showToast(message || "Couldn't send the gift. Please try again.");
    } finally {
      setPending(false);
    }
  };

  const canGive = !isLoading && giftable.length > 0 && friends.length > 0;

  return (
    <Modal isOpen onClose={pending ? undefined : onClose} disabled={pending} className="GiftModal">
      <Modal.Header title={`Give 1 ${itemName}`} showCloseButton />
      <Modal.Body className="GiftModal__body">
        <span className="KnickKnackSheet__art KnickKnackSheet__art--small">
          <KnickKnack id={item} size={64} />
        </span>
        <div className="GiftModal__words">
          {isLoading ? (
            <p>
              <LoadingDots />
            </p>
          ) : !giftable.length ? (
            <p>
              Open your {itemName} first, then you can give it away. Knick-knacks that come with an
              achievement stay with whoever earned them.
            </p>
          ) : !friends.length ? (
            <p>Add a friend first. Gifts can only go to friends.</p>
          ) : (
            <>
              <Select
                label="to"
                value={chosenFriend}
                disabled={pending}
                onChange={setFriend}
                options={friends.map((id) => ({ value: id, label: nameOf(id) }))}
              />
              <p className="GiftModal__note">{giftLeftLine(itemName, owned)}</p>
            </>
          )}
        </div>
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        {canGive && (
          <Button
            text={`Give 1 ${itemName}`}
            icon="gift"
            variant="primary"
            disabled={!chosenFriend}
            loading={pending}
            onClick={() => void give()}
          />
        )}
      </Modal.Actions>
    </Modal>
  );
};

export default GiftModal;
