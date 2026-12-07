import SectionLabel from "@/components/SectionLabel";
import Switch from "@/components/Switch";
import { ReactNode, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";

import { useCurrentUser } from "@/contexts";
import { useToastContext } from "@/hooks/useToastContext";
import { updateUserFields, UserFieldsPatch } from "@/hooks/useUserQuery";
import { reportError } from "@/utils/reportError";
import { removeFriend, respondFriend, useFriendships } from "@/hooks/useFriendships";
import { profileName, ProfilesState, useProfiles } from "@/hooks/useProfiles";
import Avatar from "@/components/Avatar";
import RowButton from "@/components/RowButton";
import ProfileLink from "@/features/profile/ProfileLink";
import ProfilePeek from "@/features/profile/ProfilePeek";
import { useFriendAction } from "@/features/profile/useFriendAction";
import InviteLink from "@/features/invites/InviteLink";
import AddByCode from "@/features/friendCodes/AddByCode";
import FriendCode from "@/features/friendCodes/FriendCode";
import "@/features/friendCodes/friendCodes.scss";
import { useBlocks } from "@/features/moderation/useBlocks";
import { useUnblock } from "@/features/moderation/useUnblock";
import BlockConfirmModal from "@/features/moderation/BlockConfirmModal";

const PersonRow = ({
  id,
  profiles,
  children,
}: {
  id: string;
  profiles: ProfilesState;
  children?: ReactNode;
}) => {
  const profile = profiles.profiles.get(id);
  // Undefined while loading: "…", not "deleted user", and no avatar initial yet.
  const name = profileName(profiles, id);
  return (
    <li className="FriendsSection__row">
      <ProfileLink userDocId={profile ? id : null}>
        <ProfilePeek userDocId={profile ? id : null} name={name}>
          <Avatar avatar={profile?.avatar} name={name} size={30} />
        </ProfilePeek>
        <span className="ProfileLink__name keep-case">{name ?? <LoadingDots />}</span>
      </ProfileLink>
      {children && <span className="FriendsSection__actions">{children}</span>}
    </li>
  );
};

/**
 * Who can see your friends: your own list on your profile (off unless switched on), and
 * whether you appear on other people's lists (on unless switched off). Saved as changed;
 * the server rebuilds the public lists (functions/src/mirrorFriendList.ts).
 */
const FriendsPrivacy = () => {
  const { user } = useCurrentUser();
  const { showToast } = useToastContext();

  const save = async (patch: UserFieldsPatch, action: string) => {
    if (!user?.id) return;
    try {
      await updateUserFields(user.id, patch);
    } catch (err) {
      reportError(err, { feature: "friends", action });
      showToast("Couldn't save that setting. Please try again.");
    }
  };

  return (
    <div>
      <SectionLabel as="h3">privacy</SectionLabel>
      <Switch
        label="Show my friends list on my profile"
        checked={!!user?.showFriends}
        onChange={(on) => void save({ showFriends: on }, "toggle_show_friends")}
      />
      <Switch
        label="Appear in other people's friends lists"
        checked={!user?.hideFromFriendLists}
        onChange={(on) => void save({ hideFromFriendLists: !on }, "toggle_appear_in_friend_lists")}
      />
    </div>
  );
};

/**
 * People you've blocked, each with unblock. Nothing at all until you've blocked someone.
 * Unblocking doesn't make you friends again.
 */
const BlockedPeople = () => {
  const blocks = useBlocks();
  const ids = [...blocks.ids];
  const profiles = useProfiles(ids);
  const { unblock, pending } = useUnblock();
  if (!ids.length) return null;
  return (
    <div>
      <SectionLabel as="h3">blocked</SectionLabel>
      <ul className="FriendsSection__list">
        {ids.map((id) => (
          <PersonRow key={id} id={id} profiles={profiles}>
            <RowButton
              disabled={!!pending}
              onClick={() => void unblock(id, profileName(profiles, id) ?? undefined)}
            >
              unblock
            </RowButton>
          </PersonRow>
        ))}
      </ul>
    </div>
  );
};

/**
 * Friends and friend requests on /me. Adding someone already on moneylogs is by friend
 * code (a request they answer) or from their profile; someone new gets your invite link,
 * which makes whoever opens it your friend straight away. Answering requests happens here.
 */
export const FriendsSection = () => {
  const { friends, incoming, outgoing, entries, isLoading } = useFriendships();
  const profiles = useProfiles(entries.map((e) => e.userDocId));
  const { run, pending } = useFriendAction();
  const [blocking, setBlocking] = useState<string | null>(null);

  if (isLoading) return null;

  return (
    <div className="FriendsSection">
      <div>
        <SectionLabel as="h3">add by friend code</SectionLabel>
        <AddByCode />
      </div>

      <div>
        <SectionLabel as="h3">your friend code</SectionLabel>
        <p className="FriendsSection__note">
          For people already on moneylogs: they type it in to send you a friend request.
        </p>
        <FriendCode />
      </div>

      <InviteLink />

      {incoming.length > 0 && (
        <div>
          <SectionLabel as="h3">requests</SectionLabel>
          <ul className="FriendsSection__list">
            {incoming.map((id) => (
              <PersonRow key={id} id={id} profiles={profiles}>
                <RowButton
                  disabled={!!pending}
                  onClick={() =>
                    void run(`accept-${id}`, () => respondFriend(id, true), "You're friends now")
                  }
                >
                  accept
                </RowButton>
                <RowButton
                  disabled={!!pending}
                  onClick={() => void run(`decline-${id}`, () => respondFriend(id, false))}
                >
                  decline
                </RowButton>
                <RowButton disabled={!!pending} onClick={() => setBlocking(id)}>
                  block
                </RowButton>
              </PersonRow>
            ))}
          </ul>
        </div>
      )}

      <div>
        <SectionLabel as="h3">friends</SectionLabel>
        {friends.length > 0 ? (
          <ul className="FriendsSection__list FriendsSection__list--columns">
            {friends.map((id) => (
              <PersonRow key={id} id={id} profiles={profiles} />
            ))}
          </ul>
        ) : (
          <p className="FriendsSection__empty">
            no friends yet. Add someone by their friend code, send someone new your invite link, or
            open someone's profile from a log you share (tap their avatar).
          </p>
        )}
      </div>

      {outgoing.length > 0 && (
        <div>
          <SectionLabel as="h3">sent</SectionLabel>
          <ul className="FriendsSection__list FriendsSection__list--columns">
            {outgoing.map((id) => {
              const label = `Cancel friend request to ${profileName(profiles, id) ?? "them"}`;
              return (
                <PersonRow key={id} id={id} profiles={profiles}>
                  <RowButton
                    glyph
                    aria-label={label}
                    title={label}
                    disabled={!!pending}
                    onClick={() => void run(`cancel-${id}`, () => removeFriend(id))}
                  >
                    ×
                  </RowButton>
                </PersonRow>
              );
            })}
          </ul>
        </div>
      )}

      <BlockedPeople />

      <FriendsPrivacy />

      {blocking && (
        <BlockConfirmModal
          userDocId={blocking}
          name={profileName(profiles, blocking) ?? "this person"}
          onClose={() => setBlocking(null)}
        />
      )}
    </div>
  );
};

export default FriendsSection;
