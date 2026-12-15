import { useMemo, createContext, useContext, ReactNode } from "react";
import dayjs from "dayjs";

import { Currency, Group, LogPost } from "@/types/user";
import { FullUserData } from "@/hooks/useGetGroupUsers";
import PostPreview from "./PostPreview";
import { postAmountIn, postAmounts } from "@/utils/postAmounts";
import { formatDate } from "@/utils/dateFormat";
import { isBeforeLogEnd } from "@/utils/groupBoundaries";
import { inZone } from "@/utils/timezone";
import { countNoSpendDays, DayPost, formatDayCount, NoSpendDays } from "./noSpendDays";

interface SpendingData {
  totalSpent: Map<Currency, number>;
  expensiveWeek: Map<Currency, { week: string; amount: number }>;
  expensiveDay: Map<Currency, { day: string; amount: number; posts: LogPost[] }>;
  // New analytics
  weeklyAverages: Map<Currency, number>;
  dailyAverages: Map<Currency, number>;
  weekendVsWeekdayDiff: Map<
    Currency,
    { weekendAvg: number; weekdayAvg: number; difference: number }
  >;
  /** Every currency together, each author's days on their own (noSpendDays.ts). */
  noSpend: NoSpendDays;
  totalDaysInPeriod: number;
  group: Group;
  // When set, currency-specific cards show only this currency (the toggled one).
  activeCurrency: Currency | null;
}

// New interface for group-wide analytics (passed from parent)
interface GroupAnalytics {
  currencyPercentiles: Map<Currency, { p25: number; p50: number; p75: number }>;
}

const SpendingContext = createContext<SpendingData | null>(null);

const useSpendingData = () => {
  const context = useContext(SpendingContext);
  if (!context) {
    throw new Error("Spending components must be used within SpendingInsights");
  }
  return context;
};

interface SpendingInsightsProps {
  user: Partial<FullUserData>;
  logPosts: Array<LogPost>;
  group: Group;
  groupAnalytics?: GroupAnalytics; // Optional for now, for low-spender detection
  currency?: Currency | null; // when set, cards show only this currency
  children: ReactNode;
}

const SpendingInsights = ({ user, logPosts, group, currency, children }: SpendingInsightsProps) => {
  const spendingData = useMemo(() => {
    const hasCachedAnalytics = group.analytics?.isCalculated;
    const postsMetadata = group.analytics?.posts;

    const pinnedPostId = user?.pinnedPosts?.[group.id]?.pinnedPost;

    const groupStartDate = dayjs(group.start.seconds * 1000);
    const groupEndDate = dayjs(group.end.seconds * 1000);
    const totalDaysInPeriod = groupEndDate.diff(groupStartDate, "day") + 1; // +1 to include both start and end dates

    const legitimatePosts = logPosts.filter((log) => {
      const postDate = dayjs(log.postDate.seconds * 1000);
      const isNotPinnedPost = pinnedPostId ? log.id !== pinnedPostId : true;

      return (
        isBeforeLogEnd(postDate, group) &&
        !postDate.isBefore(groupStartDate, "day") &&
        isNotPinnedPost
      );
    });

    const totalSpent = new Map<Currency, number>();
    const weeklyTotals = new Map<
      string,
      { currencyMap: Map<Currency, number>; date: dayjs.Dayjs }
    >();
    const dailyTotals = new Map<
      string,
      { currencyMap: Map<Currency, number>; date: dayjs.Dayjs; posts: LogPost[] }
    >();

    // New: Weekend vs weekday tracking
    const weekendTotals = new Map<Currency, { totalAmount: number; dayCount: number }>();
    const weekdayTotals = new Map<Currency, { totalAmount: number; dayCount: number }>();
    const dayPosts: DayPost[] = [];

    legitimatePosts.forEach((log) => {
      let postDate: dayjs.Dayjs;
      if (hasCachedAnalytics && postsMetadata?.[log.id]?.postTimezone) {
        // Use the timezone from cached analytics
        const timezone = postsMetadata[log.id].postTimezone;
        postDate = inZone(log.postDate.seconds * 1000, timezone);
      } else {
        // Fallback to current behavior (browser timezone)
        postDate = dayjs(log.postDate.seconds * 1000);
      }

      const logPost = log;
      const amounts = Object.entries(postAmounts(logPost)) as [Currency, number][];

      // Generate keys for grouping - Monday as day 0
      const dayOfWeek = postDate.day() === 0 ? 6 : postDate.day() - 1; // Convert Sunday=0 to Sunday=6, others shift down by 1
      const mondayOfWeek = postDate.subtract(dayOfWeek, "day");
      const weekKey = mondayOfWeek.format("YYYY-MM-DD"); // Use Monday's date as week key
      const dayKey = postDate.format("YYYY-MM-DD");
      dayPosts.push({
        authorId: log.author?.id ?? "",
        dayKey,
        amounts: Object.fromEntries(amounts),
      });

      if (!weeklyTotals.has(weekKey)) {
        weeklyTotals.set(weekKey, {
          currencyMap: new Map<Currency, number>(),
          date: mondayOfWeek,
        });
      }
      if (!dailyTotals.has(dayKey)) {
        dailyTotals.set(dayKey, {
          currencyMap: new Map<Currency, number>(),
          date: postDate,
          posts: [],
        });
      }
      const weekData = weeklyTotals.get(weekKey)!;
      const dayData = dailyTotals.get(dayKey)!;
      dayData.posts = [...dayData.posts, logPost];

      // A multi-currency post counts towards each of its currencies.
      for (const [currency, amount] of amounts) {
        totalSpent.set(currency, (totalSpent.get(currency) || 0) + amount);
        weekData.currencyMap.set(currency, (weekData.currencyMap.get(currency) || 0) + amount);
        dayData.currencyMap.set(currency, (dayData.currencyMap.get(currency) || 0) + amount);
      }
    });

    // After processing all transactions, finalize weekend/weekday totals by day
    for (const [, dayData] of dailyTotals) {
      const isWeekend = dayData.date.day() === 0 || dayData.date.day() === 6;
      const targetMap = isWeekend ? weekendTotals : weekdayTotals;

      for (const [currency, dayAmount] of dayData.currencyMap) {
        if (!targetMap.has(currency)) {
          targetMap.set(currency, { totalAmount: 0, dayCount: 0 });
        }
        const currencyData = targetMap.get(currency)!;
        currencyData.totalAmount += dayAmount;
        // Each day counts once per currency, however many posts it holds.
        currencyData.dayCount += 1;
      }
    }

    // Find most expensive week per currency (existing logic)
    const expensiveWeek = new Map<Currency, { week: string; amount: number }>();
    for (const [, weekData] of weeklyTotals) {
      const weekStart = weekData.date;
      const weekEnd = weekStart.add(6, "day");
      const weekRange = `${formatDate(weekStart)} to ${formatDate(weekEnd)}`;

      for (const [currency, amount] of weekData.currencyMap) {
        const current = expensiveWeek.get(currency);
        if (!current || amount > current.amount) {
          expensiveWeek.set(currency, { week: weekRange, amount });
        }
      }
    }

    // Find most expensive day per currency (existing logic)
    const expensiveDay = new Map<Currency, { day: string; amount: number; posts: LogPost[] }>();
    for (const [, dayData] of dailyTotals) {
      const dayFormatted = formatDate(dayData.date);

      for (const [currency, amount] of dayData.currencyMap) {
        const current = expensiveDay.get(currency);
        if (!current || amount > current.amount) {
          expensiveDay.set(currency, { day: dayFormatted, amount, posts: dayData.posts });
        }
      }
    }

    // New: Calculate averages
    const weeklyAverages = new Map<Currency, number>();
    const dailyAverages = new Map<Currency, number>();
    const weekendVsWeekdayDiff = new Map<
      Currency,
      { weekendAvg: number; weekdayAvg: number; difference: number }
    >();

    // Get unique currencies
    const currencies = new Set(totalSpent.keys());

    currencies.forEach((currency) => {
      const total = totalSpent.get(currency) || 0;
      const weekCount = new Set(weeklyTotals.keys()).size;
      const dayCount = dailyTotals.size > 0 ? totalDaysInPeriod : 0;

      // Weekly average
      if (weekCount > 0) {
        weeklyAverages.set(currency, total / weekCount);
      }

      // Daily average
      if (dayCount > 0) {
        dailyAverages.set(currency, total / dayCount);
      }

      // Weekend vs weekday comparison
      const weekendData = weekendTotals.get(currency);
      const weekdayData = weekdayTotals.get(currency);

      if (weekendData && weekdayData && weekendData.dayCount > 0 && weekdayData.dayCount > 0) {
        const weekendAvg = weekendData.totalAmount / weekendData.dayCount;
        const weekdayAvg = weekdayData.totalAmount / weekdayData.dayCount;
        const difference = weekendAvg - weekdayAvg;

        weekendVsWeekdayDiff.set(currency, {
          weekendAvg,
          weekdayAvg,
          difference,
        });
      }
    });

    const noSpend = countNoSpendDays(dayPosts, totalDaysInPeriod);

    return {
      totalSpent,
      expensiveWeek,
      expensiveDay,
      weeklyAverages,
      dailyAverages,
      weekendVsWeekdayDiff,
      noSpend,
      totalDaysInPeriod,
      group,
    };
  }, [logPosts, group]);

  // Merge the toggled currency in outside the heavy memo so switching currency
  // doesn't recompute the aggregation.
  const contextValue = useMemo(
    () => ({ ...spendingData, activeCurrency: currency ?? null }),
    [spendingData, currency],
  );

  return <SpendingContext.Provider value={contextValue}>{children}</SpendingContext.Provider>;
};

// Keeps only entries for the toggled currency; shows all when none is set.
const currencyFilter =
  (activeCurrency: Currency | null) =>
  <T,>([currency]: [Currency, T]) =>
    !activeCurrency || currency === activeCurrency;

// Existing components (unchanged)
const TotalText = ({ children }: { children: ReactNode }) => {
  const { totalSpent, group } = useSpendingData();

  return (
    <div className="LogsSummary__bubble">
      <div>
        {children}{" "}
        <span className="LogsSummary__highlight">
          {[...totalSpent.entries()]
            .filter(([, value]) => value > 0)
            .map(
              ([currency, value]) =>
                `${value.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`,
            )
            .join(", ")}
        </span>
        <span>
          {" "}
          in total over the period of {formatDate(dayjs(group.start.seconds * 1000))} to{" "}
          {formatDate(dayjs(group.end.seconds * 1000))}
        </span>
      </div>
    </div>
  );
};

const WeekText = ({ children }: { children: ReactNode }) => {
  const { expensiveWeek } = useSpendingData();

  return (
    <div className="LogsSummary__bubble">
      {(() => {
        const expensiveWeeks = [...expensiveWeek.entries()].filter(([, value]) => value.amount > 0);

        if (expensiveWeeks.length === 1) {
          return (
            <div>
              {children}{" "}
              <span className="LogsSummary__highlight">
                {expensiveWeeks.map(
                  ([currency, value]) =>
                    `${value.week} (${value.amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency})`,
                )}
              </span>
            </div>
          );
        } else {
          return (
            <>
              <div>{children}...</div>
              <ul className="LogsSummary__List">
                {expensiveWeeks.map(([currency, value]) => (
                  <li
                    key={`w-${currency}__${value.amount}`}
                  >{`${value.week} (${value.amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency})`}</li>
                ))}
              </ul>
            </>
          );
        }
      })()}
    </div>
  );
};

const DayText = ({
  children,
  showPosts = true,
  showAuthors = false,
  showMultipleDays = false,
}: {
  children: ReactNode;
  showPosts?: boolean;
  showAuthors?: boolean;
  showMultipleDays?: boolean;
}) => {
  const { expensiveDay } = useSpendingData();

  return (
    <div className="LogsSummary__bubble">
      {(() => {
        const expensiveDays = [...expensiveDay.entries()].filter(([, value]) => value.amount > 0);

        if (expensiveDays.length === 1) {
          return (
            <div>
              {children}{" "}
              <span className="LogsSummary__highlight">
                {expensiveDays.map(
                  ([currency, value]) =>
                    `${value.day} (${value.amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency})`,
                )}
              </span>
            </div>
          );
        } else {
          return (
            <>
              <div>{children}...</div>
              <ul className="LogsSummary__List">
                {expensiveDays.map(([currency, value]) => (
                  <li
                    key={`d-${currency}__${value.amount}`}
                  >{`${value.day} (${value.amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency})`}</li>
                ))}
              </ul>
            </>
          );
        }
      })()}

      {showPosts && (
        <>
          <div>
            <span>Some posts from then...</span>
          </div>

          <div className="LogsSummary__ScrollList">
            {(() => {
              // Find the single most expensive day across all currencies
              const expensiveEntries = [...expensiveDay.entries()].filter(
                ([, value]) => value.amount > 0,
              );

              if (expensiveEntries.length === 0) return null;

              const mostExpensiveEntry = expensiveEntries.reduce((max, current) =>
                current[1].amount > max[1].amount ? current : max,
              );

              const someExpensivePosts = expensiveEntries
                .map((x) => x[1].posts)
                .flat()
                .filter((x) => Object.values(postAmounts(x)).some((a) => a > 0));

              // Get posts to display (either from multiple days or single most expensive day)
              const postsToShow = showMultipleDays
                ? someExpensivePosts
                : mostExpensiveEntry[1].posts;

              // Group posts by currency to handle comparison properly
              const postsByCurrency = new Map<Currency, LogPost[]>();
              // A multi-currency post joins each currency it spent in, so a post whose
              // larger spend is in its second currency still competes there.
              postsToShow.forEach((post) => {
                for (const [currency, amount] of Object.entries(postAmounts(post)) as [
                  Currency,
                  number,
                ][]) {
                  if (amount <= 0 && currency !== post.currency) continue;
                  if (!postsByCurrency.has(currency)) postsByCurrency.set(currency, []);
                  postsByCurrency.get(currency)!.push(post);
                }
              });

              // Get top posts per currency, then combine
              const topPostsPerCurrency: LogPost[] = [];
              const postsPerCurrency = Math.max(1, Math.floor(10 / postsByCurrency.size)); // Distribute the 10 slots

              // Ranked within each currency by the post's amount in it.
              postsByCurrency.forEach((currencyPosts, groupCurrency) => {
                // Remove duplicates within this currency
                const uniqueCurrencyPosts = currencyPosts.filter(
                  (post, index, array) => array.findIndex((p) => p.id === post.id) === index,
                );

                // Sort by amount within currency and take top N for this currency
                const topForCurrency = uniqueCurrencyPosts
                  .sort((a, b) => postAmountIn(b, groupCurrency) - postAmountIn(a, groupCurrency))
                  .slice(0, postsPerCurrency);

                // A post can top more than one of its currencies; show it once.
                topPostsPerCurrency.push(
                  ...topForCurrency.filter(
                    (p) => !topPostsPerCurrency.some((tp) => tp.id === p.id),
                  ),
                );
              });

              // If we have leftover slots, fill them with the next highest from any currency
              if (topPostsPerCurrency.length < 10) {
                const remainingPosts = postsToShow
                  .filter((post) => !topPostsPerCurrency.some((tp) => tp.id === post.id))
                  .filter(
                    (post, index, array) => array.findIndex((p) => p.id === post.id) === index,
                  ); // dedupe

                // Sort remaining posts by relative rank within their currency (their best
                // one, for a multi-currency post)
                const remainingWithRank = remainingPosts.map((post) => {
                  const percentiles = [...postsByCurrency.entries()]
                    .filter(([, posts]) => posts.some((p) => p.id === post.id))
                    .map(([currency, posts]) => {
                      const sorted = posts
                        .filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i)
                        .sort((a, b) => postAmountIn(b, currency) - postAmountIn(a, currency));
                      return sorted.findIndex((p) => p.id === post.id) / sorted.length;
                    });
                  return { post, percentile: Math.min(...percentiles, 1) };
                });

                const additionalPosts = remainingWithRank
                  .sort((a, b) => a.percentile - b.percentile) // Best rank/percentile first
                  .slice(0, 10 - topPostsPerCurrency.length)
                  .map((x) => x.post);

                topPostsPerCurrency.push(...additionalPosts);
              }

              const topExpensivePosts = topPostsPerCurrency;

              return topExpensivePosts.map((post) => (
                <PostPreview key={`PreviewPost__${post.id}`} post={post} showAuthor={showAuthors} />
              ));
            })()}
          </div>
        </>
      )}
    </div>
  );
};

const formatAveragesList = (entries: [Currency, number][]) =>
  entries
    .map(
      ([currency, avg]) =>
        `${avg.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`,
    )
    .join(", ");

// New components for the additional analytics
const AveragesText = ({
  children,
  perPersonDailyAverages,
  perPersonWeeklyAverages,
}: {
  children: ReactNode;
  // Only meaningful (and only passed) for the group's own combined view: without
  // these, "average" there means the whole group's combined spend per day/week,
  // which reads as a per-person figure unless labelled and paired with one.
  perPersonDailyAverages?: Map<Currency, number>;
  perPersonWeeklyAverages?: Map<Currency, number>;
}) => {
  const { weeklyAverages, dailyAverages, activeCurrency } = useSpendingData();

  const weekly = [...weeklyAverages.entries()].filter(currencyFilter(activeCurrency));
  const daily = [...dailyAverages.entries()].filter(currencyFilter(activeCurrency));

  const showPerPerson = !!(perPersonDailyAverages || perPersonWeeklyAverages);
  const perPersonWeekly = [...(perPersonWeeklyAverages ?? new Map()).entries()].filter(
    currencyFilter(activeCurrency),
  );
  const perPersonDaily = [...(perPersonDailyAverages ?? new Map()).entries()].filter(
    currencyFilter(activeCurrency),
  );

  return (
    <div className="LogsSummary__bubble">
      <div>{children}</div>

      {weekly.length > 0 && (
        <div>
          <strong>{showPerPerson ? "Group total — weekly averages:" : "Weekly averages:"}</strong>{" "}
          <span className="LogsSummary__highlight">{formatAveragesList(weekly)}</span>
        </div>
      )}

      {daily.length > 0 && (
        <div>
          <strong>{showPerPerson ? "Group total — daily averages:" : "Daily averages:"}</strong>{" "}
          <span className="LogsSummary__highlight">{formatAveragesList(daily)}</span>
        </div>
      )}

      {perPersonWeekly.length > 0 && (
        <div>
          <strong>Per person — weekly averages:</strong>{" "}
          <span className="LogsSummary__highlight">{formatAveragesList(perPersonWeekly)}</span>
        </div>
      )}

      {perPersonDaily.length > 0 && (
        <div>
          <strong>Per person — daily averages:</strong>{" "}
          <span className="LogsSummary__highlight">{formatAveragesList(perPersonDaily)}</span>
        </div>
      )}
    </div>
  );
};

const WeekendWeekdayText = ({ children }: { children: ReactNode }) => {
  const { weekendVsWeekdayDiff, activeCurrency } = useSpendingData();

  const entries = [...weekendVsWeekdayDiff.entries()].filter(currencyFilter(activeCurrency));
  if (entries.length === 0) return null;

  const num = (v: number) =>
    v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  return (
    <div className="LogsSummary__bubble">
      <div>{children}</div>

      {entries.map(([currency, data]) => (
        <div key={`weekend-weekday-${currency}`}>
          <strong>{currency}:</strong> weekend avg{" "}
          <span className="LogsSummary__highlight">{num(data.weekendAvg)}</span>, weekday avg{" "}
          <span className="LogsSummary__highlight">{num(data.weekdayAvg)}</span>
          {data.difference > 0 ? (
            <span>
              {" "}
              — <span className="LogsSummary__highlight">{num(data.difference)}</span> more on
              weekends
            </span>
          ) : data.difference < 0 ? (
            <span>
              {" "}
              — <span className="LogsSummary__highlight">
                {num(Math.abs(data.difference))}
              </span>{" "}
              more on weekdays
            </span>
          ) : (
            <span> — about the same</span>
          )}
        </div>
      ))}
    </div>
  );
};

const LowSpenderAlert = ({
  groupAnalytics,
  children,
}: {
  groupAnalytics?: GroupAnalytics;
  children: ReactNode;
}) => {
  const { dailyAverages, activeCurrency } = useSpendingData();

  if (!groupAnalytics) {
    return null; // Can't determine low spender status without group data
  }

  const lowSpenderCurrencies = [...dailyAverages.entries()]
    .filter(currencyFilter(activeCurrency))
    .filter(([currency, userAvg]) => {
      const percentiles = groupAnalytics.currencyPercentiles.get(currency);
      return percentiles && userAvg <= percentiles.p25;
    })
    .map(([currency]) => currency);

  if (lowSpenderCurrencies.length === 0) {
    return null;
  }

  return (
    <div className="LogsSummary__bubble LogsSummary__bubble--alert">
      <div>{children}</div>
      <div>
        You're amongst the <span className="LogsSummary__highlight">lowest spenders</span> in:{" "}
        <span className="LogsSummary__highlight">{lowSpenderCurrencies.join(", ")}</span>
      </div>
    </div>
  );
};

/**
 * No-spend days, every currency together, so the card doesn't follow the currency
 * toggle. One person's days as they are; a group's as the average member's.
 */
const NoSpendDaysText = ({ subject }: { subject: string }) => {
  const { noSpend, totalDaysInPeriod } = useSpendingData();
  const { noSpend: none, spent, noPost, members } = noSpend;
  const average = members > 1;
  const percentage = ((none / totalDaysInPeriod) * 100).toFixed(1);

  return (
    <div className="LogsSummary__bubble">
      <div>
        {average ? "Members" : subject} had <strong>no spending</strong> (in any currency) on{" "}
        <span className="LogsSummary__highlight">
          {formatDayCount(none)} of {totalDaysInPeriod} days ({percentage}%)
        </span>
        {average && " on average"}
        {none > 0 && (
          <span>{none === 1 ? " - great self-control!" : " - excellent spending discipline!"}</span>
        )}
      </div>
      <div>
        spent on {formatDayCount(spent)} · no post on {formatDayCount(noPost)}
      </div>
    </div>
  );
};

// Attach sub-components to main component
SpendingInsights.NoSpendDaysText = NoSpendDaysText;
SpendingInsights.TotalText = TotalText;
SpendingInsights.WeekText = WeekText;
SpendingInsights.DayText = DayText;
SpendingInsights.AveragesText = AveragesText;
SpendingInsights.WeekendWeekdayText = WeekendWeekdayText;
SpendingInsights.LowSpenderAlert = LowSpenderAlert;

export default SpendingInsights;
