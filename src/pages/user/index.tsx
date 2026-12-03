import { Link, useParams } from "react-router-dom";
import { LoadingDots } from "@/components/LoadingDots";

import { useCurrentUser } from "@/contexts";
import { useFriendships } from "@/hooks/useFriendships";
import { useGetCurrentGroups } from "@/hooks/useGetCurrentGroups";
import { useNow } from "@/hooks/useNow";
import { useProfile } from "@/hooks/useProfiles";
import { useDateFormat } from "@/utils/dateFormat";

import Avatar from "@/components/Avatar";
import Button from "@/components/Button";
import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";
import TitleBar from "@/components/TitleBar";
import FriendControls, { FriendMenu, FriendStatus } from "@/features/profile/FriendControls";
import KnickKnackShelf from "@/features/profile/KnickKnackShelf";
import ProfileFriends from "@/features/profile/ProfileFriends";
import { sharedGroups } from "@/features/profile/sharedLogs";
import { useBlocks } from "@/features/moderation/useBlocks";
import { useUnblock } from "@/features/moderation/useUnblock";

import { inZone } from "@/utils/timezone";
import "@/features/profile/profile.scss";

/** /u/:userDocId — someone's public profile, for signed-in people. */
export const UserProfilePage = () => {
  const { userDocId } = useParams<{ userDocId: string }>();
  const { user, isLoading: userLoading } = useCurrentUser();
  const { profile, isLoading } = useProfile(userDocId);
  const { allGroups, isLoading: groupsLoading } = useGetCurrentGroups();
  const friendships = useFriendships();
  const blocks = useBlocks();
  const { unblock, pending: unblocking } = useUnblock();
  const { formatTime } = useDateFormat();
  const now = useNow();

  const isMe = !!user?.id && user.id === userDocId;
  // Anyone else's profile gets the title bar's ⋯ (report, block, and unfriend for a
  // friend). Decided here, not inside it: the bar draws its actions label whenever it
  // has children, so your own profile doesn't get an empty one.
  const hasMenu = !isMe && !!user?.id && !friendships.isLoading && !blocks.isLoading;
  // Someone you've blocked: just who they are, and the way back.
  const blocked = !isMe && blocks.has(userDocId);

  // Wait for the viewer too: until then, isMe can't be told and your own profile would
  // show "Add friend".
  if (isLoading || userLoading) {
    return (
      <div className="ProfilePage">
        <p className="ProfilePage__muted">
          loading
          <LoadingDots label="" />
        </p>
      </div>
    );
  }

  if (!profile || !userDocId) {
    return (
      <div className="ProfilePage">
        <TitleBar title="no one here" />
        <p className="ProfilePage__muted">
          this profile doesn't exist, or the account was deleted.
        </p>
      </div>
    );
  }

  const shared = isMe ? [] : sharedGroups(allGroups, userDocId);
  const localTime = profile.timezone ? formatTime(inZone(now.valueOf(), profile.timezone)) : null;

  return (
    <div className="ProfilePage">
      <TitleBar
        title={<span className="keep-case">{profile.displayName}</span>}
        titleText={profile.displayName}
      >
        {hasMenu && <FriendMenu userDocId={userDocId} name={profile.displayName} />}
      </TitleBar>
      <div className="ProfilePage__layout">
        {/* Who they are and the one control row for where you stand with them. Wide
            screens: a column of its own beside the sections. */}
        <div className="ProfilePage__aside">
          <header className="ProfilePage__header">
            <Avatar avatar={profile.avatar} name={profile.displayName} size={60} />
            <div className="ProfilePage__identity">
              {profile.displayLocation && (
                <span className="ProfilePage__fact keep-case">
                  <Icon type="location" size={16} />
                  {profile.displayLocation}
                </span>
              )}
              {profile.timezone && (
                <span className="ProfilePage__fact ProfilePage__muted">
                  <Icon type="clock" size={16} />
                  <span>
                    <span className="keep-case">{profile.timezone}</span>
                    {localTime && <> · {localTime} there now</>}
                  </span>
                </span>
              )}
              {!isMe && <FriendStatus userDocId={userDocId} />}
            </div>
          </header>
          {blocked ? (
            <div className="ProfilePage__blocked">
              <p className="ProfilePage__muted">you've blocked them.</p>
              <Button
                text="unblock"
                variant="secondary"
                loading={unblocking === userDocId}
                onClick={() => void unblock(userDocId, profile.displayName)}
              />
            </div>
          ) : isMe ? (
            <Button
              to="/me#profile"
              text="edit profile"
              icon="pencil"
              variant="secondary"
              className="ProfilePage__edit"
            />
          ) : (
            <FriendControls userDocId={userDocId} name={profile.displayName} />
          )}
        </div>

        {!blocked && (
          <div className="ProfilePage__main">
            {!isMe && (
              <section className="ProfilePage__section" aria-labelledby="profile-shared">
                <SectionLabel id="profile-shared">logs together</SectionLabel>
                {groupsLoading ? (
                  <p className="ProfilePage__muted">
                    <LoadingDots />
                  </p>
                ) : shared.length > 0 ? (
                  <ul className="ProfilePage__logs">
                    {shared.map((g) => (
                      <li key={g.id}>
                        <Link to={`/g/${g.id}`} className="ProfilePage__log">
                          <Icon type="social" size={16} />
                          <span className="keep-case">{g.title}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ProfilePage__muted">no shared logs yet.</p>
                )}
              </section>
            )}

            <section className="ProfilePage__section" aria-labelledby="profile-shelf">
              <SectionLabel id="profile-shelf">knick-knack shelf</SectionLabel>
              <KnickKnackShelf userDocId={userDocId} />
            </section>

            <ProfileFriends userDocId={userDocId} isMe={isMe} />
          </div>
        )}
      </div>
    </div>
  );
};

export default UserProfilePage;
