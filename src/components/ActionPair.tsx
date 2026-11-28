import { ButtonHTMLAttributes, ReactNode } from "react";
import cx from "classnames";

import "./ActionPair.scss";

type ActionPairProps = {
  /** What the pair is for, read as the group's name: "Nudge mika". */
  "aria-label": string;
  /** Two halves: ActionPairButtons, or a Menu whose trigger is one. */
  children: ReactNode;
  className?: string;
};

/**
 * Two light, repeatable actions joined into one smaller control (2026-11 audit), so they
 * don't compete with the screen's main button: poke · cheer. A 1px frame split by its
 * own line, words in body case, 44px tall on phones and 36px on wide.
 */
export const ActionPair = ({ "aria-label": ariaLabel, children, className }: ActionPairProps) => (
  <div role="group" aria-label={ariaLabel} className={cx("ActionPair", className)}>
    {children}
  </div>
);

/**
 * One half of an ActionPair. A half that opens a menu takes the Menu's trigger props, and
 * inverts while it's open; a half that counts says so in its label ("poked ×3").
 */
export const ActionPairButton = ({
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type={type} className={cx("ActionPair__action", className)} {...props} />
);

export default ActionPair;
