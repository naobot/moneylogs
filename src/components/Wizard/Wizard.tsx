import { FormEvent, KeyboardEvent, ReactNode } from "react";
import cx from "classnames";

import Button from "@/components/Button";
import Steps from "@/components/Steps";
import TitleBar from "@/components/TitleBar";

import "./Wizard.scss";

type WizardProps = {
  /** Extra classes for the flow, e.g. "CreateLogWizard". */
  className?: string;
  /** The page's striped title bar ("new log"); none inside a modal. */
  title?: ReactNode;
  /** Progress labels, in order. */
  labels: string[];
  stepIndex: number;
  children: ReactNode;
  /** Back is shown from the second step on. */
  onBack: () => void;
  /** When given, the first step shows this as its Back button (e.g. to leave a modal flow). */
  onCancel?: () => void;
  cancelText?: string;
  /** Called by the Next button, by Enter in a text input, and by form submit. */
  onNext: () => void;
  /** Hide Next on steps that advance themselves (e.g. picking a card). */
  showNext?: boolean;
  nextText: string;
  nextDisabled?: boolean;
  busy?: boolean;
};

/**
 * A step-by-step form (2026-11 audit): the striped title bar when it's a page, numbered
 * step squares, the current step's body, and a back / next bar pinned to the bottom of
 * the screen like a sheet's footer (back 1px at the left, the main action filling the
 * rest). The
 * flow owns its steps and state (usually with the step index in the URL, so the
 * browser back button walks back through it); this owns the chrome and keyboard.
 */
export const Wizard = ({
  className,
  title,
  labels,
  stepIndex,
  children,
  onBack,
  onCancel,
  cancelText = "Back",
  onNext,
  showNext = true,
  nextText,
  nextDisabled,
  busy,
}: WizardProps) => {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!nextDisabled && !busy) onNext();
  };

  // Enter in a text/number/date input advances, without relying on implicit form
  // submission (inconsistent across browsers when there's no visible submit button).
  const handleKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    if (!(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (showNext && !nextDisabled && !busy) onNext();
  };

  return (
    <form
      className={cx("Wizard", className)}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      noValidate
    >
      {title && <TitleBar title={title} />}
      <Steps labels={labels} current={stepIndex} className="Wizard__progress" />

      <div className="Wizard__body">{children}</div>

      <div className="ButtonRow Wizard__actions">
        {stepIndex > 0 ? (
          <Button text="back" variant="secondary" disabled={busy} onClick={onBack} />
        ) : (
          onCancel && (
            <Button text={cancelText} variant="secondary" disabled={busy} onClick={onCancel} />
          )
        )}
        {showNext && (
          <Button
            text={nextText}
            variant="primary"
            disabled={nextDisabled || busy}
            loading={busy}
            onClick={onNext}
          />
        )}
      </div>
    </form>
  );
};

export default Wizard;
