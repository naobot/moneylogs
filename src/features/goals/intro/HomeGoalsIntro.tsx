import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { anyModalOpen } from "@/components/Modal";
import { useCurrentUser } from "@/contexts";

import GoalsIntro from "./GoalsIntro";
import { shouldShowGoalsIntro } from "./goalsIntroRules";

// After the one-offs slides (3s), so an account due both sees them one after the other;
// then it waits while any other sheet is open.
const SETTLE_MS = 3500;
const RECHECK_MS = 1000;

/**
 * Announces goals and goal circles on Home: the slides open by themselves once per
 * account, after Home settles and nothing else is open. On a preview build they open on
 * every page load instead (see isPreviewBuild). Mounted once for the app, so closing them
 * keeps them closed for the rest of the visit.
 */
export const HomeGoalsIntro = () => {
  const { user } = useCurrentUser();
  const { pathname } = useLocation();
  const wanted = shouldShowGoalsIntro(user, pathname);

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

  return <GoalsIntro isOpen={phase === "open"} from="home" onClose={() => setPhase("closed")} />;
};

export default HomeGoalsIntro;
