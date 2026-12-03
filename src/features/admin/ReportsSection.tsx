import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import Button from "@/components/Button";
import RowButton from "@/components/RowButton";
import { useToastContext } from "@/hooks/useToastContext";
import dayjs from "@/utils/configuredDayjs";
import { reportError } from "@/utils/reportError";

import {
  adminErrorMessage,
  AdminReport,
  adminReportsList,
  adminResolveReport,
  isExpectedAdminError,
} from "./adminApi";

const REASONS: Record<AdminReport["reason"], string> = {
  spam: "spam or scam",
  harassment: "harassment or hate",
  sexual_violent: "sexual or violent",
  other: "something else",
};

/** Where to see it in the app. */
const linkFor = (r: AdminReport): string | null =>
  r.targetType === "profile" ? `/u/${r.targetUserDocId}` : r.logId ? `/g/${r.logId}` : null;

/**
 * Open reports (functions/src/moderation.ts), newest first. Each new one is also emailed
 * to MODERATION_EMAIL. Act within 24 hours (App Store guideline 1.2): dismiss it, delete
 * the post or comment, or look up the author to delete their account.
 */
export const ReportsSection = ({
  onLookUp,
  onRemoved,
}: {
  onLookUp: (uid: string) => void;
  /** Something was deleted: the removed list (RemovedSection) can show it. */
  onRemoved?: () => void;
}) => {
  const { showToast } = useToastContext();
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    setLoading(true);
    try {
      setReports((await adminReportsList()).data.reports);
    } catch (err) {
      reportError(err, { feature: "admin", action: "reports_list", toast: false });
      setError(adminErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let live = true;
    adminReportsList()
      .then(({ data }) => live && setReports(data.reports))
      .catch((err) => {
        if (!live) return;
        reportError(err, { feature: "admin", action: "reports_list", toast: false });
        setError(adminErrorMessage(err));
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const resolve = async (r: AdminReport, action: "dismiss" | "delete_content") => {
    if (
      action === "delete_content" &&
      !window.confirm(
        `Delete this ${r.targetType}${r.targetName ? ` by ${r.targetName}` : ""}? A copy is kept for 30 days under "removed" in case you need to restore it.`,
      )
    )
      return;
    setWorking(r.id);
    try {
      const { data } = await adminResolveReport({ reportId: r.id, action });
      // Other reports on the same thing closed with it.
      setReports((current) => current?.filter((x) => x.targetPath !== r.targetPath) ?? current);
      if (action === "delete_content") onRemoved?.();
      showToast(
        `${action === "dismiss" ? "Dismissed" : "Deleted"}${
          data.closed > 1 ? ` (${data.closed} reports closed)` : ""
        }`,
        "success",
      );
    } catch (err) {
      if (!isExpectedAdminError(err))
        reportError(err, { feature: "admin", action: "report_resolve" });
      showToast(adminErrorMessage(err));
    } finally {
      setWorking(null);
    }
  };

  return (
    <section className="Admin__section" id="reports" aria-label="reports">
      <h3>reports</h3>
      <p>
        Posts, comments and profiles people reported. Review each within 24 hours: dismiss it,
        delete what was reported, or look up the author to delete their account.
      </p>
      <Button
        text={loading ? "Checking…" : "Refresh"}
        size="sm"
        variant="secondary"
        loading={loading}
        onClick={() => void load()}
      />
      {error && <p className="error-message">{error}</p>}
      {reports && reports.length === 0 && <p className="Admin__muted">no open reports.</p>}
      {reports && reports.length > 0 && (
        <ul className="Admin__logs Admin__reports">
          {reports.map((r) => {
            const link = linkFor(r);
            return (
              <li key={r.id}>
                <span className="Admin__logTitle">
                  <strong>
                    {r.targetType} · {REASONS[r.reason]}
                  </strong>{" "}
                  <small>
                    by <span className="keep-case">{r.targetName ?? "deleted user"}</span>
                    {r.createdAt && <> · {dayjs(r.createdAt).format("YYYY-MM-DD HH:mm")}</>}
                    {link && (
                      <>
                        {" · "}
                        <Link to={link}>open</Link>
                      </>
                    )}
                  </small>
                  {r.gone ? (
                    <span className="Admin__muted"> already deleted</span>
                  ) : (
                    <q className="Admin__excerpt keep-case">
                      {r.excerpt || "(no text)"}
                      {r.images > 0 && ` [${r.images} image${r.images === 1 ? "" : "s"}]`}
                    </q>
                  )}
                  {r.note && <span className="Admin__muted keep-case">reporter: “{r.note}”</span>}
                </span>
                <span className="Admin__actions">
                  {r.targetUid && (
                    <RowButton onClick={() => onLookUp(r.targetUid!)}>look up</RowButton>
                  )}
                  {r.targetType !== "profile" && !r.gone && (
                    <RowButton
                      disabled={working !== null}
                      onClick={() => void resolve(r, "delete_content")}
                    >
                      {working === r.id ? "working…" : "delete"}
                    </RowButton>
                  )}
                  <RowButton disabled={working !== null} onClick={() => void resolve(r, "dismiss")}>
                    {r.gone ? "close" : "dismiss"}
                  </RowButton>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ReportsSection;
