import { describe, expect, it } from "vite-plus/test";
import { paymentNotice } from "./paymentNoticePlan";

const members = ["alice", "sam"];

describe("paymentNotice", () => {
  it("tells the member the author paid", () => {
    expect(
      paymentNotice({ kind: "payment", from: "alice", to: "sam", authorUid: "alice" }, members),
    ).toEqual({ recipientUid: "sam", direction: "paid_you" });
  });

  it("tells the member the author says paid them", () => {
    expect(
      paymentNotice({ kind: "payment", from: "sam", to: "alice", authorUid: "alice" }, members),
    ).toEqual({ recipientUid: "sam", direction: "you_paid" });
  });

  it("tells nobody about a person without an account, a former member or an expense", () => {
    expect(
      paymentNotice({ kind: "payment", from: "alice", to: "p-mum", authorUid: "alice" }, members),
    ).toBeNull();
    expect(
      paymentNotice({ kind: "payment", from: "jo", to: "alice", authorUid: "alice" }, members),
    ).toBeNull();
    expect(paymentNotice({ from: "alice", to: "sam", authorUid: "alice" }, members)).toBeNull();
    expect(paymentNotice(undefined, members)).toBeNull();
  });

  it("ignores a payment its author isn't a side of", () => {
    expect(
      paymentNotice({ kind: "payment", from: "sam", to: "kai", authorUid: "alice" }, [
        ...members,
        "kai",
      ]),
    ).toBeNull();
  });
});
