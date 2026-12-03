import { Link, useInRouterContext } from "react-router-dom";

/**
 * A legal page link. The guest-save prompt (ConfirmEmailProvider) renders above the
 * router, so outside one it's a plain link, which loads the page.
 */
const LegalLink = ({ to, children }: { to: string; children: string }) =>
  useInRouterContext() ? <Link to={to}>{children}</Link> : <a href={to}>{children}</a>;

/**
 * The line under a sign-up button: using moneylogs means agreeing to the terms, which
 * rule out objectionable content and abuse (App Store guideline 1.2). Existing accounts
 * aren't asked again.
 */
export const TermsAgreement = ({ action = "creating an account" }: { action?: string }) => (
  <p className="TermsAgreement">
    By {action} you agree to the <LegalLink to="/terms">terms of use</LegalLink> and{" "}
    <LegalLink to="/privacy">privacy policy</LegalLink>.
  </p>
);

export default TermsAgreement;
