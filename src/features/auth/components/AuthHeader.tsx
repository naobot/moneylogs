import { Link } from "react-router-dom";

/**
 * The top of the sign-in pages (S10, 2026-11 audit): the wordmark, the landing page's
 * one-line pitch, and a "[?] what is this" link to /about.
 */
const AuthHeader = () => (
  <header className="LoginPage__header">
    <h1 className="LoginPage__wordmark">moneylogs</h1>
    <p className="LoginPage__pitch">A calm way to keep track of your spending.</p>
    <Link to="/about" className="LoginPage__about">
      [?] what is this
    </Link>
  </header>
);

export default AuthHeader;
