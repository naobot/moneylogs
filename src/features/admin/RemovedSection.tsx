import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import Button from "@/components/Button";
import RowButton from "@/components/RowButton";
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

/**
 * Posts and comments deleted from the reports queue, kept 30 days (functions/src/
 * removedContent.ts) so a mistaken delete can be put back with its comments.
 * `refreshKey` changes when the queue deletes something, to show it here.
 */
export const RemovedSection = ({ refreshKey }: { refreshKey: number }) => {
  const { showToast } = useToastContext();
  const [removed, setRemoved] = useState<AdminRemoved[] | null>(null);
  // The refreshKey last loaded: loading until it matches the current one.
  const [loadedKey, setLoadedKey] = useState<number | null>(null);
  const loading = loadedKey !== refreshKey;
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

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
    if (!window.confirm(`Put this ${r.targetType} back as it was?`)) return;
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
    }
  };

  return (
    <section className="Admin__section" id="removed" aria-label="removed">
      <h3>removed</h3>
      <p>
        Posts and comments deleted from reports, kept for 30 days in case one was deleted by
        mistake. Restoring puts it back with its comments and sends no notifications.
      </p>
      {loading && <Button text="Checking…" size="sm" variant="secondary" loading />}
      {error && <p className="error-message">{error}</p>}
      {!loading && removed && removed.length === 0 && (
        <p className="Admin__muted">nothing removed in the last 30 days.</p>
      )}
      {removed && removed.length > 0 && (
        <ul className="Admin__logs Admin__reports">
          {removed.map((r) => (
            <li key={r.id}>
              <span className="Admin__logTitle">
                <strong>{r.targetType}</strong>{" "}
                <small>
                  by <span className="keep-case">{r.authorName ?? "deleted user"}</span>
                  {r.removedAt && <> · removed {dayjs(r.removedAt).format("YYYY-MM-DD HH:mm")}</>}
                  {r.expireAt && <> · kept until {dayjs(r.expireAt).format("YYYY-MM-DD")}</>}
                  {r.logId && (
                    <>
                      {" · "}
                      <Link to={`/g/${r.logId}`}>open log</Link>
                    </>
                  )}
                </small>
                <q className="Admin__excerpt keep-case">{r.excerpt || "(no text)"}</q>
                {r.under > 0 && (
                  <span className="Admin__muted">
                    with {r.under} comment{r.under === 1 ? "" : "s"}
                  </span>
                )}
              </span>
              <span className="Admin__actions">
                <RowButton disabled={working !== null} onClick={() => void restore(r)}>
                  {working === r.id ? "working…" : "restore"}
                </RowButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default RemovedSection;
