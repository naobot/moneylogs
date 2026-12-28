import { describe, it, expect } from "vite-plus/test";
import {
  DIGEST_LINES,
  DIGEST_MAX_ITEMS,
  DigestNotification,
  WaitingGift,
  digestDate,
  digestLine,
  escapeHtml,
  groupLines,
  lineText,
  nextDigestAt,
  renderDigest,
  selectDigestItems,
  waitingGiftLines,
} from "./digest";
import { NOTIFICATION_TYPES } from "../../../src/utils/notificationTypes";

const ms = (iso: string) => new Date(iso).getTime();

const item = (over: Partial<DigestNotification> = {}): DigestNotification => ({
  id: "n1",
  type: "log_ending",
  createdAtMs: ms("2026-11-17T10:00:00Z"),
  read: false,
  groupId: "g1",
  groupName: "Tokyo Trip",
  ...over,
});

describe("nextDigestAt", () => {
  it("is 19:00 tonight in the user's zone when that's still ahead", () => {
    // 10:00 in Toronto (UTC-5) → 19:00 Toronto = 00:00 UTC next day.
    expect(nextDigestAt(ms("2026-11-17T15:00:00Z"), "America/Toronto")).toBe(
      ms("2026-11-18T00:00:00Z"),
    );
  });

  it("is tomorrow's 19:00 once tonight's has passed", () => {
    expect(nextDigestAt(ms("2026-11-17T20:00:00Z"), "UTC")).toBe(ms("2026-11-18T19:00:00Z"));
    expect(nextDigestAt(ms("2026-11-17T19:00:00Z"), "UTC")).toBe(ms("2026-11-18T19:00:00Z"));
  });

  it("follows daylight saving changes", () => {
    // Toronto springs forward on 2026-03-08: 19:00 is UTC-4 that evening.
    expect(nextDigestAt(ms("2026-03-08T12:00:00Z"), "America/Toronto")).toBe(
      ms("2026-03-08T23:00:00Z"),
    );
  });

  it("uses UTC for a missing or unknown zone", () => {
    expect(nextDigestAt(ms("2026-11-17T08:00:00Z"))).toBe(ms("2026-11-17T19:00:00Z"));
    expect(nextDigestAt(ms("2026-11-17T08:00:00Z"), "Not/AZone")).toBe(ms("2026-11-17T19:00:00Z"));
  });
});

describe("selectDigestItems", () => {
  const since = ms("2026-11-17T00:00:00Z");

  it("keeps unread, email-enabled notifications since the last digest, oldest first", () => {
    const items = [
      item({ id: "late", createdAtMs: ms("2026-11-17T12:00:00Z") }),
      item({ id: "early", createdAtMs: ms("2026-11-17T09:00:00Z") }),
      item({ id: "read", read: true }),
      item({ id: "old", createdAtMs: ms("2026-11-16T09:00:00Z") }),
      item({ id: "comment", type: "comment" }), // email off by default
      item({ id: "mine", type: "log_created" }), // never emailed
    ];
    expect(selectDigestItems(items, {}, since).map((n) => n.id)).toEqual(["early", "late"]);
  });

  it("follows the user's email prefs and the pause switch", () => {
    const items = [item({ id: "c", type: "comment" }), item({ id: "e" })];
    expect(
      selectDigestItems(items, { emailPrefs: { comment: true, log_ending: false } }, since).map(
        (n) => n.id,
      ),
    ).toEqual(["c"]);
    expect(selectDigestItems(items, { emailPaused: true }, since)).toEqual([]);
  });

  it("needs budget_category for per-category budget alerts, named or not", () => {
    const optedIn = { notificationPrefs: { budget_category: true } };
    for (const categoryName of ["Food", ""]) {
      const alert = item({ type: "budget_exceeded", categoryId: "c1", categoryName });
      expect(selectDigestItems([alert], {}, since)).toEqual([]);
      expect(selectDigestItems([alert], optedIn, since)).toHaveLength(1);
    }
    expect(selectDigestItems([item({ type: "budget_exceeded" })], {}, since)).toHaveLength(1);
  });

  it("caps the digest", () => {
    const many = Array.from({ length: DIGEST_MAX_ITEMS + 5 }, (_, i) => item({ id: `n${i}` }));
    expect(selectDigestItems(many, {}, since)).toHaveLength(DIGEST_MAX_ITEMS);
  });
});

describe("digest copy", () => {
  it("has a line for every notification type", () => {
    expect(Object.keys(DIGEST_LINES).sort()).toEqual(Object.keys(NOTIFICATION_TYPES).sort());
  });

  it("links to the same places as the inbox, with names as their own parts", () => {
    expect(
      digestLine(
        item({ type: "comment", actorName: "Ben", postId: "p1", commentId: "c1", excerpt: "hi" }),
      ),
    ).toEqual({
      section: "posts",
      parts: [{ name: "Ben" }, " commented on your post in ", { name: "Tokyo Trip" }],
      quote: "hi",
      href: "/g/g1?post=p1&comment=c1",
    });
    expect(digestLine(item({ logKind: "ledger" })).href).toBe("/l/g1");
    const over = digestLine(
      item({
        type: "budget_exceeded",
        month: "2026-11",
        currency: "CAD",
        spent: 1200,
        budget: 1000,
        categoryName: "Food",
      }),
    );
    expect(lineText(over.parts)).toBe("over the Food CAD budget in Tokyo Trip");
    expect(over.detail).toBe("CA$1,200.00 of CA$1,000.00");
    expect(over.href).toBe("/l/g1/stats?month=2026-11");
    const counted = digestLine(
      item({
        type: "sublog_counted",
        logKind: "ledger",
        parentTitle: "household",
        lineName: "trip",
      }),
    );
    expect(lineText(counted.parts)).toBe("your spending in Tokyo Trip now counts in household");
    expect(counted.detail).toBe("it shows there as one line, trip, that its members can see");
    expect(counted.href).toBe("/l/g1");
    const goal = digestLine(
      item({
        type: "goal_ended",
        logKind: "ledger",
        status: "met",
        what: "Eating out",
        spent: 24000,
        limit: 30000,
        currency: "JPY",
      }),
    );
    expect(lineText(goal.parts)).toBe("goal met: Eating out");
    expect(goal.detail).toBe("¥24,000 of ¥30,000");
    expect(goal.href).toBe("/goals");
    expect(
      digestLine(item({ type: "goal_ended", status: "void", what: "x" })).detail,
    ).toBeUndefined();
    expect(
      lineText(
        digestLine(item({ type: "goal_ended", status: "void", voidReason: "log", what: "x" }))
          .parts,
      ),
    ).toBe("a goal ended: its log isn't open to you any more");
    expect(
      lineText(
        digestLine(
          item({ type: "goal_ended", status: "void", voidReason: "baseline", what: "Coffee" }),
        ).parts,
      ),
    ).toBe("a goal ended: Coffee had nothing to compare with");
    expect(lineText(digestLine(item({ type: "brand_new" })).parts)).toBe(
      "something happened in Tokyo Trip",
    );
  });

  it("groups lines by section, in section order", () => {
    const lines = [
      item({ type: "friend_request", actorName: "Ana" }),
      item({ type: "log_ended" }),
      item({ type: "comment", actorName: "Ben" }),
      item({ type: "log_ending" }),
    ].map(digestLine);
    expect(groupLines(lines).map((g) => [g.section, g.lines.length])).toEqual([
      ["logs", 2],
      ["posts", 1],
      ["friends & finds", 1],
    ]);
  });

  it("dates the digest in the user's zone", () => {
    // 02:00 UTC on the 18th is still the 17th in Toronto.
    expect(digestDate(ms("2026-11-18T02:00:00Z"), "America/Toronto")).toBe("tue 17 nov");
    expect(digestDate(ms("2026-11-18T02:00:00Z"), "Not/AZone")).toBe("wed 18 nov");
  });
});

const gift = (over: Partial<WaitingGift> = {}): WaitingGift => ({
  findId: "f1",
  giverId: "mina",
  giverName: "Mina",
  giftedAtMs: ms("2026-11-15T10:00:00Z"),
  ...over,
});

describe("waitingGiftLines", () => {
  it("has one line per giver, linking to unwrap their oldest gift", () => {
    const lines = waitingGiftLines([
      gift({ findId: "f3", giftedAtMs: ms("2026-11-16T10:00:00Z") }),
      gift({ findId: "f2", giverId: "~forest-spirit", giverName: "a forest spirit" }),
      gift({ findId: "f1", giftedAtMs: ms("2026-11-14T10:00:00Z") }),
      gift({ findId: "f4", giverId: "gone", giverName: null }),
    ]);
    expect(lines.map((l) => [lineText(l.parts), l.href])).toEqual([
      ["Mina sent you 2 gifts", "/?unwrap=f1#knickknacks"],
      ["a forest spirit sent you a gift", "/?unwrap=f2#knickknacks"],
      ["someone sent you a gift", "/?unwrap=f4#knickknacks"],
    ]);
    expect(lines[0].parts[0]).toEqual({ name: "Mina" });
    expect(lines[0].detail).toBe("they're still wrapped: open them from your knick-knack drawer");
    expect(lines[1].detail).toBe("it's still wrapped: open it from your knick-knack drawer");
    expect(lines.every((l) => l.section === "still wrapped")).toBe(true);
  });

  it("links an achievement's knick-knack to the buddy banner at the top of home", () => {
    expect(digestLine(item({ type: "milestone_earned" })).href).toBe("/#buddy-news");
  });

  it("links a gift notification to unwrapping it", () => {
    expect(digestLine(item({ type: "gift_received", actorName: "Mina", findId: "f9" })).href).toBe(
      "/?unwrap=f9#knickknacks",
    );
  });
});

describe("renderDigest", () => {
  const render = (over: Partial<Parameters<typeof renderDigest>[0]> = {}) =>
    renderDigest({
      items: [item()],
      appUrl: "https://app.test/",
      displayName: "Nao",
      now: ms("2026-11-17T20:00:00Z"),
      ...over,
    });

  it("counts the notifications in the subject", () => {
    expect(render().subject).toBe("moneylogs: 1 new notification");
    expect(render({ items: [item(), item({ id: "n2" })] }).subject).toBe(
      "moneylogs: 2 new notifications",
    );
  });

  it("lists unopened gifts first, in place of their own notifications", () => {
    const { subject, text } = render({
      items: [item(), item({ id: "n2", type: "gift_received", actorName: "Mina", findId: "f1" })],
      gifts: [gift()],
    });
    expect(subject).toBe("moneylogs: 1 new notification");
    expect(text).toContain(
      "1 thing happened since your last digest, and you have a gift waiting to be unwrapped.",
    );
    expect(text.indexOf("== still wrapped ==")).toBeLessThan(text.indexOf("== logs =="));
    expect(text.match(/Mina sent you a gift/g)).toHaveLength(1);
    expect(text).toContain("https://app.test/?unwrap=f1#knickknacks");
  });

  it("can be only about unopened gifts", () => {
    const { subject, text } = render({
      items: [],
      gifts: [gift(), gift({ findId: "f2", giverId: "ben", giverName: "Ben" })],
    });
    expect(subject).toBe("moneylogs: you have 2 gifts waiting to be unwrapped");
    expect(text).toContain("you have 2 gifts waiting to be unwrapped.");
    expect(text).not.toContain("happened since");
  });

  it("links every line into the app, plus the settings drawer", () => {
    const { text, html } = render();
    expect(text).toContain("https://app.test/g/g1");
    expect(text).toContain("https://app.test/me#notifications");
    expect(html).toContain('href="https://app.test/g/g1"');
    expect(text).not.toContain("unsubscribe");
  });

  it("styles it like an app window, with hosted stripes and fonts", () => {
    const { html, text } = render();
    expect(html).toContain("https://app.test/mail/stripe.png");
    expect(html).toContain("https://app.test/mail/Hack-regular.woff2");
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain("tue 17 nov");
    expect(text).toContain("== logs ==");
    expect(text).toContain("> Tokyo Trip is about to end");
  });

  it("adds the unsubscribe link when given one", () => {
    const { text, html } = render({ unsubscribeUrl: "https://fn.test/u?x=1&y=2" });
    expect(text).toContain("unsubscribe from all email: https://fn.test/u?x=1&y=2");
    expect(html).toContain('href="https://fn.test/u?x=1&amp;y=2"');
  });

  it("escapes user content in the html", () => {
    const { html } = render({
      items: [item({ groupName: "<script>alert(1)</script>" })],
      displayName: 'A "B"',
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("A &quot;B&quot;");
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
