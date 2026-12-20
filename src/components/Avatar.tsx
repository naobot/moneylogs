import { PointerEvent, useEffect, useMemo, useRef, useState } from "react";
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
  SANTA_HAT_IN_APP_UP,
  SANTA_HAT_TAP_MS,
  withSantaHat,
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

/** The hatted grid starts this far above the avatar's top row (withSantaHat). */
const HAT_AT = `translate(0 ${-SANTA_HAT_IN_APP_UP})`;

/**
 * A user's pixel avatar in the current ink (night shift included). With none drawn it
 * shows their initial in the pixel font inside a frame, or as plain text when the
 * pixel font has no glyph for it.
 *
 * From 1 to 26 December it puts a Santa hat on: while a mouse hovers it, or for a moment
 * after a tap (touch and pen, which can't hover). Not on the mini avatar, whose
 * half-size cells wouldn't stay crisp. The hatted avatar is worked out once as a grid of
 * its own (withSantaHat) and drawn as a second plain path, swapped in by CSS: no masks,
 * so nothing extra to paint and nothing to go stale. Its paper parts are left empty
 * rather than painted, so it works on inverted rows too.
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
  const hatted = useMemo(() => (hat && full ? pixelPath(withSantaHat(full)) : ""), [hat, full]);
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
          <path className="Avatar__plain" d={d} />
          <path className="Avatar__hat" d={hatted} transform={HAT_AT} />
        </>
      ) : (
        <path d={d} />
      )}
    </svg>
  );
};

export default Avatar;
