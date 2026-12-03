import { MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "./BackLink.scss";

type BackLinkProps = {
  /**
   * Where to go when there's no earlier page in this tab (opened from a link or typed).
   * `/` lands signed-out visitors on the landing page and reopens a signed-in person's
   * last page (StartPage).
   */
  fallback?: string;
};

/**
 * "‹ back" above a standalone page's title (terms, privacy): returns to the page you came
 * from. Opened straight from outside the app, there's nothing to go back to, so it goes
 * to `fallback` instead. React Router gives the tab's first entry the key "default".
 */
const BackLink = ({ fallback = "/" }: BackLinkProps) => {
  const navigate = useNavigate();
  const { key } = useLocation();
  const hasHistory = key !== "default";

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!hasHistory) return;
    e.preventDefault();
    void navigate(-1);
  };

  return (
    <Link to={fallback} className="BackLink" onClick={onClick}>
      ‹ back
    </Link>
  );
};

export default BackLink;
