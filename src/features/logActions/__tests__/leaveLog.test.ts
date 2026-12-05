import { describe, it, expect } from "vite-plus/test";
import { canLeaveLog, leaveSuccessorId } from "@/features/logActions/leaveLog";

const me = { id: "doc-1", userId: "uid-1" };

describe("canLeaveLog", () => {
  it("lets a member leave a log with others in it", () => {
    expect(canLeaveLog("g1", ["doc-2", "doc-1"], me)).toBe(true);
  });

  it("not the last member, a non-member, or without a user", () => {
    expect(canLeaveLog("g1", ["doc-1"], me)).toBe(false);
    expect(canLeaveLog("g1", ["doc-2"], me)).toBe(false);
    expect(canLeaveLog("g1", undefined, me)).toBe(false);
    expect(canLeaveLog("g1", ["doc-1", "doc-2"], null)).toBe(false);
  });

  it("never the personal ledger", () => {
    expect(canLeaveLog("personal-uid-1", ["doc-1", "doc-2"], me)).toBe(false);
  });
});

describe("leaveSuccessorId", () => {
  it("is the last remaining member of a social log (newest first)", () => {
    expect(leaveSuccessorId("social", ["new", "doc-1", "old"], "doc-1")).toBe("old");
    expect(leaveSuccessorId("social", ["new", "doc-1"], "doc-1")).toBe("new");
  });

  it("is the first remaining member of a ledger (oldest first)", () => {
    expect(leaveSuccessorId("financial", ["doc-1", "old", "new"], "doc-1")).toBe("old");
  });
});
