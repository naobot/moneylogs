import { useMemo, useState } from "react";

import SectionLabel from "@/components/SectionLabel";
import { useCurrentUser } from "@/contexts";
import { useLedgerSplitQuery } from "@/hooks/useLedgerSplitQuery";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import type { Ledger, LedgerCategory } from "@/types/ledger";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { isEqualParts, partsLabel, splitParticipants, withCategoryParts } from "@/utils/split";
import { ProportionsEditor } from "./SplitSection";
import "./split.scss";

/**
 * A category's own split in the categories window, while the log splits costs: e.g.
 * lodging 2 : 1 : 1 when everything else is equal. Without one, the log's proportions
 * apply. Like the log's, it applies to entries logged from then on.
 */
export const CategorySplit = ({
  ledger,
  category,
}: {
  ledger: Ledger;
  category: LedgerCategory;
}) => {
  const { user } = useCurrentUser();
  const { updateSplit } = useLedgerSplitQuery();
  const [error, setError] = useState<string | null>(null);
  const memberDocIds = useMemo(() => (ledger.members ?? []).map((m) => m.id), [ledger.members]);
  const profiles = useProfiles(memberDocIds);
  const participants = splitParticipants(
    ledger,
    (docId) => profileName(profiles, docId),
    user?.userId,
  );
  if (!user || participants.length < 2) return null;
  const own = ledger.split?.byCategory?.[category.id];

  return (
    <section className="CategoryDetail__section SplitSection">
      <SectionLabel as="h3">split</SectionLabel>
      <ProportionsEditor
        key={JSON.stringify(own ?? {})}
        participants={participants}
        weights={own}
        busy={updateSplit.isLoading}
        label="proportions"
        note="Applies to new entries in this category. What's logged keeps its split."
        unset={{
          label: "log's",
          summary: `the log's (${partsLabel(ledger.split?.weights, participants)})`,
        }}
        onSave={async (weights) => {
          setError(null);
          try {
            await updateSplit.mutate({
              ledgerId: ledger.id,
              uid: user.userId,
              change: (current) => ({
                byCategory: withCategoryParts(current.byCategory, category.id, weights),
              }),
            });
            track("split_defaults_changed", { level: "category", equal: isEqualParts(weights) });
          } catch (err) {
            reportError(err, { feature: "split", action: "category_split", toast: false });
            setError("Couldn't save that. Please try again.");
          }
        }}
      />
      {error && <p className="error-message">{error}</p>}
    </section>
  );
};

export default CategorySplit;
