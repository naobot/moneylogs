import { describe, it, expect } from "vite-plus/test";
import {
  leaverUserFields,
  monthReviewIdRange,
  parseLeaveLogRequest,
  planLeaveLedger,
  planLeaveSocial,
} from "./leaveLogPlan";

const ref = (id: string) => ({ id });

describe("parseLeaveLogRequest", () => {
  it("accepts { kind, id } and rejects anything else", () => {
    expect(parseLeaveLogRequest({ kind: "social", id: "g1" })).toEqual({
      kind: "social",
      id: "g1",
    });
    expect(parseLeaveLogRequest({ kind: "ledger", id: "g1" })).toBeNull();
    expect(parseLeaveLogRequest({ kind: "financial", id: "a/b" })).toBeNull();
    expect(parseLeaveLogRequest(null)).toBeNull();
  });
});

describe("planLeaveSocial", () => {
  // joinLog puts new members first: newest … oldest.
  const members = [ref("newest"), ref("meDoc"), ref("oldest")];

  it("removes a member who isn't the creator", () => {
    expect(planLeaveSocial({ members, createdBy: "otherUid" }, "me", "meDoc")).toEqual({
      action: "leave",
      members: [ref("newest"), ref("oldest")],
    });
  });

  it("passes creatorship to the longest-standing remaining member", () => {
    expect(planLeaveSocial({ members, createdBy: "me" }, "me", "meDoc")).toEqual({
      action: "leave",
      members: [ref("newest"), ref("oldest")],
      newCreatorDocId: "oldest",
    });
  });

  it("leaves old logs without a creator alone", () => {
    const plan = planLeaveSocial({ members }, "me", "meDoc");
    expect(plan).toEqual({ action: "leave", members: [ref("newest"), ref("oldest")] });
  });

  it("refuses the last member", () => {
    expect(planLeaveSocial({ members: [ref("meDoc")], createdBy: "me" }, "me", "meDoc")).toEqual({
      action: "last_member",
    });
  });

  it("refuses someone who isn't a member", () => {
    expect(planLeaveSocial({ members: [ref("a")] }, "me", "meDoc")).toEqual({
      action: "not_member",
    });
  });
});

describe("planLeaveLedger", () => {
  // joinLedger appends: creator … newest.
  const data = {
    members: [ref("creatorDoc"), ref("meDoc"), ref("newDoc")],
    memberUids: ["creator", "me", "new"],
    createdBy: "creator",
  };

  it("removes a member, keeping both arrays aligned", () => {
    expect(planLeaveLedger("L1", data, "me", "meDoc")).toEqual({
      action: "leave",
      members: [ref("creatorDoc"), ref("newDoc")],
      memberUids: ["creator", "new"],
    });
  });

  it("passes creatorship to the longest-standing remaining member", () => {
    expect(planLeaveLedger("L1", data, "creator", "creatorDoc")).toEqual({
      action: "leave",
      members: [ref("meDoc"), ref("newDoc")],
      memberUids: ["me", "new"],
      createdBy: "me",
    });
  });

  it("records the successor on older ledgers whose creator is implied", () => {
    const legacy = { members: data.members, memberUids: data.memberUids };
    expect(planLeaveLedger("L1", legacy, "creator", "creatorDoc")).toMatchObject({
      action: "leave",
      memberUids: ["me", "new"],
      createdBy: "me",
    });
    expect(planLeaveLedger("L1", legacy, "me", "meDoc")).not.toHaveProperty("createdBy");
  });

  it("refuses the last member", () => {
    const solo = { members: [ref("meDoc")], memberUids: ["me"], createdBy: "me" };
    expect(planLeaveLedger("L1", solo, "me", "meDoc")).toEqual({ action: "last_member" });
  });

  it("refuses someone who isn't a member", () => {
    expect(planLeaveLedger("L1", data, "stranger", "strangerDoc")).toEqual({
      action: "not_member",
    });
  });

  it("never lets anyone leave their personal ledger", () => {
    const shared = { ...data, createdBy: "me" };
    expect(planLeaveLedger("personal-me", shared, "me", "meDoc")).toEqual({ action: "personal" });
  });
});

describe("leaverUserFields", () => {
  it("clears the log's bookkeeping, plus the ledger tour for ledgers", () => {
    expect(leaverUserFields("social", "g1", ["p1"])).toContain("commentSubscriptions.p1");
    expect(leaverUserFields("social", "g1", [])).not.toContain("tutorials.ledgerTours.g1");
    expect(leaverUserFields("financial", "L1", [])).toContain("tutorials.ledgerTours.L1");
    expect(leaverUserFields("financial", "L1", [])).toContain("archivedLogs.L1");
  });
});

describe("monthReviewIdRange", () => {
  it("brackets the ledger's review ids", () => {
    const [from, to] = monthReviewIdRange("L1");
    expect("L1_2026-11" >= from && "L1_2026-11" < to).toBe(true);
    expect("L10_2026-11" >= from && "L10_2026-11" < to).toBe(false);
  });
});
