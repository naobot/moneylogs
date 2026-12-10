import { isPayment, isPlaceholder } from "./ledgerAggregate";

/**
 * Who hears about a payment (split costs) and how it reads for them: the other side,
 * when that's a member of the log. "paid_you": the author paid them. "you_paid": the
 * author says they were paid by them. A person without an account has no inbox; a payment
 * to or from yourself can't happen (the rules need two sides, one of them the author).
 */
export type PaymentNotice = {
  recipientUid: string;
  direction: "paid_you" | "you_paid";
};

export const paymentNotice = (
  entry: { kind?: unknown; from?: unknown; to?: unknown; authorUid?: unknown } | undefined,
  memberUids: ReadonlyArray<string>,
): PaymentNotice | null => {
  if (!entry || !isPayment(entry)) return null;
  const { from, to, authorUid } = entry;
  if (typeof from !== "string" || typeof to !== "string" || typeof authorUid !== "string")
    return null;
  const other = from === authorUid ? to : to === authorUid ? from : null;
  if (!other || other === authorUid || isPlaceholder(other) || !memberUids.includes(other))
    return null;
  return { recipientUid: other, direction: from === authorUid ? "paid_you" : "you_paid" };
};

/** The words after the author's name (push, email and app say the same). */
export const paymentNoticeWords = (direction: unknown): string =>
  direction === "you_paid" ? "recorded a payment from you" : "paid you";
