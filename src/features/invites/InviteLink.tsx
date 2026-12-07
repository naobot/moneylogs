import { LoadingDots } from "@/components/LoadingDots";

import CopyTextArea from "@/features/layout/components/CopyTextArea";
import RowButton from "@/components/RowButton";
import SectionLabel from "@/components/SectionLabel";
import { shareUrl } from "@/utils/shareUrl";
import { invitePath } from "@/utils/invites";
import { auth } from "@/config/firebase-config";
import { isGuest } from "@/features/auth/guest";
import { getInviteCode } from "./invites";
import { useOwnCode } from "./useOwnCode";

const OPTIONS = {
  get: getInviteCode,
  actions: { get: "get_invite_code", reset: "reset_invite_code" },
  resetQuestion: "Reset your invite link? The old one will stop working.",
  resetDone: "New invite link ready",
};

/**
 * Your personal invite link, for someone who isn't on moneylogs yet: whoever opens it
 * becomes your friend straight away, so it can be reset if it's gone further than you
 * meant. People already on the app add each other by friend code instead (FriendCode).
 */
export const InviteLink = () => {
  const guest = isGuest(auth.currentUser);
  const { code, failed, needsConfirm, confirmThenRetry, reset, resetting } = useOwnCode(OPTIONS);

  return (
    <div className="InviteLink">
      <SectionLabel as="h3">invite someone new</SectionLabel>
      <p className="FriendsSection__note">
        For someone who isn't on moneylogs yet. Send them this link: when they open it, you'll be
        friends straight away.
      </p>
      {needsConfirm ? (
        <>
          <p>
            {guest
              ? "Save your account to get your invite link."
              : "Confirm your email address to get your invite link."}
          </p>
          <div className="InviteLink__actions">
            <RowButton onClick={() => void confirmThenRetry()}>
              {guest ? "save account" : "confirm email"}
            </RowButton>
          </div>
        </>
      ) : failed ? (
        <p>Your invite link couldn't be loaded. Please try again later.</p>
      ) : code ? (
        <>
          <CopyTextArea value={shareUrl(invitePath(code))} shareContent="friend_invite" />
          <div className="InviteLink__actions">
            <RowButton disabled={resetting} onClick={() => void reset()}>
              reset link
            </RowButton>
          </div>
        </>
      ) : (
        <p aria-busy="true">
          making your link
          <LoadingDots label="" />
        </p>
      )}
    </div>
  );
};

export default InviteLink;
