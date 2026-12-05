import { ART } from "@/features/ledger/buddy/knickknacks/art";
import { KNICK_KNACKS, withArticle } from "@/features/ledger/buddy/knickknacks/catalog";
import type { CardSpec } from "@/features/share/renderCard";
import { PieFigures, percentLabels } from "@/features/share/shareLines";
import type { Currency } from "@/types/user";
import type { YearReview } from "@/types/yearReview";
import { formatAmount } from "@/utils/ledgerEntries";
import type { PixelGrid } from "@/utils/pixelArt";

import {
  daysIn,
  howOften,
  monthName,
  percent,
  pickSlides,
  SHAREABLE,
  weekdaysName,
} from "./slides";

/**
 * The year's share cards: "everything" (all of it but the shelf), then one per shareable
 * slide. Percentages, counts and ratios: an amount only with the pie's "amounts" switch.
 */
export const YEAR_CARDS = [
  "everything",
  "categories",
  "months",
  "rhythm",
  "days",
  "habit",
  "shelf",
] as const;
export type YearCardKind = (typeof YEAR_CARDS)[number];

/** What each card is called in the picker. */
export const YEAR_CARD_NAMES: Record<YearCardKind, string> = {
  everything: "everything",
  categories: "where it went",
  months: "month by month",
  rhythm: "my week",
  days: "the year at a glance",
  habit: "a little habit",
  shelf: "my shelf",
};

/** Cards with a pie: they take the names and % | amounts options. */
export const PIE_CARDS: ReadonlySet<YearCardKind> = new Set(["everything", "categories"]);

/** Who's sharing, and the decorations: the same as on the other share cards. */
export type CardKeepsakes = Pick<CardSpec, "face" | "avatar" | "name" | "location" | "knickKnack">;

export type YearCardOptions = { showNames: boolean; figures: PieFigures };

/** The cards this year has something for, in YEAR_CARDS order. */
export const yearCardsFor = (review: YearReview): YearCardKind[] => {
  const slides = new Set(pickSlides(review));
  return YEAR_CARDS.filter((card) =>
    card === "everything"
      ? review.topCategories.length > 0
      : SHAREABLE.has(card) && slides.has(card),
  );
};

const MONTH_LETTERS = ["j", "f", "m", "a", "m", "j", "j", "a", "s", "o", "n", "d"];
const WEEKDAY_SHORT = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** The pie: the top `top` categories and "other", with percentages or amounts. */
const pie = (
  r: YearReview,
  top: number,
  { figures }: YearCardOptions,
): Pick<CardSpec, "slices" | "total"> => {
  const currency = (r.mainCurrency ?? "CAD") as Currency;
  // The shares are of the categories' spending, so the amounts and total are too.
  const total = r.categorySpend;
  const cats = r.topCategories.slice(0, top);
  const rest = Math.max(0, 1 - cats.reduce((sum, c) => sum + c.share, 0));
  const slices = [
    ...cats.map((c) => ({ id: c.key, name: c.name, share: c.share, amount: c.amount })),
    ...(rest >= 0.005 ? [{ id: "other", name: "other", share: rest, amount: rest * total }] : []),
  ];
  const percents = percentLabels(slices.map((s) => s.share));
  const amounts = figures === "amounts";
  return {
    slices: slices.map(({ id, name, share, amount }, i) => ({
      id,
      name,
      share,
      figure: amounts ? formatAmount(amount, currency) : percents[i],
    })),
    total: amounts ? formatAmount(total, currency) : null,
  };
};

const NO_PIE = { slices: [], total: null } as const;

/** days logged · no-spend days · busiest on saturdays (what there is of them). */
const smallStats = (r: YearReview) =>
  [
    r.daysLogged > 0 && count(r.daysLogged, "day") + " logged",
    r.noSpendDays > 0 && count(r.noSpendDays, "no-spend day"),
    r.busiestWeekday != null && `busiest on ${weekdaysName(r.busiestWeekday)}`,
  ]
    .filter(Boolean)
    .join(" · ");

/** The card for `kind`, from the review, as renderCard draws it. */
export const yearCardSpec = (
  kind: YearCardKind,
  r: YearReview,
  keepsakes: CardKeepsakes,
  options: YearCardOptions,
): CardSpec => {
  const base = {
    ...keepsakes,
    date: `${r.year} in review`,
    lines: [] as string[],
    pieTitle: "where it went",
    showNames: options.showNames,
    compact: true,
    ...NO_PIE,
  };
  const [habit] = r.habits;

  switch (kind) {
    case "everything":
      return {
        ...base,
        heading: `my ${r.year}`,
        ...pie(r, 4, options),
        extras: {
          bars: { values: r.months, labels: MONTH_LETTERS, on: r.biggestMonth },
          notes: habit ? [`“${habit.term}” in ${count(habit.count, "note")}`] : [],
          footnote: smallStats(r),
        },
      };
    case "categories":
      return {
        ...base,
        heading: `my ${r.year}`,
        compact: false,
        pieTitle: "where my money went",
        lines: [
          `${count(r.daysLogged, "day")} logged`,
          ...(r.noSpendDays > 0 ? [count(r.noSpendDays, "no-spend day")] : []),
        ],
        ...pie(r, 5, options),
        // The year layout, for its two-column key: names keep their room.
        extras: {},
      };
    case "months":
      return {
        ...base,
        heading: "month by month",
        extras: {
          bars: { values: r.months, labels: MONTH_LETTERS, on: r.biggestMonth },
          notes: [
            ...(r.biggestMonth != null ? [`${monthName(r.biggestMonth)} was my big month.`] : []),
            ...(r.quietestMonth != null ? [`${monthName(r.quietestMonth)}, the quietest.`] : []),
          ],
        },
      };
    case "rhythm":
      return {
        ...base,
        heading: "my week",
        extras: {
          bars: { values: r.weekdays, labels: WEEKDAY_SHORT, on: r.busiestWeekday },
          notes: [
            ...(r.busiestWeekday != null
              ? [`${weekdaysName(r.busiestWeekday)} were my busiest day.`]
              : []),
            ...(r.weekendShare != null
              ? [`weekends: ${percent(r.weekendShare)} of my spending.`]
              : []),
          ],
        },
      };
    case "days":
      return {
        ...base,
        heading: `my ${r.year}`,
        extras: {
          calendar: r.calendar,
          notes: [
            `${count(r.daysLogged, "day")} logged`,
            ...(r.noSpendDays > 0 ? [count(r.noSpendDays, "no-spend day")] : []),
          ],
          footnote: "filled: logged · hatched: no-spend",
        },
      };
    case "habit":
      return {
        ...base,
        heading: "a little habit",
        extras: habit
          ? {
              big: `“${habit.term}”`,
              notes: [
                `in ${count(habit.count, "note")} in ${r.year}.`,
                howOften(habit.count, daysIn(r.year)) + ".",
              ],
            }
          : {},
      };
    case "shelf": {
      const k = r.knickKnacks;
      const shelf: PixelGrid[] = k.items.flatMap((item) =>
        item in ART ? [ART[item as keyof typeof ART]] : [],
      );
      const rarest =
        k.rarest && k.rarest.item in KNICK_KNACKS
          ? withArticle(KNICK_KNACKS[k.rarest.item as keyof typeof KNICK_KNACKS].name)
          : null;
      return {
        ...base,
        heading: `my ${r.year} shelf`,
        extras: {
          shelf,
          notes: [
            `${count(k.found, "find")}, ${count(k.kinds, "kind")}`,
            ...(rarest ? [`the rarest: ${rarest}`] : []),
          ],
        },
      };
    }
  }
};
