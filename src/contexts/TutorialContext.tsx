import {
  createContext,
  useContext,
  PropsWithChildren,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { serverTimestamp } from "firebase/firestore";
import { storage } from "@/platform";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { updateUserFields } from "@/hooks/useUserQuery";
import { useCurrentUser } from "./CurrentUserContext";
import { LEGACY_TUTORIAL_KEY, shouldShowFirstPostTips } from "./firstPostTips";

export const EDITOR_TIP_KEYS = ["date", "timezone", "body", "currency", "submit"] as const;

type TutorialContextValue = {
  isTutorialActive: boolean;
  showNewEntryTip: boolean;
  editorTipsActive: boolean;
  activeEditorTip: string | null;
  onNewEntryClicked: () => void;
  dismissNewEntryTip: () => void;
  dismissTip: () => void;
  completeTutorial: () => void;
};

const TutorialContext = createContext<TutorialContextValue | null>(null);

/**
 * The social-log "first post" tips: one on the new-post bar, then a walk through the
 * editor. They run once per account: dismissing the bar's tip, opening the editor from it,
 * or saving a post records tutorials.firstPost on the user doc, so a reload (a new version,
 * a new device, the app) doesn't bring them back.
 */
export const TutorialProvider = ({ children }: PropsWithChildren) => {
  const { user } = useCurrentUser();
  const [legacyDone] = useState(() => !!storage.get(LEGACY_TUTORIAL_KEY));
  // Ended in this tab: hides the bar's tip at once, before the user doc catches up.
  const [endedHere, setEndedHere] = useState(false);
  const [editorTipsActive, setEditorTipsActive] = useState(false);
  const [editorStep, setEditorStep] = useState(0);
  const recorded = useRef(false);

  const userDocId = user?.id;
  const alreadyRecorded = !!user?.tutorials?.firstPost;

  const record = useCallback(() => {
    if (recorded.current || !userDocId || alreadyRecorded) return;
    recorded.current = true;
    updateUserFields(userDocId, { "tutorials.firstPost": serverTimestamp() }).catch(
      (err: unknown) => {
        recorded.current = false;
        // Unnoticed by the user (the tips may just show once more), so only a warning.
        reportError(err, {
          feature: "log_post",
          action: "record_first_post_tips",
          level: "warning",
        });
      },
    );
  }, [userDocId, alreadyRecorded]);

  // Someone who finished the tips on this device before they moved to the user doc.
  useEffect(() => {
    if (legacyDone) record();
  }, [legacyDone, record]);

  const isTutorialActive = !endedHere && shouldShowFirstPostTips({ user, legacyDone });
  const showNewEntryTip = isTutorialActive;
  const activeEditorTip =
    editorTipsActive && editorStep < EDITOR_TIP_KEYS.length ? EDITOR_TIP_KEYS[editorStep] : null;

  const dismissNewEntryTip = () => {
    setEndedHere(true);
    record();
  };

  const onNewEntryClicked = () => {
    if (!isTutorialActive) return;
    // The editor tips play out in this tab; recorded now so they never show again.
    setEndedHere(true);
    setEditorStep(0);
    setEditorTipsActive(true);
    record();
  };

  const dismissTip = () => setEditorStep((prev) => prev + 1);

  const completeTutorial = () => {
    // Called on every new post; only the first one finishes the tutorial.
    if (isTutorialActive || editorTipsActive) {
      track("tutorial_complete", { tutorial: "first_post" });
    }
    setEndedHere(true);
    setEditorTipsActive(false);
    record();
  };

  return (
    <TutorialContext.Provider
      value={{
        isTutorialActive,
        showNewEntryTip,
        editorTipsActive,
        activeEditorTip,
        onNewEntryClicked,
        dismissNewEntryTip,
        dismissTip,
        completeTutorial,
      }}
    >
      {children}
    </TutorialContext.Provider>
  );
};

export const useTutorial = () => {
  const ctx = useContext(TutorialContext);
  if (!ctx) throw new Error("useTutorial must be used within TutorialProvider");
  return ctx;
};
