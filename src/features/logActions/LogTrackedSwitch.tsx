import { useState } from "react";

import Switch from "@/components/Switch";
import { useCurrentUser } from "@/contexts";
import { useToastContext } from "@/hooks/useToastContext";
import { useUserQuery } from "@/hooks/useUserQuery";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { isTracked } from "@/utils/trackedLogs";

type LogTrackedSwitchProps = {
  logId: string;
  logTitle: string;
  /** Where it is, for analytics: Manage, /me's tracking section, or a /me "my logs" row. */
  from: "manage" | "tracking" | "my_logs";
  /**
   * `setting`: label and a line on what it means (Manage). `named`: the log's name as the
   * label (the tracking list). `row`: a small "tracked" beside the switch, for a list row.
   */
  layout?: "setting" | "named" | "row";
  className?: string;
};

const TRACKED_HINT = "Your budget buddy follows it, and it counts in your year in review.";
const UNTRACKED_HINT = "Your buddy leaves it be, and your year in review skips it.";

/**
 * Whether a financial log counts toward this user's buddy and year in review (see
 * utils/trackedLogs), as a Switch that saves at once. Only this user is affected.
 */
export const LogTrackedSwitch = ({
  logId,
  logTitle,
  from,
  layout = "setting",
  className,
}: LogTrackedSwitchProps) => {
  const { user } = useCurrentUser();
  const { setLogTracked } = useUserQuery();
  const { showToast } = useToastContext();
  const [failed, setFailed] = useState(false);
  // Shows the flip straight away; the user doc catches up a moment later.
  const [picked, setPicked] = useState<boolean | null>(null);
  const live = isTracked(user, logId);
  const tracked = setLogTracked.isLoading && picked !== null ? picked : live;

  const change = async (next: boolean) => {
    if (!user || setLogTracked.isLoading || next === live) return;
    setPicked(next);
    setFailed(false);
    try {
      await setLogTracked.mutate({ userId: user.id, logId, tracked: next });
      track("set_log_tracked", { tracked: next, from });
      showToast(next ? `Tracking ${logTitle} again` : `Untracked ${logTitle}`, "success");
    } catch (err) {
      reportError(err, { feature: "log_actions", action: "set_log_tracked", toast: false });
      setFailed(true);
    }
  };

  const hint = tracked ? TRACKED_HINT : UNTRACKED_HINT;
  return (
    <>
      <Switch
        className={className}
        label={
          layout === "named" ? (
            <span className="keep-case">{logTitle}</span>
          ) : layout === "row" ? (
            // A row already shows the log's name; the switch still says it to a reader.
            <>
              <span className="sr-only keep-case">{logTitle} </span>tracked
            </>
          ) : (
            "tracked"
          )
        }
        hint={layout === "setting" ? hint : undefined}
        checked={tracked}
        disabled={!user || setLogTracked.isLoading}
        onChange={(next) => void change(next)}
      />
      {failed && <p className="error-message">Couldn't change that. Please try again.</p>}
    </>
  );
};

export default LogTrackedSwitch;
