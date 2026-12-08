import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import Button from "@/components/Button";
import { useToastContext } from "@/hooks/useToastContext";
import dayjs from "@/utils/configuredDayjs";
import { reportError } from "@/utils/reportError";

import {
  adminErrorMessage,
  AdminRemoved,
  adminRemovedList,
  adminRestoreRemoved,
  isExpectedAdminError,
} from "./adminApi";
import { ConfirmModal } from "./ConfirmModal";

/**
 * Posts and comments deleted from the reports queue, kept 30 days (functions/src/
 * removedContent.ts) so a mistaken delete can be put back with its comments.
 * `refreshKey` changes when the queue deletes something, to show it here.
 */
export const RemovedSection = ({
  refreshKey,
  onSummary,
}: {
  refreshKey: number;
  /** The nav's hint: "2 restorable". */
  onSummary?: (summary: string) => void;
}) => {
  const { showToast } = useToastContext();
  const [removed, setRemoved] = useState<AdminRemoved[] | null>(null);
  // The refreshKey last loaded: loading until it matches the current one.
  const [loadedKey, setLoadedKey] = useState<number | null>(null);
  const loading = loadedKey !== refreshKey;
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AdminRemoved | null>(null);

  const count = removed?.length;
  useEffect(() => {
    if (count !== undefined) onSummary?.(count ? `${count} restorable` : "nothing removed");
  }, [count, onSummary]);

  useEffect(() => {
    let live = true;
    adminRemovedList()
      .then(({ data }) => {
        if (!live) return;
        setRemoved(data.removed);
        setError(null);
      })
      .catch((err) => {
        if (!live) return;
        reportError(err, { feature: "admin", action: "removed_list", toast: false });
        setError(adminErrorMessage(err));
      })
      .finally(() => live && setLoadedKey(refreshKey));
    return () => {
      live = false;
    };
  }, [refreshKey]);

  const restore = async (r: AdminRemoved) => {
    setWorking(r.id);
    try {
      await adminRestoreRemoved({ removedId: r.id });
      setRemoved((current) => current?.filter((x) => x.id !== r.id) ?? current);
      showToast("Restored", "success");
    } catch (err) {
      if (!isExpectedAdminError(err))
        reportError(err, { feature: "admin", action: "removed_restore" });
      showToast(adminErrorMessage(err));
    } finally {
      setWorking(null);
      setConfirming(null);
    }
  };

  return (
    <div className="Admin__pane">
      <p className="Admin__intro">
        Posts and comments deleted from reports, kept for 30 days in case one was deleted by
        mistake. Restoring puts it back with its comments and sends no notifications.
      </p>
      {loading && <Button text="Checking…" size="sm" variant="secondary" loading />}
      {error && <p className="error-message">{error}</p>}
      {!loading && removed && removed.length === 0 && (
        <p className="Admin__muted">nothing removed in the last 30 days.</p>
      )}
      {removed && removed.length > 0 && (
        <ul className="Admin__cards">
          {removed.map((r) => (
            <li key={r.id} className="Admin__card">
              <div className="Admin__cardHead">
                <span className="Admin__tag">{r.targetType}</span>
                <strong className="keep-case">{r.authorName ?? "deleted user"}</strong>
                {r.expireAt && (
                  <span className="Admin__deadline">
                    kept until {dayjs(r.expireAt).format("D MMM")}
                  </span>
                )}
              </div>
              <p className="Admin__where">
                {r.removedAt && <>removed {dayjs(r.removedAt).format("D MMM YYYY HH:mm")}</>}
                {r.under > 0 && (
                  <>
                    {" "}
                    with {r.under} comment{r.under === 1 ? "" : "s"}
                  </>
                )}
                {r.logId && (
                  <>
                    {" · "}
                    <Link to={`/g/${r.logId}`}>view log ›</Link>
                  </>
                )}
              </p>
              <blockquote className="Admin__quote keep-case">{r.excerpt || "(no text)"}</blockquote>
              <div className="Admin__cardActions">
                <Button
                  text="Restore"
                  size="sm"
                  variant="secondary"
                  disabled={working !== null}
                  onClick={() => setConfirming(r)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {confirming && (
        <ConfirmModal
          title={`Restore this ${confirming.targetType}`}
          confirmText={working ? "Restoring" : "Restore"}
          busy={working !== null}
          onConfirm={() => void restore(confirming)}
          onClose={() => setConfirming(null)}
        >
          <p>
            Puts this {confirming.targetType} by{" "}
            <strong className="keep-case">{confirming.authorName ?? "deleted user"}</strong> back as
            it was{confirming.under > 0 && ", with its comments"}. Nobody is notified.
          </p>
        </ConfirmModal>
      )}
    </div>
  );
};

export default RemovedSection;
