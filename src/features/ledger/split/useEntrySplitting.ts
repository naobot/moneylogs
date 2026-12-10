import { useMemo } from "react";
import { useCurrentUser } from "@/contexts";
import { profileName, useProfiles } from "@/hooks/useProfiles";
import type { Ledger } from "@/types/ledger";
import { splitLogOf, splitParticipants } from "@/utils/split";
import type { EntrySplitting } from "@/features/ledger/components/EntryForm";

/**
 * What the entry form and list need to split costs in a log: its settings, members and
 * people, and who's who. Undefined for a log that has never split costs.
 */
export const useEntrySplitting = (
  ledger: Pick<Ledger, "split" | "memberUids" | "members" | "people">,
): EntrySplitting | undefined => {
  const { user } = useCurrentUser();
  const docIds = useMemo(() => (ledger.members ?? []).map((m) => m.id), [ledger.members]);
  const profiles = useProfiles(ledger.split ? docIds : []);
  return useMemo(() => {
    if (!ledger.split || !user) return undefined;
    const memberName = new Map(
      (ledger.memberUids ?? []).map((uid, i) => [
        uid,
        ledger.members?.[i] ? profileName(profiles, ledger.members[i].id) : undefined,
      ]),
    );
    const personName = new Map((ledger.people ?? []).map((p) => [p.id, p.name]));
    return {
      log: splitLogOf(ledger),
      participants: splitParticipants(ledger, (id) => profileName(profiles, id), user.userId),
      you: user.userId,
      nameOf: (id: string) =>
        id === user.userId
          ? "you"
          : (personName.get(id) ?? memberName.get(id) ?? "someone who left"),
    };
  }, [ledger, profiles, user]);
};
