import { ReactNode, useState } from "react";
import cx from "classnames";

import TextButton from "@/components/TextButton";
import "./moderation.scss";

type HiddenByBlockProps = {
  /** "post" or "comment". */
  what: string;
  children: ReactNode;
  className?: string;
};

/**
 * In place of a blocked person's post or comment: one muted line, with "show" to see it
 * anyway (just here, just now). Blocking hides; it doesn't delete.
 */
export const HiddenByBlock = ({ what, children, className }: HiddenByBlockProps) => {
  const [shown, setShown] = useState(false);
  if (shown) return <>{children}</>;
  return (
    <div className={cx("HiddenByBlock", className)}>
      <span>hidden: you blocked them</span>
      <TextButton aria-label={`show this ${what}`} onClick={() => setShown(true)}>
        show
      </TextButton>
    </div>
  );
};

export default HiddenByBlock;
