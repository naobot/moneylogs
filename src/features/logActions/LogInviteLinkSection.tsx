import { InviteLinkField } from "@/features/invites/InviteLinkField";
import { useLogInviteLink } from "@/features/invites/logInviteLinks";

type LogInviteLinkSectionProps = {
  logId: string;
  logTitle: string;
  /** The creator may reset the link. */
  canReset: boolean;
};

/**
 * A social log's invite link, in Manage: the address to share is the one that lets
 * people join, whoever the log is visible to (LogVisibilitySection, just above).
 */
export const LogInviteLinkSection = ({ logId, logTitle, canReset }: LogInviteLinkSectionProps) => {
  const link = useLogInviteLink(logId, true);
  return (
    <section className="LogActions__section LogActions__inviteLink">
      <h4>invite link</h4>
      <p>Anyone with this link can join and post, while there's room.</p>
      <InviteLinkField
        url={link.url}
        failed={link.failed}
        logTitle={logTitle}
        onReset={canReset ? () => void link.reset() : undefined}
        resetting={link.resetting}
      />
    </section>
  );
};

export default LogInviteLinkSection;
