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
  adminReportDetail,
  AdminReportDetail,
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

const when = (iso: string | null, format = "D MMM HH:mm") => (iso ? dayjs(iso).format(format) : "");

const nameOf = (name: string | null) => name ?? "deleted user";

/**
 * Every open report on one post, comment or profile, newest first. Resolving any of them
 * closes them all (adminResolveReport), so the queue shows one card per thing reported.
 */
type ReportGroup = { target: AdminReport; reports: AdminReport[] };

const groupReports = (reports: AdminReport[]): ReportGroup[] => {
  const groups = new Map<string, ReportGroup>();
  for (const r of reports) {
    const group = groups.get(r.targetPath);
    if (group) group.reports.push(r);
    else groups.set(r.targetPath, { target: r, reports: [r] });
  }
  return [...groups.values()];
};

/** "comment by Bo on Ana's post “Day 3…” (2 Dec), in Tokyo trip": where it lives. */
const Context = ({ r }: { r: AdminReport }) => {
  const author = <strong className="keep-case">{nameOf(r.targetName)}</strong>;
  const log = r.logTitle ? (
    <>
      {" "}
      in the log <span className="keep-case">“{r.logTitle}”</span>
    </>
  ) : r.logId ? (
    <> in a log that no longer exists</>
  ) : null;
  const day = r.postDate ? ` (${when(r.postDate, "D MMM YYYY")})` : "";
  if (r.targetType === "profile") return <>{author}’s profile (their name and place)</>;
  if (r.targetType === "post")
    return (
      <>
        a post by {author}
        {day}
        {log}
      </>
    );
  return (
    <>
      a comment by {author} on{" "}
      {r.onPost ? (
        <>
          <span className="keep-case">{nameOf(r.onPost.authorName)}</span>’s post{day}{" "}
          <q className="keep-case">{r.onPost.excerpt || "(no text)"}</q>
        </>
      ) : (
        "a post that no longer exists"
      )}
      {log}
    </>
  );
};

/** Text and images, as a moderator reviews them. */
const ReviewBlock = ({
  label,
  text,
  images,
}: {
  label: string;
  text: string;
  images: string[];
}) => (
  <div className="Admin__review">
    <strong>{label}</strong>
    <p className="Admin__reviewText keep-case">{text || "(no text)"}</p>
    {images.length > 0 && (
      <div className="Admin__reviewImages">
        {images.map((src) => (
          <a key={src} href={src} target="_blank" rel="noreferrer noopener">
            <img src={src} alt="reported image" loading="lazy" />
          </a>
        ))}
      </div>
    )}
  </div>
);

/**
 * Everything a report points at, as reported and as it is now, images included: the
 * server gives links that work even for a members-only log the admin isn't in.
 */
const ReportReview = ({ reportId }: { reportId: string }) => {
  const [detail, setDetail] = useState<AdminReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    adminReportDetail({ reportId })
      .then(({ data }) => live && setDetail(data))
      .catch((err) => {
        if (!live) return;
        reportError(err, { feature: "admin", action: "report_detail", toast: false });
        setError(adminErrorMessage(err));
      });
    return () => {
      live = false;
    };
  }, [reportId]);

  if (error) return <p className="error-message">{error}</p>;
  if (!detail) return <p className="Admin__muted">loading…</p>;
  // The server compares the whole of it, so an edit past the kept text still shows.
  const changed = detail.currentContent !== null && detail.changed;
  return (
    <>
      <ReviewBlock
        label="as reported"
        text={detail.reportedContent}
        images={detail.reportedImages}
      />
      {changed && (
        <ReviewBlock label="now" text={detail.currentContent ?? ""} images={detail.currentImages} />
      )}
      {detail.currentContent === null && <p className="Admin__muted">deleted since.</p>}
    </>
  );
};

/**
 * Open reports (functions/src/moderation.ts), newest first, one card per thing reported:
 * who wrote it and where, what it says, and who reported it and why. Each new report is
 * also emailed to MODERATION_EMAIL. Act within 24 hours (App Store guideline 1.2): dismiss,
 * delete the post or comment, or open the author's account to delete it.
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
  const [reviewing, setReviewing] = useState<string | null>(null);
  // Bumped on each refresh, so an open review reads the report again with the list.
  const [loadCount, setLoadCount] = useState(0);

  const load = async () => {
    setError(null);
    setLoading(true);
    try {
      setReports((await adminReportsList()).data.reports);
      setLoadCount((n) => n + 1);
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

  const groups = reports ? groupReports(reports) : null;

  return (
    <section className="Admin__section" id="reports" aria-label="reports">
      <h3>reports</h3>
      <p>
        Posts, comments and profiles people reported, one card per thing reported. Act on each
        within 24 hours (App Store rules). Either action closes every report on it.
      </p>
      <dl className="Admin__legend">
        <dt>show full</dt>
        <dd>the whole text and its images, as reported and as it is now.</dd>
        <dt>delete</dt>
        <dd>takes the post or comment down. A copy stays under “removed” for 30 days.</dd>
        <dt>dismiss</dt>
        <dd>nothing wrong: leaves it up.</dd>
        <dt>author’s account</dt>
        <dd>opens the author’s account at the top of this page, to see their logs or delete it.</dd>
      </dl>
      <Button
        text={loading ? "Checking…" : "Refresh"}
        size="sm"
        variant="secondary"
        loading={loading}
        onClick={() => void load()}
      />
      {error && <p className="error-message">{error}</p>}
      {groups && groups.length === 0 && <p className="Admin__muted">no open reports.</p>}
      {groups && groups.length > 0 && (
        <ul className="Admin__logs Admin__reports">
          {groups.map(({ target: r, reports: group }) => {
            const link = linkFor(r);
            // The earliest report's copy: what it said before any edit.
            const first = group[group.length - 1];
            const open = reviewing === r.targetPath;
            return (
              <li key={r.targetPath}>
                <div className="Admin__report">
                  <strong>
                    {r.targetType} reported
                    {group.length > 1 && ` ${group.length} times`}
                  </strong>
                  <span>
                    <Context r={r} />
                    {link && (
                      <>
                        {" · "}
                        <Link to={link}>
                          {r.targetType === "profile" ? "view profile" : "view log"}
                        </Link>
                      </>
                    )}
                  </span>
                  {r.gone ? (
                    <span className="Admin__muted">
                      already deleted (by its author or another admin)
                    </span>
                  ) : (
                    <blockquote className="Admin__excerpt keep-case">
                      {r.excerpt || "(no text)"}
                      {r.images > 0 && ` [${r.images} image${r.images === 1 ? "" : "s"}]`}
                    </blockquote>
                  )}
                  {r.reported !== null && (
                    <span className="Admin__muted">
                      edited since it was reported. It said:{" "}
                      <q className="Admin__excerpt keep-case">{r.reported || "(no text)"}</q>
                    </span>
                  )}
                  <ul className="Admin__reporters" aria-label="reported by">
                    {group.map((x) => (
                      <li key={x.id}>
                        <span className="keep-case">{nameOf(x.reporterName)}</span> said{" "}
                        <em>{REASONS[x.reason]}</em>
                        {x.note && (
                          <>
                            : <q className="keep-case">{x.note}</q>
                          </>
                        )}
                        {x.createdAt && <small> · {when(x.createdAt)}</small>}
                      </li>
                    ))}
                  </ul>
                  {open && <ReportReview key={loadCount} reportId={first.id} />}
                  <span className="Admin__actions">
                    {!r.gone && (
                      <RowButton onClick={() => setReviewing(open ? null : r.targetPath)}>
                        {open ? "hide full" : "show full"}
                      </RowButton>
                    )}
                    {r.targetType !== "profile" && !r.gone && (
                      <RowButton
                        disabled={working !== null}
                        onClick={() => void resolve(r, "delete_content")}
                      >
                        {working === r.id ? "working…" : `delete ${r.targetType}`}
                      </RowButton>
                    )}
                    <RowButton
                      disabled={working !== null}
                      onClick={() => void resolve(r, "dismiss")}
                    >
                      {r.gone ? "close" : "dismiss"}
                    </RowButton>
                    {r.targetUid && (
                      <RowButton onClick={() => onLookUp(r.targetUid!)}>author’s account</RowButton>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ReportsSection;
