import { ButtonHTMLAttributes } from "react";
import cx from "classnames";

import "./TextButton.scss";

type TextButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  /** A short, lowercase word or two: "skip", "ask me tomorrow". */
  children: string;
};

/**
 * The quiet way out (2026-11 audit): a word with a dotted underline, for an alternative
 * that shouldn't look like a button. Skip, ask me tomorrow, not this month, re-roll.
 * Never the only way to do the main thing, and never destructive.
 */
export const TextButton = ({ className, type = "button", ...props }: TextButtonProps) => (
  <button type={type} className={cx("TextButton", className)} {...props} />
);

export default TextButton;
