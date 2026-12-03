import { useState } from "react";

import { useToastContext } from "@/hooks/useToastContext";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { unblockUser } from "./moderationApi";

/**
 * Unblock someone, one at a time, with a pending id for the row that's working. The
 * blocks listener (BlocksContext) updates the UI. Unblocking doesn't re-friend.
 */
export const useUnblock = () => {
  const { showToast } = useToastContext();
  const [pending, setPending] = useState<string | null>(null);

  const unblock = async (userDocId: string, name?: string) => {
    if (pending) return;
    setPending(userDocId);
    try {
      await unblockUser(userDocId);
      track("block_user", { action: "unblock" });
      showToast(name ? `Unblocked ${name}.` : "Unblocked.", "success");
    } catch (err) {
      reportError(err, { feature: "moderation", action: "unblock_user" });
    } finally {
      setPending(null);
    }
  };

  return { unblock, pending };
};
