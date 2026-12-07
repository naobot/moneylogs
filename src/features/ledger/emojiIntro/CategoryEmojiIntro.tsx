import { useEffect, useRef, useState } from "react";
import { serverTimestamp } from "firebase/firestore";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import { useCurrentUser } from "@/contexts";
import { updateUserFields } from "@/hooks/useUserQuery";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { shouldShowCategoryEmojiIntro } from "./emojiIntroRules";
import "./CategoryEmojiIntro.scss";

// The picture: a few rows of a log, as they look with emoji.
const SAMPLE: ReadonlyArray<[emoji: string, category: string, note: string, amount: string]> = [
  ["🍜", "food", "ramen", "1,200"],
  ["🛒", "groceries", "big shop", "6,480"],
  ["🚌", "transport", "bus pass", "3,000"],
];

/**
 * "Categories can have an emoji": shown once per account, the first time someone opens a
 * financial log after it ships, once nothing else is opening there (`ready`: no tour
 * tip, no sublog intro). It's recorded as seen when it opens, not when it closes, so a
 * reload or a second device never brings it back; it stays up for this visit until
 * closed. "Pick emojis" opens the log's categories window.
 */
export const CategoryEmojiIntro = ({ ready, onPick }: { ready: boolean; onPick: () => void }) => {
  const { user } = useCurrentUser();
  // waiting → open (once it's due) → closed. Latched, so the seen-flag landing on the
  // user doc doesn't take it away mid-read.
  const [phase, setPhase] = useState<"waiting" | "open" | "closed">("waiting");
  if (phase === "waiting" && ready && shouldShowCategoryEmojiIntro(user)) setPhase("open");

  const userDocId = user?.id;
  const recorded = useRef(false);
  useEffect(() => {
    if (phase !== "open" || !userDocId || recorded.current) return;
    recorded.current = true;
    updateUserFields(userDocId, { "tutorials.categoryEmojiIntro": serverTimestamp() }).catch(
      (err: unknown) =>
        reportError(err, { feature: "ledger", action: "record_emoji_intro", level: "warning" }),
    );
  }, [phase, userDocId]);

  const close = (result: "pick" | "closed") => {
    track("category_emoji_intro", { result });
    setPhase("closed");
    if (result === "pick") onPick();
  };

  return (
    <Modal isOpen={phase === "open"} onClose={() => close("closed")} className="CategoryEmojiIntro">
      <Modal.Header title="new: category emoji" />
      <Modal.Body>
        <ul className="CategoryEmojiIntro__sample" aria-hidden="true">
          {SAMPLE.map(([emoji, category, note, amount]) => (
            <li key={category} className="CategoryEmojiIntro__row">
              <span className="CategoryEmojiIntro__emoji">{emoji}</span>
              <strong>{category}</strong>
              <span className="CategoryEmojiIntro__note">{note}</span>
              <span className="CategoryEmojiIntro__amount">{amount}</span>
            </li>
          ))}
        </ul>
        <p className="CategoryEmojiIntro__text">
          Give each category an emoji. It shows beside the name in your log, and in spending you
          pull into a post.
        </p>
        <p className="CategoryEmojiIntro__text CategoryEmojiIntro__text--muted">
          Pick one in the categories window: tap the smiley beside a category&apos;s name.
        </p>
      </Modal.Body>
      <Modal.Actions>
        <Button text="close" variant="secondary" onClick={() => close("closed")} />
        <Button text="Pick emojis" variant="primary" onClick={() => close("pick")} />
      </Modal.Actions>
    </Modal>
  );
};

export default CategoryEmojiIntro;
