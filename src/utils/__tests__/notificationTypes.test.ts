import { describe, it, expect } from "vite-plus/test";
import { Timestamp } from "firebase/firestore";
import {
  countUnread,
  describeNotification,
  isNotificationEnabled,
  NOTIFICATION_PREF_DEFAULTS,
  NOTIFICATION_TYPES,
  notificationDetail,
  notificationHref,
  notificationIcon,
  notificationText,
  unreadBadge,
} from "@/utils/notificationTypes";
import { AppNotification } from "@/types/notification";

const NOW = new Date("2026-11-10T12:00:00Z");
const at = (iso: string) => Timestamp.fromDate(new Date(iso));

const base = {
  id: "n1",
  groupId: "g1",
  groupName: "Tokyo Trip",
  createdAt: at("2026-11-10T11:00:00Z"),
  readAt: null,
};

const comment = (reason?: "author" | "subscriber") =>
  ({
    ...base,
    type: "comment",
    postId: "p1",
    commentId: "c1",
    actorId: "u2",
    actorName: "Ben",
    excerpt: "Looks great",
    reason,
  }) as AppNotification;

const budget = (over: Partial<AppNotification> = {}) =>
  ({
    ...base,
    groupId: "l1",
    groupName: "Household",
    logKind: "ledger",
    type: "budget_approaching",
    month: "2026-11",
    currency: "CAD",
    spent: 850,
    budget: 1000,
    ...over,
  }) as AppNotification;

describe("describeNotification", () => {
  it("marks names and log titles as keep-case parts", () => {
    expect(describeNotification(comment("author"), NOW)).toEqual([
      { keep: "Ben" },
      " commented on your post in ",
      { keep: "Tokyo Trip" },
    ]);
  });

  it.each([
    ["author", "Ben commented on your post in Tokyo Trip"],
    ["subscriber", "Ben commented on a post you follow in Tokyo Trip"],
    [undefined, "Ben commented in Tokyo Trip"],
  ] as const)("words a comment by reason %s", (reason, text) => {
    expect(notificationText(comment(reason), NOW)).toBe(text);
  });

  it("words a reaction, defaulting to your post", () => {
    const reaction = {
      ...base,
      type: "reaction",
      postId: "p1",
      actorId: "u2",
      actorName: "Ben",
      emoji: "🎉",
    } as AppNotification;
    expect(notificationText(reaction, NOW)).toBe("Ben reacted 🎉 to your post in Tokyo Trip");
    expect(notificationText({ ...reaction, reason: "subscriber" } as AppNotification, NOW)).toBe(
      "Ben reacted 🎉 to a post you follow in Tokyo Trip",
    );
  });

  it("words starting and joining a log", () => {
    expect(notificationText({ ...base, type: "log_created" } as AppNotification)).toBe(
      "you started Tokyo Trip",
    );
    expect(notificationText({ ...base, type: "log_joined" } as AppNotification)).toBe(
      "you joined Tokyo Trip",
    );
  });

  it("words the log timeline relative to now", () => {
    const ending = { ...base, type: "log_ending", endsAt: at("2026-11-10T20:00:00Z") };
    expect(notificationText(ending as AppNotification, NOW)).toBe(
      "Tokyo Trip ends in 8 hours: last chance to post",
    );
    const ended = {
      ...base,
      type: "log_ended",
      endsAt: at("2026-11-10T10:00:00Z"),
      summaryAt: at("2026-11-11T12:00:00Z"),
    };
    expect(notificationText(ended as AppNotification, NOW)).toBe(
      "Tokyo Trip has ended: summary ready in a day",
    );
    expect(notificationText(ended as AppNotification, new Date("2026-11-12T00:00:00Z"))).toBe(
      "Tokyo Trip has ended: the summary is ready",
    );
    const ready = { ...ended, type: "log_summary_ready" };
    expect(notificationText(ready as AppNotification, NOW)).toBe(
      "the summary of Tokyo Trip is ready",
    );
    expect(notificationHref(ready as AppNotification)).toBe(`/g/${base.groupId}`);
  });

  it("words budget alerts for the total and for one category", () => {
    expect(notificationText(budget(), NOW)).toBe("85% of your CAD budget used in Household");
    expect(
      notificationText(budget({ categoryId: "food", categoryName: "Food" } as never), NOW),
    ).toBe("85% of the Food CAD budget used in Household");
    expect(notificationText(budget({ type: "budget_exceeded", spent: 1200 } as never), NOW)).toBe(
      "over your CAD budget in Household",
    );
    expect(
      notificationText(budget({ type: "budget_projected", projected: 1400 } as never), NOW),
    ).toBe("on track to go over your CAD budget in Household this month");
  });

  it("names the achievement for a milestone, keeping the knick-knack a surprise", () => {
    const n = {
      id: "milestone_heart_leaf",
      type: "milestone_earned",
      item: "heart_leaf",
      findId: "f1",
      createdAt: at("2026-11-10T11:00:00Z"),
      readAt: null,
    } as AppNotification;
    expect(describeNotification(n, NOW)).toEqual(["achievement unlocked: ", { keep: "Off We Go" }]);
    expect(notificationText(n, NOW)).not.toContain("leaf");
    expect(notificationDetail(n)).toBe("your budget buddy has something for you");
    expect(notificationHref(n)).toBe("/dashboard#buddy-news");
    expect(notificationText({ ...n, item: "from_the_future" } as AppNotification, NOW)).toBe(
      "achievement unlocked: something new",
    );
  });

  it("links a gift to unwrapping it, not just to the drawer", () => {
    const n = {
      id: "gift_f9",
      type: "gift_received",
      actorId: "mina",
      actorName: "Mina",
      findId: "f9",
      createdAt: at("2026-11-10T11:00:00Z"),
      readAt: null,
    } as AppNotification;
    expect(describeNotification(n, NOW)).toEqual([{ keep: "Mina" }, " sent you a gift"]);
    expect(notificationHref(n)).toBe("/dashboard?unwrap=f9#knickknacks");
  });

  it("names an engagement achievement and links to the /me list", () => {
    const n = {
      id: "achievement_first_gift",
      type: "achievement_earned",
      achievement: "first_gift",
      createdAt: at("2026-11-10T11:00:00Z"),
      readAt: null,
    } as AppNotification;
    expect(describeNotification(n, NOW)).toEqual([
      "achievement unlocked",
      ": ",
      { keep: "Gift Giver" },
    ]);
    expect(notificationDetail(n)).toBe("gave a friend a first gift");
    expect(notificationHref(n)).toBe("/me#achievements");
    expect(notificationIcon(n)).toBe("star");
    const newer = { ...n, achievement: "from_the_future" } as AppNotification;
    expect(notificationText(newer, NOW)).toBe("achievement unlocked");
    expect(notificationDetail(newer)).toBeUndefined();
  });

  it("falls back to a generic line for a type this build doesn't know", () => {
    const unknown = { ...base, type: "from_the_future" } as unknown as AppNotification;
    expect(notificationText(unknown)).toBe("something happened in Tokyo Trip");
    expect(notificationHref(unknown)).toBe("/g/g1");
    expect(notificationIcon(unknown)).toBe("notification");
  });
});

describe("notificationDetail", () => {
  it("quotes comment excerpts and states budget amounts", () => {
    expect(notificationDetail(comment())).toBe("Looks great");
    expect(notificationDetail(budget())).toBe("850 CAD of 1,000 CAD");
    expect(notificationDetail(budget({ type: "budget_projected", projected: 1400 } as never))).toBe(
      "about 1,400 CAD by month end, against 1,000 CAD",
    );
  });
});

describe("notificationHref", () => {
  it("links social and ledger logs to their pages", () => {
    expect(notificationHref({ ...base, type: "log_joined" } as AppNotification)).toBe("/g/g1");
    expect(
      notificationHref({ ...base, type: "log_joined", logKind: "ledger" } as AppNotification),
    ).toBe("/l/g1");
  });

  it("links comments and reactions to the post itself", () => {
    expect(notificationHref(comment("author"))).toBe("/g/g1?post=p1&comment=c1");
    const reaction = {
      ...base,
      type: "reaction",
      postId: "p1",
      actorId: "u2",
      actorName: "Ben",
      emoji: "🎉",
    } as AppNotification;
    expect(notificationHref(reaction)).toBe("/g/g1?post=p1");
  });

  it("links budget alerts to that month's stats", () => {
    expect(notificationHref(budget())).toBe("/l/l1/stats?month=2026-11");
  });
});

describe("notification preferences", () => {
  it("has a default for every type, plus category budgets off by default", () => {
    for (const type of Object.keys(NOTIFICATION_TYPES)) {
      expect(NOTIFICATION_PREF_DEFAULTS).toHaveProperty(type);
    }
    expect(NOTIFICATION_PREF_DEFAULTS.budget_category).toBe(false);
    expect(NOTIFICATION_PREF_DEFAULTS.budget_exceeded).toBe(true);
  });

  it("uses the user's choice when set, the default otherwise", () => {
    expect(isNotificationEnabled(undefined, "comment")).toBe(true);
    expect(isNotificationEnabled({ comment: false }, "comment")).toBe(false);
    expect(isNotificationEnabled({ budget_category: true }, "budget_category")).toBe(true);
    expect(isNotificationEnabled({}, "budget_category")).toBe(false);
  });
});

describe("unread badge", () => {
  it("counts notifications without readAt", () => {
    expect(
      countUnread([{ readAt: null }, { readAt: at("2026-11-10T00:00:00Z") }, { readAt: null }]),
    ).toBe(2);
  });

  it("shows nothing, then 1–9, then 9+", () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(1)).toBe("1");
    expect(unreadBadge(9)).toBe("9");
    expect(unreadBadge(10)).toBe("9+");
    expect(unreadBadge(20)).toBe("9+");
  });
});

describe("isEmailEnabled", () => {
  it("defaults email on only for the key types", async () => {
    const { EMAIL_PREF_DEFAULTS } = await import("@/utils/notificationTypes");
    expect(
      Object.entries(EMAIL_PREF_DEFAULTS)
        .filter(([, on]) => on)
        .map(([t]) => t)
        .sort(),
    ).toEqual([
      "budget_exceeded",
      "circle_invite",
      "friend_request",
      "goal_ended",
      "log_ended",
      "log_ending",
      "log_invite",
      "log_summary_ready",
      "payment_recorded",
      "sublog_counted",
    ]);
  });

  it("needs email unpaused, the type on in-app, and the email pref on", async () => {
    const { isEmailEnabled } = await import("@/utils/notificationTypes");
    expect(isEmailEnabled(undefined, "log_ending")).toBe(true);
    expect(isEmailEnabled({ emailPaused: true }, "log_ending")).toBe(false);
    expect(isEmailEnabled({ notificationPrefs: { log_ending: false } }, "log_ending")).toBe(false);
    expect(isEmailEnabled({ emailPrefs: { comment: true } }, "comment")).toBe(true);
    expect(isEmailEnabled({ emailPrefs: { log_joined: true } }, "log_joined")).toBe(false);
  });
});

describe("sublog_counted", () => {
  const base = {
    id: "n",
    type: "sublog_counted" as const,
    groupId: "bali",
    groupName: "bali 2026",
    logKind: "ledger" as const,
    parentId: "home",
    parentTitle: "household",
    lineName: "bali",
    createdAt: {} as never,
    readAt: null,
  };

  it("names who linked, or says a join made it count", async () => {
    const { notificationText, notificationDetail, notificationHref } =
      await import("@/utils/notificationTypes");
    expect(notificationText({ ...base, reason: "linked" as const, actorName: "Alice" })).toBe(
      "Alice linked bali 2026 to household",
    );
    expect(notificationText({ ...base, reason: "joined" as const })).toBe(
      "your spending in bali 2026 now counts in household",
    );
    expect(notificationDetail({ ...base, reason: "joined" as const })).toContain(
      "everyone in household",
    );
    expect(notificationHref({ ...base, reason: "joined" as const })).toBe("/l/bali");
  });
});
