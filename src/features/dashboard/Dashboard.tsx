import { useCurrentUser } from "@/contexts";
import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";
import TitleBar from "@/components/TitleBar";
import { useLogActivity } from "@/hooks/useLogActivity";
import { useLastMonthSummaries, useLedgerMonthSummaries } from "@/hooks/useLedgerMonthTotals";
import { Group } from "@/types/user";
import { Ledger } from "@/types/ledger";
import {
  arrangeDashboard,
  budgetFact,
  everydaySpent,
  groupTiming,
  mainCurrency,
  memberLabel,
  socialCardKind,
} from "@/utils/dashboard";
import { monthKeyOf, shiftMonth, todayInTz } from "@/utils/ledger";
import { needsLastMonth } from "@/utils/ledgerStats";
import { formatAmount, formatTotals } from "@/utils/ledgerEntries";
import { formatNewCount } from "@/utils/logActivity";
import BuddyAlerts from "@/features/ledger/buddy/BuddyAlerts";
import { homeReviewLogs } from "@/features/ledger/buddy/alertFinds";
import HomeYearReview from "@/features/yearReview/HomeYearReview";

import { DashboardFriends } from "./DashboardFriends";
import { DashboardGoals } from "./DashboardGoals";
import { KnickKnackDrawer } from "./KnickKnackDrawer";
import { LogCard, LogCardBadge, LogRow } from "./LogCard";

import "./Dashboard.scss";

type DashboardProps = {
  groups: ReadonlyArray<Group>;
  ledgers: ReadonlyArray<Ledger>;
};

/**
 * Home (2026-11 audit, S5): what's busy. Logs happening now are cards whose number is this
 * month's spending; new activity since your last visit gives a card its 4px frame and a
 * tag. A social log stays a card for a few days after it ends, its summary freshly open
 * (JUST_ENDED_DAYS). Coming up and recently ended are list rows. Friends are one row of avatars, and the
 * knick-knack drawer is a [-] disclosure on phones (open until folded). On wide screens it's
 * two rows of two columns: the logs (cards three to a row | coming up and recently ended),
 * then the drawer (open) | friends. In the markup the drawer comes last, so phones read
 * now · lists · friends · drawer. The lists column starts with your goals (DashboardGoals).
 */
export const Dashboard = ({ groups, ledgers }: DashboardProps) => {
  const { user } = useCurrentUser();
  const { now, upcoming, recent, pastCount } = arrangeDashboard({ groups, ledgers, user });
  const { activity } = useLogActivity({ groups, ledgers });

  const currentLedgers = now.flatMap((item) =>
    item.kind === "financial" ? [item.ledger, ...item.sublogs] : [],
  );
  const today = todayInTz(user?.timezone);
  const month = monthKeyOf(today);
  const summaries = useLedgerMonthSummaries(
    currentLedgers.map((l) => l.id),
    month,
  );
  // Last month too, but only for logs that set an unbudgeted fixed cost aside at what it
  // cost then (needsLastMonth), so Home's budget fact matches the log's own meter. Read
  // once a session, for at most LAST_MONTH_READ_LIMIT logs (useLastMonthSummaries).
  const needLastMonth = currentLedgers
    .filter((l) => needsLastMonth(l.categories ?? [], l.monthlyBudget))
    .map((l) => l.id);
  const previousSummaries = useLastMonthSummaries(needLastMonth, shiftMonth(month, -1));

  const badgeFor = (id: string, kind: "social" | "financial"): LogCardBadge | undefined => {
    const count = activity[id];
    if (!count) return undefined;
    return {
      label: formatNewCount(count, kind),
      count,
      icon: kind === "social" ? "notification" : "document",
    };
  };

  // This month's spending, "…" while it loads; nothing when it couldn't be read. Spent in
  // several currencies: the main one is the number, the rest go on a line under it.
  const spendingOf = (ledger: Ledger): { amount?: string; also?: string } => {
    const summary = summaries[ledger.id];
    if (summary === undefined) return { amount: "…" };
    if (summary === null) return {};
    const main = mainCurrency(ledger, summary.totals);
    const spent = summary.totals[main];
    if (spent === undefined) return { amount: formatTotals(summary.totals) || "nothing yet" };
    const rest = Object.fromEntries(
      Object.entries(summary.totals).filter(([currency]) => currency !== main),
    );
    return { amount: formatAmount(spent, main), also: formatTotals(rest) || undefined };
  };

  const ledgerCard = (ledger: Ledger) => {
    const members = ledger.memberUids?.length ?? 0;
    const summary = summaries[ledger.id];
    // Waiting on last month, as on this month: no figure rather than one that changes.
    // Past the read limit it never comes, so no figure at all rather than a different one.
    const previousLoading =
      needLastMonth.includes(ledger.id) && previousSummaries[ledger.id] === undefined;
    const budget =
      summary && !previousLoading
        ? budgetFact({
            ledger,
            month,
            today,
            ...summary,
            previous: previousSummaries[ledger.id],
          })
        : null;
    const { amount, also } = spendingOf(ledger);
    return (
      <LogCard
        key={ledger.id}
        to={`/l/${ledger.id}`}
        title={ledger.title}
        size="large"
        kind={members > 1 ? "financial · shared" : "financial"}
        amount={amount}
        also={also}
        fact={budget ?? memberLabel(members)}
        everyday={summary ? everydaySpent({ ledger, ...summary }) : null}
        badge={badgeFor(ledger.id, "financial")}
      />
    );
  };

  const seeAll = `see all ${pastCount} in my logs`;

  return (
    <div className="Dashboard Dashboard--home">
      <div className="Dashboard__top">
        <div className="Dashboard__title">
          <TitleBar title="home" />
        </div>
        {/* What's waiting for you, right under the title bar: the budget buddies' news
            (every tracked log, archived ones the person turned back on included), then
            the year in review in its season (every log: archived ones count toward it). */}
        <div className="Dashboard__news">
          <BuddyAlerts ledgers={homeReviewLogs(user, ledgers)} scope="home" />
          <HomeYearReview ledgerIds={ledgers.map((l) => l.id)} />
        </div>
      </div>
      <section className="Dashboard__section Dashboard__now" aria-labelledby="dashboard-now">
        <SectionLabel
          id="dashboard-now"
          aside={
            <SectionLabel.Action to="/create" withIcon>
              <Icon type="plus" size={16} />
              new log
            </SectionLabel.Action>
          }
        >
          now
        </SectionLabel>
        {now.length > 0 ? (
          <div className="Dashboard__cards">
            {now.map((item) =>
              item.kind === "social" ? (
                <LogCard
                  key={item.id}
                  to={`/g/${item.id}`}
                  title={item.group.title}
                  size="large"
                  kind={socialCardKind(item.group, user?.timezone)}
                  when={groupTiming(item.group, item.ended ? "past" : "ongoing", user?.timezone)}
                  fact={memberLabel(item.group.members?.length ?? 0)}
                  badge={badgeFor(item.id, "social")}
                />
              ) : item.sublogs.length > 0 ? (
                // A parent with its sublogs hung under it on a tree line.
                <div key={item.id} className="Dashboard__family">
                  {ledgerCard(item.ledger)}
                  <ul
                    className="Dashboard__family__kids"
                    aria-label={`${item.ledger.title}'s sublogs`}
                  >
                    {item.sublogs.map((sublog) => (
                      <li key={sublog.id} className="Dashboard__family__kid">
                        <LogRow
                          to={`/l/${sublog.id}`}
                          title={sublog.title}
                          detail={spendingOf(sublog).amount}
                          sublog
                          badge={badgeFor(sublog.id, "financial")?.label}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                ledgerCard(item.ledger)
              ),
            )}
          </div>
        ) : (
          <p className="Dashboard__empty">Nothing ongoing right now.</p>
        )}
      </section>

      <div className="Dashboard__lists">
        <DashboardGoals ledgers={ledgers} today={today} />
        {upcoming.length > 0 && (
          <section className="Dashboard__section" aria-labelledby="dashboard-upcoming">
            <SectionLabel id="dashboard-upcoming">coming up</SectionLabel>
            <div className="Dashboard__rows">
              {upcoming.map((group) => (
                <LogRow
                  key={group.id}
                  to={`/g/${group.id}`}
                  title={group.title}
                  detail={groupTiming(group, "upcoming", user?.timezone)}
                />
              ))}
            </div>
          </section>
        )}

        {/* Whenever anything has ended, even if it's all still up in "now" as just
              ended: the section keeps the way to the full history on /me. */}
        {pastCount > 0 && (
          <section className="Dashboard__section" aria-labelledby="dashboard-recent">
            <SectionLabel
              id="dashboard-recent"
              aside={
                <SectionLabel.Action to="/me#logs" withIcon aria-label={seeAll}>
                  <span className="Dashboard__seeAll" title={seeAll}>
                    <Icon type="folder" size={18} />
                    {pastCount}
                    <Icon type="caret" size={14} />
                  </span>
                </SectionLabel.Action>
              }
            >
              recently ended
            </SectionLabel>
            {recent.length > 0 ? (
              <div className="Dashboard__rows">
                {recent.map((group) => (
                  <LogRow
                    key={group.id}
                    to={`/g/${group.id}`}
                    title={group.title}
                    detail={groupTiming(group, "past", user?.timezone)}
                    past
                  />
                ))}
              </div>
            ) : (
              <p className="Dashboard__empty">Nothing else ended lately.</p>
            )}
          </section>
        )}
      </div>
      <div className="Dashboard__friends">
        <DashboardFriends />
      </div>

      <div className="Dashboard__drawer">
        <KnickKnackDrawer />
      </div>
    </div>
  );
};

export default Dashboard;
