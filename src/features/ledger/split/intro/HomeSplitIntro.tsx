import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { anyModalOpen } from "@/components/Modal";
import { useCurrentUser } from "@/contexts";

import SplitIntro from "./SplitIntro";
import { shouldShowSplitIntro } from "./splitIntroRules";

// Later than the other Home pop-ups (year review, every currency: 1.5s), so it doesn't
// race them; then it waits while any other sheet is open.
const SETTLE_MS = 2500;
const RECHECK_MS = 1000;

/**
 * Announces split costs on Home: the slides open by themselves once per account, after
 * Home settles and nothing else is open. On a preview build they open on every page load
 * instead (see isPreviewBuild). Mounted once for the app, so closing them keeps them
 * closed for the rest of the visit.
 */
export const HomeSplitIntro = () => {
  const { user } = useCurrentUser();
  const { pathname } = useLocation();
  const wanted = shouldShowSplitIntro(user, pathname);

  // waiting → open → closed. Latched, so the seen-flag landing on the user doc doesn't
  // take the slides away mid-read.
  const [phase, setPhase] = useState<"waiting" | "open" | "closed">("waiting");
  const due = wanted && phase === "waiting";

  useEffect(() => {
    if (!due) return;
    let timer = window.setTimeout(function check() {
      if (anyModalOpen()) timer = window.setTimeout(check, RECHECK_MS);
      else setPhase("open");
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [due]);

  return <SplitIntro isOpen={phase === "open"} from="home" onClose={() => setPhase("closed")} />;
};

export default HomeSplitIntro;
