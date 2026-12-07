import { LoadingDots } from "@/components/LoadingDots";
import { Link } from "react-router-dom";

import { useFriendships } from "@/hooks/useFriendships";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import cx from "classnames";
import Avatar from "@/components/Avatar";
import ProfilePeek from "@/features/profile/ProfilePeek";
import "@/components/Check.scss";

import { pickableFriends, toggleFriend } from "./friendPicking";
import "./invites.scss";

type FriendPickerProps = {
  selected: ReadonlyArray<string>;
  onChange: (ids: string[]) => void;
  /** Already in the log: left out of the list. */
  excludeIds?: ReadonlyArray<string>;
  /** Already invited this session: listed, but marked and not pickable. */
  invitedIds?: ReadonlyArray<string>;
  /** How many can be picked (the log's free spots). */
  max: number;
};

/**
 * Your friends as a checklist (2026-11 audit): each row their avatar, name and a `[x]` /
 * `[ ]` over a hidden checkbox, 48px on faint dashes. Controlled:
 * the create wizard holds the picks until the log exists; InviteFriends sends them now.
 */
export const FriendPicker = ({
  selected,
  onChange,
  excludeIds = [],
  invitedIds = [],
  max,
}: FriendPickerProps) => {
  const { friends, isLoading } = useFriendships();
  const ids = pickableFriends(friends, excludeIds);
  const profiles = useProfiles(ids);

  if (isLoading)
    return (
      <p className="FriendPicker__note">
        loading friends
        <LoadingDots label="" />
      </p>
    );
  if (!ids.length) {
    return (
      <p className="FriendPicker__note">
        {friends.length
          ? "all your friends are already in this log."
          : "no friends to invite yet. You can still share the link."}{" "}
        {!friends.length && <Link to="/me#friends">find friends</Link>}
      </p>
    );
  }

  const full = selected.length >= max;
  return (
    <ul className="FriendPicker" aria-label="friends">
      {ids.map((id) => {
        const profile = profiles.profiles.get(id);
        const name = profileName(profiles, id) ?? "…";
        const invited = invitedIds.includes(id);
        const checked = selected.includes(id);
        return (
          <li key={id}>
            <label
              className={cx("FriendPicker__row", {
                "FriendPicker__row--off": invited || (!checked && full),
              })}
            >
              <input
                type="checkbox"
                className="Check__input"
                checked={checked}
                disabled={invited || (!checked && full)}
                onChange={() => onChange(toggleFriend(selected, id, max))}
                aria-label={`invite ${name}`}
              />
              <span className="FriendPicker__face" aria-hidden="true">
                <ProfilePeek userDocId={id} name={name}>
                  <Avatar avatar={profile?.avatar} name={name} size={30} />
                </ProfilePeek>
              </span>
              <span className="FriendPicker__who">
                <span className="keep-case">{name}</span>
                {invited && <span className="FriendPicker__status">invited</span>}
              </span>
              <strong className="Check__mark" aria-hidden="true">
                {checked ? "[x]" : "[ ]"}
              </strong>
            </label>
          </li>
        );
      })}
    </ul>
  );
};

export default FriendPicker;
