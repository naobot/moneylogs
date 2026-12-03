import CopyField from "@/components/CopyField";
import { LoadingDots } from "@/components/LoadingDots";
import RowButton from "@/components/RowButton";
import ShareLinkButton from "@/features/layout/components/ShareLinkButton";

type InviteLinkFieldProps = {
  /** The join link; undefined while it's being made. */
  url?: string;
  failed?: boolean;
  logTitle: string;
  /** Offer "reset link" (a social log's creator). */
  onReset?: () => void;
  resetting?: boolean;
};

/**
 * A log's join link to pass on: a copy field, the system share sheet where there is one,
 * and for its creator a way to retire the link if it's gone further than they meant.
 * Used in the invite sheet and in Manage.
 */
export const InviteLinkField = ({
  url,
  failed = false,
  logTitle,
  onReset,
  resetting = false,
}: InviteLinkFieldProps) => {
  if (failed && !url) {
    return <p>The invite link couldn't be loaded. Please try again later.</p>;
  }
  if (!url) {
    return (
      <p aria-busy="true">
        making the link
        <LoadingDots label="" />
      </p>
    );
  }
  const reset = () => {
    if (!onReset) return;
    if (!window.confirm("Reset the invite link? The old one will stop working.")) return;
    onReset();
  };
  return (
    <>
      <CopyField value={url} aria-label="Invite link" shareContent="log_invite" />
      <ShareLinkButton title={`Join ${logTitle} on moneylogs`} url={url} />
      {onReset && (
        <div className="InviteLinkField__actions">
          <RowButton disabled={resetting} onClick={reset}>
            {resetting ? "resetting…" : "reset link"}
          </RowButton>
        </div>
      )}
    </>
  );
};

export default InviteLinkField;
