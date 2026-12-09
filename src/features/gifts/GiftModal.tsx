import { useMemo, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";

import { useCurrentUser } from "@/contexts";
import { useFriendships } from "@/hooks/useFriendships";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import { useToastContext } from "@/hooks/useToastContext";
import { reportError } from "@/utils/reportError";
import { isEmailUnconfirmedError } from "@/utils/confirmedEmail";
import { useConfirmEmail } from "@/features/account/confirmEmail/confirmEmailContext";

import Avatar from "@/components/Avatar";
import Button from "@/components/Button";
import Modal from "@/components/Modal";
import Select from "@/components/Select";
import { KNICK_KNACKS, KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";
import { giftableByItem, giftKnickKnack } from "@/features/ledger/buddy/knickknacks/gifts";
import KnickKnack from "@/features/ledger/buddy/knickknacks/KnickKnack";
import KnickKnackTile from "@/features/ledger/buddy/knickknacks/KnickKnackTile";
import { drawerContents } from "@/features/ledger/buddy/knickknacks/drawer";
import { useKnickKnackFinds } from "@/features/ledger/buddy/knickknacks/useUnseenFinds";

import { chooseFriend } from "./chooseFriend";
import { giftLeftLine } from "./giftCopy";
import "@/features/ledger/buddy/knickknacks/KnickKnackSheet.scss";
import "./GiftModal.scss";
import { track } from "@/utils/analytics";

type GiftModalProps = {
  /**
   * The knick-knack picked in the drawer; one copy of it is given. Leave it out to pick
   * one here first (giving from a friend's profile, with `toUserDocId`).
   */
  item?: KnickKnackId;
  onClose: () => void;
  /** Called after the gift went through. */
  onGiven?: () => void;
  /**
   * Who it's for (giving from their profile): no friend dropdown, and nothing goes if
   * they're no longer a friend. Without it, the dropdown starts on the first friend.
   */
  toUserDocId?: string;
};

/** Why an achievement knick-knack can't be picked. */
export const STAYS_REASON =
  "Knick-knacks that come with an achievement stay with whoever earned them.";

/**
 * Give one copy of a knick-knack to a friend. That copy leaves your drawer and arrives
 * wrapped in theirs; your oldest opened copy is the one that goes. Render it only while
 * open, so it starts fresh each time. A sheet (2026-11 audit, S12): the art in a frame at
 * the left, who it goes to and how many you keep beside it.
 *
 * From a friend's profile there's no item yet: it opens on what you have, as the drawer's
 * tiles (achievement ones dotted and put away, saying why), and picking one moves on to
 * giving it, with a ‹ back to the rest. No trip to the dashboard's drawer.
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

  // The friend picked in the dropdown, if any (chooseFriend works it out each render, as
  // this modal's friends list loads after it mounts).
  const [friend, setFriend] = useState("");
  const [pending, setPending] = useState(false);
  // What's being given: the drawer's pick, or one picked here.
  const [picked, setPicked] = useState<KnickKnackId | null>(item ?? null);
  const picking = !item;

  const giftableItems = useMemo(() => giftableByItem(finds), [finds]);
  const owned = finds.filter((f) => f.item === picked && f.seenAt).length;
  const giftable = giftableItems.find((g) => g.item === picked)?.finds ?? [];
  // A fixed recipient only counts while they're still a friend; never someone else instead.
  const chosenFriend = toUserDocId
    ? friends.includes(toUserDocId)
      ? toUserDocId
      : ""
    : chooseFriend(friend, undefined, friends);
  const nameOf = (id: string) => profileName(profiles, id) ?? "…";
  const itemName = picked ? KNICK_KNACKS[picked].name.toLowerCase() : "";

  const give = async () => {
    const find = giftable[0];
    if (!find || !chosenFriend || pending) return;
    setPending(true);
    try {
      if (!(await ensureConfirmed())) return;
      await giftKnickKnack(find.id, chosenFriend);
      track("gift_knickknack", { from: picking ? "profile" : "drawer" });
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

  const dismiss = pending ? undefined : onClose;

  if (!picked) {
    const canPick = new Set(giftableItems.map((g) => g.item));
    const { kept } = drawerContents(finds);
    const toName = toUserDocId ? nameOf(toUserDocId) : "";
    return (
      <Modal isOpen onClose={dismiss} className="GiftModal GiftModal--pick">
        <Modal.Header title={toUserDocId ? `A gift for ${toName}` : "Send a gift"} />
        <Modal.Body className="GiftModal__pick">
          {isLoading ? (
            <p>
              <LoadingDots />
            </p>
          ) : !chosenFriend ? (
            <p>Gifts can only go to friends.</p>
          ) : !canPick.size ? (
            <p>
              {kept.length
                ? "Nothing here can be given yet. "
                : "Nothing in your drawer yet. The budget buddies are keeping an eye out~ "}
              Open what your buddy finds, and you can give it away.
            </p>
          ) : (
            <>
              <p className="GiftModal__note">pick something to give</p>
              <ul className="GiftModal__items">
                {kept.map(({ item: thing, count }) => (
                  <li key={thing}>
                    <KnickKnackTile
                      item={thing}
                      count={count}
                      state={canPick.has(thing) ? undefined : "disabled"}
                      reason={STAYS_REASON}
                      onClick={() => setPicked(thing)}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton />
        </Modal.Actions>
      </Modal>
    );
  }

  const back = () => setPicked(null);
  const canGive = !isLoading && giftable.length > 0 && !!chosenFriend;

  return (
    <Modal isOpen onClose={dismiss} disabled={pending} className="GiftModal">
      <Modal.Header
        title={`Give 1 ${itemName}`}
        back={picking && !pending ? { label: "your things", onClick: back } : undefined}
      />
      <Modal.Body className="GiftModal__body">
        <span className="KnickKnackSheet__art KnickKnackSheet__art--small">
          <KnickKnack id={picked} size={64} />
        </span>
        <div className="GiftModal__words">
          {isLoading ? (
            <p>
              <LoadingDots />
            </p>
          ) : !giftable.length ? (
            <p>
              Open your {itemName} first, then you can give it away. {STAYS_REASON}
            </p>
          ) : !friends.length ? (
            <p>Add a friend first. Gifts can only go to friends.</p>
          ) : !chosenFriend ? (
            <p>Gifts can only go to friends.</p>
          ) : (
            <>
              {toUserDocId ? (
                <p className="GiftModal__to keep-case">
                  to{" "}
                  <Avatar
                    avatar={profiles.profiles.get(chosenFriend)?.avatar}
                    name={nameOf(chosenFriend)}
                    size={30}
                  />
                  <strong>{nameOf(chosenFriend)}</strong>
                </p>
              ) : (
                <Select
                  label="to"
                  value={chosenFriend}
                  disabled={pending}
                  onChange={setFriend}
                  options={friends.map((id) => ({
                    value: id,
                    label: nameOf(id),
                    icon: (
                      <Avatar
                        avatar={profiles.profiles.get(id)?.avatar}
                        name={profileName(profiles, id)}
                        size={30}
                      />
                    ),
                  }))}
                />
              )}
              <p className="GiftModal__note">{giftLeftLine(itemName, owned)}</p>
            </>
          )}
        </div>
      </Modal.Body>
      <Modal.Actions>
        {picking ? (
          <Button text="back" variant="secondary" disabled={pending} onClick={back} />
        ) : (
          <Modal.CancelButton />
        )}
        {canGive && (
          <Button
            text={`Give 1 ${itemName}`}
            icon="gift"
            variant="primary"
            loading={pending}
            onClick={() => void give()}
          />
        )}
      </Modal.Actions>
    </Modal>
  );
};

export default GiftModal;
