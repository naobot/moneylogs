import { PointerEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import cx from "classnames";

import {
  AVATAR_SIZE,
  avatarInitial,
  initialAvatarGrid,
  MINI_AVATAR_SIZE,
  miniAvatar,
  normaliseAvatar,
} from "@/utils/avatar";
import dayjs from "@/utils/configuredDayjs";
import { pixelPath } from "@/utils/pixelArt";
import {
  isSantaHatDay,
  SANTA_HAT_AT,
  SANTA_HAT_COVER,
  SANTA_HAT_IN_APP_UP,
  SANTA_HAT_INK,
  SANTA_HAT_TAP_MS,
} from "@/utils/santaHat";

import "./Avatar.scss";

type AvatarProps = {
  /** Stored 30×30 grid; anything else falls back to the name's initial. */
  avatar?: readonly string[] | null;
  /** Whose avatar: used for the label and the fallback initial. */
  name?: string | null;
  /**
   * 30 or 60: the 30-grid at 1× or 2×. 15: the mini avatar, a 15×15 shrink of the grid
   * at 1×. All whole multiples, so pixels stay crisp.
   */
  size?: 15 | 30 | 60;
  className?: string;
};

const HAT_INK = pixelPath(SANTA_HAT_INK);
const HAT_COVER = pixelPath(SANTA_HAT_COVER);
/** The brim centred on the 30-grid, sitting on the head. */
const HAT_AT = `translate(${AVATAR_SIZE / 2 - SANTA_HAT_AT.brimCentre} ${-SANTA_HAT_IN_APP_UP})`;

/**
 * A user's pixel avatar in the current ink (night shift included). With none drawn it
 * shows their initial in the pixel font inside a frame, or as plain text when the
 * pixel font has no glyph for it.
 *
 * From 1 to 21 December it puts a Santa hat on: while a mouse hovers it, or for a moment
 * after a tap (touch and pen, which can't hover). Not on the mini avatar, whose
 * half-size cells wouldn't stay crisp. The hat's paper parts mask
 * the avatar under them rather than paint a colour, so it works on inverted rows too.
 */
export const Avatar = ({ avatar, name, size = 30, className }: AvatarProps) => {
  const drawn = normaliseAvatar(avatar);
  const fallback = useMemo(() => (drawn ? null : initialAvatarGrid(name)), [drawn, name]);
  const full = drawn ?? fallback;
  const mini = size === MINI_AVATAR_SIZE;
  const d = useMemo(() => (full ? pixelPath(mini ? miniAvatar(full) : full) : ""), [full, mini]);
  const gridSize = mini ? MINI_AVATAR_SIZE : AVATAR_SIZE;
  const label = name ? `${name}'s avatar` : "avatar";
  // Read once a visit, like the cards.
  const hatDay = useMemo(() => isSantaHatDay(dayjs()), []);
  const hat = hatDay && !mini;
  const maskId = `avatar-hat-${useId().replace(/[^\w-]/g, "")}`;
  // A tap shows it for a moment; it never stops the tap (most avatars are links).
  const [tapped, setTapped] = useState(false);
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tapTimer.current), []);
  const onPointerDown = (e: PointerEvent) => {
    if (!hat || e.pointerType === "mouse") return;
    setTapped(true);
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setTapped(false), SANTA_HAT_TAP_MS);
  };

  if (!full) {
    return (
      <span
        className={cx("Avatar", "Avatar--empty", `Avatar--${size}`, className)}
        role="img"
        aria-label={label}
      >
        <span aria-hidden>{avatarInitial(name)}</span>
      </span>
    );
  }

  return (
    <svg
      className={cx(
        "Avatar",
        `Avatar--${size}`,
        { "Avatar--initial": !drawn, "Avatar--hat": hat, "Avatar--hat-on": hat && tapped },
        className,
      )}
      viewBox={`0 0 ${gridSize} ${gridSize}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      fill="currentColor"
      role="img"
      aria-label={label}
      onPointerDown={hat ? onPointerDown : undefined}
    >
      {hat ? (
        <>
          <mask id={maskId} maskUnits="userSpaceOnUse" x={-10} y={-10} width={50} height={50}>
            <rect x={-10} y={-10} width={50} height={50} fill="white" />
            <path className="Avatar__hat" d={HAT_COVER} transform={HAT_AT} fill="black" />
          </mask>
          <path d={d} mask={`url(#${maskId})`} />
          <path className="Avatar__hat" d={HAT_INK} transform={HAT_AT} />
        </>
      ) : (
        <path d={d} />
      )}
    </svg>
  );
};

export default Avatar;
