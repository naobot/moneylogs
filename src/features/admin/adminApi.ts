import { httpsCallable } from "firebase/functions";
import { FirebaseError } from "firebase/app";
import { functions } from "@/config/firebase-config";
import type { KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";

/** Client side of functions/src/admin.ts. Every callable checks the `admin` claim. */

export type AdminLogKind = "social" | "financial";

export type AdminLog = {
  kind: AdminLogKind;
  id: string;
  title: string;
  members: number;
  isCreator: boolean;
  archived: boolean;
};

export type AdminLogRef = { kind: AdminLogKind; id: string; title: string };

export type AdminUser = {
  uid: string;
  email: string | null;
  /** Trying the app without an account: no email or password yet. */
  guest: boolean;
  emailVerified: boolean;
  authExists: boolean;
  displayName: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
  userDocIds: string[];
  knickknacks: Record<string, number>;
  logs: AdminLog[];
  preview: {
    purge: AdminLogRef[];
    leave: (AdminLogRef & { others: number })[];
  };
};

export type AdminGiftMode = "grant" | "spirit";

export const adminLookupUser = httpsCallable<{ query: string }, AdminUser>(
  functions,
  "adminLookupUser",
);

export const adminGift = httpsCallable<
  { userDocId: string; item: KnickKnackId; count: number; mode: AdminGiftMode },
  { ok: boolean; notified: boolean }
>(functions, "adminGift");

export const adminDeleteLog = httpsCallable<
  { kind: AdminLogKind; id: string },
  { deleted: boolean; posts: number; participants: number }
>(functions, "adminDeleteLog");

export const adminDeleteAccount = httpsCallable<
  { uid: string; confirm: string },
  { deleted: boolean; logsDeleted: number; logsLeft: number }
>(functions, "adminDeleteAccount");

export type CleanupCandidate = {
  uid: string;
  reason: "idle_guest" | "idle_unconfirmed";
  email: string | null;
  createdAt: string | null;
  lastActiveAt: string | null;
  /** A deletion stopped partway (logs may be gone; the account is disabled): delete again. */
  unfinished?: boolean;
};

export type CleanupList = {
  candidates: CleanupCandidate[];
  /** How many were found; more than `candidates` when the stored list was capped. */
  total: number;
  inactiveDays: number;
  /** When the list was built (ISO), or null before the first daily run. */
  listedAt: string | null;
};

/**
 * The account cleanup list (functions/src/accountCleanup.ts), built daily. `refresh`
 * builds it again now. Listing never deletes anything.
 */
export const adminCleanupList = httpsCallable<{ refresh?: boolean }, CleanupList>(
  functions,
  "adminCleanupList",
  // A refresh scans every account: wait as long as the function may run (300 s), not the
  // SDK's default 70 s.
  { timeout: 300_000 },
);

/**
 * Delete one listed account. The server checks it again first: `kept` means they came
 * back or made ties since, `gone` that the account no longer exists. Either way it's
 * taken off the list.
 */
export const adminCleanupDelete = httpsCallable<
  { uid: string },
  { deleted: boolean; reason: "idle_guest" | "idle_unconfirmed" | "kept" | "gone" }
>(functions, "adminCleanupDelete", { timeout: 540_000 });

/** One open report (functions/src/moderation.ts), with a short look at what it points at. */
export type AdminReport = {
  id: string;
  targetType: "post" | "comment" | "profile" | "circleMessage";
  targetPath: string;
  targetUserDocId: string;
  targetUid: string | null;
  targetName: string | null;
  /** Who reported it (null name: their account is gone). */
  reporterUserDocId: string | null;
  reporterUid: string | null;
  reporterName: string | null;
  logId: string | null;
  logTitle: string | null;
  /** The post's date (a post), or that of the post a comment is on. */
  postDate: string | null;
  /** A comment's post: who wrote it and how it starts. */
  onPost: { authorName: string | null; excerpt: string } | null;
  reason: "spam" | "harassment" | "sexual_violent" | "other";
  note: string | null;
  /** The content now. */
  excerpt: string;
  images: number;
  /** The content as reported, when it has been edited since, else null. */
  reported: string | null;
  /** Already deleted (by its author or another admin). */
  gone: boolean;
  createdAt: string | null;
};

/** How much of the text a report keeps (functions/src/moderationPlan.ts). */
export const REPORT_SNAPSHOT_MAX = 4000;

/** One report in full: text and image links as reported and as they are now. */
export type AdminReportDetail = {
  /** As reported (cut at 4,000 characters), and now in full (null once deleted). */
  reportedContent: string;
  currentContent: string | null;
  /** Edited since it was reported, anywhere in its text or photos. */
  changed: boolean;
  reportedImages: string[];
  currentImages: string[];
};

/** A report in full, images included, even from a members-only log. */
export const adminReportDetail = httpsCallable<{ reportId: string }, AdminReportDetail>(
  functions,
  "adminReportDetail",
);

/** Open reports, newest first. */
export const adminReportsList = httpsCallable<void, { reports: AdminReport[] }>(
  functions,
  "adminReportsList",
);

/**
 * Dismiss a report, or delete the post or comment it points at (a copy is kept 30 days so
 * it can be restored). Closes its duplicates too.
 */
export const adminResolveReport = httpsCallable<
  { reportId: string; action: "dismiss" | "delete_content" },
  { status: "dismissed" | "actioned"; closed: number }
>(functions, "adminResolveReport");

/** A deleted post or comment still restorable (functions/src/removedContent.ts). */
export type AdminRemoved = {
  id: string;
  targetType: "post" | "comment" | "circleMessage";
  targetPath: string;
  logId: string | null;
  authorName: string | null;
  excerpt: string;
  /** Comments and other documents under it, kept with it. */
  under: number;
  removedAt: string | null;
  /** When the copy is deleted for good. */
  expireAt: string | null;
};

/** Posts and comments deleted from the reports queue in the last 30 days, newest first. */
export const adminRemovedList = httpsCallable<void, { removed: AdminRemoved[] }>(
  functions,
  "adminRemovedList",
);

/** Put a removed post or comment back as it was. */
export const adminRestoreRemoved = httpsCallable<{ removedId: string }, { restored: number }>(
  functions,
  "adminRestoreRemoved",
);

/** The server's own message for an HttpsError, else a generic one. */
export const adminErrorMessage = (err: unknown): string =>
  err instanceof FirebaseError && err.message && !err.code.endsWith("/internal")
    ? err.message
    : "Something went wrong. Check Sentry; it's safe to try again.";

/** Codes that are the admin's input, not a bug worth reporting. */
export const isExpectedAdminError = (err: unknown): boolean =>
  err instanceof FirebaseError &&
  ["not-found", "invalid-argument", "failed-precondition", "permission-denied"].includes(
    err.code.replace("functions/", ""),
  );
