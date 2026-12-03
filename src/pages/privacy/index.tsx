import { Link } from "react-router-dom";
import { EXTERNAL_LINKS } from "@/config/links";
import BackLink from "@/components/BackLink";

/**
 * Privacy policy, linked from /about, the footer and the app-store listings. Keep it in
 * step with what the app actually stores and sends (see docs/mobile.md before a release).
 */
export const Privacy = () => (
  <div className="AboutPage PrivacyPage">
    <BackLink />
    <h2>privacy</h2>
    <p>
      <small>Last updated December 3, 2026.</small>
    </p>

    <p>
      moneylogs is a small, independent project. It keeps only what it needs to run your logs, never
      sells your data, and shows no ads.
    </p>

    <h3>what you give it</h3>
    <ul>
      <li>
        <strong>Account:</strong> your email address and password (handled by Firebase
        Authentication; moneylogs never sees the password).
      </li>
      <li>
        <strong>Profile:</strong> the display name, location text, timezone and default currency you
        choose. If you pick a city, its rough position (rounded to about 10 km) and country are kept
        privately with your account for your budget buddy.
      </li>
      <li>
        <strong>What you log:</strong> posts, amounts, comments, reactions, photos you attach, and
        financial log entries, budgets and categories. Other members of a log can see what you post
        in it; anyone with a log group's link can read it.
      </li>
      <li>
        <strong>Push notifications (apps only):</strong> if you turn them on, a device token so
        notifications can reach your phone. Turning them off or signing out removes it.
      </li>
    </ul>

    <h3>what it collects to keep running</h3>
    <ul>
      <li>
        <strong>Errors:</strong> crash and error reports go to Sentry, tagged with your account id
        (not your name or email). On the website, a sample of sessions is also recorded as a replay
        to diagnose bugs, with text and images masked. The apps don't record replays.
      </li>
      <li>
        <strong>Usage (website only):</strong> Google Analytics for Firebase counts page views (by
        kind of page, not which log) and actions such as adding an entry or a comment, to see which
        features are used. It isn't sent your account id, log or post ids, names, amounts or
        anything you write.
      </li>
      <li>
        <strong>On your device:</strong> display preferences, drafts and short-lived caches are kept
        in your browser or app storage and never leave it.
      </li>
    </ul>

    <h3>where it lives</h3>
    <p>
      Everything is stored with Google Firebase (Authentication, Firestore, Cloud Storage, Cloud
      Functions, Cloud Messaging). Errors are processed by Sentry. Neither may use it for anything
      else.
    </p>
    <p>
      For the budget buddy's weather and holiday chat, moneylogs' server (never your device) asks{" "}
      <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer">
        Open-Meteo
      </a>{" "}
      for the forecast at your city's rough position, and{" "}
      <a href="https://date.nager.at" target="_blank" rel="noopener noreferrer">
        Nager.Date
      </a>{" "}
      for your country's public holidays. Neither is sent anything about you or your account. You
      can turn this off in <Link to="/me">your settings</Link> (Profile).
    </p>

    <h3>deleting it</h3>
    <p>
      You can delete your account at any time from <Link to="/me">your settings</Link> (Account →
      delete account). Logs only you belong to are deleted; in shared logs, your posts stay for the
      other members but are shown as from a deleted user. Error reports expire on Sentry's normal
      schedule.
    </p>

    <h3>reports</h3>
    <p>
      If you report a post, comment or profile, the report keeps what you reported, why, and your
      account id, so it can be reviewed. The person you reported isn't told who you are. If a post
      or comment is removed after a report, a copy is kept for 30 days in case it was removed by
      mistake, then deleted (sooner if its author deletes their account). See the{" "}
      <Link to="/terms">terms of use</Link>.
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

export default Privacy;
