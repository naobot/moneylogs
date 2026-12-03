import { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import Button from "@/components/Button";
import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";
import TryAsGuest from "@/features/auth/components/TryAsGuest";
import { EXTERNAL_LINKS } from "@/config/links";
import { LogCard, LogRow } from "@/features/dashboard/LogCard";
import type { AuthLocationState } from "@/features/auth/authRedirect";
import { DASHBOARD_PATH } from "@/utils/lastPage";

import {
  HOW_IT_WORKS,
  SAMPLE_DAY,
  SAMPLE_LEDGER,
  SAMPLE_NOW,
  SAMPLE_POSTS,
  SAMPLE_TRIP_TITLE,
  SAMPLE_UPCOMING,
  TRACKING,
  WITH_FRIENDS,
} from "./landingSamples";
import { LedgerPreview } from "./LedgerPreview";

import "@/features/dashboard/Dashboard.scss";
import "@/features/moneylog/components/Group.scss";
import "./Landing.scss";

/** Which invite link brought a logged-out visitor here, if any. */
export type InviteKind = "friend" | "log" | "ledger";

export const INVITE_MESSAGES: Record<InviteKind, string> = {
  friend: "You've been invited to be friends on moneylogs.",
  log: "You've been invited to a group log.",
  ledger: "You've been invited to a shared log.",
};

/**
 * The sign-up prompt for visitors who arrived from an invite link (S11): pinned to the
 * bottom of the screen, the message on a black bar (it's on top of the page), and create
 * an account under it with "or sign in" beside it.
 */
const InviteBar = ({
  invite,
  register,
  login,
}: {
  invite: InviteKind;
  register: AuthLocationState;
  login: AuthLocationState;
}) => (
  <aside className="Landing__invite" aria-label="Invitation">
    <p className="Landing__invite__text">{INVITE_MESSAGES[invite]}</p>
    <div className="Landing__invite__actions">
      <Button to="/login" state={register} text="Create an account" />
      <Link to="/login" state={login} className="Landing__invite__login">
        or sign in
      </Link>
    </div>
  </aside>
);

/** One example screen in a window: the striped title bar with an "example" tag. */
const PreviewWindow = ({
  title,
  label,
  children,
}: {
  title: string;
  label: string;
  children: ReactNode;
}) => (
  <section className="Landing__window" aria-label={label}>
    <div className="Landing__window__header">
      <h2 className="Landing__window__title keep-case">{title}</h2>
      <span className="Landing__window__tag">example</span>
    </div>
    <div className="Landing__window__body">{children}</div>
  </section>
);

/** Short titled points under an 18px heading, as rows on dashed rules. */
const Points = ({
  id,
  heading,
  points,
  children,
}: {
  id: string;
  heading: string;
  points: { title: string; text: string }[];
  children?: ReactNode;
}) => (
  <section className="Landing__points" aria-labelledby={id}>
    <h2 id={id}>{heading}</h2>
    <ul>
      {points.map((point) => (
        <li key={point.title}>
          <h3>{point.title}</h3>
          <p>{point.text}</p>
        </li>
      ))}
    </ul>
    {children}
  </section>
);

/**
 * What a logged-out visitor sees at `/` (2026-11 audit, S11): the pitch with one main
 * action, then example screens (Home, a personal financial log, a trip's posts) drawn with
 * the real parts and cut to a few items, each followed by its points, and how it works.
 * Every example links to registration.
 *
 * Invite routes show it to logged-out visitors too (`invite` set), at the invite URL itself:
 * a pinned bar offers sign-up, and every auth link carries the invite path as `from` so the
 * visitor lands back on the invite once they've registered or signed in.
 *
 * At `/`, a query or hash was meant for the dashboard (older gift links and emails use
 * `/?unwrap=…#knickknacks`), so the auth links carry it there, as StartPageRedirect does.
 */
export const Landing = ({ invite }: { invite?: InviteKind }) => {
  const { pathname, search, hash } = useLocation();
  const from = invite
    ? pathname + search + hash
    : search || hash
      ? `${DASHBOARD_PATH}${search}${hash}`
      : undefined;
  const register: AuthLocationState = { view: "register", from };
  const login: AuthLocationState = { view: "login", from };

  return (
    <div className={`Content__body Landing${invite ? " Landing--invited" : ""}`}>
      <header className="Landing__hero">
        <div className="Landing__intro">
          <h1>moneylogs</h1>
          <p className="Landing__pitch">
            A calm way to keep track of your spending. Log what you spent and why, in any currency,
            and see where the month went.
          </p>
          <p className="Landing__pitch Landing__pitch--more">
            Keep it to yourself, or let a few friends follow along — and when you travel together,
            start a group log for the trip.
          </p>
        </div>
        <div className="Landing__actions">
          <Button to="/login" state={register} text="Create an account" className="Landing__main" />
          <div className="Landing__also">
            <Button to="/login" state={login} text="Sign in" variant="secondary" />
            {/* Invites need a real account, so invited visitors aren't offered this. */}
            {!invite && <TryAsGuest />}
          </div>
        </div>
      </header>

      <PreviewWindow title="Home" label="Example home dashboard">
        <div className="Landing__home">
          <section aria-labelledby="landing-now">
            <SectionLabel id="landing-now" as="h3">
              now
            </SectionLabel>
            <div className="Dashboard__cards">
              {SAMPLE_NOW.map((card) => (
                <LogCard
                  key={card.title}
                  to="/login"
                  state={register}
                  size="large"
                  title={card.title}
                  kind={card.kind}
                  amount={card.amount}
                  when={card.when}
                  fact={card.fact}
                  badge={card.badge}
                />
              ))}
            </div>
          </section>
          <section aria-labelledby="landing-upcoming">
            <SectionLabel id="landing-upcoming" as="h3">
              coming up
            </SectionLabel>
            <div className="Dashboard__rows">
              {SAMPLE_UPCOMING.map((row) => (
                <LogRow
                  key={row.title}
                  to="/login"
                  state={register}
                  title={row.title}
                  detail={row.when}
                />
              ))}
            </div>
          </section>
        </div>
      </PreviewWindow>

      <Points id="landing-tracking" heading="Your spending, day to day" points={TRACKING}>
        <p className="Landing__note">
          Already tracking somewhere else? Import a CSV export from{" "}
          <a href={EXTERNAL_LINKS.moneyForward} target="_blank" rel="noopener noreferrer">
            Money Forward ME
          </a>{" "}
          or{" "}
          <a href={EXTERNAL_LINKS.ynab} target="_blank" rel="noopener noreferrer">
            YNAB
          </a>{" "}
          and pick up where you left off.
        </p>
      </Points>

      <PreviewWindow title={SAMPLE_LEDGER.title} label="Example financial log">
        <LedgerPreview />
      </PreviewWindow>

      <Points id="landing-friends" heading="With friends, gently" points={WITH_FRIENDS} />

      <PreviewWindow title={SAMPLE_TRIP_TITLE} label="Example group log entries">
        <div className="Landing__posts">
          <SectionLabel as="h3" aside={SAMPLE_DAY.total}>
            {SAMPLE_DAY.label}
          </SectionLabel>
          {SAMPLE_POSTS.map((post) => (
            <article className="Post" key={post.time} aria-label={`${post.author}, ${post.time}`}>
              <header className="Post__header">
                <div className="Post__byline">
                  <strong className="Post__author keep-case">{post.author}</strong>
                  <span className="Post__when">{post.time}</span>
                </div>
              </header>
              <div className="Post__body">
                <p className="Post__content">{post.text}</p>
              </div>
              <footer className="Post__footer">
                <strong className="Post__amount">{post.amount}</strong>
                <div className="Post__social">
                  <span className="Landing__reaction" title="add a reaction">
                    <Icon type="smiley" size={18} />
                  </span>
                  <span
                    className="Landing__comments"
                    aria-label={`${post.comments} comments`}
                    title={`${post.comments} comments`}
                  >
                    <Icon type="speech" size={18} />
                    <span aria-hidden="true">{post.comments}</span>
                  </span>
                </div>
              </footer>
            </article>
          ))}
        </div>
      </PreviewWindow>

      <section className="Landing__how" aria-labelledby="landing-how">
        <h2 id="landing-how">How it works</h2>
        <ol>
          {HOW_IT_WORKS.map((step, i) => (
            <li key={step.title}>
              <span className="Landing__how__number" aria-hidden="true">
                {i + 1}
              </span>
              <span className="Landing__how__text">
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <footer className="Landing__cta">
        {!invite && <p>Got an invite link? Open it, sign up, and you'll go straight to it.</p>}
        <div className="Landing__cta__actions">
          <Button to="/login" state={register} text="Create an account" />
          <Button to="/about" text="About" variant="secondary" />
        </div>
      </footer>

      {invite && <InviteBar invite={invite} register={register} login={login} />}
    </div>
  );
};

export default Landing;
