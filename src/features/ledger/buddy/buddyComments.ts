import { BuddyFacts, BuddyState, DayFacts } from "./buddyMood";
import type { CheckIn } from "./buddyCheckIn";
import { BuddyMood } from "./faces";

/**
 * What the buddy says when clicked. Chatty and a bit vague on purpose: it rounds the
 * month into words ("about half the budget", "a couple of weeks left") rather than
 * quoting numbers.
 */

/** A line, or nothing when the facts it needs aren't there. */
type Line = (f: BuddyFacts) => string | null;

/** How much of the budget is gone, in words. */
export const shareInWords = (used: number): string => {
  if (used < 0.1) return "barely a nibble of";
  if (used < 0.2) return "a little bit of";
  if (used < 0.3) return "about a quarter of";
  if (used < 0.42) return "about a third of";
  if (used < 0.58) return "about half of";
  if (used < 0.72) return "a good chunk of";
  if (used < 0.9) return "most of";
  if (used <= 1) return "nearly all of";
  return "more than all of";
};

/** How much of the month is left, as a clause. */
export const daysLeftInWords = (days: number): string => {
  if (days <= 1) return "it's the last day of the month";
  if (days <= 4) return "there are just a few days left";
  if (days <= 9) return "there's about a week left";
  if (days <= 17) return "there are a couple of weeks left";
  return "there's lots of month left";
};

const used: Line = (f) =>
  f.hasBudget && typeof f.used === "number"
    ? `we've used ${shareInWords(f.used)} the budget, and ${daysLeftInWords(f.daysLeft)}.`
    : null;

const vsLastMonth: Line = (f) => {
  if (typeof f.change !== "number") return null;
  if (Math.abs(f.change) < 0.1) return "we're spending about the same as this time last month~";
  if (f.change > 0.3) return "we're spending quite a bit more than this time last month…";
  if (f.change > 0) return "a teeny bit more than this time last month, hmm.";
  if (f.change < -0.3) return "way less than this time last month!! so proud of us ♡";
  return "a little less than this time last month. nice!";
};

const overPace: Line = (f) =>
  f.hasBudget &&
  typeof f.projected === "number" &&
  typeof f.budget === "number" &&
  f.projected > f.budget
    ? "if we keep going like this, we'll run past the budget before the month's out…"
    : null;

const streak: Line = (f) =>
  f.noSpendDays >= 2 ? `${f.noSpendDays} whole days without spending! so zen ♡` : null;

const favourite: Line = (f) =>
  f.topCategory ? `${f.topCategory} seems to be our favourite thing this month, huh?` : null;

const noBudget: Line = (f) =>
  f.hasBudget ? null : "psst… we could set a budget in categories. i'd keep an eye on it for you!";

/** Budgeted and on course to land inside it. */
const landingInside: Line = (f) =>
  f.hasBudget &&
  typeof f.projected === "number" &&
  typeof f.budget === "number" &&
  f.projected <= f.budget
    ? "at this rate we'll land inside the budget, with a little room to spare ♪"
    : null;

/** Early in the month, when there's time for anything. */
const earlyDays: Line = (f) =>
  f.daysLeft > 17 ? "early days yet. plenty of month to keep things easy~" : null;

const LINES: Record<BuddyMood, Line[]> = {
  delighted: [
    (f) => (used(f) ? `${used(f)} we're doing amazing!!` : "we're doing amazing this month!!"),
    streak,
    vsLastMonth,
    () => "you're the best human. i might nap on the receipts out of sheer joy~",
    (f) => (f.hasBudget ? "the budget's so roomy this month, i could roll around in it~" : null),
    () => "this month is going beautifully. i'm framing it. *proud whiskers*",
    landingInside,
  ],
  happy: [
    (f) => (used(f) ? `${used(f)} right on track ♪` : "things are looking good this month ♪"),
    streak,
    vsLastMonth,
    () => "nice and steady. i approve! *purrs*",
    (f) =>
      f.daysLeft <= 9
        ? "the month's winding down and we're still comfy. lovely ♪"
        : "a good, calm month so far. i like calm months~",
    favourite,
    landingInside,
  ],
  content: [
    used,
    vsLastMonth,
    () => "everything's about where it should be. mrrp~",
    favourite,
    noBudget,
    earlyDays,
    landingInside,
    () => "not too fast, not too slow. the goldilocks of months~",
  ],
  wary: [
    (f) => (used(f) ? `hmm… ${used(f)}` : "hmm… things are moving a little quick."),
    overPace,
    favourite,
    () => "we're going a tiny bit fast. i'm watching… very closely.",
    noBudget,
    (f) =>
      f.daysLeft > 9
        ? "still plenty of month to even things out. a few quiet days would do it~"
        : null,
    (f) =>
      f.topCategory
        ? `${f.topCategory} is getting a lot of love this month… maybe a teeny bit less?`
        : null,
  ],
  worried: [
    overPace,
    (f) => (used(f) ? `${used(f)} that's a lot…` : vsLastMonth(f)),
    favourite,
    () => "maybe a quiet week or two? for me? (´・ω・`)",
    (f) =>
      f.daysLeft <= 9
        ? "not much month left, and not much budget either… we can do this, gently."
        : "i made a list of free things to do. it's mostly naps. (´・ω・`)",
    () => "one quiet day at a time. i'll be right here keeping count~",
  ],
  alarmed: [
    () => "we've gone over the budget!! my fur is standing on end!",
    (f) =>
      f.daysLeft > 1
        ? `over budget, and ${daysLeftInWords(f.daysLeft)}… we need a plan!`
        : "over budget… but the month's nearly over. fresh start soon?",
    favourite,
    () => "the budget got knocked right off the table. *hiss*",
    () => "deep breaths, human. over isn't the end. every quiet day still helps ♡",
    (f) =>
      f.daysLeft <= 4 ? "almost a new month… a fresh budget is just around the corner~" : null,
  ],
  idle: [
    () => "nothing logged this month yet. i'm just waiting here… patiently. ｼﾞｰ",
    noBudget,
    () => "a brand new month! no crumbs to chase yet~",
    () => "nothing yet… i've polished every receipt slot twice. ✧",
  ],
};

/**
 * The month lines in a shared log, whatever its mood: the totals are everyone's, so it
 * states them without judging (no "on track", no "too fast", no "vs last month"). Only
 * the person's own no-spend streak gets a cheer.
 */
export const SHARED_LINES: Line[] = [
  used,
  streak,
  favourite,
  () => "a shared log! i'm just counting crumbs here, no judging~",
  () => "everyone's receipts end up in my paws here. i keep them very tidy ♪",
  noBudget,
  () => "the more everyone logs, the clearer the picture. i love a clear picture ♪",
  (f) =>
    f.daysLeft <= 4 ? "the month's nearly done. i'll have everyone's totals tidied up~" : null,
];

/**
 * Lines about today rather than the month: today's spending against a usual day, yesterday,
 * the weekday, the time of day. Each one is in the pool only when it fits, so a day's
 * pool is its own handful.
 */
type DayLine = (d: DayFacts, f: BuddyFacts) => string | null;

const DAY_LINES: DayLine[] = [
  // Today, confirmed as a no-spend day.
  (d) => (d.noSpend ? "a no-spend day today ♡ i'm still purring about it" : null),
  (d) => (d.noSpend ? "today's a no-spend day. the wallet is having a lovely nap~" : null),

  // Nothing logged yet. Not the same as nothing spent, so it never praises this.
  (d) =>
    !d.noSpend && d.spending === "none" && d.partOfDay === "morning"
      ? "good morning! a brand new day, nothing logged yet ♪"
      : null,
  (d) =>
    !d.noSpend && d.spending === "none" && d.partOfDay === "morning"
      ? "a fresh day! the wallet's still yawning~"
      : null,
  (d) =>
    !d.noSpend && d.spending === "none" && d.partOfDay === "afternoon"
      ? "afternoon already, and nothing logged yet. a quiet one, or did something slip past us?"
      : null,
  (d) =>
    !d.noSpend && d.spending === "none" && d.partOfDay === "evening"
      ? "the log's been empty all day… if nothing got spent, tell me with “nothing spent today” ♡"
      : null,

  // Nothing here today, but spending in another of their logs: no no-spend day, and nothing
  // to judge (this log's usual isn't that log's).
  (d) =>
    d.spending === "elsewhere" && d.elsewhere
      ? `nothing here today, but i saw you logged in ${d.elsewhere}. i'm keeping count~`
      : null,
  // Only when the other log has no title to name.
  (d) =>
    d.spending === "elsewhere" && !d.elsewhere
      ? "a quiet day in this log. the spending went somewhere else ♪"
      : null,

  // Something logged today.
  (d) => (d.spending === "light" ? "today's been a light one so far ♪" : null),
  (d) => (d.spending === "light" ? "barely anything spent today. tiptoe, tiptoe~" : null),
  (d) =>
    d.spending === "light" && d.partOfDay === "evening"
      ? "a lighter day than usual. i'm counting that as a win ♡"
      : null,
  (d) => (d.spending === "usual" ? "a pretty normal day so far. steady paws~" : null),
  (d) =>
    d.spending === "usual" ? "today looks like most days. nothing to fuss about, mrrp." : null,
  (d) =>
    d.spending === "heavy"
      ? "today's been a big spending day, huh? hope it was something nice!"
      : null,
  (d) =>
    d.spending === "heavy"
      ? "oof, today's heavier than usual. a treat, or one of those chores?"
      : null,
  (d, f) =>
    d.spending === "heavy" && f.hasBudget
      ? "a big day today. maybe tomorrow can be a quiet one? (´・ω・`)"
      : null,
  (d) =>
    d.spending === "unknown" ? "some spending logged today. thanks for keeping me posted ♪" : null,

  // Today next to yesterday.
  (d) =>
    // An empty log isn't a calm day (it may be forgotten): only a light or confirmed one.
    d.yesterday === "heavy" && (d.spending === "light" || d.noSpend)
      ? "yesterday was a big one, but today's calm so far. nice balance~"
      : null,
  (d) =>
    d.yesterday === "heavy" && d.spending === "heavy"
      ? "two big days in a row… my whiskers are twitching."
      : null,
  (d) =>
    d.yesterday === "light" && d.spending !== "heavy"
      ? "yesterday was nice and light. shall we do it again? ♪"
      : null,

  // The weekday.
  (d) => (d.weekday === 1 ? "monday again. a fresh week of crumbs to count~" : null),
  (d) => (d.weekday === 3 ? "halfway through the week! *big stretch*" : null),
  (d) => (d.weekday === 5 ? "it's friday!! careful, weekends are sneaky with the wallet ♪" : null),
  (d) =>
    d.weekday === 0 || d.weekday === 6
      ? "weekend mode~ you have fun, i'll guard the receipts."
      : null,
  (d) =>
    d.weekday === 0 && d.partOfDay === "evening"
      ? "sunday evening… a cosy night in sounds nice, doesn't it?"
      : null,

  // Where in the month we are.
  (d) => (d.dayOfMonth === 1 ? "first day of the month! everything's fresh and shiny ✧" : null),
  (_, f) => (f.daysLeft <= 1 ? "last day of the month! let's finish it gently~" : null),
  (d) =>
    d.dayOfMonth === 15
      ? "halfway through the month already? time flies when you're counting crumbs."
      : null,

  // More about today's spending.
  (d) =>
    d.spending === "light" && d.partOfDay === "afternoon"
      ? "a light morning behind us. the afternoon's all yours~"
      : null,
  (d) =>
    d.spending === "usual" && d.partOfDay === "evening"
      ? "a regular sort of day, all written down. tidy work, human ♪"
      : null,
  (d) =>
    d.spending === "heavy" && d.partOfDay === "evening"
      ? "a big day, but it's all logged. that's the important part ♡"
      : null,
  (d) =>
    d.spending === "unknown" ? "i saw that entry! i have my paws on today's receipts~" : null,
  (d) =>
    d.spending === "heavy" && (d.yesterday === "light" || d.yesterday === "usual")
      ? "today jumped up a bit next to yesterday. all good, just noticing~"
      : null,
  (d) =>
    d.spending === "usual" && d.yesterday === "heavy"
      ? "back to a normal day after yesterday's big one. steady again ♪"
      : null,
  (d) =>
    d.spending === "light" && d.yesterday === "light"
      ? "two light days in a row! i think we're on a roll ♪"
      : null,

  // Today next to the month. Not in shared logs: the month's totals are everyone's.
  (d, f) =>
    !f.shared && d.spending === "heavy" && f.hasBudget && typeof f.used === "number" && f.used < 0.5
      ? "a big day, but the month's budget still has lots of room. no fuss~"
      : null,
  (d, f) =>
    !f.shared &&
    d.spending === "light" &&
    f.hasBudget &&
    typeof f.used === "number" &&
    f.used >= 0.9 &&
    f.used <= 1
      ? "a light day right when the budget's tight. perfect timing ♡"
      : null,
  (d, f) =>
    !f.shared && d.spending === "light" && typeof f.change === "number" && f.change > 0.1
      ? "this month's been running ahead of last, so a light day like this really helps ♪"
      : null,
  (d, f) =>
    !f.shared && d.spending === "heavy" && f.topCategory
      ? `a big day… was it ${f.topCategory} again? (=^･ω･^=)`
      : null,
  (d, f) =>
    !f.shared && d.weekday === 5 && f.hasBudget && typeof f.used === "number" && f.used > 0.72
      ? "friday, and the budget's looking a bit thin… a cosy weekend in?"
      : null,
  (d, f) =>
    !f.shared && d.weekday === 1 && typeof f.change === "number" && f.change < -0.1
      ? "a new week, and we're under last month so far. let's keep it gentle ♪"
      : null,
  (_, f) =>
    f.daysLeft > 1 && f.daysLeft <= 6
      ? "the month's last stretch! let's tiptoe to the finish line~"
      : null,
];

/** Today falls between two days of one month, both included. */
const between = (d: DayFacts, month: number, from: number, to: number) =>
  d.month === month && d.dayOfMonth >= from && d.dayOfMonth <= to;

/** The Friday after the fourth Thursday of November. */
const blackFriday = (d: DayFacts) => d.weekday === 5 && between(d, 11, 23, 29);
/** The Monday after it: late November, or the 1st or 2nd of December. */
const cyberMonday = (d: DayFacts) =>
  d.weekday === 1 && (between(d, 11, 26, 30) || between(d, 12, 1, 2));

/**
 * The calendar's spending seasons, by date alone, so everyone gets them with or without a
 * city saved. Nothing about the weather (December is summer down south), and nothing
 * that assumes which holidays someone keeps: the public ones come from LOCAL_LINES.
 */
const CALENDAR_LINES: DayLine[] = [
  // Halloween.
  (d) =>
    between(d, 10, 24, 30)
      ? "spooky season! the best costumes come out of the back of the closet~"
      : null,
  (d) =>
    between(d, 10, 24, 30) ? "halloween's coming… i'm guarding the candy budget. *hiss*" : null,
  (d) =>
    between(d, 10, 31, 31)
      ? "happy halloween! boo~ (the scariest thing here is the receipts)"
      : null,

  // Black Friday and Cyber Monday.
  (d) =>
    blackFriday(d) ? "black friday… a sale only counts if it was on the list already, mrrp." : null,
  (d) => (blackFriday(d) ? "so many deals today! the cheapest one is the one we skip ♡" : null),
  (d) => (cyberMonday(d) ? "cyber monday! sneaky little cart, isn't it? i'm watching~" : null),

  // The holiday season, up to the 24th.
  (d) =>
    between(d, 12, 1, 24)
      ? "the holiday season's here! gifts add up fast… a little list helps ♪"
      : null,
  (d) =>
    between(d, 12, 1, 24) ? "'tis the season of sneaky spending. i'm on receipt duty ♡" : null,
  (d) =>
    between(d, 12, 1, 24) ? "holiday season… the nicest presents are sometimes homemade~" : null,
  (d) =>
    between(d, 12, 15, 24)
      ? "the holidays are almost here! nearly done with the shopping? (=^･ω･^=)"
      : null,

  // Between the holidays and the new year.
  (d) =>
    between(d, 12, 25, 30)
      ? "the cosy bit between the holidays. leftovers are the best kind of free ♪"
      : null,
  (d) =>
    between(d, 12, 26, 30)
      ? "after-holiday sales everywhere… only if it was on the list, okay?"
      : null,
  (d) =>
    between(d, 12, 31, 31)
      ? "the last day of the year! thanks for counting crumbs with me ♡"
      : null,

  // The new year.
  (d) => (between(d, 1, 1, 1) ? "happy new year!! a whole fresh year of log ✧" : null),
  (d) =>
    between(d, 1, 2, 14)
      ? "january… the wallet's still recovering from the holidays. a gentle month?"
      : null,
  (d) => (between(d, 1, 2, 14) ? "new year, same receipts. i like it that way~" : null),

  // Valentine's Day.
  (d) =>
    between(d, 2, 7, 13)
      ? "valentine's day is coming up… sweet things don't have to be pricey ♡"
      : null,
  (d) =>
    between(d, 2, 7, 13)
      ? "valentine's week! a homemade card says more than a fancy dinner~"
      : null,
  (d) =>
    between(d, 2, 7, 13)
      ? "flowers, chocolates, reservations… valentine's sneaks up on the wallet!"
      : null,
  (d) =>
    between(d, 2, 14, 14) ? "happy valentine's day! i love you more than a tidy budget ♡" : null,
  (d) =>
    between(d, 2, 14, 14) ? "valentine's day! treat yourself kindly, budget included~" : null,
  (d) =>
    between(d, 2, 15, 15)
      ? "the day after valentine's… half-price chocolate is a real temptation (=^･ω･^=)"
      : null,
];

// Where they live: weather, holidays and the season (buddyLocal.ts). Only there when a
// city is saved and the setting is on; the weather and holidays only once they've loaded.
const today = (d: DayFacts) => d.local?.weather?.today;
const tomorrow = (d: DayFacts) => d.local?.weather?.tomorrow;
/** Talk about today's weather before the evening, and tomorrow's after. */
const daytime = (d: DayFacts) => d.partOfDay !== "evening";

const LOCAL_LINES: DayLine[] = [
  // Today's weather.
  (d) =>
    daytime(d) && today(d)?.sky === "rain"
      ? "rainy one today… delivery apps get extra sneaky on days like this~"
      : null,
  (d) =>
    daytime(d) && today(d)?.sky === "rain"
      ? "rain outside! a cosy day in is free and nice ♪"
      : null,
  (d) =>
    daytime(d) && today(d)?.sky === "storm"
      ? "stormy out there! let's stay in where it's dry (and cheap)."
      : null,
  (d) =>
    daytime(d) && today(d)?.sky === "snow"
      ? "snow today!! hot cocoa at home tastes better anyway~"
      : null,
  (d) =>
    daytime(d) && today(d)?.sky === "fog" ? "foggy out… even the shops look sleepy today." : null,
  (d) => {
    const w = today(d);
    return daytime(d) && w?.sky === "clear" && (w.temp === "mild" || w.temp === "warm")
      ? "sunny and lovely out! a walk is the best free treat ♪"
      : null;
  },
  (d) =>
    daytime(d) && today(d)?.temp === "hot"
      ? "it's a hot one! iced drinks add up fast… just saying (=^･ω･^=)"
      : null,
  (d) =>
    daytime(d) && today(d)?.temp === "freezing"
      ? "brrr, freezing out. a good day for leftovers and blankets~"
      : null,
  (d) => {
    const w = today(d);
    return daytime(d) && w?.temp === "cold" && !w.wet
      ? "chilly today. scarf on, wallet in pocket~"
      : null;
  },
  (d) => {
    const w = today(d);
    return daytime(d) && w?.sky === "cloudy" && !w.wet
      ? "a grey sort of day. good for tidying up the log, maybe?"
      : null;
  },

  // Tomorrow's, in the evening.
  (d) => {
    const w = tomorrow(d);
    return !daytime(d) && w?.wet && w.sky !== "snow"
      ? "rain tomorrow, says the sky… maybe pack a lunch and an umbrella?"
      : null;
  },
  (d) =>
    !daytime(d) && tomorrow(d)?.sky === "snow"
      ? "snow coming tomorrow! cocoa at home beats the café~"
      : null,
  (d) => {
    const w = tomorrow(d);
    return !daytime(d) && w?.sky === "clear" && (w.temp === "mild" || w.temp === "warm")
      ? "tomorrow looks sunny ♪ a free day out, maybe?"
      : null;
  },
  (d) =>
    !daytime(d) && tomorrow(d)?.temp === "hot"
      ? "tomorrow's going to be hot. fill a water bottle tonight?"
      : null,

  // Public holidays.
  (d) => {
    const name = d.local?.holiday?.today;
    return name ? `it's ${name} today! holidays are sneaky with the wallet~` : null;
  },
  (d) => {
    const name = d.local?.holiday?.today;
    return name ? `happy ${name}! enjoy it, i'll keep an eye on the budget ♡` : null;
  },
  (d) => {
    const name = d.local?.holiday?.tomorrow;
    return name && d.partOfDay !== "morning"
      ? `${name} tomorrow! a little budget for it might help~`
      : null;
  },

  // The season where they live.
  (d) => (d.season === "winter" ? "winter's here… cosy nights in are the cheapest kind ♡" : null),
  (d) => (d.season === "winter" ? "short days, long naps. very winter of us~" : null),
  (d) =>
    d.season === "spring"
      ? "spring! everything's blooming, including the urge to shop. careful~"
      : null,
  (d) => (d.season === "summer" ? "summer days! lots of free fun outside ♪" : null),
  (d) => (d.season === "summer" ? "long summer evenings… perfect for picnics, not patios~" : null),
  (d) => (d.season === "autumn" ? "autumn leaves! crunchy walks cost nothing~" : null),
];

const SLEEPY = ["zzz… mrrp? oh, it's you.", "five more minutes…", "*yawn* …you're up late."];

/** After bedtime, everything it says comes with a yawn first. */
const drowsy = (said: string, asleep: boolean, n: number): string =>
  asleep ? `${SLEEPY[n % SLEEPY.length]} ${said}` : said;

/** The lines about today that fit; none without day facts. */
export const dayLines = (facts: BuddyFacts): string[] => {
  const { day } = facts;
  if (!day) return [];
  return [...DAY_LINES, ...CALENDAR_LINES, ...LOCAL_LINES]
    .map((line) => line(day, facts))
    .filter((line): line is string => !!line);
};

/**
 * Stable for the day (seed), and moves to the next line on each click (nth). Clicks take
 * turns between today and the month, starting with today; when one has nothing to say,
 * the other fills in. Lines whose facts are missing are skipped.
 */
export const buddyComment = ({ mood, asleep, facts, seed }: BuddyState, nth = 0): string => {
  const lines = facts.shared && mood !== "idle" ? SHARED_LINES : LINES[mood];
  const month = lines.map((line) => line(facts)).filter((line): line is string => !!line);
  const day = dayLines(facts);
  const pool = !day.length || (nth % 2 === 1 && month.length) ? month : day;
  const turn = day.length && month.length ? Math.floor(nth / 2) : nth;
  const said = pool.length ? pool[(seed + turn) % pool.length] : "mrrp?";
  return drowsy(said, asleep, seed + nth);
};

/** What it says when it speaks up on its own in the evening. */
export const CHECK_IN_LINES: Record<CheckIn, readonly string[]> = {
  // Nothing logged isn't the same as nothing spent, so this asks rather than praises; a
  // confirmed no-spend day gets NO_SPEND_LINES instead.
  quiet: [
    "nothing logged today… was it a no-spend day? tell me with “nothing spent today” ♡",
    "quiet day so far! if nothing got spent, let me know with “nothing spent today”~",
    "no entries yet today. a no-spend day, or did something sneak past us? (=^･ω･^=)",
    "the log's been quiet today. tell me if it was a no-spend day and i'll do a little dance",
  ],
  light: [
    "today's been way lighter than usual. so proud of us ♡",
    "we spent hardly anything today compared to most days. nice!!",
    "such a light day! the budget is purring right along with me~",
    "way under our usual for a day. keep it up, human ♪",
  ],
};

/** What it says when showing off something it found. */
const FIND_TEASERS = [
  "i found something! wanna see? ♪",
  "psst… i found something for you. come look!",
  "look look!! i found a thing~",
];

/**
 * What it says when it has a find to show: a teaser only. Clicking the bubble opens the
 * reveal pop-up, which says what it is.
 */
export const buddyFindTeaser = ({ asleep, seed }: Pick<BuddyState, "asleep" | "seed">): string =>
  drowsy(FIND_TEASERS[seed % FIND_TEASERS.length], asleep, seed);

/** What it says when today's been confirmed as a no-spend day. */
export const NO_SPEND_LINES = [
  "a whole no-spend day! the wallet gets a day off ♡",
  "nothing spent today?? i'm so proud i could purr",
  "no-spend day! *happy tail swish*",
  "a no-spend day, just like that. you're amazing, human ♪",
] as const;

/** Stable for the day (seed). */
export const buddyNoSpendComment = ({
  asleep,
  seed,
}: Pick<BuddyState, "asleep" | "seed">): string =>
  drowsy(NO_SPEND_LINES[seed % NO_SPEND_LINES.length], asleep, seed);

/** Stable for the day (seed). */
export const buddyCheckInComment = (
  kind: CheckIn,
  { asleep, seed }: Pick<BuddyState, "asleep" | "seed">,
): string => {
  const lines = CHECK_IN_LINES[kind];
  return drowsy(lines[seed % lines.length], asleep, seed);
};

/**
 * What it says when asking to look back at last month (the 1st to the 3rd). `{month}` is
 * last month's name.
 */
export const REVIEW_LINES = [
  "{month}'s all wrapped up! want to look back at it together?",
  "a new month! shall we see how {month} went? ♪",
  "psst… {month} is done. wanna go over it with me? (=^･ω･^=)",
  "{month} is in the books! let's take a peek, then think about this month's budget~",
] as const;

/** Stable for the day (seed). */
export const buddyReviewComment = (
  month: string,
  { asleep, seed }: Pick<BuddyState, "asleep" | "seed">,
): string =>
  drowsy(REVIEW_LINES[seed % REVIEW_LINES.length].replace("{month}", month), asleep, seed);
