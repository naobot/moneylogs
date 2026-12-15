import { CSSProperties } from "react";
import { useDisplayPrefs } from "@/utils/displayPrefs";
import { FLAKES } from "./snowSeason";
import { useSnowSeason } from "./useSnowSeason";
import "./Snowfall.scss";

/**
 * ASCII snow drifting down over the app in a northern winter (useSnowSeason), on unless switched off
 * in Display (ML__display.snow). It falls smoothly, swaying as it goes, never
 * catches a tap, and stays still for anyone who asks for reduced motion (it's hidden
 * then: a frozen flurry over the page is just noise). PR preview builds snow all year
 * (see useSnowSeason); the Display switch still turns it off there.
 */
const Snowfall = () => {
  const { snow } = useDisplayPrefs();
  const inSeason = useSnowSeason();
  if (snow !== "on" || !inSeason) return null;
  return (
    <div className="Snowfall" aria-hidden="true">
      {FLAKES.map((flake, i) => (
        <span
          key={i}
          className="Snowfall__flake"
          style={{
            left: `${flake.left}vw`,
            opacity: flake.opacity,
            animationDuration: `${flake.duration}s`,
            animationDelay: `-${flake.offset}s`,
          }}
        >
          <span
            className="Snowfall__sway"
            style={
              {
                animationDuration: `${flake.duration / 4}s`,
                animationDelay: `-${flake.offset}s`,
                "--drift": `${flake.drift}em`,
              } as CSSProperties
            }
          >
            {flake.char}
          </span>
        </span>
      ))}
    </div>
  );
};

export default Snowfall;
