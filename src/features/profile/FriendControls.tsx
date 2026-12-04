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
import GiftModal from "@/features/gifts/GiftModal";
import { useBlocks } from "@/features/moderation/useBlocks";
import ReportModal from "@/features/moderation/ReportModal";
import BlockConfirmModal from "@/features/moderation/BlockConfirmModal";
import { useUnblock } from "@/features/moderation/useUnblock";

import { useFriendAction } from "./useFriendAction";

type FriendControlsProps = { userDocId: string; name: string };

/** Add, answer, cancel or undo a friendship from someone's profile. */
export const FriendControls = ({ userDocId, name }: FriendControlsProps) => {
  const { stateWith, uidOf, isLoading } = useFriendships();
  const { run, pending } = useFriendAction();
  const state = stateWith(userDocId);
  const friendUid = uidOf(userDocId);
  const [giving, setGiving] = useState(false);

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

      {/* Friends: the one main action (it opens the gift sheet here, to pick what to give
          them); poke · cheer, light and repeatable, as a pair under
          it. "✓ friends" is status text by the avatar, and unfriend is in the title bar's ⋯
          (FriendStatus, FriendMenu). */}
      {state === "friends" && (
        <>
          <Button
            text="Send a gift"
            variant="primary"
            icon="gift"
            onClick={() => setGiving(true)}
          />
          {friendUid && <NudgeActions userDocId={userDocId} toUid={friendUid} name={name} />}
          {giving && <GiftModal toUserDocId={userDocId} onClose={() => setGiving(false)} />}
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
 * The title bar's ⋯ on someone else's profile, like a log's own actions: report the
 * profile, block or unblock them, and unfriend a friend. Unfriending and blocking confirm
 * in a sheet, so neither is one stray tap away.
 */
export const FriendMenu = ({ userDocId, name }: FriendControlsProps) => {
  const { stateWith, isLoading } = useFriendships();
  const { run, pending } = useFriendAction();
  const blocks = useBlocks();
  const { unblock, pending: unblocking } = useUnblock();
  const [confirmingUnfriend, setConfirmingUnfriend] = useState(false);
  const [moderating, setModerating] = useState<"report" | "block" | null>(null);

  if (isLoading || blocks.isLoading) return null;
  const isFriend = stateWith(userDocId) === "friends";
  const blocked = blocks.has(userDocId);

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
        {isFriend && (
          <MenuItem disabled={!!pending} onSelect={() => setConfirmingUnfriend(true)}>
            unfriend
          </MenuItem>
        )}
        <MenuItem icon="warning" onSelect={() => setModerating("report")}>
          report profile
        </MenuItem>
        {blocked ? (
          <MenuItem busy={!!unblocking} onSelect={() => void unblock(userDocId, name)}>
            unblock
          </MenuItem>
        ) : (
          <MenuItem onSelect={() => setModerating("block")}>block</MenuItem>
        )}
      </Menu>

      {moderating === "report" && (
        <ReportModal
          target={{ targetType: "profile", targetId: userDocId }}
          onClose={() => setModerating(null)}
          onBlock={blocked ? undefined : () => setModerating("block")}
        />
      )}
      {moderating === "block" && (
        <BlockConfirmModal userDocId={userDocId} name={name} onClose={() => setModerating(null)} />
      )}

      {confirmingUnfriend && (
        <Modal isOpen onClose={() => setConfirmingUnfriend(false)} disabled={!!pending}>
          <Modal.Header title="Unfriend" />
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
