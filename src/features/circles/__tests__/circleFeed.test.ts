import { describe, expect, it } from "vite-plus/test";
import { Timestamp } from "firebase/firestore";

import type { CircleMessage } from "@/types/circle";
import {
  CIRCLE_REACTIONS,
  checkedInOn,
  feedItems,
  latestMoods,
  MOOD_ORDER,
  MOODS,
  REACTION_ICON,
  reactionList,
  sortMessages,
  startsRun,
} from "../circleFeed";
import { isNearBottom } from "../useStickToBottom";

const at = (iso: string) => Timestamp.fromDate(new Date(iso));
const msg = (over: Partial<CircleMessage>): CircleMessage => ({
  id: Math.random().toString(36).slice(2),
  kind: "text",
  authorUid: "u-alice",
  authorDocId: "alice",
  reactions: {},
  createdAt: at("2027-01-10T03:00:00Z"),
  ...over,
});

describe("moods", () => {
  it("have a face and a word each, none like the buddy's cat faces", () => {
    for (const mood of MOOD_ORDER) {
      expect(MOODS[mood].face).toMatch(/^\(.+\)$/);
      expect(MOODS[mood].face).not.toMatch(/[ω=ฅ^Φ]/);
      expect(MOODS[mood].word).toBe(MOODS[mood].word.toLowerCase());
    }
  });
});

describe("the talk", () => {
  const sun = msg({
    id: "a",
    createdAt: at("2027-01-03T03:00:00Z"),
    kind: "checkIn",
    mood: "great",
  });
  const today1 = msg({ id: "b", createdAt: at("2027-01-10T01:00:00Z"), authorDocId: "sam" });
  const pending = msg({ id: "c", createdAt: null as unknown as Timestamp });

  it("sorts oldest first, with an unsent one last", () => {
    expect(sortMessages([pending, today1, sun]).map((m) => m.id)).toEqual(["a", "b", "c"]);
  });

  it("puts a divider before each day, in the reader's zone", () => {
    const items = feedItems([today1, sun, pending], "Asia/Tokyo", "2027-01-10");
    expect(items.map((i) => (i.kind === "day" ? i.day : i.key))).toEqual([
      "2027-01-03",
      "a",
      "2027-01-10",
      "b",
      "c",
    ]);
  });

  it("knows each member's latest mood", () => {
    const later = msg({
      id: "d",
      kind: "checkIn",
      mood: "wobbly",
      createdAt: at("2027-01-10T05:00:00Z"),
    });
    const moods = latestMoods([later, sun], "Asia/Tokyo");
    expect(moods.get("alice")).toEqual({ mood: "wobbly", day: "2027-01-10" });
    expect(moods.has("sam")).toBe(false);
  });

  it("knows whether you've said how it's going today", () => {
    expect(checkedInOn([sun], "alice", "2027-01-10", "Asia/Tokyo")).toBe(false);
    expect(checkedInOn([sun], "alice", "2027-01-03", "Asia/Tokyo")).toBe(true);
    const justPosted = msg({
      kind: "checkIn",
      mood: "good",
      createdAt: null as unknown as Timestamp,
    });
    expect(checkedInOn([justPosted], "alice", "2027-01-10", "Asia/Tokyo")).toBe(true);
  });

  it("lists reactions one each, quick ones first, yours first among the same", () => {
    expect(reactionList({ u1: "☆", u3: "♡", u2: "♡", u4: "wow" }, "u3")).toEqual([
      { by: "u3", reaction: "♡", mine: true },
      { by: "u2", reaction: "♡", mine: false },
      { by: "u1", reaction: "☆", mine: false },
      { by: "u4", reaction: "wow", mine: false },
    ]);
    expect(reactionList(undefined)).toEqual([]);
  });

  it("draws every quick reaction as a pixel icon", () => {
    for (const r of CIRCLE_REACTIONS) expect(REACTION_ICON[r]?.icon).toBeTruthy();
  });
});

describe("runs", () => {
  const text = (id: string, iso: string | null, authorDocId = "alice") =>
    msg({
      id,
      authorDocId,
      createdAt: (iso ? at(iso) : null) as unknown as Timestamp,
    });

  it("folds one person's messages a few minutes apart under one name", () => {
    const a = text("a", "2027-01-10T03:00:00Z");
    expect(startsRun(undefined, a)).toBe(true);
    expect(startsRun(a, text("b", "2027-01-10T03:04:00Z"))).toBe(false);
    expect(startsRun(a, text("c", "2027-01-10T03:06:00Z"))).toBe(true);
    expect(startsRun(a, text("d", "2027-01-10T03:01:00Z", "sam"))).toBe(true);
    // Just sent, no server time yet: it's now.
    const now = Date.parse("2027-01-10T03:02:00Z");
    expect(startsRun(a, text("e", null), true, now)).toBe(false);
    expect(startsRun(a, text("e", null), true, now + 60 * 60 * 1000)).toBe(true);
  });

  it("starts again after a check-in, a cheer or a new day", () => {
    const a = text("a", "2027-01-10T03:00:00Z");
    const checkIn = msg({ kind: "checkIn", mood: "good", createdAt: at("2027-01-10T03:01:00Z") });
    expect(startsRun(a, checkIn)).toBe(true);
    expect(startsRun(checkIn, text("b", "2027-01-10T03:02:00Z"))).toBe(true);
    expect(startsRun(a, text("c", "2027-01-10T03:01:00Z"), false)).toBe(true);
  });

  it("marks who starts each run in the feed", () => {
    const items = feedItems(
      [
        text("a", "2027-01-09T14:58:00Z"),
        // Past midnight in Tokyo: a new day, so a new run though only minutes later.
        text("b", "2027-01-09T15:01:00Z"),
        text("c", "2027-01-09T15:03:00Z"),
      ],
      "Asia/Tokyo",
    );
    expect(items.flatMap((i) => (i.kind === "message" ? [[i.key, i.showWho]] : []))).toEqual([
      ["a", true],
      ["b", true],
      ["c", false],
    ]);
  });
});

describe("sticking to the bottom", () => {
  it("counts a scroller within a few pixels of its end as at the bottom", () => {
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 600 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 560 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 400 })).toBe(false);
  });
});
