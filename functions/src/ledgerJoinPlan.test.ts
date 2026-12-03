import { describe, expect, it } from "vite-plus/test";
import { ledgerJoinState, parseJoinLedgerRequest } from "./ledgerJoinPlan";

describe("ledgerJoinState", () => {
  const ledger = { memberUids: ["a", "b"], max_participants: 3 };

  it("lets someone in while there's room", () => {
    expect(ledgerJoinState(ledger, "c")).toBe("open");
  });

  it("says when you're already in", () => {
    expect(ledgerJoinState(ledger, "a")).toBe("member");
  });

  it("refuses when the log is full", () => {
    expect(ledgerJoinState({ ...ledger, max_participants: 2 }, "c")).toBe("full");
  });

  it("treats a missing or deleting log as gone", () => {
    expect(ledgerJoinState(undefined, "c")).toBe("gone");
    expect(ledgerJoinState({ ...ledger, deleting: true }, "c")).toBe("gone");
  });
});

describe("parseJoinLedgerRequest", () => {
  it("accepts a document id", () => {
    expect(parseJoinLedgerRequest({ ledgerId: "abc_123" })).toEqual({ ledgerId: "abc_123" });
  });

  it("rejects anything else", () => {
    expect(parseJoinLedgerRequest({ ledgerId: "a/b" })).toBeNull();
    expect(parseJoinLedgerRequest({})).toBeNull();
    expect(parseJoinLedgerRequest(null)).toBeNull();
  });
});
