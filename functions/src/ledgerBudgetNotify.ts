import { DocumentReference, FieldValue, Firestore, DocumentData } from "firebase-admin/firestore";
import { budgetAlerts, BudgetCategory, MonthlyTotals, needsLastMonth } from "./ledgerBudget";

/** "2026-12" → "2026-11". */
const previousMonthOf = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

// Firestore's gRPC code for a create() whose document already exists.
const ALREADY_EXISTS = 6;

/**
 * After a month is recomputed: send any budget alert that month hasn't sent yet to every
 * member's inbox (sendPush and the digest apply their preferences). `budgetAlerts/{month}.sent` records what has gone out, so a
 * month that stays over budget costs one read per entry, not a read per member. Members
 * can't read or write it (no rule); deleteLog's recursive delete removes it.
 */
export const notifyLedgerBudgets = async ({
  db,
  ledgerRef,
  ledger,
  month,
  byCategory,
  oneOffByCategory,
  sublogFixedByCategory,
  now = Date.now(),
}: {
  db: Firestore;
  ledgerRef: DocumentReference;
  ledger: DocumentData;
  month: string;
  byCategory: { [categoryId: string]: { [currency: string]: number } };
  /** The month's one-offs, which no budget counts. */
  oneOffByCategory?: { [categoryId: string]: { [currency: string]: number } };
  /** Its sublogs' fixed costs, set apart like fixed categories (budgetLines). */
  sublogFixedByCategory?: { [categoryId: string]: { [currency: string]: number } };
  now?: number;
}) => {
  const categories = (ledger.categories ?? []) as BudgetCategory[];
  const totals = (ledger.monthlyBudget ?? undefined) as MonthlyTotals | undefined;
  // An unbudgeted fixed cost under a monthly total, or a sublog's fixed costs, are set
  // aside at last month's spend: one more read, only for logs that have one.
  type ByCategory = { [id: string]: { [currency: string]: number } };
  const previous = needsLastMonth(categories, totals)
    ? (await ledgerRef.collection("months").doc(previousMonthOf(month)).get()).data()
    : undefined;
  const alerts = budgetAlerts({
    ledgerId: ledgerRef.id,
    ledgerName: typeof ledger.title === "string" ? ledger.title : "",
    month,
    categories,
    totals,
    byCategory,
    oneOffByCategory,
    previousByCategory: (previous?.byCategory ?? undefined) as ByCategory | undefined,
    previousOneOffByCategory: (previous?.oneOffByCategory ?? undefined) as ByCategory | undefined,
    sublogFixedByCategory,
    previousSublogFixedByCategory: (previous?.sublogFixedByCategory ?? undefined) as
      | ByCategory
      | undefined,
    now,
  });
  if (!alerts.length) return;

  const markerRef = ledgerRef.collection("budgetAlerts").doc(month);
  const sent = ((await markerRef.get()).get("sent") ?? {}) as Record<string, unknown>;
  const fresh = alerts.filter((alert) => !sent[alert.id]);
  if (!fresh.length) return;

  const memberRefs = ((ledger.members ?? []) as unknown[]).filter(
    (ref): ref is DocumentReference => !!ref && typeof (ref as DocumentReference).id === "string",
  );
  const members = memberRefs.length
    ? await db.getAll(...memberRefs.map((ref) => db.collection("users").doc(ref.id)))
    : [];

  for (const member of members) {
    if (!member.exists) continue;
    for (const alert of fresh) {
      try {
        await member.ref
          .collection("notifications")
          .doc(alert.id)
          .create({ ...alert.data, createdAt: FieldValue.serverTimestamp(), readAt: null });
      } catch (error) {
        if ((error as { code?: number }).code !== ALREADY_EXISTS) throw error;
      }
    }
  }

  await markerRef.set(
    { sent: Object.fromEntries(fresh.map((alert) => [alert.id, true])) },
    { merge: true },
  );
};
