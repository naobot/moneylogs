import { useAuthState } from "react-firebase-hooks/auth";
import { Link } from "react-router-dom";
import { auth } from "@/config/firebase-config";
import { EXTERNAL_LINKS } from "@/config/links";
import Button from "@/components/Button";
import { isNative } from "@/platform";

export const About = () => {
  const [user] = useAuthState(auth);
  const isLoggedIn = !!user;

  return (
    <div className="AboutPage">
      <h2>about</h2>

      <div>
        <p>
          <strong>moneylogs</strong> is a private social media platform where microblogging meets
          transparency in personal finances created and maintained by{" "}
          <a href={EXTERNAL_LINKS.website} target="_blank" rel="noopener noreferrer">
            Naomi Cui
          </a>
          .
        </p>
      </div>

      <div style={{ textAlign: "center" }}>
        {!isLoggedIn ? (
          <Link to="/login" state={{ view: "register" }}>
            [Register]
          </Link>
        ) : (
          <Button to="/create" text="[Get started]" />
        )}
      </div>

      <div>
        {/* No tip link in the store apps (see Footer). */}
        {!isNative() && (
          <p>
            moneylogs is free. If you'd like to support it, consider{" "}
            <a href={EXTERNAL_LINKS.tipJar} target="_blank" rel="noopener noreferrer">
              leaving a tip
            </a>
            .
          </p>
        )}
        <p>
          <Link to="/privacy">How moneylogs handles your data</Link> and the{" "}
          <Link to="/terms">terms of use</Link>.
        </p>
      </div>

      <div>
        <p>
          City search uses data from{" "}
          <a href="https://www.geonames.org" target="_blank" rel="noopener noreferrer">
            GeoNames
          </a>
          , licensed under{" "}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
          >
            CC BY 4.0
          </a>
          .
        </p>
        <p>
          The budget buddy's weather comes from{" "}
          <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer">
            Open-Meteo
          </a>{" "}
          (
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
          >
            CC BY 4.0
          </a>
          ), and its public holidays from{" "}
          <a href="https://date.nager.at" target="_blank" rel="noopener noreferrer">
            Nager.Date
          </a>
          .
        </p>
      </div>
    </div>
  );
};
