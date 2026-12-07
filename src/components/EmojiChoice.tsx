import { KeyboardEvent, lazy, Suspense, useState } from "react";
import cx from "classnames";

import Icon from "@/components/Icon";
import { LoadingDots } from "@/components/LoadingDots";
import Popover from "@/components/Popover";
import RowButton from "@/components/RowButton";
import "./EmojiChoice.scss";

const EmojiPickerPanel = lazy(() => import("./EmojiPickerPanel"));

type EmojiChoiceProps = {
  /** The emoji chosen, if any. */
  value?: string;
  /** A pick, or null for "remove". */
  onChange: (emoji: string | null) => void;
  /** What it's the emoji of, for screen readers: "Emoji for groceries". */
  label: string;
};

/**
 * A square button showing the chosen emoji (or the pixel smiley when there's none) that
 * opens the reactions' emoji palette below it. Picking one closes the palette; "remove"
 * sits above the palette while there's something to remove.
 */
export const EmojiChoice = ({ value, onChange, label }: EmojiChoiceProps) => {
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);

  const choose = (emoji: string | null) => {
    setOpen(false);
    button?.focus();
    if (emoji !== (value ?? null)) onChange(emoji);
  };

  // Escape closes only the palette, not a sheet or modal it was opened from.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    button?.focus();
  };

  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={cx("EmojiChoice", { "EmojiChoice--empty": !value })}
        aria-label={value ? `${label}: ${value}` : `${label}: none`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
      >
        {value ? (
          <span className="EmojiChoice__emoji">{value}</span>
        ) : (
          <Icon type="smiley" size={20} />
        )}
      </button>
      <Popover
        anchor={button}
        open={open}
        onClose={() => setOpen(false)}
        placement="bottom"
        align="start"
        className="EmojiChoice__panel"
        role="dialog"
        aria-label={label}
      >
        <div className="EmojiChoice__body" onKeyDown={onKeyDown}>
          {value && (
            <div className="EmojiChoice__current">
              <span className="EmojiChoice__emoji" aria-hidden="true">
                {value}
              </span>
              <RowButton onClick={() => choose(null)}>remove</RowButton>
            </div>
          )}
          <Suspense
            fallback={
              <p className="EmojiPicker__status">
                loading
                <LoadingDots label="" />
              </p>
            }
          >
            <EmojiPickerPanel onSelect={choose} />
          </Suspense>
        </div>
      </Popover>
    </>
  );
};

export default EmojiChoice;
