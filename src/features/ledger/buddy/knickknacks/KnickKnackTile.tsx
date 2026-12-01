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
   * `hadOnce`: your own collection view, something you've had but don't now (given
   * away): the art faded, the name muted, still opens a closer look.
   */
  state?: "disabled" | "wrapped" | "hadOnce";
  reason?: string;
  /**
   * `shelf`: on a profile's shelf. Phones show it as a row (the art in a small frame, the
   * name and note beside it); wider screens as the tile.
   */
  layout?: "tile" | "shelf";
  /** `sm`: 32px art and tighter type, for the whole collection, where the catalog is the point. */
  size?: "md" | "sm";
  onClick?: () => void;
  className?: string;
};

/**
 * A knick-knack as a tile (2026-11 audit): sheet in a 1px frame, its pixel art, its name,
 * and `×n` top right. Disabled is dotted and faded, with a tooltip saying why; wrapped
 * (a gift on its way) is dotted at full strength; had once (given away) is dotted with the
 * art faded. Opens a closer look when pressed.
 */
export const KnickKnackTile = ({
  item,
  count,
  note,
  state,
  reason,
  layout = "tile",
  size = "md",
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
        size === "sm" && "KnickKnack--sm",
        className,
      )}
      aria-haspopup={disabled ? undefined : "dialog"}
      aria-disabled={disabled || undefined}
      // Small tiles cut long names short on one line, so the whole name is a tooltip.
      title={disabled ? reason : size === "sm" ? KNICK_KNACKS[item].name : undefined}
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
          <KnickKnack id={item} size={size === "sm" ? 32 : 64} />
          <span className="KnickKnack__name">{KNICK_KNACKS[item].name}</span>
          {note && <span className="KnickKnack__note keep-case">{note}</span>}
        </>
      )}
      {disabled && reason && <span className="sr-only">{reason}</span>}
      {state === "hadOnce" && <span className="sr-only">, had one before, none now</span>}
    </button>
  );
};

/**
 * A knick-knack you haven't found yet, in your collection view: a dotted frame with a
 * ? on dots where the art would be. Not pressable: there's nothing to look closer at.
 */
export const MysteryTile = ({
  size = "md",
  className,
}: {
  size?: "md" | "sm";
  className?: string;
}) => (
  <span
    className={cx(
      "KnickKnack",
      "KnickKnack--mystery",
      size === "sm" && "KnickKnack--sm",
      className,
    )}
  >
    <span className="KnickKnack__mystery tex-dots" aria-hidden="true">
      <span className="KnickKnack__mysteryMark">
        <Icon type="question" size={size === "sm" ? 12 : 24} />
      </span>
    </span>
    <span className="KnickKnack__name" aria-hidden="true">
      ???
    </span>
    <span className="sr-only">not found yet</span>
  </span>
);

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
