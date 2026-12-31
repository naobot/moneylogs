import { untrackedLogIds } from "./trackedLogs";
import {
  DocumentSnapshot,
  FieldPath,
  Firestore,
  getFirestore,
  Timestamp,
} from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { callerUserRef } from "./checkIn";
import { dayIn, KNICK_KNACK_FINDS, KnickKnackId } from "./knickknacks";
import { withSentryCall } from "./sentry";
import {
  buildYearReview,
  FIRST_REVIEW_YEAR,
  isCacheFresh,
  REVIEW_PLAN_VERSION,
  isReviewFinal,
  isReviewOpen,
  untrackedKey,
  ReviewEntry,
  ReviewLedger,
  YearReview,
} from "./yearReviewPlan";

/**
 * The year in review (yearReviewPlan.ts), built on request and cached at
 * users/{id}/yearReviews/{year}, which the owner can read and only this writes. Until the
 * year can no longer change (2 Jan, local) a review older than a few hours is rebuilt;
 * after that the cached one is final.
 *
 * Reads, per call that misses the cache: the person's logs, their own entries dated in
 * the year from each (authorUid + date range: the entries index), shared logs' month docs
 * (everyone's entry counts), and a handful of their own collections. Gifts they gave are only in the recipients' collections, hence the
 * collection-group query on giftedBy.
 */

export type StoredYearReview = YearReview & {
  computedAt: Timestamp;
  final: boolean;
  /** The logs left out as untracked (yearReviewPlan untrackedKey), so a change recomputes. */
  untrackedKey?: string;
  /** REVIEW_PLAN_VERSION when it was built, so a change to the plan rebuilds it. */
  planVersion?: number;
};

const ms = (v: unknown): number | null => (v instanceof Timestamp ? v.toMillis() : null);

/** A year a review can be asked for: a sane four-digit number. */
const parseYear = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= FIRST_REVIEW_YEAR && v <= 2100 ? v : null;

/**
 * "YYYY-MM-DD" to treat as today. The emulator honours `asOf`, so the app can be tried on
 * any date (the `?review-date=` dev override); production always uses the real day.
 */
const todayFor = (now: number, timezone: string | undefined, asOf: unknown): string =>
  process.env.FUNCTIONS_EMULATOR === "true" &&
  typeof asOf === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(asOf)
    ? asOf
    : dayIn(now, timezone);

const rarityOf = (item: string): string | null =>
  item in KNICK_KNACK_FINDS ? KNICK_KNACK_FINDS[item as KnickKnackId].rarity : null;

const ledgerOf = (
  snap: DocumentSnapshot,
  uid: string,
  userDocId: string,
  entriesInYear: number | null,
): ReviewLedger => {
  const memberUids = (snap.get("memberUids") as string[] | undefined) ?? [];
  const createdBy = (snap.get("createdBy") as string | undefined) ?? memberUids[0];
  const categories = ((snap.get("categories") as unknown[] | undefined) ?? []).flatMap((c) => {
    const cat = c as { id?: unknown; name?: unknown; fixed?: unknown };
    return typeof cat.id === "string"
      ? [
          {
            id: cat.id,
            name: typeof cat.name === "string" ? cat.name : cat.id,
            ...(typeof cat.fixed === "boolean" ? { fixed: cat.fixed } : {}),
          },
        ]
      : [];
  });
  return {
    id: snap.id,
    title: String(snap.get("title") ?? ""),
    categories,
    createdAtMs: ms(snap.get("createdAt")),
    startedByMe: createdBy === uid,
    otherMemberIds: ((snap.get("members") as unknown[] | undefined) ?? []).flatMap((m) => {
      const id = (m as { id?: unknown } | null)?.id;
      return typeof id === "string" && id !== userDocId ? [id] : [];
    }),
    entriesInYear,
  };
};

export const yearReviewFor = async ({
  db,
  uid,
  year,
  asOf,
  now = Date.now(),
}: {
  db: Firestore;
  uid: string;
  year: number;
  asOf?: unknown;
  now?: number;
}): Promise<StoredYearReview> => {
  const userRef = await callerUserRef(db, uid);
  if (!userRef) throw new HttpsError("failed-precondition", "No user profile.");
  const user = await userRef.get();
  const today = todayFor(now, user.get("timezone") as string | undefined, asOf);
  if (!isReviewOpen(year, today)) {
    throw new HttpsError("failed-precondition", "This year's review isn't ready yet.");
  }

  // Logs the person untracked (trackedLogs.ts) stay out of the review altogether.
  const untracked = untrackedLogIds(user.data());
  const currentUntrackedKey = untrackedKey(untracked);

  const cacheRef = userRef.collection("yearReviews").doc(String(year));
  const cached = await cacheRef.get();
  if (
    cached.exists &&
    isCacheFresh({
      final: cached.get("final") === true,
      computedAtMs: ms(cached.get("computedAt")),
      now,
      untrackedKey: currentUntrackedKey,
      cachedUntrackedKey: (cached.get("untrackedKey") as string | undefined) ?? "",
      cachedPlanVersion: cached.get("planVersion") as number | undefined,
    })
  ) {
    return cached.data() as StoredYearReview;
  }

  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const ledgerSnaps = (
    await db.collection("ledgers").where("memberUids", "array-contains", uid).get()
  ).docs.filter((l) => l.get("deleting") !== true && !untracked.has(l.id));

  const [entrySnaps, noSpend, finds, given, achievements, friendships, posts] = await Promise.all([
    Promise.all(
      ledgerSnaps.map((l) =>
        l.ref
          .collection("entries")
          .where("authorUid", "==", uid)
          .where("date", ">=", from)
          .where("date", "<=", to)
          .get(),
      ),
    ),
    userRef
      .collection("noSpendDays")
      .where(FieldPath.documentId(), ">=", from)
      .where(FieldPath.documentId(), "<=", to)
      .get(),
    userRef.collection("knickknacks").get(),
    db.collectionGroup("knickknacks").where("giftedBy", "==", userRef.id).get(),
    userRef.collection("achievements").get(),
    db.collection("friendships").where("users", "array-contains", userRef.id).get(),
    // A person's posts are few: the year is picked out in the plan, with no extra index.
    db.collection("log_posts").where("author", "==", userRef).get(),
  ]);

  // Everyone's entries in each shared log, from its (at most 12) month docs for the year.
  const sharedEntries = await Promise.all(
    ledgerSnaps.map(async (l) => {
      if (((l.get("memberUids") as string[] | undefined) ?? []).length < 2) return null;
      const months = await l.ref
        .collection("months")
        .where(FieldPath.documentId(), ">=", `${year}-01`)
        .where(FieldPath.documentId(), "<=", `${year}-12`)
        .get();
      return months.docs.reduce((n, d) => n + (Number(d.get("entryCount")) || 0), 0);
    }),
  );

  const entries: ReviewEntry[] = entrySnaps.flatMap((q, i) =>
    q.docs.map((d) => ({
      ledgerId: ledgerSnaps[i].id,
      amount: d.get("amount") as number,
      currency: d.get("currency") as string,
      categoryId: d.get("categoryId") as string,
      date: d.get("date") as string,
      ...(typeof d.get("kind") === "string" ? { kind: d.get("kind") as string } : {}),
      ...(typeof d.get("note") === "string" ? { note: d.get("note") as string } : {}),
      authorUid: uid,
      ...(typeof d.get("paidBy") === "string" ? { paidBy: d.get("paidBy") as string } : {}),
      ...(d.get("split") ? { split: d.get("split") as unknown } : {}),
      ...(typeof d.get("scheduleId") === "string"
        ? { scheduleId: d.get("scheduleId") as string }
        : {}),
      ...(d.get("oneOff") === true ? { oneOff: true } : {}),
    })),
  );

  const review = buildYearReview({
    year,
    userDocId: userRef.id,
    defaultCurrency: (user.get("defaultCurrency") as string | undefined) ?? null,
    ledgers: ledgerSnaps.map((l, i) => ledgerOf(l, uid, userRef.id, sharedEntries[i])),
    entries,
    noSpendDays: noSpend.docs.map((d) => d.id),
    finds: finds.docs.map((d) => ({
      item: String(d.get("item") ?? ""),
      source: String(d.get("source") ?? "found"),
      foundAtMs: ms(d.get("foundAt")),
      giftedAtMs: ms(d.get("giftedAt")),
    })),
    giftsGiven: given.docs.map((d) => ({
      item: String(d.get("item") ?? ""),
      giftedAtMs: ms(d.get("giftedAt")),
    })),
    achievements: achievements.docs.map((d) => ({
      type: String(d.get("type") ?? d.id),
      unlockedAtMs: ms(d.get("unlockedAt")),
    })),
    friendships: friendships.docs
      .filter((d) => d.get("status") === "accepted")
      .flatMap((d) => {
        const friendId = ((d.get("users") as string[] | undefined) ?? []).find(
          (id) => id !== userRef.id,
        );
        return friendId ? [{ friendId, acceptedAtMs: ms(d.get("acceptedAt")) }] : [];
      }),
    posts: posts.docs.flatMap((d) => {
      const createdAtMs = ms(d.get("createdAt"));
      return createdAtMs == null
        ? []
        : [
            {
              createdAtMs,
              // Posts keep their log as a `group` reference (useLogPostQuery).
              groupId: groupIdOf(d.get("group")),
              commentCount: Number(d.get("commentCount") ?? 0) || 0,
              reactions: (d.get("reactions") as Record<string, string[]> | undefined) ?? {},
            },
          ];
    }),
    rarityOf,
  });

  const stored: StoredYearReview = {
    ...review,
    computedAt: Timestamp.fromMillis(now),
    final: isReviewFinal(year, today),
    untrackedKey: currentUntrackedKey,
    planVersion: REVIEW_PLAN_VERSION,
  };
  await cacheRef.set(stored);
  return stored;
};

const groupIdOf = (group: unknown): string => {
  const id = (group as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" ? id : "";
};

/** { year } → the caller's year in review (see yearReviewFor). */
export const getYearReview = onCall(
  { timeoutSeconds: 120, memory: "512MiB" },
  withSentryCall("getYearReview", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const data = (request.data ?? {}) as { year?: unknown; asOf?: unknown };
    const year = parseYear(data.year);
    if (year == null) throw new HttpsError("invalid-argument", "Which year?");
    const review = await yearReviewFor({ db: getFirestore(), uid, year, asOf: data.asOf });
    // Timestamps don't survive the callable's JSON; the app only needs the review.
    const { computedAt, ...rest } = review;
    return { ...rest, computedAtMs: computedAt.toMillis() };
  }),
);
