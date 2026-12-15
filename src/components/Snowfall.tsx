import { CSSProperties, useMemo } from "react";
import dayjs from "@/utils/configuredDayjs";
import { useCurrentUser } from "@/contexts";
import { useDisplayPrefs } from "@/utils/displayPrefs";
import { isPreviewBuild } from "@/features/ledger/split/intro/splitIntroRules";
import { deviceTimezone, FLAKES, isSnowSeason, snowHemisphere } from "./snowSeason";
import "./Snowfall.scss";

/**
 * ASCII snow drifting down over the app in a northern winter (isSnowSeason), on unless switched off
 * in Display (ML__display.snow). It falls smoothly, swaying as it goes, never
 * catches a tap, and stays still for anyone who asks for reduced motion (it's hidden
 * then: a frozen flurry over the page is just noise). PR preview builds snow all year,
 * anywhere, so it can be looked at; the Display switch still turns it off there.
 */
const Snowfall = () => {
  const { snow } = useDisplayPrefs();
  const { user } = useCurrentUser();
  const hemisphere = snowHemisphere(user, deviceTimezone());
  // The date is read once a visit: a tab open across 21 Dec starts snowing on its next load.
  const inSeason = useMemo(
    () => isPreviewBuild() || isSnowSeason(dayjs(), hemisphere),
    [hemisphere],
  );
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
