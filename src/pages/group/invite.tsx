import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { useCurrentUser } from "@/contexts";
import { needsProfileSetup } from "@/utils/helpers";
import { useGetGroup } from "@/hooks/useGetGroup";
import { writeSelfNotification } from "@/hooks/useNotifications";
import {
  joinLog,
  joinRefusal,
  JoinPreview,
  previewLogInvite,
} from "@/features/invites/logInviteLinks";
import { Group } from "@/features/moneylog/components/Group";
import { useForgetLastPage } from "@/features/startPage/StartPage";

import Modal from "@/components/Modal";
import Button from "@/components/Button";
import { LoadingDots } from "@/components/LoadingDots";
import { reportError } from "@/utils/reportError";
import { track } from "@/utils/analytics";

/**
 * Joining a social log, from its invite link (/g/:groupId/join/:code) or from a friend's
 * in-app invite (/g/:groupId/invite, no code). The server says what this person may see
 * (previewLogInvite): someone without a working invitation learns nothing about the log,
 * however visible it is. Where they can read the log anyway, it shows behind the modal.
 */
export const InvitePage = () => {
  const navigate = useNavigate();
  const { groupId, code } = useParams();
  const { user: loggedInUser } = useCurrentUser();
  // Only to show the log behind the modal; a private log just isn't shown.
  const { group, isSuccess: canReadLog } = useGetGroup(groupId);

  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinFailed, setJoinFailed] = useState(false);
  const [showJoinedModal, setShowJoinedModal] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const asked = useRef(false);

  useForgetLastPage(preview?.state === "invalid");

  useEffect(() => {
    if (!groupId || asked.current) return;
    asked.current = true;
    previewLogInvite(groupId, code)
      .then(setPreview)
      .catch((err) => {
        reportError(err, { feature: "log_invites", action: "preview_invite" });
        setPreviewFailed(true);
      });
  }, [groupId, code]);

  useEffect(() => {
    if (preview?.state === "member" && groupId && !showJoinedModal) {
      void navigate(`/g/${groupId}`, { replace: true });
    }
  }, [preview, groupId, navigate, showJoinedModal]);

  const title = preview && preview.state !== "invalid" ? preview.title : "";

  const handleJoin = async () => {
    if (!loggedInUser || !groupId || joining) return;
    setJoining(true);
    setJoinFailed(false);
    try {
      await joinLog(groupId, code);
      track("join_log", { log_kind: "social" });
      void writeSelfNotification({
        userDocId: loggedInUser.id,
        prefs: loggedInUser.notificationPrefs,
        type: "log_joined",
        groupId,
        groupName: title,
        logKind: "social",
      });
      if (needsProfileSetup(loggedInUser)) setShowJoinedModal(true);
      else void navigate(`/g/${groupId}`);
    } catch (error) {
      const refusal = joinRefusal(error);
      if (refusal && preview && preview.state !== "invalid") {
        setPreview(refusal === "invalid" ? { state: "invalid" } : { ...preview, state: refusal });
      } else {
        reportError(error, { feature: "log_group", action: "join_group" });
        setJoinFailed(true);
      }
    } finally {
      setJoining(false);
    }
  };

  if (previewFailed) {
    return (
      <div className="Content__body">
        <h3>Couldn't open this invite</h3>
        <p>Please check your connection and try the link again.</p>
      </div>
    );
  }
  if (!preview || preview.state === "member") {
    return (
      <div className="Content__body" aria-busy="true">
        <p>
          opening the invite
          <LoadingDots label="" />
        </p>
      </div>
    );
  }
  if (preview.state === "invalid") {
    return (
      <div className="Content__body">
        <h3>This invite link doesn't work</h3>
        <p>
          {code
            ? "It may have been reset, or the log deleted."
            : "Logs are joined through their invite link now."}{" "}
          Ask a member of the log for its current invite link.
        </p>
        <p>
          <Link to="/dashboard">Back home</Link>
        </p>
      </div>
    );
  }

  const open = preview.state === "open";
  return (
    <>
      {canReadLog && group && groupId && <Group group={group} groupId={groupId} isSpectator />}
      <Modal
        isOpen={!dismissed && !showJoinedModal}
        onClose={() => (canReadLog ? setDismissed(true) : void navigate("/dashboard"))}
      >
        <Modal.Header>
          {open ? (
            <>
              Welcome to <span className="keep-case">{title}</span>
            </>
          ) : preview.state === "full" ? (
            "Log full"
          ) : (
            "Log ended"
          )}
        </Modal.Header>
        <Modal.Body>
          {open ? (
            <p>
              You've been invited to join <span className="keep-case">{title}</span>.{" "}
              {preview.memberCount} {preview.memberCount === 1 ? "person is" : "people are"} in it,
              with {preview.spotsLeft} spot{preview.spotsLeft === 1 ? "" : "s"} left.
            </p>
          ) : preview.state === "full" ? (
            <p>Sorry, this log is already full.</p>
          ) : (
            <p>This log has ended, so nobody new can join it.</p>
          )}
          {joinFailed && <p className="error-message">Couldn't join. Please try again.</p>}
        </Modal.Body>
        <Modal.Actions>
          {open ? (
            <>
              {/* Not joining: look around if the log is open to them, else go home. */}
              <Modal.CancelButton text={canReadLog ? "not now" : "back home"} />
              <Button
                onClick={() => void handleJoin()}
                variant="primary"
                text="Join"
                loading={joining}
              />
            </>
          ) : (
            <Button onClick={() => navigate("/dashboard")} variant="secondary" text="close" />
          )}
        </Modal.Actions>
      </Modal>
      <Modal isOpen={showJoinedModal} onClose={() => setShowJoinedModal(false)}>
        <Modal.Header>
          You have joined <span className="keep-case">{title}</span>!
        </Modal.Header>
        <Modal.Body>
          <p>Please set up your user profile.</p>
        </Modal.Body>
        <Modal.Actions>
          <Button onClick={() => navigate("/me")} variant="primary" text="Set up my profile" />
        </Modal.Actions>
      </Modal>
    </>
  );
};
