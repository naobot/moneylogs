import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import {
  DocumentReference,
  FieldValue,
  Firestore,
  getFirestore,
  QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { blockedEitherWayAmong } from "./blocks";
import { CircleDoc, circleInviteNotificationId, isCircleMood } from "./circlePlan";
import {
  checkInDay,
  checkInReminderDay,
  circleCheckInNotificationId,
  circleEndedNotificationId,
  circleOutcome,
  daysBefore,
  messageExcerpt,
  messageNotice,
  messageRecipients,
  talkCleanupDue,
  talkCleanupRange,
} from "./circleNotifyPlan";
import { dayIn } from "./knickknacks";
import { reportError, withSentry } from "./sentry";

/**
 * Goal circles' notifications and upkeep (rules in circleNotifyPlan.ts): what's said in
 * the talk, the check-in reminder, how a circle came out, and clearing the talk after
 * it ends. Invites are written by the circle callables (circles.ts).
 */

const circles = (db: Firestore) => db.collection("circles");
const inbox = (db: Firestore, userDocId: string) =>
  db.collection("users").doc(userDocId).collection("notifications");

/** Firestore's ALREADY_EXISTS: a notification with that id went out already. */
const alreadyExists = (error: unknown) => (error as { code?: unknown })?.code === 6;

/** Creates a notification once: a second create of the same id is a no-op. */
const createOnce = async (ref: DocumentReference, data: Record<string, unknown>) => {
  try {
    await ref.create(data);
  } catch (error) {
    if (!alreadyExists(error)) throw error;
  }
};

/**
 * A message in a circle's talk: a check-in updates its author's lastCheckIn (their own
 * day), and the other members hear about a message or check-in (messageNotice).
 */
export const circleMessageNotice = onDocumentCreated(
  "circles/{circleId}/messages/{messageId}",
  withSentry("circleMessageNotice", async (event) => {
    const message = event.data?.data();
    if (!message) return;
    const { circleId } = event.params;
    const db = getFirestore();
    const circleRef = circles(db).doc(circleId);
    const authorDocId = message.authorDocId as string;
    const [circle, members, author] = await Promise.all([
      circleRef.get(),
      circleRef.collection("members").get(),
      db.collection("users").doc(authorDocId).get(),
    ]);
    if (!circle.exists) return;

    if (message.kind === "checkIn" && isCircleMood(message.mood)) {
      const own = members.docs.find((m) => m.id === authorDocId);
      const at = (message.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.();
      if (own) {
        await own.ref.update({
          lastCheckIn: {
            mood: message.mood,
            day: checkInDay(at ?? Date.now(), author.get("timezone")),
          },
        });
      }
    }

    const excerpt = messageExcerpt(message);
    if (!excerpt) return;
    const others = members.docs.map((m) => m.id).filter((id) => id !== authorDocId);
    const blocked = await blockedEitherWayAmong(db, authorDocId, others);
    const recipients = messageRecipients(
      members.docs.map((m) => ({ userDocId: m.id, muted: m.get("muted") })),
      authorDocId,
      blocked,
    );
    const authorName = (author.get("displayName") as string | undefined) ?? "someone";
    const title = (circle.get("title") as string | undefined) ?? "";

    await Promise.all(
      recipients.map(async (userDocId) => {
        const box = inbox(db, userDocId);
        // By circle only, then type here: no composite index for one more inbox query.
        const earlier = (await box.where("groupId", "==", circleId).get()).docs.filter(
          (d) => d.get("type") === "circle_message",
        );
        const unread = earlier.find((d) => d.get("readAt") == null) ?? null;
        const notice = messageNotice(unread?.data() ?? null, { authorDocId, authorName, excerpt });
        const fields = {
          type: "circle_message",
          groupId: circleId,
          groupName: title,
          actorId: notice.actorId,
          actorName: notice.actorName,
          actorIds: notice.actorIds,
          count: notice.count,
          excerpt: notice.excerpt,
        };
        const batch = db.batch();
        if (unread) {
          // Brought up to date in place: no second push, and it rises to the top.
          batch.update(unread.ref, { ...fields, createdAt: FieldValue.serverTimestamp() });
        } else {
          // A new one, so it's pushed; read ones about this circle go, keeping one.
          for (const d of earlier) batch.delete(d.ref);
          batch.set(box.doc(), {
            ...fields,
            createdAt: FieldValue.serverTimestamp(),
            readAt: null,
          });
        }
        await batch.commit();
      }),
    );
  }),
);

/**
 * A member's goal closed (goals.ts closeDueGoal wrote their outcome). Once every
 * member's has, each of them hears how the circle came out, once.
 */
export const circleEndedNotice = onDocumentUpdated(
  "circles/{circleId}/members/{memberId}",
  withSentry("circleEndedNotice", async (event) => {
    if (event.data?.before.get("outcome") || !event.data?.after.get("outcome")) return;
    const { circleId } = event.params;
    const db = getFirestore();
    const circleRef = circles(db).doc(circleId);
    const [circle, members] = await Promise.all([
      circleRef.get(),
      circleRef.collection("members").get(),
    ]);
    if (!circle.exists) return;
    const outcome = circleOutcome(members.docs.map((m) => m.data()));
    if (!outcome) return;
    const data = circle.data() as CircleDoc;
    await Promise.all(
      members.docs.map((m) =>
        createOnce(inbox(db, m.id).doc(circleEndedNotificationId(circleId)), {
          type: "circle_ended",
          groupId: circleId,
          groupName: data.title,
          met: outcome.met,
          counted: outcome.counted,
          total: outcome.total,
          periodEnd: data.period.end,
          createdAt: FieldValue.serverTimestamp(),
          readAt: null,
        }),
      ),
    );
  }),
);

/**
 * Hourly: "how's it going?" for members whose check-in day it is, in their evening,
 * who haven't said yet (checkInReminderDay). Circles running somewhere on Earth today
 * are read: ended ones (with a day's slack for the zones) are left out by the query.
 */
export const sendCircleCheckInReminders = onSchedule(
  { schedule: "every 60 minutes", timeoutSeconds: 540 },
  withSentry("sendCircleCheckInReminders", async () => {
    const db = getFirestore();
    const now = Date.now();
    const utcToday = dayIn(now, "UTC");
    const running = await circles(db).where("period.end", ">=", daysBefore(utcToday, 1)).get();
    for (const circle of running.docs) {
      const data = circle.data() as CircleDoc;
      // Starts more than a day from now everywhere: not yet.
      if (data.period.start > daysBefore(utcToday, -1)) continue;
      try {
        await remindCircle(db, circle, data, now);
      } catch (error) {
        reportError(error, { action: "circle_checkin_reminder", extra: { circleId: circle.id } });
      }
    }
  }),
);

const remindCircle = async (
  db: Firestore,
  circle: QueryDocumentSnapshot,
  data: CircleDoc,
  now: number,
) => {
  const members = await circle.ref.collection("members").get();
  if (!members.size) return;
  const users = await db.getAll(...members.docs.map((m) => db.collection("users").doc(m.id)));
  await Promise.all(
    members.docs.map(async (m, i) => {
      const day = checkInReminderDay({
        now,
        timezone: users[i].get("timezone"),
        circle: data,
        member: m.data(),
      });
      if (!day) return;
      await createOnce(inbox(db, m.id).doc(circleCheckInNotificationId(circle.id, day)), {
        type: "circle_checkin_due",
        groupId: circle.id,
        groupName: data.title,
        rhythm: data.rhythm,
        day,
        createdAt: FieldValue.serverTimestamp(),
        readAt: null,
      });
    }),
  );
};

/**
 * Daily: a circle's talk and any invites left go CIRCLE_TALK_KEEP_DAYS after it ends.
 * Circles are found by `talkKept` (so missed runs catch up), plus a window
 * (talkCleanupRange) for circles from before the marker; each is checked again with
 * talkCleanupDue before anything goes. The circle and its members' outcomes stay; it
 * carries `talkClearedAt` so the page can say why the talk is empty.
 */
export const clearEndedCircleTalk = onSchedule(
  { schedule: "every day 04:00", timeZone: "UTC", timeoutSeconds: 540 },
  withSentry("clearEndedCircleTalk", async () => {
    const db = getFirestore();
    const today = dayIn(Date.now(), "UTC");
    const { from, to } = talkCleanupRange(today);
    const [marked, recent] = await Promise.all([
      // Every circle still holding its talk that's due, however many runs were missed.
      circles(db).where("talkKept", "==", true).where("period.end", "<=", to).get(),
      // Circles made before talkKept existed, as they come due.
      circles(db).where("period.end", ">=", from).where("period.end", "<=", to).get(),
    ]);
    const due = new Map([...recent.docs, ...marked.docs].map((d) => [d.id, d]));
    for (const circle of due.values()) {
      if (circle.get("talkClearedAt")) continue;
      // Never on the query's word alone: a bad range mustn't clear a recent circle.
      if (!talkCleanupDue(circle.get("period")?.end, today)) {
        reportError(new Error("Circle talk clean-up skipped a circle that isn't due"), {
          action: "clear_circle_talk",
          extra: { circleId: circle.id, today },
        });
        continue;
      }
      try {
        await clearCircleTalk(db, circle.ref);
      } catch (error) {
        reportError(error, { action: "clear_circle_talk", extra: { circleId: circle.id } });
      }
    }
  }),
);

/** Deletes a circle's talk, its invites and their inbox notes. Safe to repeat. */
export const clearCircleTalk = async (db: Firestore, circleRef: DocumentReference) => {
  await deleteCircleInvites(db, circleRef);
  await db.recursiveDelete(circleRef.collection("messages"));
  await circleRef.update({
    talkClearedAt: FieldValue.serverTimestamp(),
    talkKept: FieldValue.delete(),
  });
};

/** A circle's invites, and the invite notes in their invitees' inboxes. */
export const deleteCircleInvites = async (db: Firestore, circleRef: DocumentReference) => {
  const invites = await circleRef.collection("circleInvites").get();
  if (!invites.size) return;
  const bulk = db.bulkWriter();
  for (const invite of invites.docs) {
    void bulk.delete(inbox(db, invite.id).doc(circleInviteNotificationId(circleRef.id)));
    void bulk.delete(invite.ref);
  }
  await bulk.close();
};
