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

/** Money set aside before the budget starts: fixed costs (rent, bills) paid in one go. */
export type MeterSetAside = {
  amount: number;
  /** What they've cost so far. */
  spent: number;
};

type BudgetMeterProps = {
  /** What there is to spend: with `setAside`, what's left after it. */
  budget: number;
  spent: number;
  /** What's been spent, by category; they add up to `spent`. */
  segments: ReadonlyArray<MeterSegment>;
  /**
   * Drawn first, hatched (not counted): the track stands for the whole budget, this
   * block is already taken, and the percentage is of what's left after it.
   */
  setAside?: MeterSetAside;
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
 *
 * With fixed costs set aside, the track starts with one hatched block for them ("excluded
 * / not counted": rent on the 1st doesn't fill the meter), closed by a 2px rule; the
 * segments, the percentage and "over" are about the rest.
 */
export const BudgetMeter = ({
  budget,
  spent,
  segments,
  setAside,
  format,
  label,
  className,
}: BudgetMeterProps) => {
  const over = spent > budget;
  const reserved = setAside && setAside.amount > 0 ? setAside.amount : 0;
  // Over budget, the track stands for what was spent: the segments fill it.
  const whole = reserved + (over ? spent : budget);
  const [shown, setShown] = useState<{ el: HTMLElement; segment: MeterSegment | "fixed" } | null>(
    null,
  );
  const show = (el: HTMLElement, segment: MeterSegment | "fixed") => setShown({ el, segment });
  const hide = () => setShown(null);
  const fixedLabel = setAside
    ? `fixed costs: ${format(setAside.amount)} set aside, ${format(setAside.spent)} paid`
    : "";

  return (
    <div className={cx("Meter", { "Meter--over": over }, className)}>
      <span
        className="Meter__track Meter__track--budget"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={spent}
        aria-valuetext={`${format(spent)} of ${format(budget)}${
          reserved ? `, after ${format(reserved)} set aside for fixed costs` : ""
        }`}
      >
        {reserved > 0 && (
          <button
            type="button"
            className="Meter__segment Meter__setAside tex-hatch"
            style={{ width: percent(whole > 0 ? reserved / whole : 0) }}
            aria-label={fixedLabel}
            onPointerEnter={(e) => show(e.currentTarget, "fixed")}
            onPointerLeave={hide}
            onFocus={(e) => show(e.currentTarget, "fixed")}
            onBlur={hide}
          />
        )}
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
        className={cx("Meter__tip", { "Meter__tip--fixed": shown?.segment === "fixed" })}
      >
        {/* Two amounts: one a line under the name, so it fits the tooltip's width. */}
        {shown?.segment === "fixed" && setAside && (
          <>
            <span className="Meter__swatch Meter__setAside tex-hatch" aria-hidden="true" />
            <span className="Meter__tipName">fixed costs</span>
            <span className="Meter__tipNum Meter__tipLine">
              {format(setAside.amount)} set aside
            </span>
            <span className="Meter__tipNum Meter__tipLine">{format(setAside.spent)} paid</span>
          </>
        )}
        {shown && shown.segment !== "fixed" && (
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
