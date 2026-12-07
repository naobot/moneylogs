import CopyField from "@/components/CopyField";
import { LoadingDots } from "@/components/LoadingDots";
import RowButton from "@/components/RowButton";
import { auth } from "@/config/firebase-config";
import { isGuest } from "@/features/auth/guest";
import { useOwnCode } from "@/features/invites/useOwnCode";
import { formatFriendCode } from "@/utils/friendCodes";

import { getFriendCode } from "./friendCodes";

const OPTIONS = {
  get: getFriendCode,
  actions: { get: "get_friend_code", reset: "reset_friend_code" },
  resetQuestion: "Get a new friend code? The old one will stop working.",
  resetDone: "New friend code ready",
};

/**
 * Your friend code, to read out or send to someone already on moneylogs. Typing it finds
 * you, and they can send you a friend request (you still choose whether to accept), so
 * it's safe to share more widely than the invite link. A new one retires the old.
 */
export const FriendCode = () => {
  const guest = isGuest(auth.currentUser);
  const { code, failed, needsConfirm, confirmThenRetry, reset, resetting } = useOwnCode(OPTIONS);

  if (needsConfirm)
    return (
      <div className="FriendCode">
        <p>
          {guest
            ? "Save your account to get your friend code."
            : "Confirm your email address to get your friend code."}
        </p>
        <div className="FriendCode__actions">
          <RowButton onClick={() => void confirmThenRetry()}>
            {guest ? "save account" : "confirm email"}
          </RowButton>
        </div>
      </div>
    );
  if (failed)
    return (
      <p className="FriendCode">Your friend code couldn't be loaded. Please try again later.</p>
    );
  if (!code)
    return (
      <p className="FriendCode" aria-busy="true">
        making your code
        <LoadingDots label="" />
      </p>
    );
  return (
    <div className="FriendCode">
      <CopyField
        className="FriendCode__code"
        value={formatFriendCode(code)}
        aria-label="Your friend code"
        shareContent="friend_code"
      />
      <div className="FriendCode__actions">
        <RowButton disabled={resetting} onClick={() => void reset()}>
          {resetting ? "resetting…" : "new code"}
        </RowButton>
      </div>
    </div>
  );
};

export default FriendCode;
