import { describe, it, expect } from "vite-plus/test";
import {
  memberHasUnreadPosts,
  commentsAreUnseen,
  isSubscribedToComments,
  postHasUnreadComments,
  unreadPostCount,
} from "@/utils/unread";

const GROUP = "group1";
const ts = (seconds: number) => ({ seconds });

describe("memberHasUnreadPosts", () => {
  const base = { member: { id: "m1", lastUpdated: { [GROUP]: ts(100) } }, groupId: GROUP };

  it("is false when the member is missing", () => {
    expect(memberHasUnreadPosts({ member: undefined, viewTracking: {}, groupId: GROUP })).toBe(
      false,
    );
  });

  it("is false when the member has never posted in this group", () => {
    expect(
      memberHasUnreadPosts({
        member: { id: "m1", lastUpdated: {} },
        viewTracking: {},
        groupId: GROUP,
      }),
    ).toBe(false);
  });

  it("is true when the member posted but the user has never viewed them", () => {
    expect(memberHasUnreadPosts({ ...base, viewTracking: {} })).toBe(true);
    expect(memberHasUnreadPosts({ ...base, viewTracking: undefined })).toBe(true);
  });

  it("is true when the member's latest post is newer than the last view", () => {
    const viewTracking = { [GROUP]: { m1: { lastViewedAt: ts(50) } } };
    expect(memberHasUnreadPosts({ ...base, viewTracking })).toBe(true);
  });

  it("is false when the last view is at or after the latest post", () => {
    expect(
      memberHasUnreadPosts({
        ...base,
        viewTracking: { [GROUP]: { m1: { lastViewedAt: ts(100) } } },
      }),
    ).toBe(false);
    expect(
      memberHasUnreadPosts({
        ...base,
        viewTracking: { [GROUP]: { m1: { lastViewedAt: ts(150) } } },
      }),
    ).toBe(false);
  });

  // Firestore reads back a not-yet-acked serverTimestamp() as null. The entry existing
  // means we already marked this viewed, so the bell must not flash back on while the
  // write is in flight — the window is long enough to see on mobile.
  it("is false while our mark-as-viewed write is still pending", () => {
    expect(
      memberHasUnreadPosts({
        ...base,
        viewTracking: { [GROUP]: { m1: { lastViewedAt: null } } },
      }),
    ).toBe(false);
  });

  it("distinguishes a pending write from never having viewed the member", () => {
    expect(
      memberHasUnreadPosts({ ...base, viewTracking: { [GROUP]: { m1: { lastViewedAt: null } } } }),
    ).toBe(false);
    // No entry at all for m1: genuinely never viewed, so the bell belongs on.
    expect(memberHasUnreadPosts({ ...base, viewTracking: { [GROUP]: {} } })).toBe(true);
  });

  it("shows the bell again once a pending write resolves and a newer post arrives", () => {
    // Write acked at t=100, then the member posts at t=150.
    const member = { id: "m1", lastUpdated: { [GROUP]: ts(150) } };
    expect(
      memberHasUnreadPosts({
        member,
        groupId: GROUP,
        viewTracking: { [GROUP]: { m1: { lastViewedAt: ts(100) } } },
      }),
    ).toBe(true);
  });
});

describe("commentsAreUnseen", () => {
  const post = { id: "p1", latestCommentAt: ts(100) };

  it("is false when the post has no comment activity", () => {
    expect(commentsAreUnseen(undefined, {})).toBe(false);
    expect(commentsAreUnseen({ id: "p1" }, {})).toBe(false);
  });

  it("is true when there is comment activity the user has never viewed", () => {
    expect(commentsAreUnseen(post, {})).toBe(true);
    expect(commentsAreUnseen(post, undefined)).toBe(true);
  });

  it("is true when the latest comment is newer than the last view", () => {
    expect(commentsAreUnseen(post, { p1: { lastViewedAt: ts(50) } })).toBe(true);
  });

  it("is false when the last view is at or after the latest comment", () => {
    expect(commentsAreUnseen(post, { p1: { lastViewedAt: ts(100) } })).toBe(false);
    expect(commentsAreUnseen(post, { p1: { lastViewedAt: ts(150) } })).toBe(false);
  });

  it("is false while our mark-as-viewed write is still pending", () => {
    expect(commentsAreUnseen(post, { p1: { lastViewedAt: null } })).toBe(false);
    // Distinct from having no subscription entry at all, which is genuinely unseen.
    expect(commentsAreUnseen(post, {})).toBe(true);
  });
});

describe("isSubscribedToComments", () => {
  it("is false without subscribers or a user id", () => {
    expect(isSubscribedToComments({ id: "p1" }, "u1")).toBe(false);
    expect(
      isSubscribedToComments({ id: "p1", commentSubscribers: [{ id: "u1" }] }, undefined),
    ).toBe(false);
  });

  it("reflects membership in the subscriber list", () => {
    const post = { id: "p1", commentSubscribers: [{ id: "u1" }, { id: "u2" }] };
    expect(isSubscribedToComments(post, "u1")).toBe(true);
    expect(isSubscribedToComments(post, "u3")).toBe(false);
  });
});

describe("postHasUnreadComments", () => {
  const subscribedPost = {
    id: "p1",
    latestCommentAt: ts(100),
    commentSubscribers: [{ id: "u1" }],
  };

  it("is false without a user", () => {
    expect(postHasUnreadComments(subscribedPost, undefined)).toBe(false);
  });

  it("is false when the user is not subscribed", () => {
    const user = { id: "u2", commentSubscriptions: {} };
    expect(postHasUnreadComments(subscribedPost, user)).toBe(false);
  });

  it("is true when subscribed with unseen comments", () => {
    const user = { id: "u1", commentSubscriptions: {} };
    expect(postHasUnreadComments(subscribedPost, user)).toBe(true);
  });

  it("is false when subscribed but already caught up", () => {
    const user = { id: "u1", commentSubscriptions: { p1: { lastViewedAt: ts(100) } } };
    expect(postHasUnreadComments(subscribedPost, user)).toBe(false);
  });

  it("is false while the mark-as-viewed write for that post is pending", () => {
    const user = { id: "u1", commentSubscriptions: { p1: { lastViewedAt: null } } };
    expect(postHasUnreadComments(subscribedPost, user)).toBe(false);
  });

  it("surfaces unread comments on your own post (author is auto-subscribed)", () => {
    // The current user authored p1 and is therefore in commentSubscribers; a newer
    // comment they haven't seen must count as unread on their own log.
    const ownPost = { id: "p1", latestCommentAt: ts(200), commentSubscribers: [{ id: "me" }] };
    const user = { id: "me", commentSubscriptions: { p1: { lastViewedAt: ts(100) } } };
    expect(postHasUnreadComments(ownPost, user)).toBe(true);
  });
});

describe("unreadPostCount", () => {
  const ts = (seconds: number) => ({ seconds });
  const member = { id: "m1", lastUpdated: { g1: ts(300) } };
  const post = (author: string, created: number | null) => ({
    author: { id: author },
    createdAt: created === null ? null : ts(created),
  });
  const posts = [post("m1", 100), post("m1", 250), post("m1", 290), post("m2", 280)];

  it("counts the member's posts written since you last looked", () => {
    const viewTracking = { g1: { m1: { lastViewedAt: ts(200) } } };
    expect(unreadPostCount({ member, posts, viewTracking, groupId: "g1" })).toBe(2);
  });

  it("counts all of them when you've never looked", () => {
    expect(unreadPostCount({ member, posts, viewTracking: {}, groupId: "g1" })).toBe(3);
  });

  it("is zero when you're caught up, and at least one when the new post isn't loaded", () => {
    const caughtUp = { g1: { m1: { lastViewedAt: ts(400) } } };
    expect(unreadPostCount({ member, posts, viewTracking: caughtUp, groupId: "g1" })).toBe(0);
    const viewTracking = { g1: { m1: { lastViewedAt: ts(295) } } };
    expect(unreadPostCount({ member, posts, viewTracking, groupId: "g1" })).toBe(1);
  });

  it("counts a post still waiting for its server timestamp", () => {
    const viewTracking = { g1: { m1: { lastViewedAt: ts(295) } } };
    const withPending = [...posts, post("m1", null), post("m1", null)];
    expect(unreadPostCount({ member, posts: withPending, viewTracking, groupId: "g1" })).toBe(2);
  });
});
