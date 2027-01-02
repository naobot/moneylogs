import { describe, expect, it } from "vite-plus/test";
import {
  alreadyNoticed,
  checkInDay,
  CIRCLE_NOTICE_SEEN_MAX,
  checkInReminderDay,
  CIRCLE_TALK_KEEP_DAYS,
  circleOutcome,
  daysBefore,
  messageExcerpt,
  messageNotice,
  messageRecipients,
  rememberNoticed,
  talkCleanupDue,
  talkCleanupRange,
} from "./circleNotifyPlan";

const weekly = {
  rhythm: "weekly" as const,
  weekday: 7,
  period: { kind: "month" as const, start: "2027-01-01", end: "2027-01-31" },
};
// Sunday 10 Jan 2027, 19:30 in Tokyo (10:30 UTC).
const sundayEvening = Date.parse("2027-01-10T10:30:00Z");

describe("messageExcerpt", () => {
  it("is a text's start, or a check-in's mood and line; cheers say nothing", () => {
    expect(messageExcerpt({ kind: "text", text: "  groceries\n are hard " })).toBe(
      "groceries are hard",
    );
    expect(messageExcerpt({ kind: "checkIn", mood: "soso" })).toBe("feeling so-so");
    expect(messageExcerpt({ kind: "checkIn", mood: "good", text: "walked home" })).toBe(
      "feeling good: walked home",
    );
    expect(messageExcerpt({ kind: "cheer" })).toBeNull();
    expect(messageExcerpt({ kind: "checkIn", mood: "ecstatic" })).toBeNull();
    expect(messageExcerpt({ kind: "text", text: "x".repeat(300) })!.length).toBe(120);
  });

  it("says a photo was sent, with its caption if it has one", () => {
    const image = { path: "circles/c/u/1.jpg", width: 4, height: 3 };
    expect(messageExcerpt({ kind: "text", image })).toBe("sent a photo");
    expect(messageExcerpt({ kind: "text", image, text: " soup night " })).toBe("photo: soup night");
  });
});

describe("messageRecipients", () => {
  it("is everyone else, less the muted and anyone blocked either way", () => {
    const members = [
      { userDocId: "alice" },
      { userDocId: "mika" },
      { userDocId: "sam", muted: true },
      { userDocId: "kai" },
    ];
    expect(messageRecipients(members, "alice", new Set(["kai"]))).toEqual(["mika"]);
  });
});

describe("messageNotice", () => {
  const msg = {
    messageId: "m1",
    authorDocId: "mika",
    authorName: "Mika",
    excerpt: "hello",
    at: 100,
  };

  it("starts a fresh note when there's no unread one", () => {
    expect(messageNotice(null, msg)).toMatchObject({
      fresh: true,
      count: 1,
      actorIds: ["mika"],
      messageId: "m1",
      latestAt: 100,
    });
  });

  it("brings an unread note up to date, latest speaker first", () => {
    expect(
      messageNotice(
        { count: 2, actorIds: ["sam", "mika"], latestAt: 50 },
        { ...msg, messageId: "m3", excerpt: "again" },
      ),
    ).toEqual({
      fresh: false,
      count: 3,
      actorId: "mika",
      actorName: "Mika",
      actorIds: ["mika", "sam"],
      excerpt: "again",
      messageId: "m3",
      latestAt: 100,
    });
  });

  it("only counts a message delivered after a newer one", () => {
    const shown = {
      count: 1,
      actorId: "sam",
      actorName: "Sam",
      actorIds: ["sam"],
      excerpt: "newer",
      messageId: "m2",
      latestAt: 200,
    };
    expect(messageNotice(shown, msg)).toEqual({
      fresh: false,
      count: 2,
      actorId: "sam",
      actorName: "Sam",
      actorIds: ["sam", "mika"],
      excerpt: "newer",
      messageId: "m2",
      latestAt: 200,
    });
  });
});

describe("redelivered messages", () => {
  it("remembers what was counted, newest first, up to a limit", () => {
    expect(alreadyNoticed(undefined, "m1")).toBe(false);
    const seen = rememberNoticed(["m1"], "m2");
    expect(seen).toEqual(["m2", "m1"]);
    expect(alreadyNoticed(seen, "m1")).toBe(true);
    const many = Array.from({ length: 40 }, (_, i) => `m${i}`);
    expect(rememberNoticed(many, "new")).toHaveLength(CIRCLE_NOTICE_SEEN_MAX);
    expect(rememberNoticed(many, "new")[0]).toBe("new");
  });
});

describe("checkInReminderDay", () => {
  const remind = (over: Partial<Parameters<typeof checkInReminderDay>[0]> = {}) =>
    checkInReminderDay({
      now: sundayEvening,
      timezone: "Asia/Tokyo",
      circle: weekly,
      member: {},
      ...over,
    });

  it("asks on the check-in day, in the evening", () => {
    expect(remind()).toBe("2027-01-10");
  });

  it("doesn't ask once they've said, when muted, or once their goal has closed", () => {
    expect(remind({ member: { lastCheckIn: { day: "2027-01-10" } } })).toBeNull();
    expect(remind({ member: { lastCheckIn: { day: "2027-01-03" } } })).toBe("2027-01-10");
    expect(remind({ member: { muted: true } })).toBeNull();
    expect(remind({ member: { outcome: "met" } })).toBeNull();
  });

  it("doesn't ask on other days, at other hours, or without a zone", () => {
    expect(remind({ now: sundayEvening - 86_400_000 })).toBeNull();
    expect(remind({ now: sundayEvening - 4 * 3_600_000 })).toBeNull();
    expect(remind({ timezone: undefined })).toBeNull();
    expect(
      remind({ circle: { ...weekly, rhythm: "daily" }, now: sundayEvening - 86_400_000 }),
    ).toBe("2027-01-09");
  });

  it("doesn't ask outside the circle's days", () => {
    expect(
      remind({ circle: { ...weekly, period: { ...weekly.period, start: "2027-01-11" } } }),
    ).toBeNull();
  });
});

describe("circleOutcome", () => {
  it("waits for every goal to close", () => {
    expect(circleOutcome([{ outcome: "met" }, {}])).toBeNull();
    expect(circleOutcome([])).toBeNull();
  });

  it("counts the met, leaving out goals that ended with their log", () => {
    expect(
      circleOutcome([
        { outcome: "met" },
        { outcome: "missed" },
        { outcome: "void" },
        { outcome: "met" },
      ]),
    ).toEqual({ met: 2, counted: 3, total: 4 });
  });
});

describe("talk clean-up", () => {
  it("is due a month after the end, looking back a week for missed runs", () => {
    const { from, to } = talkCleanupRange("2027-03-04");
    expect(to).toBe(daysBefore("2027-03-04", CIRCLE_TALK_KEEP_DAYS + 1));
    expect(to).toBe("2027-02-01");
    expect(from).toBe("2027-01-25");
    // Ended 31 Jan: over 30 days on 2 Mar, so it goes on 3 Mar's run at the latest.
    expect(talkCleanupRange("2027-03-03").to >= "2027-01-31").toBe(true);
    expect(talkCleanupRange("2027-03-01").to < "2027-01-31").toBe(true);
  });

  it("dates a check-in in its author's own day", () => {
    expect(checkInDay(Date.parse("2027-01-10T20:00:00Z"), "Asia/Tokyo")).toBe("2027-01-11");
    expect(checkInDay(Date.parse("2027-01-10T20:00:00Z"), "nowhere")).toBe("2027-01-10");
  });
});

describe("talkCleanupDue", () => {
  it("is only for circles over a month past their last day", () => {
    expect(talkCleanupDue("2027-01-31", "2027-03-03")).toBe(true);
    expect(talkCleanupDue("2027-01-31", "2027-03-02")).toBe(false);
    expect(talkCleanupDue("2027-03-31", "2027-03-03")).toBe(false);
  });

  it("refuses anything that isn't a real day", () => {
    expect(talkCleanupDue(undefined, "2027-03-03")).toBe(false);
    expect(talkCleanupDue("", "2027-03-03")).toBe(false);
    expect(talkCleanupDue("2027-1-31", "2027-03-03")).toBe(false);
    expect(talkCleanupDue("2027-01-31", "Invalid Date")).toBe(false);
    expect(talkCleanupDue("2027-13-45", "2027-03-03")).toBe(false);
  });
});
