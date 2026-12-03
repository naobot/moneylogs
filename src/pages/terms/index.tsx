import { Link } from "react-router-dom";
import { EXTERNAL_LINKS } from "@/config/links";
import BackLink from "@/components/BackLink";

/**
 * Terms of use, linked from sign-up, /about, /privacy and the footer. App Store
 * guideline 1.2 wants people to agree to terms with no tolerance for objectionable
 * content or abusive users, and a way to report and block (src/features/moderation).
 */
export const Terms = () => (
  <div className="AboutPage PrivacyPage">
    <BackLink />
    <h2>terms of use</h2>
    <p>
      <small>Last updated December 3, 2026.</small>
    </p>

    <p>
      moneylogs is a small, independent project for keeping track of what you spend, on your own or
      with friends. By creating an account or using it, you agree to these terms.
    </p>

    <h3>what you post</h3>
    <p>
      What you write and upload stays yours. You give moneylogs permission to store it and show it
      to the people you share it with, which is all it's used for (see the{" "}
      <Link to="/privacy">privacy policy</Link>). You're responsible for what you post, so only post
      what you have the right to share.
    </p>

    <h3>zero tolerance for abuse</h3>
    <p>There's no place on moneylogs for objectionable content or abusive behaviour. Don't post:</p>
    <ul>
      <li>harassment, bullying, threats, or hate against anyone</li>
      <li>sexual content, or violent or graphic content</li>
      <li>spam, scams, or anything illegal</li>
      <li>other people's private information without their permission</li>
    </ul>
    <p>
      Don't use moneylogs to pester people: friend requests, gifts, pokes and invites are for people
      who want them.
    </p>

    <h3>reporting and blocking</h3>
    <p>
      Use the <strong>⋯</strong> on any post, comment or profile to <strong>report</strong> it.
      Reports are reviewed within 24 hours. Content that breaks these terms is removed, and the
      accounts that posted it may be deleted. The person you report isn't told who reported them.
    </p>
    <p>
      You can also <strong>block</strong> someone from the same menu. You stop being friends, they
      can't send you requests, gifts, pokes or invites or join your logs, and their posts and
      comments are hidden for you. Unblock them any time in{" "}
      <Link to="/me#friends">settings → friends</Link>.
    </p>

    <h3>money</h3>
    <p>
      moneylogs only records the numbers you type in. It doesn't connect to banks, move money, or
      give financial advice, so check anything important yourself.
    </p>

    <h3>your account</h3>
    <p>
      Keep your password to yourself. You can delete your account any time from{" "}
      <Link to="/me">your settings</Link> (Account → delete account). moneylogs may suspend or
      delete accounts that break these terms.
    </p>

    <h3>the fine print</h3>
    <p>
      moneylogs is free and provided as it is, without guarantees: it may have bugs, change, or go
      offline. As far as the law allows, it isn't liable for losses from using it. These terms may
      change; if they change in a way that matters, the app will say so.
    </p>

    <h3>questions</h3>
    <p>
      Get in touch through{" "}
      <a href={EXTERNAL_LINKS.website} target="_blank" rel="noopener noreferrer">
        nnao.world
      </a>
      .
    </p>
  </div>
);

export default Terms;
