import { useMemo } from "react";
import { useCurrentUser } from "@/contexts";
import { useFormerMemberNames } from "@/hooks/useFormerMemberNames";
import { useLedgerBalances } from "@/hooks/useLedgerBalances";
import type { Ledger } from "@/types/ledger";
import { balanceRows, settleCandidates, settleUpFor } from "@/utils/balances";
import { isPlaceholder, peopleOf } from "@/utils/split";
import SettleSheet, { type SettleStart } from "./SettleSheet";
import { useEntrySplitting } from "./useEntrySplitting";

/**
 * The settle sheet outside the balances view (a payment's edit from the entries list):
 * mount it only while open, so the balances are read only then.
 */
export const LedgerSettleSheet = ({
  ledger,
  start,
  today,
  onClose,
}: {
  ledger: Ledger;
  start: SettleStart;
  today: string;
  onClose: () => void;
}) => {
  const { user } = useCurrentUser();
  const splitting = useEntrySplitting(ledger);
  const { balances } = useLedgerBalances(ledger.id);
  const net = balances?.net;
  const formerUids = useMemo(() => {
    const members = new Set(ledger.memberUids ?? []);
    return Object.keys(net ?? {}).filter((id) => !members.has(id) && !isPlaceholder(id));
  }, [net, ledger.memberUids]);
  const formerNames = useFormerMemberNames(ledger.id, formerUids);
  const rows = useMemo(
    () =>
      balanceRows(net, splitting?.participants ?? [], peopleOf(ledger), (id) =>
        formerNames.get(id),
      ),
    [net, splitting, ledger, formerNames],
  );
  const plan = useMemo(() => settleUpFor(net, user?.userId ?? ""), [net, user]);
  if (!user) return null;
  return (
    <SettleSheet
      start={start}
      onClose={onClose}
      ledgerId={ledger.id}
      defaultCurrency={ledger.defaultCurrency}
      author={{ uid: user.userId, userDocId: user.id, displayName: user.displayName }}
      candidates={settleCandidates(rows)}
      plan={plan}
      net={net}
      today={today}
      from="entries"
    />
  );
};

export default LedgerSettleSheet;
