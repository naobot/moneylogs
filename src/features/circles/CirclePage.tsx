import {
  ChangeEvent,
  CSSProperties,
  RefObject,
  FormEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import cx from "classnames";

import dayjs from "@/utils/configuredDayjs";
import Avatar from "@/components/Avatar";
import Button from "@/components/Button";
import Field from "@/components/Field";
import Icon from "@/components/Icon";
import Modal from "@/components/Modal";
import SectionLabel from "@/components/SectionLabel";
import TitleBar from "@/components/TitleBar";
import { LoadingDots } from "@/components/LoadingDots";
import HiddenByBlock from "@/features/moderation/HiddenByBlock";
import type { ProfilesState } from "@/hooks/useProfiles";
import { profileName } from "@/hooks/useProfiles";
import { useCirclePhotoUrl, type CircleSay } from "@/hooks/useCircles";
import type { Circle, CircleMember, CircleMessage, CircleMood, CirclePhoto } from "@/types/circle";
import { useDateFormat } from "@/utils/dateFormat";
import { periodLabel } from "@/utils/goals";
import { checkInDue, circlePace, MAX_CIRCLE_MESSAGE } from "../../../functions/src/circlePlan";
import {
  checkedInOn,
  cheerWords,
  feedItems,
  latestMoods,
  LatestMood,
  MOOD_ORDER,
  MOODS,
  REACTION_ICON,
  reactionList,
} from "./circleFeed";
import { useStickToBottom } from "./useStickToBottom";
import { checkInQuestion, circlePhase, memberStanding, rhythmLabel, startsIn } from "./circleWords";

import "./Circles.scss";

export type CirclePageViewProps = {
  circle: Circle;
  members: ReadonlyArray<CircleMember>;
  /** undefined while the talk is loading. */
  messages: ReadonlyArray<CircleMessage> | undefined;
  profiles: ProfilesState;
  me: { uid: string; userDocId: string };
  today: string;
  timezone?: string | null;
  busy?: boolean;
  /** Resolves false if it didn't go (the composer then keeps what you wrote). */
  onSay: (what: CircleSay) => Promise<boolean | void> | void;
  onReact: (messageId: string, reaction: string | null) => void;
  onOpenMessage: (message: CircleMessage) => void;
  onOpenMenu: () => void;
  /** Cheer one member on: their row, while the circle runs. */
  onCheer: (userDocId: string) => void;
  /** Someone you've blocked: their messages are hidden behind "show". */
  isBlocked?: (userDocId: string) => boolean;
  /** Your goal in it, in words, and where it opens; only you see it. */
  myGoal?: { sentence: string; to: string };
};

/** A blocked person's message, folded away; anyone else's as it is. */
const MaybeHidden = ({ hidden, children }: { hidden: boolean; children: ReactNode }) =>
  hidden ? <HiddenByBlock what="message">{children}</HiddenByBlock> : <>{children}</>;

/** "1–31 jan · sundays · day 10 of 31". */
const circleMeta = (
  circle: Circle,
  today: string,
  label: (p: Circle["period"]) => string,
): string => {
  const phase = circlePhase(circle.period, today);
  const days = dayjs(circle.period.end).diff(circle.period.start, "day") + 1;
  const day = dayjs(today).diff(circle.period.start, "day") + 1;
  const where =
    phase === "upcoming"
      ? startsIn(circle.period, today)
      : phase === "ended"
        ? "ended"
        : `day ${day} of ${days}`;
  return `${label(circle.period)} · ${rhythmLabel(circle.rhythm, circle.weekday)} · ${where}`;
};

/**
 * A goal circle (mockups: CirclePage): its name and days in the title bar, "how's it
 * going?" when it's asked today, everyone in it (a mood in a bubble over their avatar,
 * their own label, the % of their limit against today's pace, on track or not), and the
 * talk: messages, check-ins and cheers with reactions, oldest first, with a composer.
 * Tapping someone else cheers them on. Before its first day the circle says when it
 * starts: the talk is open, but there's nothing to measure, check in on or cheer yet.
 */
export const CirclePageView = ({
  circle,
  members,
  messages,
  profiles,
  me,
  today,
  timezone,
  busy,
  onSay,
  onReact,
  onOpenMessage,
  onOpenMenu,
  onCheer,
  isBlocked = () => false,
  myGoal,
}: CirclePageViewProps) => {
  const { prefs, formatDate, formatShortDate, formatTime } = useDateFormat();
  const label = (p: Circle["period"]) => periodLabel(p, today, prefs);
  const pace = circlePace(circle.period, today);
  const phase = circlePhase(circle.period, today);
  const running = phase === "running";
  const upcoming = phase === "upcoming";
  const others = members.some((m) => m.userDocId !== me.userDocId);
  const moods = useMemo(() => latestMoods(messages ?? [], timezone), [messages, timezone]);
  const due =
    !!messages &&
    checkInDue(circle, today) &&
    !checkedInOn(messages, me.userDocId, today, timezone);
  const nameOf = (id: string) => (id === me.userDocId ? "you" : (profileName(profiles, id) ?? "…"));
  // Reactions are keyed by uid; names go by user doc id. Someone who's left reads "someone".
  const nameByUid = (uid: string) => {
    const member = members.find((m) => m.uid === uid);
    return member ? nameOf(member.userDocId) : "someone";
  };
  const ordered = [...members].sort(
    (a, b) =>
      Number(b.userDocId === me.userDocId) - Number(a.userDocId === me.userDocId) ||
      circle.members.indexOf(a.userDocId) - circle.members.indexOf(b.userDocId),
  );
  const dayWord = (day: string) =>
    day === today
      ? "today"
      : day === dayjs(today).subtract(1, "day").format("YYYY-MM-DD")
        ? "yesterday"
        : formatShortDate(dayjs(day)).toLowerCase();
  const moodWords = (m: LatestMood | undefined) =>
    m ? `${MOODS[m.mood].word}, ${m.day ? dayWord(m.day) : "today"}` : "no word yet";
  const feed = useMemo(
    () => (messages?.length ? feedItems(messages, timezone, today) : []),
    [messages, timezone, today],
  );
  const last = feed.at(-1);
  const lastMessage = last?.kind === "message" ? last.message : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  const [viewing, setViewing] = useState<{
    url: string;
    who: string;
    message: CircleMessage;
  } | null>(null);
  // Your own message always brings you down to it; someone else's only if you're there.
  useStickToBottom(scroller, lastMessage?.id, lastMessage?.authorDocId === me.userDocId);

  return (
    <div className="Window CirclePage">
      <TitleBar
        title={<span className="keep-case">{circle.title}</span>}
        titleText={circle.title}
        meta={circleMeta(circle, today, label)}
      >
        <TitleBar.Action label="circle menu" glyph="⋯" onClick={onOpenMenu} />
      </TitleBar>
      <p className="CirclePage__meta">{circleMeta(circle, today, label)}</p>

      {upcoming && (
        <StartsCard
          when={`${startsIn(circle.period, today)} · ${formatDate(dayjs(circle.period.start), { year: false }).toLowerCase()}`}
        />
      )}
      {due && <CheckInCard rhythm={circle.rhythm} busy={busy} onSay={onSay} />}

      <section aria-labelledby="circle-members">
        <SectionLabel
          id="circle-members"
          count={members.length}
          aside={running ? <span className="CirclePage__pace">pace today {pace}%</span> : undefined}
        >
          in it
        </SectionLabel>
        <ul className="CircleMembers">
          {ordered.map((m) => {
            const standing = memberStanding(m, circle.period, today);
            // The loaded talk first; past it (or once it's cleared), what the server kept.
            const mood =
              moods.get(m.userDocId) ??
              (m.lastCheckIn && MOODS[m.lastCheckIn.mood] ? m.lastCheckIn : undefined);
            const name = profileName(profiles, m.userDocId);
            const profile = profiles.profiles.get(m.userDocId);
            const isMe = m.userDocId === me.userDocId;
            const cheerable = running && !isMe;
            const Row = cheerable ? "button" : "div";
            return (
              <li
                key={m.userDocId}
                className={cx("CircleMember", { "CircleMember--over": standing.over })}
              >
                <Row
                  className={cx("CircleMember__row", { "CircleMember__row--cheer": cheerable })}
                  {...(cheerable
                    ? {
                        type: "button" as const,
                        onClick: () => onCheer(m.userDocId),
                        "aria-label": `cheer ${name ?? "them"} on: ${m.label}, ${standing.words}`,
                      }
                    : {})}
                >
                  <span className="CircleMember__who" aria-hidden="true">
                    <span
                      className={cx("CircleMember__bubble", {
                        "CircleMember__bubble--empty": !mood,
                      })}
                    >
                      {mood ? MOODS[mood.mood].face : ""}
                    </span>
                    <Avatar avatar={profile?.avatar} name={name} size={30} />
                  </span>
                  <span className="CircleMember__body">
                    <span className="CircleMember__top">
                      <span className="CircleMember__name">
                        <strong>
                          {name ?? "…"}
                          {isMe ? " (you)" : ""}
                        </strong>
                        {" · "}
                        <span className="keep-case">{m.label}</span>
                      </span>
                      <span className={cx("GoalRow__pct", { "GoalRow__pct--over": standing.over })}>
                        {standing.pct === null ? "" : `${standing.pct}%`}
                      </span>
                    </span>
                    {!upcoming && (
                      <span
                        className={cx("GoalRow__track", {
                          "GoalRow__track--over": standing.over,
                          "GoalRow__track--upcoming": !running && !m.outcome,
                        })}
                        aria-hidden="true"
                      >
                        <span
                          className="GoalRow__fill"
                          style={{ width: `${Math.min(100, standing.pct ?? 0)}%` }}
                        />
                        {running && !m.outcome && (
                          <span className="GoalRow__pace" style={{ left: `${pace}%` }} />
                        )}
                      </span>
                    )}
                    <span className="GoalRow__detail">
                      {upcoming ? "ready" : standing.words}
                      {mood || running ? ` · ${moodWords(mood)}` : ""}
                    </span>
                  </span>
                </Row>
                {isMe && myGoal && (
                  <Link to={myGoal.to} className="CircleMember__goal">
                    <span>your goal</span> {myGoal.sentence}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
        {running && others && <p className="CircleMembers__hint">Tap someone to cheer them on.</p>}
      </section>

      <section aria-labelledby="circle-talk" className="CircleTalk">
        <SectionLabel id="circle-talk">talk</SectionLabel>
        {messages === undefined ? (
          <p className="CircleTalk__empty">
            loading
            <LoadingDots label="" />
          </p>
        ) : circle.talkClearedAt ? (
          <p className="CircleTalk__empty">
            The talk was cleared a month after the circle ended. How everyone did stays above.
          </p>
        ) : messages.length === 0 ? (
          <p className="CircleTalk__empty">
            {upcoming
              ? "Nothing said yet. Say hello while you wait."
              : running && others
                ? "Nothing said yet. Say hello, or tap someone above to cheer them on."
                : "Nothing said yet. Say hello."}
          </p>
        ) : (
          <div
            ref={scroller}
            className="CircleTalk__scroll"
            tabIndex={0}
            role="region"
            aria-label="messages"
          >
            <ol className="CircleTalk__list">
              {feed.map((item) => {
                if (item.kind === "day") {
                  return (
                    <li key={item.key} className="CircleTalk__day">
                      {dayWord(item.day)}
                    </li>
                  );
                }
                const m = item.message;
                const mine = m.authorDocId === me.userDocId;
                const who = nameOf(m.authorDocId);
                const time = m.createdAt?.toMillis
                  ? formatTime(dayjs(m.createdAt.toMillis()).tz(timezone || undefined))
                  : "";
                const reactions = reactionList(m.reactions, me.uid);
                return (
                  <li
                    key={item.key}
                    className={cx("CircleMessage", `CircleMessage--${m.kind}`, {
                      "CircleMessage--mine": mine,
                      "CircleMessage--run": !item.showWho,
                    })}
                  >
                    <MaybeHidden hidden={!mine && isBlocked(m.authorDocId)}>
                      <button
                        type="button"
                        className="CircleMessage__open"
                        onClick={() => onOpenMessage(m)}
                        aria-label={`${who}'s message: react${mine ? " or delete" : ", cheer or report"}`}
                      >
                        {m.kind === "text" && (
                          <>
                            {item.showWho && (
                              <span className="CircleMessage__who">
                                {who} · {time}
                              </span>
                            )}
                            {m.text && <span className="CircleMessage__text">{m.text}</span>}
                          </>
                        )}
                        {m.kind === "checkIn" && m.mood && (
                          <>
                            <span className="CircleMessage__face" aria-hidden="true">
                              {MOODS[m.mood]?.face}
                            </span>
                            <span className="CircleMessage__checkIn">
                              <span>
                                <strong>{mine ? "you" : who}</strong> {mine ? "are" : "is"} feeling{" "}
                                {MOODS[m.mood]?.word ?? m.mood}
                              </span>
                              {m.text && <span className="CircleMessage__line">{m.text}</span>}
                            </span>
                          </>
                        )}
                        {m.kind === "cheer" && (
                          <span className="CircleMessage__cheer">
                            {who} cheered {m.to === "all" ? "everyone" : nameOf(m.to ?? "")}:{" "}
                            <em>{cheerWords(m.cheer)}</em>
                          </span>
                        )}
                      </button>
                      {m.kind === "text" && m.image && (
                        <TalkPhoto
                          photo={m.image}
                          who={who}
                          onView={(url) => setViewing({ url, who, message: m })}
                        />
                      )}
                      {reactions.length > 0 && (
                        <span className="CircleMessage__reactions">
                          {reactions.map((r) => {
                            const quick = REACTION_ICON[r.reaction];
                            const what = quick?.label ?? r.reaction;
                            const from = r.mine ? "you" : nameByUid(r.by);
                            return (
                              <button
                                key={r.by}
                                type="button"
                                aria-pressed={r.mine}
                                aria-label={
                                  r.mine ? `your ${what}: take it back` : `${what} from ${from}`
                                }
                                title={`${what} from ${from}`}
                                className="CircleMessage__reaction"
                                // Yours comes off; someone else's you join (or switch yours to).
                                onClick={() => onReact(m.id, r.mine ? null : r.reaction)}
                              >
                                {quick ? (
                                  <Icon type={quick.icon} size={16} />
                                ) : (
                                  <span aria-hidden="true">{r.reaction}</span>
                                )}
                              </button>
                            );
                          })}
                        </span>
                      )}
                    </MaybeHidden>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </section>

      {!circle.talkClearedAt && <Composer busy={busy} onSay={onSay} />}
      {viewing && (
        <Modal isOpen onClose={() => setViewing(null)} className="CirclePhotoSheet">
          <Modal.Header title={`${viewing.who === "you" ? "your" : `${viewing.who}'s`} photo`} />
          <Modal.Body>
            <img className="CirclePhotoSheet__img" src={viewing.url} alt="" />
          </Modal.Body>
          <Modal.Actions>
            <Button
              text={viewing.who === "you" ? "react or delete…" : "react or more…"}
              variant="secondary"
              size="md"
              onClick={() => {
                setViewing(null);
                onOpenMessage(viewing.message);
              }}
            />
          </Modal.Actions>
        </Modal>
      )}
    </div>
  );
};

/**
 * A photo in the talk, at its own shape from the start (so the talk doesn't jump as it
 * loads); tap for it full size. It's fetched only once it's near the talk's visible part,
 * so opening a long talk doesn't download every photo in it.
 */
const TalkPhoto = ({
  photo,
  who,
  onView,
}: {
  photo: CirclePhoto;
  who: string;
  onView: (url: string) => void;
}) => {
  const frame = useRef<HTMLButtonElement>(null);
  const near = useNearScreen(frame);
  const url = useCirclePhotoUrl(photo.path, near);
  if (url === "gone") return <span className="CircleMessage__photoGone">photo unavailable</span>;
  return (
    <button
      ref={frame}
      type="button"
      className="CircleMessage__photo"
      style={
        {
          aspectRatio: `${photo.width} / ${photo.height}`,
          "--photo-ratio": photo.width / photo.height,
        } as CSSProperties
      }
      disabled={!url}
      aria-busy={!url}
      onClick={() => url && onView(url)}
      aria-label={`${who === "you" ? "your" : `${who}'s`} photo, full size`}
    >
      {url && <img src={url} alt="" loading="lazy" decoding="async" />}
    </button>
  );
};

/** Before the first day: when it starts, and what's open until then. */
const StartsCard = ({ when }: { when: string }) => (
  <section className="StartsCard" aria-labelledby="circle-starts">
    <h2 id="circle-starts" className="StartsCard__when">
      {when}
    </h2>
    <p className="StartsCard__line">Talk's open now. Check-ins and cheers start on day one.</p>
  </section>
);

/** "how's it going?": five faces, a line if you like, post. */
const CheckInCard = ({
  rhythm,
  busy,
  onSay,
}: {
  rhythm: Circle["rhythm"];
  busy?: boolean;
  onSay: CirclePageViewProps["onSay"];
}) => {
  const [mood, setMood] = useState<CircleMood | null>(null);
  const [line, setLine] = useState("");
  const post = async (e: FormEvent) => {
    e.preventDefault();
    if (!mood || busy) return;
    await onSay({ kind: "checkIn", mood, text: line });
  };
  return (
    <form className="CheckInCard" onSubmit={post} aria-labelledby="circle-checkin">
      <h2 id="circle-checkin" className="CheckInCard__question">
        {checkInQuestion(rhythm)}
      </h2>
      <div role="radiogroup" aria-label="How it's going" className="CheckInCard__moods">
        {MOOD_ORDER.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mood === m}
            className="CheckInCard__mood"
            onClick={() => setMood(m)}
          >
            <strong aria-hidden="true">{MOODS[m].face}</strong>
            <span>{MOODS[m].word}</span>
          </button>
        ))}
      </div>
      <Field
        label="a line, if you like"
        value={line}
        maxLength={MAX_CIRCLE_MESSAGE}
        onChange={(e) => setLine(e.target.value)}
        autoComplete="off"
      />
      <button type="submit" className="CheckInCard__post" disabled={!mood || busy}>
        post
      </button>
    </form>
  );
};

/**
 * Whether `ref` has come within a screen's reach of the talk's scrolling box (or of the
 * page, outside one). Once true it stays true. Without IntersectionObserver, it's true.
 */
const useNearScreen = (ref: RefObject<HTMLElement | null>) => {
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { root: el.closest(".CircleTalk__scroll"), rootMargin: "300px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, near]);
  return near;
};

/** The line, a photo if you like, send. */
const Composer = ({ busy, onSay }: { busy?: boolean; onSay: CirclePageViewProps["onSay"] }) => {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const clean = text.trim();
  const ready = (!!clean || !!photo) && !busy && !sending;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSending(true);
    try {
      const sent = await onSay({
        kind: "text",
        ...(clean ? { text: clean } : {}),
        ...(photo ? { photo } : {}),
      });
      if (sent === false) return;
      setText("");
      setPhoto(null);
    } finally {
      setSending(false);
    }
  };
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setPhoto(file);
    // The same file again still counts as a pick.
    e.target.value = "";
  };
  return (
    <form className={cx("CircleComposer", { "CircleComposer--photo": !!preview })} onSubmit={send}>
      {preview && (
        <div className="CircleComposer__preview">
          <img src={preview} alt="the photo you're sending" />
          <button
            type="button"
            className="CircleComposer__unpick"
            aria-label="remove the photo"
            disabled={sending}
            onClick={() => setPhoto(null)}
          >
            ×
          </button>
        </div>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={pick}
      />
      <button
        type="button"
        className="CircleComposer__pick"
        aria-label={photo ? "choose a different photo" : "add a photo"}
        disabled={sending}
        onClick={() => picker.current?.click()}
      >
        <Icon type="photo" size={24} />
      </button>
      <input
        type="text"
        className="CircleComposer__input"
        aria-label="Message"
        placeholder="say something…"
        maxLength={MAX_CIRCLE_MESSAGE}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="CircleComposer__send" disabled={!ready}>
        {sending ? <LoadingDots label="sending" /> : "send"}
      </button>
    </form>
  );
};
