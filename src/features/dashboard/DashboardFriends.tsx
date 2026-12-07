import { useMemo, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import { Link } from "react-router-dom";

import Avatar from "@/components/Avatar";
import ProfilePeek from "@/features/profile/ProfilePeek";
import SectionLabel from "@/components/SectionLabel";
import Popover from "@/components/Popover";
import { useProfiles } from "@/hooks/useProfiles";
import {
  MemberProfile,
  MemberProfilesContext,
  useMemberProfile,
} from "@/features/moneylog/components/LogPosts/memberNames";
import NudgeActions from "@/features/nudges/NudgeActions";
import AddFriendSheet from "@/features/friendCodes/AddFriendSheet";
import NudgeBubble from "@/features/nudges/NudgeBubble";
import { Nudge, nudgedFirst } from "@/features/nudges/nudges";
import { useNudges } from "@/features/nudges/useNudges";
import { useNudgeReader } from "@/features/nudges/useNudgeReader";

import { useCurrentUser } from "@/contexts";
import { useLatestNotifications } from "@/hooks/useNotifications";

import { heardFromIn, useFriendsByActivity } from "./useFriendsByActivity";

/** How many friends the dashboard shows before linking to the rest. */
export const DASHBOARD_FRIENDS = 12;

/**
 * Your friends on the dashboard (2026-11 audit, S5): one row of avatars, each name under
 * its framed face, ending on a dashed "add". Tapping one opens a little menu (S14): the
 * poke · cheer pair, as on their profile, and "profile ›". Anything they've sent you
 * shows as a bouncing "!" over their face; until it's read, the face and the "!" both
 * open it in a bubble under them, and the face opens the menu after that. They're ordered by who was around most recently
 * (anyone you've heard from since, or just added, up front), which the page deliberately
 * doesn't spell out (anyone with something waiting for you
 * comes first, so it's never cut off).
 */
export const DashboardFriends = () => {
  const { user, isUserDocSaved } = useCurrentUser();
  const nudges = useNudges();
  // The same live query as the nav's bell (the SDK shares one listener between them).
  const { items: notifications } = useLatestNotifications(isUserDocSaved ? user?.id : undefined);
  const heardFrom = useMemo(() => heardFromIn(notifications, nudges), [notifications, nudges]);
  const { friends: byActivity, uidOf, isLoading } = useFriendsByActivity(heardFrom);
  const friends = useMemo(() => nudgedFirst(byActivity, nudges), [byActivity, nudges]);
  const shown = friends.slice(0, DASHBOARD_FRIENDS);
  const { profiles, isLoading: profilesLoading } = useProfiles(shown);
  const memberProfiles = useMemo(
    () =>
      new Map<string, MemberProfile>(
        [...profiles].map(([id, p]) => [id, { displayName: p.displayName, avatar: p.avatar }]),
      ),
    [profiles],
  );

  const [adding, setAdding] = useState(false);
  // The row ends on a dashed "add" tile (dashed: you add here), opening the add-a-friend
  // sheet: someone's friend code, or yours to give (and a way to the invite link).
  const addTile = (
    <li>
      <button
        type="button"
        className="DashboardFriends__tile DashboardFriends__tile--add"
        aria-haspopup="dialog"
        onClick={() => setAdding(true)}
      >
        <span className="DashboardFriends__face" aria-hidden="true">
          +
        </span>
        <span className="DashboardFriends__name">add</span>
        <span className="sr-only">a friend</span>
      </button>
    </li>
  );

  return (
    <section className="Dashboard__section DashboardFriends" aria-labelledby="dashboard-friends">
      <SectionLabel
        id="dashboard-friends"
        aside={friends.length > 0 ? friends.length.toLocaleString() : undefined}
      >
        friends
      </SectionLabel>
      {isLoading || (shown.length > 0 && profilesLoading) ? (
        <p className="DashboardFriends__muted">
          <LoadingDots />
        </p>
      ) : (
        <MemberProfilesContext.Provider value={memberProfiles}>
          {shown.length === 0 && (
            <p className="DashboardFriends__muted">
              no friends yet. add someone by their friend code, or from your logs.
            </p>
          )}
          <ul className="DashboardFriends__list" aria-label="friends">
            {shown.map((id) => (
              <li key={id}>
                <DashboardFriend userDocId={id} uid={uidOf(id)} nudge={nudges.get(id)} />
              </li>
            ))}
            {friends.length > shown.length && (
              <li>
                <Link to="/me#friends" className="DashboardFriends__tile">
                  <span className="DashboardFriends__face" aria-hidden="true">
                    +{friends.length - shown.length}
                  </span>
                  <span className="DashboardFriends__name" aria-hidden="true">
                    more
                  </span>
                  <span className="sr-only">and {friends.length - shown.length} more</span>
                </Link>
              </li>
            )}
            {addTile}
          </ul>
        </MemberProfilesContext.Provider>
      )}
      <AddFriendSheet isOpen={adding} onClose={() => setAdding(false)} />
    </section>
  );
};

/** One friend: avatar and name opening what they sent, or else the poke / cheer / profile menu. */
const DashboardFriend = ({
  userDocId,
  uid,
  nudge,
}: {
  userDocId: string;
  uid: string | null;
  nudge?: Nudge;
}) => {
  const profile = useMemberProfile(userDocId);
  const name = profile?.displayName ?? "someone";
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [friendEl, setFriendEl] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const reader = useNudgeReader(nudge);
  // Something unread from them comes first: the face opens it, like the "!".
  const opensNudge = !!nudge || !!reader.shown;

  return (
    <div ref={setFriendEl} className="DashboardFriends__friend">
      <button
        ref={setAnchor}
        type="button"
        className="DashboardFriends__tile"
        aria-haspopup={opensNudge ? "dialog" : "menu"}
        aria-expanded={opensNudge ? !!reader.shown : open}
        onClick={() => (opensNudge ? reader.toggle() : setOpen((o) => !o))}
      >
        <span className="DashboardFriends__face">
          <ProfilePeek userDocId={userDocId} name={name}>
            <Avatar avatar={profile?.avatar} name={name} size={30} />
          </ProfilePeek>
        </span>
        <span className="DashboardFriends__name keep-case">{name}</span>
      </button>
      {nudge && (
        <span className="DashboardFriends__nudge">
          <NudgeBubble name={name} reader={reader} anchor={friendEl} />
        </span>
      )}
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        placement="bottom"
        align="start"
        role="menu"
        aria-label={name}
        className="Menu DashboardFriends__menu"
      >
        <NudgeActions
          userDocId={userDocId}
          toUid={uid}
          name={name}
          inline
          onCheered={() => setOpen(false)}
        />
        <Link to={`/u/${userDocId}`} className="DashboardFriends__profile" role="menuitem">
          profile<span aria-hidden="true">›</span>
        </Link>
      </Popover>
    </div>
  );
};

export default DashboardFriends;
