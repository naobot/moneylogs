import { RefObject, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import cx from "classnames";

import { Avatar } from "@/components/Avatar";
import Button from "@/components/Button";
import Disclosure from "@/components/Disclosure";
import Markdown from "@/components/Markdown";
import TextButton from "@/components/TextButton";
import { useToastContext } from "@/hooks/useToastContext";
import dayjs from "@/utils/configuredDayjs";
import { reportError } from "@/utils/reportError";
import { markdownColorMode, useTheme } from "@/utils/theme";

import {
  adminErrorMessage,
  AdminReport,
  adminReportDetail,
  AdminReportDetail,
  adminReportsList,
  adminResolveReport,
  isExpectedAdminError,
  REPORT_SNAPSHOT_MAX,
} from "./adminApi";
import { ConfirmModal } from "./ConfirmModal";
import { hoursShort, reportDeadline, reportsSummary } from "./reportDeadline";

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

/** Inline images come out of the text: each image shows once, in the grid under it. */
const withoutImages = (text: string) => text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim();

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

/** The earliest report on it: the deadline runs from there. */
const firstOf = (group: ReportGroup) => group.reports[group.reports.length - 1];

/** "spam ×2 · harassment or hate": each reason once, most-said first. */
const reasonsLine = (reports: AdminReport[]) => {
  const counts = new Map<AdminReport["reason"], number>();
  for (const r of reports) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, n]) => (n > 1 ? `${REASONS[reason]} ×${n}` : REASONS[reason]))
    .join(" · ");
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
  if (r.targetType === "circleMessage") return <>a message by {author} in a goal circle</>;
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
          <span className="keep-case">{nameOf(r.onPost.authorName)}</span>’s post{day}
        </>
      ) : (
        "a post that no longer exists"
      )}
      {log}
    </>
  );
};

/** Images as thumbnails; each opens full size. */
const Images = ({ images }: { images: string[] }) =>
  images.length ? (
    <div className="Admin__images">
      {images.map((src) => (
        <a key={src} href={src} target="_blank" rel="noreferrer noopener">
          <img src={src} alt="reported image" loading="lazy" />
        </a>
      ))}
    </div>
  ) : null;

/**
 * What was reported, drawn the way it looks in the app: a post as a card, a comment as a
 * speech bubble, a profile as its name and place. `images` is a count while the full
 * copy loads, then the links.
 */
const Content = ({
  r,
  text,
  images,
}: {
  r: AdminReport;
  text: string;
  images: string[] | number;
}) => {
  const colorMode = markdownColorMode(useTheme());
  const name = nameOf(r.targetName);
  const body = withoutImages(text);
  // Circle talk is plain text in the app, so it is here too: no markdown, no images.
  const words =
    r.targetType === "circleMessage" ? (
      text ? (
        <p className="Admin__text Admin__plain keep-case">{text}</p>
      ) : (
        <p className="Admin__muted">(no text)</p>
      )
    ) : body ? (
      <div className="Admin__text keep-case" data-color-mode={colorMode}>
        <Markdown source={body} />
      </div>
    ) : (
      <p className="Admin__muted">(no text)</p>
    );
  const pictures =
    typeof images === "number" ? (
      images > 0 && (
        <p className="Admin__muted">
          {images} image{images === 1 ? "" : "s"}…
        </p>
      )
    ) : (
      <Images images={images} />
    );

  if (r.targetType === "profile")
    return (
      <div className="Admin__profile">
        <Avatar name={r.targetName} />
        <span className="keep-case">{text || "(nothing set)"}</span>
      </div>
    );

  if (r.targetType === "comment" || r.targetType === "circleMessage")
    return (
      <div className="Admin__comment">
        <Avatar name={r.targetName} />
        <div className="Admin__bubble">
          <strong className="keep-case">{name}</strong>
          {words}
          {pictures}
        </div>
      </div>
    );

  return (
    <div className="Admin__post">
      <div className="Admin__postHead">
        <Avatar name={r.targetName} />
        <strong className="keep-case">{name}</strong>
        {r.postDate && <span className="Admin__muted">{when(r.postDate, "D MMM YYYY")}</span>}
      </div>
      {words}
      {pictures}
    </div>
  );
};

/**
 * Whether an element has come within a screen of the viewport (and stays true after).
 * Without IntersectionObserver it's true at once.
 */
const useNearScreen = (ref: RefObject<HTMLElement | null>): boolean => {
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      // A screen ahead, so it has usually loaded by the time it's scrolled to.
      { rootMargin: "100% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, near]);
  return near;
};

/** "reported 5h ago · act within 19h", or "overdue 3h" once past 24 hours. */
const Deadline = ({ createdAt, now }: { createdAt: string | null; now: number }) => {
  const d = reportDeadline(createdAt, now);
  if (!d) return null;
  return d.overdue ? (
    <span className="Admin__deadline Admin__deadline--overdue">
      overdue {hoursShort(d.overHours)}
    </span>
  ) : (
    <span className="Admin__deadline">
      {hoursShort(d.ageHours)} ago · act within {hoursShort(d.leftHours)}
    </span>
  );
};

/**
 * One reported thing: what it is, why and how long ago, where it lives, the content
 * itself (as reported, and now if edited since), who reported it, and what to do. The
 * full text and images load once the card comes near the screen, so a long queue
 * doesn't fetch every card at once (adminReportDetail: links work even for a
 * members-only log the admin isn't in); until then it shows the list's excerpt.
 *
 * The copy kept when it was reported is cut at REPORT_SNAPSHOT_MAX characters. Unedited,
 * the card shows the content as it is now, which is the same thing in full; edited or
 * deleted, the kept copy is all there is, and the card says when it was cut.
 */
const ReportCard = ({
  group,
  now,
  busy,
  onDelete,
  onDismiss,
  onLookUp,
}: {
  group: ReportGroup;
  now: number;
  busy: boolean;
  onDelete: () => void;
  onDismiss: () => void;
  onLookUp: (uid: string) => void;
}) => {
  const { target: r, reports } = group;
  const first = firstOf(group);
  const [detail, setDetail] = useState<AdminReportDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const cardRef = useRef<HTMLLIElement>(null);
  const near = useNearScreen(cardRef);

  useEffect(() => {
    if (!near) return;
    let live = true;
    adminReportDetail({ reportId: first.id })
      .then(({ data }) => live && setDetail(data))
      .catch((err) => {
        if (!live) return;
        reportError(err, { feature: "admin", action: "report_detail", toast: false });
        setDetailError(adminErrorMessage(err));
      });
    return () => {
      live = false;
    };
  }, [first.id, near]);

  const overdue = reportDeadline(first.createdAt, now)?.overdue ?? false;
  const link = linkFor(r);
  // The server compares the whole of it, so an edit past the kept text still shows.
  const edited = detail ? detail.currentContent !== null && detail.changed : r.reported !== null;
  const gone = detail ? detail.currentContent === null : r.gone;
  const asReported = detail
    ? { text: detail.reportedContent, images: detail.reportedImages }
    : { text: r.reported ?? r.excerpt, images: r.images };
  // Unedited and still up: the live copy is what was reported, in full.
  const shown =
    detail && !edited && !gone
      ? { text: detail.currentContent ?? "", images: detail.currentImages }
      : asReported;
  const cut = (detail?.reportedContent.length ?? 0) >= REPORT_SNAPSHOT_MAX && (edited || gone);
  const cutNote = cut && (
    <p className="Admin__muted">
      Only its first {REPORT_SNAPSHOT_MAX.toLocaleString()} characters were kept when it was
      reported.
    </p>
  );

  return (
    <li
      ref={cardRef}
      className={cx("Admin__card Admin__reportCard", { "Admin__card--overdue": overdue })}
    >
      <div className="Admin__cardHead">
        <span className="Admin__tag">{r.targetType}</span>
        <strong className="Admin__reasons">{reasonsLine(reports)}</strong>
        <Deadline createdAt={first.createdAt} now={now} />
      </div>

      <p className="Admin__where">
        <Context r={r} />
        {link && (
          <>
            {" · "}
            <Link to={link}>{r.targetType === "profile" ? "view profile ›" : "view log ›"}</Link>
          </>
        )}
      </p>

      {r.targetType === "comment" && r.onPost && (
        <div className="Admin__onPost">
          <span className="Admin__muted">
            on <span className="keep-case">{nameOf(r.onPost.authorName)}</span>’s post
          </span>
          <q className="keep-case">{r.onPost.excerpt || "(no text)"}</q>
        </div>
      )}

      {edited ? (
        <div className="Admin__compare">
          <div>
            <span className="Admin__label">as reported</span>
            <Content r={r} {...asReported} />
            {cutNote}
          </div>
          <div>
            <span className="Admin__label">now</span>
            <Content
              r={r}
              text={detail?.currentContent ?? r.excerpt}
              images={detail?.currentImages ?? r.images}
            />
          </div>
        </div>
      ) : (
        <div>
          {gone && (
            <span className="Admin__label">
              as reported · already deleted (by its author or another admin)
            </span>
          )}
          <Content r={r} {...shown} />
          {cutNote}
        </div>
      )}
      {detailError && <p className="error-message">{detailError}</p>}

      <div>
        <span className="Admin__label">reported by</span>
        <ul className="Admin__reporters" aria-label="reported by">
          {reports.map((x) => (
            <li key={x.id}>
              <strong className="keep-case">{nameOf(x.reporterName)}</strong>
              {" · "}
              {REASONS[x.reason]}
              {x.note && (
                <>
                  {" · "}
                  <q className="keep-case">{x.note}</q>
                </>
              )}
              {x.createdAt && <span className="Admin__muted"> · {when(x.createdAt)}</span>}
            </li>
          ))}
        </ul>
      </div>

      <div className="Admin__cardActions">
        {r.targetType !== "profile" && !gone && (
          <Button
            text={`Delete ${r.targetType}`}
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={onDelete}
          />
        )}
        <Button
          text={gone ? "Close" : "Dismiss"}
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={onDismiss}
        />
        {r.targetUid && (
          <TextButton className="Admin__lookUp" onClick={() => onLookUp(r.targetUid!)}>
            author’s account ›
          </TextButton>
        )}
      </div>
    </li>
  );
};

/**
 * Open reports (functions/src/moderation.ts), one card per thing reported, oldest
 * deadline first. Each new report is also emailed to MODERATION_EMAIL. Act within 24
 * hours (App Store guideline 1.2): dismiss, delete the post or comment, or open the
 * author's account to delete it. `onSummary` gives the nav its hint.
 */
export const ReportsSection = ({
  onLookUp,
  onRemoved,
  onSummary,
}: {
  onLookUp: (uid: string) => void;
  /** Something was deleted: the removed list (RemovedSection) can show it. */
  onRemoved?: () => void;
  onSummary?: (summary: string) => void;
}) => {
  const { showToast } = useToastContext();
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AdminReport | null>(null);
  // Bumped on each refresh, so the cards read their reports again with the list.
  const [loadCount, setLoadCount] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const load = async () => {
    setError(null);
    setLoading(true);
    try {
      setReports((await adminReportsList()).data.reports);
      setLoadCount((n) => n + 1);
      setNow(Date.now());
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

  // Oldest first: the one closest to its deadline leads.
  const groups = reports
    ? groupReports(reports).sort(
        (a, b) =>
          Date.parse(firstOf(a).createdAt ?? "") - Date.parse(firstOf(b).createdAt ?? "") || 0,
      )
    : null;
  const summary = groups
    ? reportsSummary(
        groups.map((g) => firstOf(g).createdAt),
        now,
      )
    : null;
  useEffect(() => {
    if (summary) onSummary?.(summary);
  }, [summary, onSummary]);

  const resolve = async (r: AdminReport, action: "dismiss" | "delete_content") => {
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
      setConfirming(null);
    }
  };

  return (
    <div className="Admin__pane">
      <div className="Admin__toolbar">
        <span className="Admin__muted">
          {groups ? `${groups.length} open · oldest first` : "checking…"}
        </span>
        <Button
          text={loading ? "Checking…" : "Refresh"}
          size="sm"
          variant="secondary"
          loading={loading}
          onClick={() => void load()}
        />
      </div>
      <Disclosure title="what the actions do">
        <dl className="Admin__legend">
          <dt>delete</dt>
          <dd>takes the post or comment down. A copy stays under “removed” for 30 days.</dd>
          <dt>dismiss</dt>
          <dd>nothing wrong: leaves it up.</dd>
          <dt>author’s account</dt>
          <dd>opens their account under “accounts”, to see their logs or delete it.</dd>
        </dl>
        <p className="Admin__muted">
          Act on each within 24 hours (App Store rules). Either action closes every report on it.
        </p>
      </Disclosure>
      {error && <p className="error-message">{error}</p>}
      {groups && groups.length === 0 && <p className="Admin__muted">no open reports.</p>}
      {groups && groups.length > 0 && (
        <ul className="Admin__cards Admin__reports">
          {groups.map((group) => (
            <ReportCard
              key={`${group.target.targetPath}-${loadCount}`}
              group={group}
              now={now}
              busy={working !== null}
              onDelete={() => setConfirming(group.target)}
              onDismiss={() => void resolve(group.target, "dismiss")}
              onLookUp={onLookUp}
            />
          ))}
        </ul>
      )}
      {confirming && (
        <ConfirmModal
          title={`Delete this ${confirming.targetType}`}
          confirmText={working ? "Deleting" : "Delete"}
          danger
          busy={working !== null}
          onConfirm={() => void resolve(confirming, "delete_content")}
          onClose={() => setConfirming(null)}
        >
          <p>
            Takes down this {confirming.targetType} by{" "}
            <strong className="keep-case">{nameOf(confirming.targetName)}</strong>
            {confirming.targetType === "post" && ", with its comments"}. A copy is kept for 30 days
            under “removed”, in case you need to put it back.
          </p>
        </ConfirmModal>
      )}
    </div>
  );
};

export default ReportsSection;
