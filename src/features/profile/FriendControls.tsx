import { useState } from "react";

import { removeFriend, requestFriend, respondFriend, useFriendships } from "@/hooks/useFriendships";
import Button from "@/components/Button";
import { FreshCard } from "@/components/FreshNotice";
import Icon from "@/components/Icon";
import Modal from "@/components/Modal";
import Menu, { MenuItem } from "@/components/Menu";
import RowButton from "@/components/RowButton";
import TitleBar from "@/components/TitleBar";
import NudgeActions from "@/features/nudges/NudgeActions";

import { useFriendAction } from "./useFriendAction";

type FriendControlsProps = { userDocId: string; name: string };

/** Add, answer, cancel or undo a friendship from someone's profile. */
export const FriendControls = ({ userDocId, name }: FriendControlsProps) => {
  const { stateWith, uidOf, isLoading } = useFriendships();
  const { run, pending } = useFriendAction();
  const state = stateWith(userDocId);
  const friendUid = uidOf(userDocId);

  if (isLoading) return null;

  return (
    <div className={`FriendControls FriendControls--${state}`}>
      {state === "none" && (
        <Button
          text="Add friend"
          icon="social"
          variant="primary"
          loading={pending === "request"}
          onClick={() => void run("request", () => requestFriend(userDocId), "Friend request sent")}
        />
      )}

      {/* Waiting on them: a dotted row (dotted = not settled yet). */}
      {state === "outgoing" && (
        <div className="FriendControls__waiting">
          <Icon type="clock" size={16} />
          <span className="FriendControls__status">request sent</span>
          <RowButton
            disabled={!!pending}
            onClick={() => void run("cancel", () => removeFriend(userDocId))}
          >
            cancel
          </RowButton>
        </div>
      )}

      {/* Waiting on you: fresh news, so the 4px edge. */}
      {state === "incoming" && (
        <FreshCard
          className="FriendControls__request"
          title={<span className="keep-case">{name} wants to be friends</span>}
        >
          <div className="FriendControls__answers">
            <Button
              text="Accept"
              variant="primary"
              loading={pending === "accept"}
              disabled={!!pending}
              onClick={() =>
                void run("accept", () => respondFriend(userDocId, true), "You're friends now")
              }
            />
            <Button
              text="Decline"
              variant="secondary"
              disabled={!!pending}
              onClick={() => void run("decline", () => respondFriend(userDocId, false))}
            />
          </div>
        </FreshCard>
      )}

      {/* Friends: the one main action; poke · cheer, light and repeatable, as a pair under
          it. "✓ friends" is status text by the avatar, and unfriend is in the title bar's ⋯
          (FriendStatus, FriendMenu). */}
      {state === "friends" && (
        <>
          <Button
            text="Send a gift"
            variant="primary"
            icon="gift"
            to={`/?giftTo=${userDocId}#knickknacks`}
          />
          {friendUid && <NudgeActions userDocId={userDocId} toUid={friendUid} name={name} />}
        </>
      )}
    </div>
  );
};

/** "✓ friends", beside the avatar: where you stand, as plain text. Nothing otherwise. */
export const FriendStatus = ({ userDocId }: { userDocId: string }) => {
  const { stateWith, isLoading } = useFriendships();
  if (isLoading || stateWith(userDocId) !== "friends") return null;
  return <span className="ProfilePage__fact FriendStatus">✓ friends</span>;
};

/**
 * The title bar's ⋯ on a friend's profile, like a log's own actions: unfriend, which
 * confirms in a sheet, so it's never one stray tap away. Nothing unless you're friends.
 */
export const FriendMenu = ({ userDocId, name }: FriendControlsProps) => {
  const { stateWith, isLoading } = useFriendships();
  const { run, pending } = useFriendAction();
  const [confirmingUnfriend, setConfirmingUnfriend] = useState(false);

  // Keep the sheet up while it's open: unfriending turns the state over under it.
  if (!confirmingUnfriend && (isLoading || stateWith(userDocId) !== "friends")) return null;

  return (
    <>
      <Menu
        aria-label={`More for ${name}`}
        align="end"
        trigger={(trigger) => (
          <TitleBar.Action
            {...trigger}
            label={`more for ${name}`}
            glyph="⋯"
            wordless
            className={`${trigger.className} FriendMenu`}
          />
        )}
      >
        <MenuItem disabled={!!pending} onSelect={() => setConfirmingUnfriend(true)}>
          unfriend
        </MenuItem>
      </Menu>

      {confirmingUnfriend && (
        <Modal isOpen onClose={() => setConfirmingUnfriend(false)} disabled={!!pending}>
          <Modal.Header title="Unfriend" showCloseButton />
          <Modal.Body>
            <p>
              Stop being friends with <strong className="keep-case">{name}</strong>? They won't be
              told, and you can add each other again later.
            </p>
          </Modal.Body>
          <Modal.Actions>
            <Modal.CancelButton />
            <Button
              text="Unfriend"
              variant="danger"
              loading={pending === "unfriend"}
              onClick={() =>
                void run("unfriend", async () => {
                  await removeFriend(userDocId);
                  setConfirmingUnfriend(false);
                })
              }
            />
          </Modal.Actions>
        </Modal>
      )}
    </>
  );
};

export default FriendControls;
