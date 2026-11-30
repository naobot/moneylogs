import cx from "classnames";
import "./Steps.scss";

type StepsProps = {
  /** The step names, in order (lowercase copy): "start", "income", "plan". */
  labels: ReadonlyArray<string>;
  /** The current step, from 0. */
  current: number;
  className?: string;
};

/**
 * A wizard's progress (2026-11 audit, design-system Steps): a row of numbered 28px
 * squares with each step's name under it in 11px. Done steps sit in a 1px frame, the
 * current one is inverted, and steps to come are dashed with a muted name.
 */
const Steps = ({ labels, current, className }: StepsProps) => (
  <ol
    className={cx("Steps", className)}
    aria-label="Progress"
    style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}
  >
    {labels.map((label, i) => (
      <li
        key={`${i}-${label}`}
        className={cx("Steps__step", {
          "Steps__step--done": i < current,
          "Steps__step--current": i === current,
        })}
        aria-current={i === current ? "step" : undefined}
      >
        <span className="Steps__number" aria-hidden="true">
          {i + 1}
        </span>
        <span className="Steps__name">
          <span className="sr-only">{i + 1}. </span>
          {label}
        </span>
      </li>
    ))}
  </ol>
);

export default Steps;
