import { describe, it, expect } from "vite-plus/test";
import {
  buddyCheckInComment,
  buddyComment,
  CHECK_IN_LINES,
  NO_SPEND_LINES,
  SHARED_LINES,
  buddyNoSpendComment,
  dayLines,
  daysLeftInWords,
  shareInWords,
} from "../buddyComments";
import type { BuddyFacts, BuddyState, DayFacts } from "../buddyMood";
import { ASLEEP_HOVER_FACE, FACES, HOVER_FACES, MOOD_SCALE } from "../faces";

const budgetFacts: BuddyFacts = {
  currency: "CAD",
  hasBudget: true,
  used: 0.38,
  budget: 1000,
  spent: 380,
  projected: 1400,
  daysLeft: 19,
  change: 0.22,
  noSpendDays: 3,
  topCategory: "Food",
};
const bareFacts: BuddyFacts = { hasBudget: false, daysLeft: 19, noSpendDays: 0 };

const say = (mood: BuddyState["mood"], facts: BuddyFacts, nth = 0, asleep = false) =>
  buddyComment({ mood, asleep, facts, seed: 0 }, nth);

const moods = [...MOOD_SCALE, "idle"] as const;

describe("buddyComment", () => {
  it.each(moods)("always has something to say when %s", (mood) => {
    for (const facts of [budgetFacts, bareFacts]) {
      for (let nth = 0; nth < 6; nth++) {
        const line = say(mood, facts, nth);
        expect(line.length).toBeGreaterThan(0);
        expect(line).not.toMatch(/undefined|null|NaN|\{/);
      }
    }
  });

  it("talks about the month in words, not exact numbers", () => {
    const lines = Array.from({ length: 5 }, (_, nth) => say("content", budgetFacts, nth));
    expect(lines).toContain(
      "we've used about a third of the budget, and there's lots of month left.",
    );
    for (const line of lines) expect(line).not.toMatch(/\d+%|CAD/);
    const worried = Array.from({ length: 4 }, (_, nth) => say("worried", budgetFacts, nth));
    expect(worried.some((l) => l.includes("run past the budget"))).toBe(true);
  });

  it("rounds shares and days into words", () => {
    expect(shareInWords(0.05)).toBe("barely a nibble of");
    expect(shareInWords(0.5)).toBe("about half of");
    expect(shareInWords(0.95)).toBe("nearly all of");
    expect(shareInWords(1.2)).toBe("more than all of");
    expect(daysLeftInWords(1)).toBe("it's the last day of the month");
    expect(daysLeftInWords(7)).toBe("there's about a week left");
    expect(daysLeftInWords(25)).toBe("there's lots of month left");
  });

  it("moves on to another line when clicked again", () => {
    expect(say("wary", budgetFacts, 0)).not.toBe(say("wary", budgetFacts, 1));
  });

  it("suggests a budget when there isn't one", () => {
    const lines = Array.from({ length: 3 }, (_, nth) => say("content", bareFacts, nth));
    expect(lines.some((l) => l.includes("set a budget in categories"))).toBe(true);
  });

  it("includes the requested faces", () => {
    expect(FACES.asleep.resting).toContain("(^-人-^)..zZ");
    expect(FACES.happy.resting).toContain("ฅ^>ω<^ฅ");
    expect(FACES.content.resting).toContain("ฅ(ﾐ・ﻌ・ﾐ)ฅ");
    expect(FACES.alarmed.resting).toEqual(expect.arrayContaining(["(^ ; ᯅ ; ^)", "☜(ΦωΦ )へ"]));
    expect(FACES.wary.resting).toContain("ฅ(◍ •̀ω• ́◍)ฅ");
    expect(FACES.wary.click).toEqual(["ฅ(◍ •̀ω• ́◍)ฅ", "(=ච ﻌ ච=)"]);
    expect(FACES.idle.resting).toEqual(["=• · • =", "ヾ(⌒(_´,,−﹃−,,`)_ｺﾞﾛｺﾞﾛ"]);
  });

  it("wakes up groggy", () => {
    const line = say("happy", budgetFacts, 0, true);
    expect(line.startsWith("zzz") || line.startsWith("five") || line.startsWith("*yawn*")).toBe(
      true,
    );
  });
});

describe("buddyComment in a shared log", () => {
  const shared: BuddyFacts = { ...budgetFacts, shared: true };
  const lines = (mood: BuddyState["mood"]) =>
    Array.from({ length: 12 }, (_, nth) => say(mood, { ...shared, day: undefined }, nth));

  it("states the shared budget without judging it", () => {
    for (const mood of ["content", "happy"] as const) {
      const said = lines(mood);
      expect(said).toContain(
        "we've used about a third of the budget, and there's lots of month left.",
      );
      for (const line of said) {
        expect(line).not.toMatch(/run past|last month|on track|too fast|amazing|a lot…/);
      }
    }
    expect(SHARED_LINES.length).toBeGreaterThan(3);
  });

  it("keeps the idle lines when nothing's logged", () => {
    expect(lines("idle").some((l) => l.includes("nothing logged this month"))).toBe(true);
  });
});

describe("lines about today", () => {
  const day = (d: Partial<DayFacts>): BuddyFacts => ({
    ...budgetFacts,
    day: {
      spending: "usual",
      yesterday: "usual",
      noSpend: false,
      weekday: 2,
      month: 6,
      dayOfMonth: 12,
      partOfDay: "afternoon",
      ...d,
    },
  });

  it("takes turns with the month lines, starting with today", () => {
    const facts = day({ spending: "heavy" });
    const today = dayLines(facts);
    const clicks = Array.from({ length: 4 }, (_, nth) => say("content", facts, nth));
    expect(today).toContain(clicks[0]);
    expect(today).not.toContain(clicks[1]);
    expect(today).toContain(clicks[2]);
    expect(clicks[0]).not.toBe(clicks[2]);
  });

  it("talks about how today's spending compares", () => {
    expect(dayLines(day({ spending: "heavy" })).join(" ")).toMatch(/big spending day/);
    expect(dayLines(day({ spending: "light" })).join(" ")).toMatch(/light one/);
    expect(dayLines(day({ spending: "usual" })).join(" ")).toMatch(/normal day/);
  });

  it("never praises a day that's only unlogged", () => {
    for (const partOfDay of ["morning", "afternoon", "evening"] as const) {
      for (const yesterday of ["none", "unknown", "light", "usual", "heavy"] as const) {
        for (const line of dayLines(day({ spending: "none", yesterday, partOfDay }))) {
          expect(line).not.toMatch(/proud|amazing|win|calm|balance/);
        }
      }
    }
    expect(dayLines(day({ yesterday: "heavy", noSpend: true })).join(" ")).toMatch(
      /yesterday was a big one/,
    );
    expect(dayLines(day({ spending: "none", noSpend: true })).join(" ")).toMatch(/no-spend day/);
  });

  it("never asks about a no-spend day when the person spent in another log", () => {
    for (const partOfDay of ["morning", "afternoon", "evening"] as const) {
      const lines = dayLines(day({ spending: "elsewhere", elsewhere: "Everyday", partOfDay }));
      expect(lines.join(" ")).not.toMatch(/nothing spent today|no-spend|nothing logged/);
      expect(lines.join(" ")).toMatch(/logged in Everyday/);
      for (const line of lines) expect(line).not.toMatch(/proud|amazing|win|calm|balance/);
      // With a title to name, every pick names it.
      expect(lines.filter((l) => /somewhere else/.test(l))).toEqual([]);
    }
    // Without one, it still says the spending went elsewhere.
    const untitled = dayLines(day({ spending: "elsewhere" })).join(" ");
    expect(untitled).toMatch(/somewhere else/);
    expect(untitled).not.toMatch(/nothing spent today|no-spend|nothing logged/);
  });

  it("knows the weekday, yesterday and the month's edges", () => {
    expect(dayLines(day({ weekday: 5 })).join(" ")).toMatch(/friday/);
    expect(dayLines(day({ weekday: 6 })).join(" ")).toMatch(/weekend/);
    expect(dayLines(day({ yesterday: "heavy", spending: "light" })).join(" ")).toMatch(
      /yesterday was a big one/,
    );
    expect(dayLines(day({ dayOfMonth: 1 })).join(" ")).toMatch(/first day of the month/);
    expect(dayLines({ ...day({}), daysLeft: 1 }).join(" ")).toMatch(/last day of the month/);
  });

  it("always has something to say, with no numbers", () => {
    for (const spending of ["none", "unknown", "light", "usual", "heavy"] as const) {
      for (let weekday = 0; weekday < 7; weekday++) {
        for (const mood of moods) {
          const line = say(mood, day({ spending, weekday }), weekday);
          expect(line.length).toBeGreaterThan(0);
          expect(line).not.toMatch(/undefined|null|NaN|\{/);
        }
        for (const line of dayLines(day({ spending, weekday }))) expect(line).not.toMatch(/\d/);
      }
    }
  });
});

describe("lines about today next to the month", () => {
  const day = (d: Partial<DayFacts>, f: Partial<BuddyFacts> = {}): BuddyFacts => ({
    ...budgetFacts,
    ...f,
    day: {
      spending: "usual",
      yesterday: "usual",
      noSpend: false,
      weekday: 2,
      month: 6,
      dayOfMonth: 12,
      partOfDay: "afternoon",
      ...d,
    },
  });
  const joined = (facts: BuddyFacts) => dayLines(facts).join(" ");

  it("puts a big day next to the month's budget", () => {
    expect(joined(day({ spending: "heavy" }, { used: 0.3 }))).toMatch(/still has lots of room/);
    expect(joined(day({ spending: "heavy" }, { used: 0.8 }))).not.toMatch(/lots of room/);
    expect(joined(day({ spending: "heavy" }))).toMatch(/was it Food again/);
  });

  it("cheers a light day when the month needs one", () => {
    expect(joined(day({ spending: "light" }, { used: 0.95 }))).toMatch(/perfect timing/);
    expect(joined(day({ spending: "light" }, { change: 0.25 }))).toMatch(/running ahead of last/);
    expect(joined(day({ spending: "light" }, { change: -0.2 }))).not.toMatch(/running ahead/);
  });

  it("knows the week and the month's last stretch", () => {
    expect(joined(day({ weekday: 5 }, { used: 0.8 }))).toMatch(/budget's looking a bit thin/);
    expect(joined(day({ weekday: 1 }, { change: -0.2 }))).toMatch(/under last month so far/);
    expect(joined(day({}, { daysLeft: 4 }))).toMatch(/last stretch/);
    expect(joined(day({}, { daysLeft: 1 }))).not.toMatch(/last stretch/);
  });

  it("never judges the month in a shared log", () => {
    const shared = (d: Partial<DayFacts>, f: Partial<BuddyFacts>) =>
      joined(day(d, { ...f, shared: true }));
    expect(shared({ spending: "heavy" }, { used: 0.3 })).not.toMatch(/room|Food again/);
    expect(shared({ spending: "light" }, { used: 0.95, change: 0.25 })).not.toMatch(
      /perfect timing|running ahead/,
    );
    expect(shared({ weekday: 5 }, { used: 0.8 })).not.toMatch(/looking a bit thin/);
    expect(shared({ weekday: 1 }, { change: -0.2 })).not.toMatch(/last month/);
  });

  it("compares today with yesterday both ways", () => {
    expect(joined(day({ spending: "heavy", yesterday: "light" }))).toMatch(/jumped up a bit/);
    expect(joined(day({ spending: "usual", yesterday: "heavy" }))).toMatch(/back to a normal day/);
    expect(joined(day({ spending: "light", yesterday: "light" }))).toMatch(/on a roll/);
  });
});

describe("more month lines", () => {
  const month = (mood: BuddyState["mood"], facts: BuddyFacts) =>
    Array.from({ length: 12 }, (_, nth) => say(mood, { ...facts, day: undefined }, nth));

  it("says when the month will land inside the budget", () => {
    expect(month("happy", { ...budgetFacts, projected: 900 }).join(" ")).toMatch(
      /land inside the budget/,
    );
    expect(month("happy", budgetFacts).join(" ")).not.toMatch(/land inside/);
  });

  it("matches the month's stage", () => {
    expect(month("happy", { ...budgetFacts, daysLeft: 5 }).join(" ")).toMatch(/winding down/);
    expect(month("happy", budgetFacts).join(" ")).toMatch(/a good, calm month/);
    expect(month("worried", { ...budgetFacts, daysLeft: 5 }).join(" ")).toMatch(
      /not much month left/,
    );
  });

  it("keeps the new shared lines neutral", () => {
    for (const line of month("content", { ...budgetFacts, shared: true, daysLeft: 3 })) {
      expect(line).not.toMatch(/run past|last month|on track|too fast|amazing|a lot…/);
    }
  });
});

describe("lines about the calendar", () => {
  const on = (month: number, dayOfMonth: number, weekday = 2): BuddyFacts => ({
    ...bareFacts,
    day: { noSpend: false, weekday, month, dayOfMonth, partOfDay: "afternoon" },
  });
  const said = (month: number, dayOfMonth: number, weekday?: number) =>
    dayLines(on(month, dayOfMonth, weekday)).join(" | ");

  it("talks about the holiday season through December", () => {
    expect(said(12, 1)).toMatch(/holiday season/);
    expect(said(12, 24)).toMatch(/holiday season/);
    expect(said(12, 20)).toMatch(/almost here/);
    expect(said(12, 10)).not.toMatch(/almost here/);
    expect(said(12, 27)).toMatch(/after-holiday sales/);
    expect(said(12, 31)).toMatch(/last day of the year/);
    expect(said(1, 1)).toMatch(/happy new year/);
    expect(said(11, 30)).not.toMatch(/holiday/);
  });

  it("warns about Valentine's Day the week before, and on the day", () => {
    expect(said(2, 6)).not.toMatch(/valentine/);
    expect(said(2, 7)).toMatch(/valentine's day is coming/);
    expect(said(2, 13)).toMatch(/valentine's week/);
    expect(said(2, 14)).toMatch(/happy valentine's day/);
    expect(said(2, 14)).not.toMatch(/coming up/);
    expect(said(2, 15)).toMatch(/half-price chocolate/);
    expect(said(2, 16)).not.toMatch(/valentine/);
  });

  it("finds Black Friday and Cyber Monday by weekday", () => {
    expect(said(11, 27, 5)).toMatch(/black friday/); // 2026
    expect(said(11, 26, 5)).toMatch(/black friday/); // 2027
    expect(said(11, 20, 5)).not.toMatch(/black friday/);
    expect(said(11, 30, 1)).toMatch(/cyber monday/); // 2026
    expect(said(12, 1, 1)).toMatch(/cyber monday/); // 2025
    expect(said(12, 8, 1)).not.toMatch(/cyber monday/);
  });

  it("has Halloween at the end of October", () => {
    expect(said(10, 25)).toMatch(/spooky season/);
    expect(said(10, 31)).toMatch(/happy halloween/);
    expect(said(10, 20)).not.toMatch(/halloween|spooky/);
  });

  it("never mentions the weather or numbers (December is summer down south)", () => {
    for (let month = 1; month <= 12; month++) {
      for (let dayOfMonth = 1; dayOfMonth <= 31; dayOfMonth++) {
        for (const line of dayLines(on(month, dayOfMonth, dayOfMonth % 7))) {
          expect(line).not.toMatch(/\d|snow|cold|winter|summer/);
        }
      }
    }
  });
});

describe("lines about where they live", () => {
  const at = (d: Partial<DayFacts>): BuddyFacts => ({
    ...bareFacts,
    day: {
      spending: "usual",
      yesterday: "usual",
      noSpend: false,
      weekday: 2,
      month: 6,
      dayOfMonth: 12,
      partOfDay: "afternoon",
      ...d,
    },
  });
  const said = (d: Partial<DayFacts>) => dayLines(at(d)).join(" | ");
  const rain = { sky: "rain", temp: "cold", wet: true } as const;
  const sun = { sky: "clear", temp: "mild", wet: false } as const;

  it("talks about today's weather in the daytime, and tomorrow's in the evening", () => {
    expect(said({ local: { weather: { today: rain, tomorrow: sun } } })).toMatch(/rain/);
    expect(said({ local: { weather: { today: rain, tomorrow: sun } } })).not.toMatch(
      /tomorrow looks sunny/,
    );
    const evening = said({
      partOfDay: "evening",
      local: { weather: { today: rain, tomorrow: sun } },
    });
    expect(evening).toMatch(/tomorrow looks sunny/);
    expect(evening).not.toMatch(/rainy one today/);
  });

  it("names a holiday today or tomorrow", () => {
    expect(said({ local: { holiday: { today: "Boxing Day" } } })).toMatch(/Boxing Day today/);
    expect(said({ local: { holiday: { tomorrow: "Christmas Day" } } })).toMatch(
      /Christmas Day tomorrow/,
    );
    expect(
      said({ partOfDay: "morning", local: { holiday: { tomorrow: "Christmas Day" } } }),
    ).not.toMatch(/Christmas Day/);
  });

  it("knows the season", () => {
    expect(said({ season: "winter" })).toMatch(/winter/);
    expect(said({ season: "summer" })).toMatch(/summer/);
  });

  it("says nothing about it without a city", () => {
    expect(said({})).not.toMatch(/rain|sunny|winter|summer|holiday/);
  });

  it("never uses numbers, in every kind of weather", () => {
    const skies = ["clear", "cloudy", "fog", "rain", "snow", "storm"] as const;
    const temps = ["freezing", "cold", "mild", "warm", "hot"] as const;
    for (const sky of skies) {
      for (const temp of temps) {
        for (const partOfDay of ["morning", "evening"] as const) {
          const w = { sky, temp, wet: sky === "rain" };
          for (const line of dayLines(
            at({ partOfDay, local: { weather: { today: w, tomorrow: w } } }),
          )) {
            expect(line).not.toMatch(/\d|undefined|null/);
          }
        }
      }
    }
  });
});

describe("buddyCheckInComment", () => {
  it.each(["quiet", "light"] as const)("picks a %s line that holds for the day", (kind) => {
    const line = buddyCheckInComment(kind, { asleep: false, seed: 7 });
    expect(CHECK_IN_LINES[kind]).toContain(line);
    expect(buddyCheckInComment(kind, { asleep: false, seed: 7 })).toBe(line);
  });

  it("yawns first after bedtime", () => {
    const line = buddyCheckInComment("quiet", { asleep: true, seed: 0 });
    expect(line).toMatch(/^(zzz|five|\*yawn\*)/);
    expect(line.endsWith(CHECK_IN_LINES.quiet[0])).toBe(true);
  });
});

describe("faces", () => {
  it("are single short lines, so the header row never wraps oddly", () => {
    const all = [
      ...Object.values(FACES).flatMap((set) => [...set.resting, ...set.click]),
      ...HOVER_FACES,
      ASLEEP_HOVER_FACE,
    ];
    for (const face of all) {
      expect(face).not.toMatch(/\n/);
      expect(Array.from(face).length).toBeLessThanOrEqual(24);
    }
  });
});

describe("no-spend days", () => {
  it("cheers a confirmed day with a line that holds for the day", () => {
    const line = buddyNoSpendComment({ asleep: false, seed: 5 });
    expect(NO_SPEND_LINES).toContain(line);
    expect(buddyNoSpendComment({ asleep: false, seed: 5 })).toBe(line);
  });

  it("asks rather than praises when today is only unlogged", () => {
    for (const line of CHECK_IN_LINES.quiet) {
      expect(line).toMatch(/no-spend day|nothing spent today/);
      expect(line).not.toMatch(/frugal|impressed/);
    }
  });
});
