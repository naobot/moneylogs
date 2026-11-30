import { ReactNode } from "react";
import cx from "classnames";

import KnickKnack from "./KnickKnack";
import { KNICK_KNACKS, KnickKnackId, RARITY_LABELS, Rarity as RarityId } from "./catalog";
import Icon from "@/components/Icon";
import "./KnickKnackTile.scss";

type KnickKnackTileProps = {
  item: KnickKnackId;
  /** How many you have: `×n` top right when more than one. Private: your own drawer only. */
  count?: number;
  /** A line under the name (a shelf's "found 2 Nov"). */
  note?: ReactNode;
  /**
   * `disabled`: can't be picked right now (giving mode: achievement items stay with
   * whoever earned them), with `reason` as its tooltip. `wrapped`: a gift not opened yet.
   */
  state?: "disabled" | "wrapped";
  reason?: string;
  /**
   * `shelf`: on a profile's shelf. Phones show it as a row (the art in a small frame, the
   * name and note beside it); wider screens as the tile.
   */
  layout?: "tile" | "shelf";
  onClick?: () => void;
  className?: string;
};

/**
 * A knick-knack as a tile (2026-11 audit): sheet in a 1px frame, its pixel art, its name,
 * and `×n` top right. Disabled is dotted and faded, with a tooltip saying why; wrapped
 * (a gift on its way) is dotted at full strength. Opens a closer look when pressed.
 */
export const KnickKnackTile = ({
  item,
  count,
  note,
  state,
  reason,
  layout = "tile",
  onClick,
  className,
}: KnickKnackTileProps) => {
  const disabled = state === "disabled";
  return (
    <button
      type="button"
      className={cx(
        "KnickKnack",
        state && `KnickKnack--${state}`,
        layout === "shelf" && "KnickKnack--shelf",
        className,
      )}
      aria-haspopup={disabled ? undefined : "dialog"}
      aria-disabled={disabled || undefined}
      title={disabled ? reason : undefined}
      onClick={disabled ? undefined : onClick}
    >
      {count != null && count > 1 && (
        <span className="KnickKnack__count">
          <span className="sr-only">you have </span>×{count}
        </span>
      )}
      {layout === "shelf" ? (
        <>
          <span className="KnickKnack__frame">
            <KnickKnack id={item} size={64} />
          </span>
          <span className="KnickKnack__words">
            <span className="KnickKnack__name">{KNICK_KNACKS[item].name}</span>
            {note && <span className="KnickKnack__note keep-case">{note}</span>}
          </span>
        </>
      ) : (
        <>
          <KnickKnack id={item} size={64} />
          <span className="KnickKnack__name">{KNICK_KNACKS[item].name}</span>
          {note && <span className="KnickKnack__note keep-case">{note}</span>}
        </>
      )}
      {disabled && reason && <span className="sr-only">{reason}</span>}
    </button>
  );
};

const RARE_WITH_STAR = new Set<RarityId>(["milestone", "special"]);

/**
 * How rare a knick-knack is (2026-11 audit), climbing by line weight, never inversion:
 * everyday dotted · uncommon 1px · rare 2px · unique and special 2px, shadow-float and a
 * star.
 */
export const Rarity = ({ rarity, className }: { rarity: RarityId; className?: string }) => (
  <span className={cx("Rarity", `Rarity--${rarity}`, className)}>
    {RARE_WITH_STAR.has(rarity) && <Icon type="star" size={12} />}
    <span className="sr-only">rarity: </span>
    {RARITY_LABELS[rarity]}
  </span>
);

export default KnickKnackTile;
