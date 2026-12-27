import { ReactNode } from "react";
import cx from "classnames";

import Avatar from "@/components/Avatar";
import ProfilePeek from "@/features/profile/ProfilePeek";
import { BubbleSpeaker } from "@/components/Bubble";
import TextButton from "@/components/TextButton";
import KnickKnack from "@/features/ledger/buddy/knickknacks/KnickKnack";
import {
  KNICK_KNACKS,
  KnickKnackId,
  withArticle,
} from "@/features/ledger/buddy/knickknacks/catalog";
import { FACES } from "@/features/ledger/buddy/faces";
import type { Profile } from "@/hooks/useProfiles";
import type { Currency } from "@/types/user";
import type { YearReview } from "@/types/yearReview";
import { formatAmount } from "@/utils/ledgerEntries";

import {
  daysIn,
  howOften,
  monthName,
  percent,
  shortDate,
  SlideId,
  SLIDE_MOTIFS,
  weekdaysName,
} from "./slides";

const MONTH_LETTERS = ["j", "f", "m", "a", "m", "j", "j", "a", "s", "o", "n", "d"];
const WEEKDAY_SHORT = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const CHART_COLOURS = ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5"];

const HEADINGS: Record<SlideId, (r: YearReview) => string> = {
  hello: (r) => `hello, ${r.year}`,
  total: () => "the total",
  months: () => "month by month",
  categories: () => "where it went",
  habit: () => "a little habit",
  rhythm: () => "your rhythm",
  days: () => "the year at a glance",
  big: () => "the big one",
  shelf: () => "your shelf",
  friends: () => "with friends",
  together: () => "together",
  finale: (r) => `that's ${r.year}`,
};

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const isKnickKnack = (item: string): item is KnickKnackId => item in KNICK_KNACKS;

const Buddy = ({ face, children }: { face: string; children: ReactNode }) => (
  <BubbleSpeaker className="YearReview__buddy" face={face}>
    {children}
  </BubbleSpeaker>
);

/** Bars on a baseline, the one that matters inverted (filled). No values: the text says. */
const Bars = ({
  values,
  labels,
  on,
  label,
}: {
  values: ReadonlyArray<number>;
  labels: ReadonlyArray<string>;
  on: number | null;
  label: string;
}) => {
  const max = Math.max(...values, 0);
  return (
    <div className="YearReview__chart" role="img" aria-label={label}>
      <div className="YearReview__bars">
        {values.map((v, i) => (
          <span
            key={i}
            className={cx("YearReview__bar", { "YearReview__bar--on": i === on })}
            style={{ height: `${max > 0 ? Math.max(0, v / max) * 100 : 0}%` }}
          />
        ))}
      </div>
      <div className="YearReview__barLabels" aria-hidden="true">
        {labels.map((l, i) => (
          <span key={i}>{l}</span>
        ))}
      </div>
    </div>
  );
};

type SlideBodyProps = {
  id: SlideId;
  review: YearReview;
  /** Friends' and log mates' public profiles, by users/ doc id (for avatars). */
  profiles: ReadonlyMap<string, Profile>;
  /** The finale's own ending: the share picker. */
  finale?: ReactNode;
  /** A slide that is also a share card: "share this", in the heading row. */
  onShare?: () => void;
};

/** One slide: its heading and knick-knack, then what it shows. */
export const SlideBody = ({ id, review: r, profiles, finale, onShare }: SlideBodyProps) => {
  const currency = (r.mainCurrency ?? "CAD") as Currency;
  const money = (n: number) => formatAmount(n, currency);
  const motif = SLIDE_MOTIFS[id];

  return (
    <section className={cx("YearReview__slide", `YearReview__slide--${id}`)} aria-live="polite">
      <div className="YearReview__head">
        <h3 className="YearReview__heading">{HEADINGS[id](r)}</h3>
        {onShare && (
          <TextButton className="YearReview__shareThis" onClick={onShare}>
            share this
          </TextButton>
        )}
        <span className="YearReview__motif" title={KNICK_KNACKS[motif].name}>
          <KnickKnack id={motif} size={32} />
        </span>
      </div>
      {BODIES[id]({ r, money, profiles, finale })}
    </section>
  );
};

type BodyArgs = {
  r: YearReview;
  money: (n: number) => string;
  profiles: ReadonlyMap<string, Profile>;
  finale?: ReactNode;
};

const BODIES: Record<SlideId, (args: BodyArgs) => ReactNode> = {
  hello: ({ r }) => (
    <>
      <p className="YearReview__face keep-case" aria-hidden="true">
        {FACES.delighted.resting[0]}
      </p>
      <p className="YearReview__big">{plural(r.daysLogged, "day")}</p>
      <p>
        {r.daysLogged > 0
          ? `you kept track of ${plural(r.daysLogged, "day")} this year${
              r.logsUsed > 1 ? `, across ${r.logsUsed} logs` : ""
            }. let's look back.`
          : "a quiet year in your logs. here's what there is."}
      </p>
    </>
  ),

  total: ({ r, money }) => {
    const [main, ...others] = r.totals.filter((t) => t.amount > 0);
    return (
      <>
        <p className="YearReview__muted">you spent</p>
        <p className="YearReview__big">
          {main ? formatAmount(main.amount, main.currency as Currency) : ""}
        </p>
        {others.length > 0 && (
          <p>
            and{" "}
            {others
              .map((t) => formatAmount(t.amount, t.currency as Currency))
              .join(", ")
              .replace(/, ([^,]*)$/, " and $1")}
            .
          </p>
        )}
        {main && main.currency === r.mainCurrency && r.fixedSpend > 0 && (
          <p className="YearReview__muted">{money(r.fixedSpend)} of it on fixed costs</p>
        )}
        <p className="YearReview__muted">
          {plural(r.entryCount, "entry", "entries")} · your own, in every log you're in
        </p>
        <Buddy face={FACES.happy.resting[2]}>
          every one of those was written down. that's the hard part.
        </Buddy>
      </>
    );
  },

  months: ({ r, money }) => (
    <>
      <Bars
        values={r.months}
        labels={MONTH_LETTERS}
        on={r.biggestMonth}
        label="spending month by month"
      />
      {r.biggestMonth != null && (
        <p>
          <strong>{monthName(r.biggestMonth)}</strong> was the big one:{" "}
          {money(r.months[r.biggestMonth])}.
          {r.quietestMonth != null && ` ${monthName(r.quietestMonth)} was the quietest.`}
        </p>
      )}
    </>
  ),

  categories: ({ r, money }) => {
    const [first, second] = r.topCategories;
    return (
      <>
        <ul className="YearReview__categories">
          {r.topCategories.map((c, i) => (
            <li key={c.key} className="YearReview__category">
              <span
                className="YearReview__swatch"
                style={{ background: `var(${CHART_COLOURS[i] ?? "--chart-rest"})` }}
              />
              <span className="YearReview__categoryName keep-case">
                {c.name}
                {c.logTitle && <span className="YearReview__muted"> · {c.logTitle}</span>}
              </span>
              <span className="YearReview__categoryAmount">
                {money(c.amount)} · {percent(c.share)}
              </span>
              <span className="YearReview__track">
                <span style={{ width: percent(c.share) }} />
              </span>
            </li>
          ))}
        </ul>
        {/* Cached reviews from before plan version 3 have no second list. */}
        {(r.categoriesWithFixed?.length ?? 0) > 0 ? (
          <div className="YearReview__withFixed">
            <p className="YearReview__withFixedTitle">
              with fixed costs too (plus {money(r.fixedSpend)})
            </p>
            <ul className="YearReview__categories">
              {r.categoriesWithFixed.map((c) => (
                <li key={c.key} className="YearReview__category">
                  <span className="YearReview__categoryName keep-case">
                    {c.name}
                    {c.fixed && " · fixed"}
                  </span>
                  <span className="YearReview__categoryAmount">
                    {money(c.amount)} · {percent(c.share)}
                  </span>
                  <span className="YearReview__track">
                    <span style={{ width: percent(c.share) }} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          r.fixedSpend > 0 && (
            <p className="YearReview__muted">plus {money(r.fixedSpend)} on fixed costs</p>
          )
        )}
        {first && (
          <Buddy face={FACES.happy.resting[0]}>
            <span className="keep-case">{first.name}</span> came first
            {second && (
              <>
                , then <span className="keep-case">{second.name}</span>
              </>
            )}
            .
          </Buddy>
        )}
      </>
    );
  },

  habit: ({ r }) => {
    const [top, ...rest] = r.habits;
    if (!top) return null;
    return (
      <>
        <p className="YearReview__big keep-case">“{top.term}”</p>
        <p>
          in <strong>{plural(top.count, "note")}</strong>. {howOften(top.count, daysIn(r.year))}.
        </p>
        {top.examples.length > 0 && (
          <p className="YearReview__muted keep-case">
            {top.examples.map((e) => `“${e}”`).join(" · ")}
          </p>
        )}
        {rest.length > 0 && (
          <p className="YearReview__muted">
            then{" "}
            {rest.map((h, i) => (
              <span key={h.term}>
                {i > 0 && " and "}
                <span className="keep-case">“{h.term}”</span> ({h.count})
              </span>
            ))}
            .
          </p>
        )}
        <Buddy face={FACES.happy.resting[1]}>i noticed. it's nice to have a thing.</Buddy>
      </>
    );
  },

  rhythm: ({ r }) => (
    <>
      <Bars
        values={r.weekdays}
        labels={WEEKDAY_SHORT}
        on={r.busiestWeekday}
        label="entries by day of the week"
      />
      <p>
        {r.busiestWeekday != null && (
          <>
            <strong>{weekdaysName(r.busiestWeekday)}</strong> were your busiest day.
          </>
        )}
        {r.weekendShare != null && (
          <>
            {" "}
            weekends took <strong>{percent(r.weekendShare)}</strong> of your spending.
          </>
        )}
      </p>
    </>
  ),

  days: ({ r }) => (
    <>
      <div className="YearReview__calendar" role="img" aria-label="each day of the year">
        {r.calendar.split("").map((c, i) => (
          <span
            key={i}
            className={cx({
              "YearReview__day--logged": c === "L",
              "YearReview__day--noSpend": c === "N",
            })}
          />
        ))}
      </div>
      <div className="YearReview__key" aria-hidden="true">
        <span>
          <span className="YearReview__keySwatch YearReview__day--logged" /> logged
        </span>
        <span>
          <span className="YearReview__keySwatch YearReview__day--noSpend" /> no-spend
        </span>
      </div>
      <p>
        {r.noSpendDays > 0 && (
          <>
            <strong>{plural(r.noSpendDays, "no-spend day")}</strong>
            {r.longestNoSpendRun > 1 && `, ${r.longestNoSpendRun} in a row at best`}.{" "}
          </>
        )}
        your longest logging run: <strong>{plural(r.longestLoggingRun, "day")}</strong>.
      </p>
    </>
  ),

  big: ({ r, money }) => {
    const e = r.biggestEntry;
    if (!e) return null;
    return (
      <>
        <p className="YearReview__muted">your biggest single spend</p>
        <p className="YearReview__big">{money(e.amount)}</p>
        <p>
          {e.note && <span className="keep-case">“{e.note}” · </span>}
          <span className="keep-case">{e.category}</span> · {shortDate(e.date)}
        </p>
        <Buddy face={FACES.delighted.resting[2]}>worth it, i hope!</Buddy>
      </>
    );
  },

  shelf: ({ r }) => {
    const items = r.knickKnacks.items.filter(isKnickKnack);
    const rarest = r.knickKnacks.rarest;
    return (
      <>
        <ul className="YearReview__shelf">
          {items.map((item) => (
            <li
              key={item}
              className={cx("YearReview__tile", {
                "YearReview__tile--rarest": item === rarest?.item,
              })}
            >
              <KnickKnack id={item} size={32} />
              <span>{KNICK_KNACKS[item].name}</span>
              {item === rarest?.item && <span className="YearReview__tag">rarest</span>}
            </li>
          ))}
        </ul>
        <p>
          <strong>{plural(r.knickKnacks.found, "find")}</strong>,{" "}
          {plural(r.knickKnacks.kinds, "kind")}.
          {rarest && isKnickKnack(rarest.item) && (
            <> the rarest: {withArticle(KNICK_KNACKS[rarest.item].name)}.</>
          )}
        </p>
      </>
    );
  },

  friends: ({ r, profiles }) => {
    const k = r.knickKnacks;
    const bits = [
      k.giftsGiven > 0 && `you gave ${plural(k.giftsGiven, "gift")}`,
      k.giftsReceived > 0 && `unwrapped ${k.giftsReceived}`,
      r.posts.count > 0 &&
        (r.posts.reactionsReceived > 0
          ? `your ${plural(r.posts.count, "post")} got ${plural(r.posts.reactionsReceived, "reaction")}`
          : `you wrote ${plural(r.posts.count, "post")}`),
    ].filter(Boolean);
    return (
      <>
        {r.friends.length > 0 && (
          <ul className="YearReview__mosaic" aria-label="your friends">
            {r.friends.map((f) => {
              const p = profiles.get(f.id);
              return (
                <li key={f.id} className={cx({ "YearReview__friend--new": f.isNew })}>
                  <ProfilePeek userDocId={f.id} name={p?.displayName}>
                    <Avatar avatar={p?.avatar} name={p?.displayName} size={30} />
                  </ProfilePeek>
                  {f.isNew && <span className="YearReview__tag">new</span>}
                </li>
              );
            })}
          </ul>
        )}
        {r.friendCount > 0 && (
          <p>
            <strong>{plural(r.friendCount, "friend")}</strong> by the end of the year
            {r.friendsMade > 0 && (
              <>
                , <strong>{r.friendsMade} new</strong>
              </>
            )}
            .
          </p>
        )}
        {bits.length > 0 && <p>{bits.join("; ")}.</p>}
        {k.giftsGiven > k.giftsReceived && (
          <Buddy face={FACES.delighted.resting[0]}>
            you gave more than you got. very generous.
          </Buddy>
        )}
      </>
    );
  },

  together: ({ r, profiles }) => {
    const [log, next] = r.sharedLogs;
    if (!log) return null;
    const share = log.entries > 0 ? log.mine / log.entries : 0;
    const others = log.memberCount - 1;
    return (
      <>
        <ul className="YearReview__mosaic" aria-label="who else is in it">
          {log.memberIds.map((id) => {
            const p = profiles.get(id);
            return (
              <li key={id}>
                <ProfilePeek userDocId={id} name={p?.displayName}>
                  <Avatar avatar={p?.avatar} name={p?.displayName} size={30} />
                </ProfilePeek>
              </li>
            );
          })}
          <li className="YearReview__you">you</li>
        </ul>
        <p className="YearReview__big">{plural(log.entries, "entry", "entries")}</p>
        <p>
          you and {plural(others, "other")} kept <strong className="keep-case">{log.title}</strong>{" "}
          going. <strong>{log.mine.toLocaleString("en-US")}</strong> of those were yours.
        </p>
        <div className="YearReview__split" role="img" aria-label={`${percent(share)} yours`}>
          <span style={{ width: percent(share) }} />
        </div>
        <div className="YearReview__key" aria-hidden="true">
          <span>
            <span className="YearReview__keySwatch YearReview__day--logged" /> you ·{" "}
            {percent(share)}
          </span>
          <span>
            <span className="YearReview__keySwatch YearReview__split--others" /> the others
          </span>
        </div>
        {next && (
          <p className="YearReview__muted">
            and <span className="keep-case">{next.title}</span>:{" "}
            {plural(next.entries, "entry", "entries")}, {next.mine.toLocaleString("en-US")} of them
            yours.
          </p>
        )}
      </>
    );
  },

  finale: ({ r, finale }) => (
    <>
      <p className="YearReview__face keep-case" aria-hidden="true">
        {FACES.happy.click[0]}
      </p>
      <p>thanks for keeping track with me. see you in {r.year + 1}!</p>
      {finale}
    </>
  ),
};

export default SlideBody;
