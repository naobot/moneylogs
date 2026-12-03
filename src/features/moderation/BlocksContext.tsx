import { PropsWithChildren, useEffect, useMemo } from "react";
import { collection } from "firebase/firestore";

import { db } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { useFirebaseCollection } from "@/hooks/useFirebase";
import { reportError } from "@/utils/reportError";
import { Blocks, BlocksContext } from "./useBlocks";

/**
 * One live listener on your own blocks for the whole app: every post and comment asks
 * whether its author is blocked. Signed out (or outside the provider, as in tests)
 * nobody is.
 */
export const BlocksProvider = ({ children }: PropsWithChildren) => {
  const { user } = useCurrentUser();
  const me = user?.id;
  const result = useFirebaseCollection<string>({
    queryBuilder: () => (me ? collection(db, "users", me, "blocks") : null),
    dataTransformer: (docs) => docs.map((d) => d.id),
    dependencies: [me],
    enabled: !!me,
  });

  useEffect(() => {
    if (result.isError) reportError(result.error, { feature: "moderation", action: "load_blocks" });
  }, [result.isError, result.error]);

  const value = useMemo<Blocks>(() => {
    const ids = new Set(result.data);
    return { ids, has: (id) => !!id && ids.has(id), isLoading: result.isLoading };
  }, [result.data, result.isLoading]);

  return <BlocksContext.Provider value={value}>{children}</BlocksContext.Provider>;
};
