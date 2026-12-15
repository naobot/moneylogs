import { CSSProperties, useMemo } from "react";
import dayjs from "@/utils/configuredDayjs";
import { useDisplayPrefs } from "@/utils/displayPrefs";
import { FLAKES, isSnowSeason } from "./snowSeason";
import "./Snowfall.scss";

/**
 * ASCII snow drifting down over the app in winter (isSnowSeason), on unless switched off
 * in Display (ML__display.snow). It falls in steps, like a terminal redrawing, never
 * catches a tap, and stays still for anyone who asks for reduced motion (it's hidden
 * then: a frozen flurry over the page is just noise).
 */
const Snowfall = () => {
  const { snow } = useDisplayPrefs();
  // Read once a visit: a tab open across 21 Dec starts snowing on its next load.
  const inSeason = useMemo(() => isSnowSeason(dayjs()), []);
  if (snow !== "on" || !inSeason) return null;
  return (
    <div className="Snowfall" aria-hidden="true">
      {FLAKES.map((flake, i) => (
        <span
          key={i}
          className="Snowfall__flake"
          style={
            {
              left: `${flake.left}vw`,
              opacity: flake.opacity,
              animationDuration: `${flake.duration}s`,
              animationDelay: `-${flake.offset}s`,
              "--drift": `${flake.drift}em`,
            } as CSSProperties
          }
        >
          {flake.char}
        </span>
      ))}
    </div>
  );
};

export default Snowfall;
