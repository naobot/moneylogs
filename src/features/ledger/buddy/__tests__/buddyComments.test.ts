import { describe, it, expect } from "vite-plus/test";
import {
  buddyCheckInComment,
  buddyComment,
  CHECK_IN_LINES,
  NO_SPEND_LINES,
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

describe("lines about today", () => {
  const day = (d: Partial<DayFacts>): BuddyFacts => ({
    ...budgetFacts,
    day: {
      spending: "usual",
      yesterday: "usual",
      noSpend: false,
      weekday: 2,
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
