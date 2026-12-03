import { useState } from "react";

import { RadioRows } from "@/components/Check";
import { useLogGroupQuery } from "@/hooks/useLogGroupQuery";
import { useToastContext } from "@/hooks/useToastContext";
import { track } from "@/utils/analytics";
import { LOG_VISIBILITIES, LogVisibility, VISIBILITY_COPY } from "@/utils/logVisibility";
import { reportError } from "@/utils/reportError";

type LogVisibilitySectionProps = {
  logId: string;
  visibility: LogVisibility;
  /** Only the creator may change it (firestore.rules); everyone else sees the setting. */
  canEdit: boolean;
};

/**
 * Who can see a social log, in its Manage modal: anyone with the link, people signed in,
 * or members only (utils/logVisibility). Members always see it; the invite link is what
 * lets someone new in. Saves as soon as a row is picked, like a Switch.
 */
export const LogVisibilitySection = ({ logId, visibility, canEdit }: LogVisibilitySectionProps) => {
  const { showToast } = useToastContext();
  const { updateLogGroupVisibility } = useLogGroupQuery();
  const [failed, setFailed] = useState(false);
  // Shows the pick straight away; the live log catches up a moment later.
  const [picked, setPicked] = useState<LogVisibility | null>(null);
  const shown = updateLogGroupVisibility.isLoading && picked ? picked : visibility;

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

  return (
    <section className="LogActions__section LogActions__visibility">
      <h4>who can see it</h4>
      {canEdit ? (
        <RadioRows
          name={`visibility-${logId}`}
          aria-label="Who can see this log"
          className="LogActions__visibilityRows"
          value={shown}
          onChange={(next) => void change(next)}
          options={LOG_VISIBILITIES.map((id) => ({
            id,
            label: VISIBILITY_COPY[id].label,
            description: VISIBILITY_COPY[id].description,
          }))}
        />
      ) : (
        <p>
          <strong>{VISIBILITY_COPY[visibility].label}.</strong>{" "}
          {VISIBILITY_COPY[visibility].description} Only the log's creator can change this.
        </p>
      )}
      <p>Members can always see it. Anyone with the invite link can join.</p>
      {failed && <p className="error-message">Couldn't change that. Please try again.</p>}
    </section>
  );
};

export default LogVisibilitySection;
