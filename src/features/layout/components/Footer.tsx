import { Link } from "react-router-dom";
import { EXTERNAL_LINKS } from "@/config/links";
import cx from "classnames";
import { isNative } from "@/platform";
import { useIdleHidden } from "../useIdleHidden";

/**
 * The credit and policy links along the bottom. After a few idle seconds it folds away
 * (its room goes to the page) and a scroll, swipe or key brings it back.
 */
const Footer = () => {
  const { hidden, holdProps } = useIdleHidden();
  return (
    <div className={cx("FooterShell", { "FooterShell--hidden": hidden })} {...holdProps}>
      <div className="FooterShell__fold">
        <footer className="Footer">
          a
          <a href={EXTERNAL_LINKS.website} target="_blank" rel="noopener noreferrer">
            nnao.world
          </a>
          project
          <span className="Footer__sep" aria-hidden="true">
            ·
          </span>
          {/* No tip link in the store apps: Play and the App Store restrict payment links
          outside their own billing. */}
          {!isNative() && (
            <>
              <a href={EXTERNAL_LINKS.tipJar} target="_blank" rel="noopener noreferrer">
                support me?
              </a>
              <span className="Footer__sep" aria-hidden="true">
                ·
              </span>
            </>
          )}
          <Link to="/privacy">privacy</Link>
          <span className="Footer__sep" aria-hidden="true">
            ·
          </span>
          <Link to="/terms">terms</Link>
        </footer>
      </div>
    </div>
  );
};

export default Footer;
