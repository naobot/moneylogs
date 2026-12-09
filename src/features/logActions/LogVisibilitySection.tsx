import { useState } from "react";

import Segmented from "@/components/Segmented";
import TextButton from "@/components/TextButton";
import { useLogGroupQuery } from "@/hooks/useLogGroupQuery";
import { useToastContext } from "@/hooks/useToastContext";
import { copyText } from "@/platform";
import { track } from "@/utils/analytics";
import { LogVisibility, VISIBILITY_COPY } from "@/utils/logVisibility";
import { reportError } from "@/utils/reportError";
import { shareUrl } from "@/utils/shareUrl";

type LogVisibilitySectionProps = {
  logId: string;
  visibility: LogVisibility;
  /** Only the creator may change it (firestore.rules); everyone else sees the setting. */
  canEdit: boolean;
  /** Opens the log's invite sheet; without it, the note just points there in words. */
  onInvite?: () => void;
};

/** The setting's short names, widest audience last, for the three-way control. */
const SHORT_LABEL: Record<LogVisibility, string> = {
  members: "members",
  signed_in: "signed in",
  link: "anyone",
};
const ORDER: readonly LogVisibility[] = ["members", "signed_in", "link"];

/**
 * Who reads at each setting, narrowest first: each setting lets in its own row and every
 * row above it. Shown as ✓ / × lines, so the choice explains itself.
 */
const AUDIENCE: ReadonlyArray<{ from: LogVisibility; who: string }> = [
  { from: "members", who: "Its members" },
  { from: "signed_in", who: "People signed in to moneylogs who have its address" },
  { from: "link", who: "Anyone with its address, no account needed" },
];

/**
 * Who can read a social log, in Manage (utils/logVisibility): members, people signed in,
 * or anyone with its address. The creator picks one of three; everyone sees the same
 * ✓ / × list of who that lets in. Reading isn't joining: only an invite makes someone a
 * member, so this points to the invite sheet rather than offering a join link here.
 * Saves as soon as a setting is picked, like a Switch.
 */
export const LogVisibilitySection = ({
  logId,
  visibility,
  canEdit,
  onInvite,
}: LogVisibilitySectionProps) => {
  const { showToast } = useToastContext();
  const { updateLogGroupVisibility } = useLogGroupQuery();
  const [failed, setFailed] = useState(false);
  // Shows the pick straight away; the live log catches up a moment later.
  const [picked, setPicked] = useState<LogVisibility | null>(null);
  const shown = updateLogGroupVisibility.isLoading && picked ? picked : visibility;
  const reach = ORDER.indexOf(shown);

  const change = async (next: LogVisibility) => {
    if (next === visibility || updateLogGroupVisibility.isLoading) return;
    setPicked(next);
    setFailed(false);
    try {
      await updateLogGroupVisibility.mutate({ groupId: logId, visibility: next });
      track("change_log_visibility", { visibility: next });
      showToast(`${VISIBILITY_COPY[next].label} can now see this log`, "success");
    } catch (err) {
      reportError(err, { feature: "log_actions", action: "change_log_visibility" });
      setFailed(true);
    }
  };

  const copyAddress = async () => {
    const copied = await copyText(shareUrl(`/g/${logId}`));
    if (copied) track("share", { method: "copy", content_type: "log" });
    showToast(
      copied ? "Address copied" : "Couldn't copy the address",
      copied ? "success" : "error",
    );
  };

  return (
    <section className="LogActions__section LogActions__visibility">
      <h4>who can read it</h4>
      {canEdit && (
        <Segmented
          weight="sub"
          aria-label="Who can read this log"
          className="LogActions__visibilityPick"
          value={shown}
          onChange={(next) => void change(next)}
          options={ORDER.map((id) => ({
            id,
            label: SHORT_LABEL[id],
            ariaLabel: VISIBILITY_COPY[id].label,
          }))}
        />
      )}
      <ul className="LogActions__audience" aria-label="Who can read it now">
        {AUDIENCE.map(({ from, who }) => {
          const can = ORDER.indexOf(from) <= reach;
          return (
            <li key={from} className={can ? "LogActions__can" : "LogActions__cannot"}>
              <span aria-hidden="true" className="LogActions__mark">
                {can ? "✓" : "×"}
              </span>
              <span>
                <span className="sr-only">{can ? "Can read: " : "Can't read: "}</span>
                {who}
              </span>
            </li>
          );
        })}
      </ul>
      {!canEdit && <p className="LogActions__note">Only the log's creator can change this.</p>}
      <p className="LogActions__note">
        Only members can post. Joining takes an invite, never just the address.
      </p>
      <div className="LogActions__links">
        {onInvite && <TextButton onClick={onInvite}>invite people</TextButton>}
        {shown !== "members" && (
          <TextButton onClick={() => void copyAddress()}>copy its address</TextButton>
        )}
      </div>
      {failed && <p className="error-message">Couldn't change that. Please try again.</p>}
    </section>
  );
};

export default LogVisibilitySection;
