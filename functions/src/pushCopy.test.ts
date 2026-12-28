import { describe, expect, it } from "vite-plus/test";
import { deadDevices, fallbackPath, pushCopy } from "./pushCopy";

describe("pushCopy", () => {
  it("titles posts by their log and says who did what", () => {
    expect(
      pushCopy({
        type: "comment",
        groupName: "Lisbon",
        actorName: "Maya",
        reason: "author",
        excerpt: "worth it!",
      }),
    ).toEqual({ title: "Lisbon", body: "Maya commented on your post: worth it!" });
    expect(
      pushCopy({
        type: "reaction",
        groupName: "Lisbon",
        actorName: "Theo",
        reason: "subscriber",
        emoji: "🔥",
      }),
    ).toEqual({ title: "Lisbon", body: "Theo reacted 🔥 to a post you follow" });
  });

  it("says where a sublog's spending now counts", () => {
    expect(
      pushCopy({ type: "sublog_counted", groupName: "bali 2026", parentTitle: "household" }),
    ).toEqual({
      title: "bali 2026",
      body: "Your spending here now also counts in household, as one line its members can see.",
    });
  });

  it("covers the log timeline", () => {
    expect(pushCopy({ type: "log_ending", groupName: "Lisbon" })?.body).toMatch(/last chance/);
    expect(pushCopy({ type: "log_ended", groupName: "Lisbon" })?.body).toBe("This log has ended.");
    const at = (iso: string) => new Date(iso);
    expect(
      pushCopy({
        type: "log_ended",
        groupName: "Lisbon",
        endsAt: at("2026-11-20T12:00:00Z"),
        summaryAt: at("2026-11-21T09:00:00Z"),
      })?.body,
    ).toBe("This log has ended.");
    expect(
      pushCopy({
        type: "log_ended",
        groupName: "Lisbon",
        endsAt: at("2026-11-21T09:00:00Z"),
        summaryAt: at("2026-11-21T09:00:00Z"),
      })?.body,
    ).toBe("This log has ended. The summary is ready.");
    expect(pushCopy({ type: "log_summary_ready", groupName: "Lisbon" })?.body).toMatch(
      /summary is ready/,
    );
  });

  it("covers budgets, total and per category", () => {
    expect(
      pushCopy({
        type: "budget_approaching",
        groupName: "Flat 2B",
        currency: "CAD",
        spent: 820,
        budget: 1000,
      }),
    ).toEqual({ title: "Flat 2B", body: "82% of your CAD budget used (820 CAD of 1,000 CAD)." });
    expect(
      pushCopy({
        type: "budget_exceeded",
        groupName: "Flat 2B",
        categoryName: "Groceries",
        currency: "CAD",
        spent: 410.5,
        budget: 400,
      })?.body,
    ).toBe("Over the Groceries CAD budget (410.5 CAD of 400 CAD).");
    expect(
      pushCopy({ type: "budget_projected", groupName: "Flat 2B", currency: "JPY" })?.body,
    ).toBe("On track to go over your JPY budget this month.");
  });

  it("covers friends, gifts and milestones, titled by the app", () => {
    expect(pushCopy({ type: "friend_request", actorId: "u1", actorName: "Ana" })).toEqual({
      title: "moneylogs",
      body: "Ana wants to be friends",
    });
    expect(pushCopy({ type: "friend_accepted", actorName: "Ana" })?.body).toBe(
      "Ana accepted your friend request",
    );
    expect(pushCopy({ type: "gift_received", actorName: "Ben", findId: "f1" })).toEqual({
      title: "moneylogs",
      body: "Ben sent you a gift. It's waiting, wrapped, in your knick-knack drawer.",
    });
    expect(pushCopy({ type: "milestone_earned", item: "copper_coin", findId: "f2" })).toEqual({
      title: "moneylogs",
      body: "Achievement unlocked: your budget buddy has something for you.",
    });
    expect(pushCopy({ type: "achievement_earned", achievement: "first_gift" })).toEqual({
      title: "moneylogs",
      body: "Achievement unlocked: Gift Giver",
    });
    expect(pushCopy({ type: "achievement_earned", achievement: "from_the_future" })?.body).toBe(
      "Achievement unlocked!",
    );
  });

  it("falls back when a friend's name is missing", () => {
    expect(pushCopy({ type: "friend_request" })?.body).toBe("Someone wants to be friends");
  });

  it("doesn't push notes about your own actions or unknown types", () => {
    expect(pushCopy({ type: "log_created", groupName: "Lisbon" })).toBeNull();
    expect(pushCopy({ type: "log_joined", groupName: "Lisbon" })).toBeNull();
    expect(pushCopy({ type: "something_new" })).toBeNull();
  });

  it("falls back when names are missing", () => {
    expect(pushCopy({ type: "reaction", emoji: "😂" })).toEqual({
      title: "moneylogs",
      body: "Someone reacted 😂 to your post",
    });
  });
});

describe("deadDevices", () => {
  it("drops only devices whose token FCM says is gone for good", () => {
    expect(
      deadDevices(
        ["a", "b", "c", "d"],
        [
          { success: true },
          { success: false, error: { code: "messaging/registration-token-not-registered" } },
          { success: false, error: { code: "messaging/internal-error" } },
          { success: false, error: { code: "messaging/invalid-registration-token" } },
        ],
      ),
    ).toEqual(["b", "d"]);
  });
});

describe("split_changed push", () => {
  it("says who changed what, under the log's name", () => {
    expect(
      pushCopy({ type: "split_changed", groupName: "kyoto", actorName: "Sam", change: "on" }),
    ).toEqual({ title: "kyoto", body: "Sam started splitting costs" });
    expect(
      pushCopy({
        type: "split_changed",
        groupName: "kyoto",
        actorName: "Sam",
        change: "proportions",
      })?.body,
    ).toBe("Sam changed how costs are split");
  });
});

describe("goal_ended push", () => {
  it("says how a goal went, with its figures", () => {
    const goal = {
      type: "goal_ended",
      groupName: "personal",
      what: "Eating out",
      spent: 24000,
      limit: 30000,
      currency: "JPY",
    };
    expect(pushCopy({ ...goal, status: "met" })).toEqual({
      title: "personal",
      body: "Goal met: Eating out, 24,000 JPY of 30,000 JPY.",
    });
    expect(pushCopy({ ...goal, status: "missed" })?.body).toBe(
      "Goal missed: Eating out, 24,000 JPY of 30,000 JPY.",
    );
    expect(pushCopy({ ...goal, status: "void" })?.body).toBe(
      "A goal ended: its log isn't open to you any more.",
    );
    expect(pushCopy({ ...goal, status: "void", voidReason: "baseline" })?.body).toBe(
      "A goal ended: Eating out had nothing to compare with.",
    );
  });
});

describe("payment_recorded push", () => {
  it("says who paid whom, and how much", () => {
    expect(
      pushCopy({
        type: "payment_recorded",
        groupName: "kyoto",
        actorName: "Sam",
        direction: "paid_you",
        amount: 4100,
        currency: "JPY",
      }),
    ).toEqual({ title: "kyoto", body: "Sam paid you: 4,100 JPY" });
    expect(
      pushCopy({
        type: "payment_recorded",
        groupName: "kyoto",
        actorName: "Sam",
        direction: "you_paid",
        amount: 12.5,
        currency: "USD",
      })?.body,
    ).toBe("Sam recorded a payment from you: 12.5 USD");
  });
});

describe("fallbackPath", () => {
  it("sends a split change's log along, for when it's been replaced", () => {
    expect(fallbackPath({ type: "split_changed", groupId: "abc123" })).toEqual({
      path: "/l/abc123",
    });
  });

  it("leaves everything else to the inbox", () => {
    expect(fallbackPath({ type: "comment", groupId: "abc123" })).toEqual({});
    expect(fallbackPath({ type: "split_changed", groupId: "../x" })).toEqual({});
  });
});

describe("goal circles", () => {
  const circle = { groupId: "c1", groupName: "january, gently" };

  it("says who asked, what was said, the evening's question and how it came out", () => {
    expect(pushCopy({ ...circle, type: "circle_invite", actorName: "Mika" })).toEqual({
      title: "january, gently",
      body: "Mika asked you into a goal circle",
    });
    expect(
      pushCopy({ ...circle, type: "circle_message", actorName: "Sam", excerpt: "feeling wobbly" }),
    ).toEqual({ title: "january, gently", body: "Sam: feeling wobbly" });
    expect(pushCopy({ ...circle, type: "circle_checkin_due", rhythm: "weekly" })?.body).toBe(
      "How's the week going? Tell the circle with a face.",
    );
    expect(pushCopy({ ...circle, type: "circle_ended", met: 2, counted: 3 })?.body).toBe(
      "It's over: 2 of 3 met their goals.",
    );
    expect(pushCopy({ ...circle, type: "circle_ended", met: 3, counted: 3 })?.body).toBe(
      "It's over: all 3 goals met.",
    );
  });

  it("opens the circle if the note is gone by the time of the tap", () => {
    expect(fallbackPath({ ...circle, type: "circle_message" })).toEqual({ path: "/c/c1" });
    expect(fallbackPath({ type: "circle_message", groupId: "../x" })).toEqual({});
    expect(fallbackPath({ ...circle, type: "comment" })).toEqual({});
  });
});
