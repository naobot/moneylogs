import { describe, it, expect } from "vite-plus/test";
import {
  circleMessageImagePaths,
  anonymiseCopiedDocs,
  authorIdsIn,
  excerpt,
  EXCERPT_MAX,
  imagePathsIn,
  ownedImagePaths,
  REPORT_SNAPSHOT_MAX,
  reportedVersion,
  reportSnapshot,
  NOTE_MAX,
  parseBlockRequest,
  parseReportRequest,
  parseResolveRequest,
  parseRestoreRequest,
  removedExpireAtMs,
  reportEmail,
  reportTargetPath,
  reportedText,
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

describe("authorIdsIn", () => {
  it("lists each post and comment author once", () => {
    expect(
      authorIdsIn([
        { path: "log_posts/p", data: { author: { id: "a" } } },
        { path: "log_posts/p/comments/c1", data: { authorId: { id: "b" } } },
        { path: "log_posts/p/comments/c2", data: { authorId: { id: "a" } } },
        { path: "log_posts/p/x/y", data: {} },
      ]),
    ).toEqual(["a", "b"]);
  });
});

describe("anonymiseCopiedDocs", () => {
  const docs = [
    {
      path: "log_posts/p",
      data: {
        author: { id: "a" },
        authorName: "Ann",
        commentSubscribers: [{ id: "a" }, { id: "b" }],
      },
    },
    { path: "log_posts/p/comments/c1", data: { authorId: { id: "b" }, authorName: "Bo" } },
  ];

  it("renames what the deleted person wrote and drops their subscription", () => {
    const out = anonymiseCopiedDocs(docs, new Set(["b"]), "deleted user");
    expect(out?.[0].data.authorName).toBe("Ann");
    expect(out?.[0].data.commentSubscribers).toEqual([{ id: "a" }]);
    expect(out?.[1].data.authorName).toBe("deleted user");
  });

  it("is null when nothing of theirs is in it", () => {
    expect(anonymiseCopiedDocs(docs, new Set(["z"]), "deleted user")).toBeNull();
  });
});

describe("imagePathsIn", () => {
  const bucket = "b.appspot.com";
  const link = (path: string) =>
    `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=t`;

  it("finds the log's processed photos and images linked in the text", () => {
    expect(
      imagePathsIn(
        {
          images: [link("images/L/p/a.webp")],
          content: `hi ![x](${link("inline/L/1.png")}) and https://example.com/z.png`,
        },
        bucket,
        "L",
      ),
    ).toEqual(["images/L/p/a.webp", "inline/L/1.png"]);
  });

  it("reads legacy public object links", () => {
    expect(
      imagePathsIn(
        { images: [`https://storage.googleapis.com/${bucket}/images/L/p/a.webp`] },
        bucket,
        "L",
      ),
    ).toEqual(["images/L/p/a.webp"]);
  });

  it("ignores another log's images, other buckets and bad links", () => {
    expect(
      imagePathsIn(
        {
          images: [link("images/OTHER/p/a.webp"), "not a url", link("images/L/../x")],
          content: "https://firebasestorage.googleapis.com/v0/b/other/o/images%2FL%2Fa",
        },
        bucket,
        "L",
      ),
    ).toEqual([]);
    expect(imagePathsIn({ images: [link("images/L/p/a.webp")] }, bucket, null)).toEqual([]);
  });
});

describe("reportSnapshot", () => {
  const storage = { bucket: "b.appspot.com", logId: "L" };
  const link = (path: string) =>
    `https://firebasestorage.googleapis.com/v0/b/b.appspot.com/o/${encodeURIComponent(path)}?alt=media&token=t`;

  it("keeps a post's text, bounded, and its images", () => {
    const snap = reportSnapshot(
      "post",
      { content: "x".repeat(REPORT_SNAPSHOT_MAX + 5), images: ["u", 3] },
      storage,
    );
    expect(snap.content).toHaveLength(REPORT_SNAPSHOT_MAX);
    expect(snap.images).toEqual(["u"]);
  });

  it("keeps an inline photo placed past the text cut-off", () => {
    const content = `${"x".repeat(REPORT_SNAPSHOT_MAX + 200)} ![p](${link("inline/L/9.png")})`;
    const snap = reportSnapshot("post", { content }, storage);
    expect(snap.content).not.toContain("inline");
    expect(snap.imagePaths).toEqual(["inline/L/9.png"]);
  });

  it("keeps a profile's name and place", () => {
    expect(
      reportSnapshot("profile", { displayName: "Ann", displayLocation: "Oslo" }, storage),
    ).toMatchObject({ content: "Ann · Oslo", images: [], imagePaths: [] });
  });

  it("is empty when the target is gone", () => {
    expect(reportSnapshot("comment", undefined, storage)).toMatchObject({
      content: "",
      images: [],
      imagePaths: [],
    });
  });
});

describe("reportedVersion", () => {
  const long = "x".repeat(REPORT_SNAPSHOT_MAX + 100);

  it("is the same for an unchanged long post", () => {
    expect(reportedVersion("post", { content: long })).toBe(
      reportedVersion("post", { content: long }),
    );
  });

  it("changes for an edit past the cut-off, and for a changed photo", () => {
    expect(reportedVersion("post", { content: `${long}a` })).not.toBe(
      reportedVersion("post", { content: `${long}b` }),
    );
    expect(reportedVersion("post", { content: "a", images: ["u1"] })).not.toBe(
      reportedVersion("post", { content: "a", images: ["u2"] }),
    );
  });
});

describe("ownedImagePaths", () => {
  it("revokes only the removed post's photos and inline images nothing else links", () => {
    expect(
      ownedImagePaths(
        ["images/L/p1/a.webp", "images/L/p2/b.webp", "inline/L/1.png", "inline/L/2.png"],
        "L",
        "p1",
        new Set(["inline/L/2.png"]),
      ),
    ).toEqual(["images/L/p1/a.webp", "inline/L/1.png"]);
  });

  it("never revokes a processed photo for a removed comment", () => {
    expect(ownedImagePaths(["images/L/p1/a.webp"], "L", null, new Set())).toEqual([]);
  });
});

describe("reporting a circle message", () => {
  it("needs the circle and the message", () => {
    expect(
      parseReportRequest({
        targetType: "circleMessage",
        targetId: "c1",
        messageId: "m1",
        reason: "harassment",
      }),
    ).toEqual({
      targetType: "circleMessage",
      targetId: "c1",
      messageId: "m1",
      reason: "harassment",
    });
    expect(
      parseReportRequest({ targetType: "circleMessage", targetId: "c1", reason: "spam" }),
    ).toBeNull();
    expect(
      parseReportRequest({ targetType: "post", targetId: "p1", messageId: "m1", reason: "spam" }),
    ).toBeNull();
  });

  it("points at the message and keeps its text", () => {
    expect(reportTargetPath({ targetType: "circleMessage", targetId: "c1", messageId: "m1" })).toBe(
      "circles/c1/messages/m1",
    );
    expect(reportedText("circleMessage", { kind: "text", text: "hey" })).toBe("hey");
    expect(
      reportSnapshot("circleMessage", { text: "hey" }, { bucket: "b", logId: null }),
    ).toMatchObject({ content: "hey", images: [], imagePaths: [] });
  });

  it("keeps a message's photo by its path, and nothing that isn't a talk photo", () => {
    const image = { path: "circles/c1/u1/17.jpg", width: 4, height: 3 };
    expect(
      reportSnapshot("circleMessage", { kind: "text", image }, { bucket: "b", logId: null }),
    ).toMatchObject({ content: "", imagePaths: ["circles/c1/u1/17.jpg"] });
    expect(circleMessageImagePaths({ image: { path: "images/l/p/x.jpg" } })).toEqual([]);
    expect(circleMessageImagePaths({ image: { path: "circles/c1/../x.jpg" } })).toEqual([]);
    expect(circleMessageImagePaths(undefined)).toEqual([]);
  });
});
