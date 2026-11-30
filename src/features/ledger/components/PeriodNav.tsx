import { ReactNode } from "react";
import TextButton from "@/components/TextButton";
import "./PeriodNav.scss";

type PeriodNavProps = {
  /** "Nov 2026", "Q4 2026", "2026". */
  label: string;
  /** Names the steppers: "Previous month". */
  kind: string;
  /** Leave one out where there's nowhere to go: its step shows disabled. */
  onPrevious?: () => void;
  onNext?: () => void;
  /** Back to the current period, when you're looking at another ("this month"). */
  current?: { label: string; onClick: () => void };
  /** A tour tip pointing at the label. */
  tip?: ReactNode;
};

/**
 * The period stepper (2026-11 audit): 44px framed ‹ and › at either end, the period bold
 * between them, and a way back to the current one when you've stepped away.
 */
export const PeriodNav = ({ label, kind, onPrevious, onNext, current, tip }: PeriodNavProps) => (
  <nav className="PeriodNav" aria-label="Period">
    <button
      type="button"
      className="PeriodNav__step"
      aria-label={`Previous ${kind}`}
      onClick={onPrevious}
      disabled={!onPrevious}
    >
      ‹
    </button>
    <span className="PeriodNav__middle">
      {tip}
      <strong className="PeriodNav__label">{label}</strong>
      {current && <TextButton onClick={current.onClick}>{current.label}</TextButton>}
    </span>
    <button
      type="button"
      className="PeriodNav__step"
      aria-label={`Next ${kind}`}
      onClick={onNext}
      disabled={!onNext}
    >
      ›
    </button>
  </nav>
);

export default PeriodNav;
