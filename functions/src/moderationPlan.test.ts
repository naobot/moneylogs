import { describe, it, expect } from "vite-plus/test";
import {
  excerpt,
  EXCERPT_MAX,
  NOTE_MAX,
  parseBlockRequest,
  parseReportRequest,
  parseResolveRequest,
  parseRestoreRequest,
  removedExpireAtMs,
  reportEmail,
  reportTargetPath,
  restoreOrder,
  withoutBlockers,
} from "./moderationPlan";

describe("parseReportRequest", () => {
  it("accepts a post, comment or profile report", () => {
    expect(parseReportRequest({ targetType: "post", targetId: "p1", reason: "spam" })).toEqual({
      targetType: "post",
      targetId: "p1",
      reason: "spam",
    });
    expect(
      parseReportRequest({
        targetType: "comment",
        targetId: "p1",
        commentId: "c1",
        reason: "harassment",
      }),
    ).toEqual({ targetType: "comment", targetId: "p1", commentId: "c1", reason: "harassment" });
    expect(parseReportRequest({ targetType: "profile", targetId: "u1", reason: "other" })).toEqual({
      targetType: "profile",
      targetId: "u1",
      reason: "other",
    });
  });

  it("trims the note, caps it, and drops an empty one", () => {
    const long = "x".repeat(NOTE_MAX + 50);
    expect(
      parseReportRequest({ targetType: "post", targetId: "p", reason: "spam", note: `  ${long} ` })
        ?.note,
    ).toHaveLength(NOTE_MAX);
    expect(
      parseReportRequest({ targetType: "post", targetId: "p", reason: "spam", note: "   " }),
    ).not.toHaveProperty("note");
  });

  it("rejects anything malformed", () => {
    for (const bad of [
      null,
      "post",
      { targetType: "ledger", targetId: "p", reason: "spam" },
      { targetType: "post", targetId: "a/b", reason: "spam" },
      { targetType: "post", targetId: "p", reason: "rude" },
      { targetType: "comment", targetId: "p", reason: "spam" },
      { targetType: "post", targetId: "p", commentId: "c", reason: "spam" },
      { targetType: "post", targetId: "p", reason: "spam", note: 5 },
    ]) {
      expect(parseReportRequest(bad)).toBeNull();
    }
  });
});

describe("reportTargetPath", () => {
  it("points at the reported doc", () => {
    expect(reportTargetPath({ targetType: "profile", targetId: "u" })).toBe("users/u");
    expect(reportTargetPath({ targetType: "post", targetId: "p" })).toBe("log_posts/p");
    expect(reportTargetPath({ targetType: "comment", targetId: "p", commentId: "c" })).toBe(
      "log_posts/p/comments/c",
    );
  });
});

describe("parseBlockRequest / parseResolveRequest", () => {
  it("validates ids and actions", () => {
    expect(parseBlockRequest({ otherUserDocId: "u1" })).toEqual({ otherUserDocId: "u1" });
    expect(parseBlockRequest({ otherUserDocId: "../x" })).toBeNull();
    expect(parseBlockRequest(undefined)).toBeNull();
    expect(parseResolveRequest({ reportId: "r", action: "dismiss" })).toEqual({
      reportId: "r",
      action: "dismiss",
    });
    expect(parseResolveRequest({ reportId: "r", action: "ban" })).toBeNull();
  });
});

describe("withoutBlockers", () => {
  it("drops the actor and anyone who blocked them", () => {
    expect(withoutBlockers(["a", "b", "c", "me"], "me", new Set(["b"]))).toEqual(["a", "c"]);
  });
});

describe("reportEmail", () => {
  it("says what and why, links to the queue, and carries no content", () => {
    const email = reportEmail(
      { id: "r1", targetType: "comment", reason: "sexual_violent" },
      "https://x",
    );
    expect(email.subject).toBe("moneylogs: comment reported for sexual or violent content");
    expect(email.text).toContain("https://x/admin#reports");
    expect(email.text).toContain("r1");
  });
});

describe("excerpt", () => {
  it("flattens whitespace and caps the length", () => {
    expect(excerpt("a\n\n  b")).toBe("a b");
    expect(excerpt("y".repeat(EXCERPT_MAX + 5))).toHaveLength(EXCERPT_MAX + 1);
    expect(excerpt(undefined)).toBe("");
  });
});

describe("removed content copies", () => {
  it("keeps a copy for 30 days", () => {
    expect(removedExpireAtMs(0)).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("restores parents before what's under them", () => {
    const docs = [
      { path: "log_posts/p/comments/c/reactions/r" },
      { path: "log_posts/p" },
      { path: "log_posts/p/comments/c" },
    ];
    expect(restoreOrder(docs).map((d) => d.path)).toEqual([
      "log_posts/p",
      "log_posts/p/comments/c",
      "log_posts/p/comments/c/reactions/r",
    ]);
  });

  it("parses a restore request", () => {
    expect(parseRestoreRequest({ removedId: "abc" })).toEqual({ removedId: "abc" });
    expect(parseRestoreRequest({ removedId: "a/b" })).toBeNull();
    expect(parseRestoreRequest(null)).toBeNull();
  });
});
