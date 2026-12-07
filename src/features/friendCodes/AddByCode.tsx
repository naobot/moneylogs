import { FormEvent, useState } from "react";

import Avatar from "@/components/Avatar";
import Button from "@/components/Button";
import Field from "@/components/Field";
import { LoadingDots } from "@/components/LoadingDots";
import { useConfirmEmail } from "@/features/account/confirmEmail/confirmEmailContext";
import ProfileLink from "@/features/profile/ProfileLink";
import { useFriendAction } from "@/features/profile/useFriendAction";
import { requestFriend, respondFriend, useFriendships } from "@/hooks/useFriendships";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import { track } from "@/utils/analytics";
import { isEmailUnconfirmedError } from "@/utils/confirmedEmail";
import { normalizeFriendCode } from "@/utils/friendCodes";
import { reportError } from "@/utils/reportError";

import { FriendCodeLookup, isFriendCodeNotFound, lookupFriendCode } from "./friendCodes";

const NOT_A_CODE = "A friend code is 8 letters and numbers, like K7QM-3XPD.";
const NO_ONE = "No one has that code. Check it with them: they may have made a new one.";

/** Who a code found, and the one thing to do next from where you stand with them. */
const Found = ({ found }: { found: FriendCodeLookup }) => {
  const profiles = useProfiles([found.userDocId]);
  const { stateWith, isLoading } = useFriendships();
  const { run, pending } = useFriendAction();
  const id = found.userDocId;
  const name = profileName(profiles, id);
  const profile = profiles.profiles.get(id);
  const state = found.self ? "self" : stateWith(id);

  const action =
    isLoading || profiles.isLoading ? null : state === "self" ? (
      <span className="AddByCode__status">that's your own code</span>
    ) : state === "friends" ? (
      <span className="AddByCode__status">✓ friends</span>
    ) : state === "outgoing" ? (
      <span className="AddByCode__status">request sent</span>
    ) : state === "incoming" ? (
      <Button
        text="accept"
        size="sm"
        variant="primary"
        loading={pending === "accept"}
        onClick={() => void run("accept", () => respondFriend(id, true), "You're friends now")}
      />
    ) : (
      <Button
        text="send request"
        size="sm"
        variant="primary"
        loading={pending === "request"}
        onClick={() => void run("request", () => requestFriend(id), "Friend request sent")}
      />
    );

  return (
    <div className="AddByCode__found" role="status">
      <ProfileLink userDocId={profile ? id : null}>
        <Avatar avatar={profile?.avatar} name={name} size={30} />
        <span className="ProfileLink__name keep-case">{name ?? <LoadingDots />}</span>
      </ProfileLink>
      {action}
    </div>
  );
};

/**
 * Add someone already on moneylogs by their friend code: type it, see who it is, then send
 * a friend request (or accept theirs, if they asked first). Never friends on its own.
 */
export const AddByCode = () => {
  const { ensureConfirmed, showConfirmEmail } = useConfirmEmail();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<FriendCodeLookup | null>(null);

  const find = async (e?: FormEvent) => {
    e?.preventDefault();
    if (looking) return;
    const code = normalizeFriendCode(typed);
    if (!code) return setError(NOT_A_CODE);
    setError(null);
    setLooking(true);
    try {
      if (!(await ensureConfirmed())) return;
      const result = await lookupFriendCode(code);
      track("find_by_friend_code", { result: result.self ? "self" : "found" });
      setFound(result);
    } catch (err) {
      if (isEmailUnconfirmedError(err)) return showConfirmEmail();
      if (isFriendCodeNotFound(err)) {
        track("find_by_friend_code", { result: "not_found" });
        return setError(NO_ONE);
      }
      reportError(err, { feature: "friends", action: "lookup_friend_code" });
      setError("That didn't work. Please try again.");
    } finally {
      setLooking(false);
    }
  };

  return (
    <form className="AddByCode" onSubmit={(e) => void find(e)} noValidate>
      <div className="AddByCode__row">
        <Field
          label="their code"
          className="AddByCode__field"
          value={typed}
          error={error}
          onChange={(e) => {
            setTyped(e.target.value);
            setFound(null);
            setError(null);
          }}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={16}
        />
        <span className="AddByCode__find">
          {/* The field's label height, so find sits level with the box. */}
          <span className="Field__label" aria-hidden="true">
            &nbsp;
          </span>
          <Button
            text="find"
            size="sm"
            variant="secondary"
            loading={looking}
            disabled={!typed.trim()}
            onClick={() => void find()}
          />
        </span>
      </div>
      {found && <Found found={found} />}
    </form>
  );
};

export default AddByCode;
