import { useState } from "react";
import cx from "classnames";

import Popover from "./Popover";
import "./Meter.scss";

/** One category's part of what's been spent, painted in its chart fill. */
export type MeterSegment = {
  id: string;
  /** The category's name, in its owner's case. */
  label: string;
  amount: number;
  /** Its chart slot: 0–3 for the largest categories, "rest" for the others grouped. */
  slot: number | "rest";
};

type BudgetMeterProps = {
  budget: number;
  spent: number;
  /** What's been spent, by category; they add up to `spent`. */
  segments: ReadonlyArray<MeterSegment>;
  /** Money, as the ledger writes it: `¥ 10,600`. */
  format: (amount: number) => string;
  /** The meter's name: "CAD budget used". */
  label: string;
  className?: string;
};

const percent = (n: number) => `${Math.round(n * 100)}%`;

/**
 * The budget meter (2026-11 audit): one meter, not two. A dashed track (a target) for the
 * budget, filled up to what's spent and split into category segments in the chart fills.
 * Each segment is a button whose name carries its category, share and amount; hover or
 * focus shows them in a tooltip (category names never sit in a legend: they can be any
 * length). Over budget the track goes heavy and solid, and the percentage inverts.
 */
export const BudgetMeter = ({
  budget,
  spent,
  segments,
  format,
  label,
  className,
}: BudgetMeterProps) => {
  const over = spent > budget;
  // Over budget, the track stands for what was spent: the segments fill it.
  const whole = over ? spent : budget;
  const [shown, setShown] = useState<{ el: HTMLElement; segment: MeterSegment } | null>(null);
  const show = (el: HTMLElement, segment: MeterSegment) => setShown({ el, segment });
  const hide = () => setShown(null);

  return (
    <div className={cx("Meter", { "Meter--over": over }, className)}>
      <span
        className="Meter__track Meter__track--budget"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={spent}
        aria-valuetext={`${format(spent)} of ${format(budget)}`}
      >
        {segments.map((s) => {
          const share = spent > 0 ? s.amount / spent : 0;
          return (
            <button
              key={s.id}
              type="button"
              className={cx("Meter__segment", `chart-fill-${s.slot}`)}
              style={{ width: percent(whole > 0 ? s.amount / whole : 0) }}
              aria-label={`${s.label}: ${percent(share)}, ${format(s.amount)}`}
              onPointerEnter={(e) => show(e.currentTarget, s)}
              onPointerLeave={hide}
              onFocus={(e) => show(e.currentTarget, s)}
              onBlur={hide}
            />
          );
        })}
      </span>
      <span className="Meter__pct">{percent(budget > 0 ? spent / budget : 0)}</span>
      <Popover
        anchor={shown?.el ?? null}
        open={!!shown}
        placement="top"
        interactive={false}
        className="Meter__tip"
      >
        {shown && (
          <>
            <span
              className={cx("Meter__swatch", `chart-fill-${shown.segment.slot}`)}
              aria-hidden="true"
            />
            <span className="Meter__tipName keep-case">{shown.segment.label}</span>
            <span className="Meter__tipNum">
              {percent(spent > 0 ? shown.segment.amount / spent : 0)} ·{" "}
              {format(shown.segment.amount)}
            </span>
          </>
        )}
      </Popover>
    </div>
  );
};

export default BudgetMeter;
