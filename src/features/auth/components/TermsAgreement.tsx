import { Link } from "react-router-dom";

/**
 * The line under a sign-up button: using moneylogs means agreeing to the terms, which
 * rule out objectionable content and abuse (App Store guideline 1.2). Existing accounts
 * aren't asked again.
 */
export const TermsAgreement = ({ action = "creating an account" }: { action?: string }) => (
  <p className="TermsAgreement">
    By {action} you agree to the <Link to="/terms">terms of use</Link> and{" "}
    <Link to="/privacy">privacy policy</Link>.
  </p>
);

export default TermsAgreement;
