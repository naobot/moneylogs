/**
 * Pure rules for joining a financial log through its invite link (ledgerJoin.ts), kept
 * free of the SDK so root Vitest can test them.
 */

export type LedgerJoinState = "gone" | "member" | "full" | "open";

export const ledgerJoinState = (
  ledger: { memberUids?: unknown; max_participants?: unknown; deleting?: unknown } | undefined,
  uid: string,
): LedgerJoinState => {
  if (!ledger || ledger.deleting) return "gone";
  const uids = Array.isArray(ledger.memberUids) ? ledger.memberUids : [];
  if (uids.includes(uid)) return "member";
  const max = typeof ledger.max_participants === "number" ? ledger.max_participants : 0;
  return uids.length + 1 > max ? "full" : "open";
};

/** `{ ledgerId }` from the client, or null if malformed. */
export const parseJoinLedgerRequest = (data: unknown): { ledgerId: string } | null => {
  const ledgerId = (data as { ledgerId?: unknown } | null)?.ledgerId;
  return typeof ledgerId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(ledgerId)
    ? { ledgerId }
    : null;
};
