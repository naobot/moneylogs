import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { deleteObject, getBlob, ref as storageRef } from "firebase/storage";
import { db, functions, storage } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import type {
  Circle,
  CircleGoalChoice,
  CircleGoalInput,
  CircleInput,
  CircleInvite,
  CircleMember,
  CircleMessage,
  CircleMood,
} from "@/types/circle";
import type { GoalPeriod } from "@/types/goal";
import { encodeJpeg, ImageValidationError, uploadBlob } from "@/hooks/useImageUpload";
import { MAX_CIRCLE_PHOTO_BYTES, MAX_CIRCLE_PHOTO_SIDE } from "../../functions/src/circlePlan";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { limitConcurrency } from "@/utils/limitConcurrency";
import { useFirebaseCollection, useMutation } from "./useFirebase";

/** How much of a circle's talk is loaded: the latest messages, newest last. */
export const CIRCLE_TALK_LIMIT = 200;

const report = (action: string) => (error: unknown) =>
  reportError(error, { feature: "circles", action });

/** The circles you're in (circles/, memberUids array-contains your uid). */
export const useMyCircles = (uid: string | undefined) => {
  const result = useFirebaseCollection<Circle>({
    queryBuilder: () =>
      uid ? query(collection(db, "circles"), where("memberUids", "array-contains", uid)) : null,
    dataTransformer: (docs) => docs.map((d) => ({ id: d.id, ...d.data() }) as Circle),
    dependencies: [uid],
    enabled: !!uid,
  });
  useEffect(() => {
    if (result.isError) report("load_circles")(result.error);
  }, [result.isError, result.error]);
  return result;
};

/** Invites waiting for you, across circles (circleInvites, by uid). */
export const useMyCircleInvites = (uid: string | undefined) => {
  const result = useFirebaseCollection<CircleInvite>({
    queryBuilder: () =>
      uid ? query(collectionGroup(db, "circleInvites"), where("uid", "==", uid)) : null,
    dataTransformer: (docs) => docs.map((d) => d.data() as CircleInvite),
    dependencies: [uid],
    enabled: !!uid,
  });
  useEffect(() => {
    if (result.isError) report("load_circle_invites")(result.error);
  }, [result.isError, result.error]);
  return result;
};

type CircleState =
  | { status: "loading" }
  | { status: "ready"; circle: Circle }
  /** Not a member (or no such circle): the rules refuse the read. */
  | { status: "closed" };

/** One circle, live, while you're in it. */
export const useCircle = (circleId: string | undefined): CircleState => {
  const [state, setState] = useState<{ id?: string; value: CircleState }>({
    value: { status: "loading" },
  });
  useEffect(() => {
    if (!circleId) return;
    return onSnapshot(
      doc(db, "circles", circleId),
      (snap) =>
        setState({
          id: circleId,
          value: snap.exists()
            ? { status: "ready", circle: { id: snap.id, ...snap.data() } as Circle }
            : { status: "closed" },
        }),
      // Permission denied is the usual answer for someone who isn't in it.
      () => setState({ id: circleId, value: { status: "closed" } }),
    );
  }, [circleId]);
  return state.id === circleId ? state.value : { status: "loading" };
};

/** A circle's member docs (label, share, outcome), live. */
export const useCircleMembers = (circleId: string | undefined, enabled = true) => {
  const result = useFirebaseCollection<CircleMember>({
    queryBuilder: () => (circleId ? collection(db, "circles", circleId, "members") : null),
    dataTransformer: (docs) => docs.map((d) => ({ id: d.id, ...d.data() }) as CircleMember),
    dependencies: [circleId],
    enabled: enabled && !!circleId,
  });
  useEffect(() => {
    if (result.isError) report("load_circle_members")(result.error);
  }, [result.isError, result.error]);
  return result;
};

/** A circle's latest talk (CIRCLE_TALK_LIMIT messages), live. */
export const useCircleMessages = (circleId: string | undefined, enabled = true) => {
  const result = useFirebaseCollection<CircleMessage>({
    queryBuilder: () =>
      circleId
        ? query(
            collection(db, "circles", circleId, "messages"),
            orderBy("createdAt"),
            limitToLast(CIRCLE_TALK_LIMIT),
          )
        : null,
    dataTransformer: (docs) =>
      docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }) as CircleMessage),
    dependencies: [circleId],
    enabled: enabled && !!circleId,
  });
  useEffect(() => {
    if (result.isError) report("load_circle_messages")(result.error);
  }, [result.isError, result.error]);
  return result;
};

// ---- the callables (functions/src/circles.ts) ---------------------------------------------

/** A new goal (`goal`), or one of the person's own by id (`goalId`). */
type GoalArg = { goal: CircleGoalInput; goalId?: never } | { goalId: string; goal?: never };

/** The callables' way of saying which goal comes in. */
export const goalArg = (choice: CircleGoalChoice): GoalArg =>
  choice.kind === "new" ? { goal: choice.goal } : { goalId: choice.goalId };

export type CreateCircleArgs = CircleInput &
  GoalArg & {
    label: string;
    friendIds: string[];
  };
type JoinCircleArgs = GoalArg & { circleId: string; label: string };

const callable = <A, R>(name: string) => httpsCallable<A, R>(functions, name);
const createCallable = callable<CreateCircleArgs, { circleId: string; goalId: string }>(
  "createCircle",
);
const joinCallable = callable<JoinCircleArgs, { circleId: string; goalId: string }>("joinCircle");
const inviteCallable = callable<{ circleId: string; friendIds: string[] }, { invited: string[] }>(
  "inviteToCircle",
);
const ref = (name: string) => callable<{ circleId: string }, unknown>(name);
const renameCallable = callable<{ circleId: string; title: string }, unknown>("renameCircle");

export type CircleInvitePreview = {
  title: string;
  period: GoalPeriod;
  rhythm: CircleInput["rhythm"];
  weekday: number | null;
  invitedBy: string;
  invitedByName: string;
  members: Array<{ userDocId: string; name: string; label: string }>;
  joinError: string | null;
};
const previewCallable = callable<{ circleId: string }, CircleInvitePreview>("previewCircleInvite");

/** What an invite shows before joining: names and labels, no shares. Null once it's gone. */
export const useCircleInvitePreview = (circleId: string | undefined, enabled: boolean) => {
  const [state, setState] = useState<{
    id?: string;
    preview?: CircleInvitePreview | null;
  }>({});
  useEffect(() => {
    if (!circleId || !enabled) return;
    let live = true;
    previewCallable({ circleId })
      .then((r) => live && setState({ id: circleId, preview: r.data }))
      .catch((err: { code?: string }) => {
        if (err?.code !== "functions/not-found") report("preview_circle_invite")(err);
        if (live) setState({ id: circleId, preview: null });
      });
    return () => {
      live = false;
    };
  }, [circleId, enabled]);
  return state.id === circleId ? state.preview : undefined;
};

/** Everything a member (or invitee) does to a circle. */
export const useCircleActions = () => {
  const create = async (args: CreateCircleArgs) => {
    const { data } = await createCallable(args);
    track("circle_created", {
      rhythm: args.rhythm,
      invited_friends: args.friendIds.length,
      goal: args.goalId ? "existing" : "new",
    });
    return data;
  };
  const join = async (args: JoinCircleArgs) => {
    const { data } = await joinCallable(args);
    track("circle_joined", { goal: args.goalId ? "existing" : "new" });
    return data;
  };
  const invite = async (args: { circleId: string; friendIds: string[] }) => {
    const { data } = await inviteCallable(args);
    track("circle_invited", { invited_friends: data.invited.length });
    return data;
  };
  const leave = async (circleId: string) => {
    await ref("leaveCircle")({ circleId });
    track("circle_left");
  };
  const decline = async (circleId: string) => {
    await ref("declineCircleInvite")({ circleId });
    track("circle_invite_declined");
  };
  const rename = async ({ circleId, title }: { circleId: string; title: string }) => {
    await renameCallable({ circleId, title });
  };
  return {
    createCircle: useMutation(create),
    joinCircle: useMutation(join),
    inviteToCircle: useMutation(invite),
    leaveCircle: useMutation(leave),
    declineInvite: useMutation(decline),
    renameCircle: useMutation(rename),
  };
};

export type CircleSay =
  | { kind: "text"; text?: string; photo?: File }
  | { kind: "checkIn"; mood: CircleMood; text?: string }
  | { kind: "cheer"; cheer: string; to: string };

/**
 * What a member writes themselves, under the rules: messages, reactions (keyed by
 * their uid), deleting their own message, and their label.
 */
export const useCircleTalk = (
  circleId: string | undefined,
  me: { uid?: string; userDocId?: string },
) => {
  const messages = () => {
    if (!circleId || !me.uid || !me.userDocId) throw new Error("Not in a circle");
    return collection(db, "circles", circleId, "messages");
  };
  const say = async (what: CircleSay) => {
    // Only the fields its kind has (the rules allow nothing else); a line is left out
    // when empty.
    const text = "text" in what ? what.text?.trim() : undefined;
    const image = what.kind === "text" && what.photo ? await sendPhoto(what.photo) : undefined;
    const body =
      what.kind === "text"
        ? { kind: "text", ...(text ? { text } : {}), ...(image ? { image } : {}) }
        : what.kind === "checkIn"
          ? { kind: "checkIn", mood: what.mood, ...(text ? { text } : {}) }
          : { kind: "cheer", cheer: what.cheer, to: what.to };
    try {
      await addDoc(messages(), {
        ...body,
        authorUid: me.uid,
        authorDocId: me.userDocId,
        reactions: {},
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      // Not sent: its photo would only sit in Storage, counted against the circle.
      if (image)
        await deleteObject(storageRef(storage, image.path)).catch(report("unsend_circle_photo"));
      throw error;
    }
    track("circle_message_sent", { kind: what.kind, ...(image ? { photo: true } : {}) });
  };
  /** A picked photo, re-encoded and uploaded into your folder of this circle. */
  const sendPhoto = async (file: File) => {
    if (!circleId || !me.uid) throw new Error("Not in a circle");
    const { blob, width, height } = await encodeJpeg(file, MAX_CIRCLE_PHOTO_SIDE);
    if (blob.size >= MAX_CIRCLE_PHOTO_BYTES) {
      throw new ImageValidationError("That photo is too big to send.");
    }
    const path = `circles/${circleId}/${me.uid}/${Date.now()}.jpg`;
    await uploadBlob(path, blob, "image/jpeg");
    return { path, width, height };
  };
  const react = async ({ messageId, reaction }: { messageId: string; reaction: string | null }) => {
    await updateDoc(doc(messages(), messageId), {
      [`reactions.${me.uid}`]: reaction ?? deleteField(),
    });
    if (reaction) track("circle_reacted");
  };
  const remove = async ({ messageId, photoPath }: { messageId: string; photoPath?: string }) => {
    await deleteDoc(doc(messages(), messageId));
    // Its photo goes with it; if that fails, the message is gone all the same and the
    // file goes when the talk is cleared.
    if (photoPath) {
      await deleteObject(storageRef(storage, photoPath)).catch(report("delete_circle_photo"));
    }
  };
  const setLabel = async (label: string) => {
    if (!circleId || !me.userDocId) throw new Error("Not in a circle");
    await updateDoc(doc(db, "circles", circleId, "members", me.userDocId), {
      label: label.replace(/\s+/g, " ").trim(),
    });
  };
  const setMuted = async (muted: boolean) => {
    if (!circleId || !me.userDocId) throw new Error("Not in a circle");
    await updateDoc(doc(db, "circles", circleId, "members", me.userDocId), { muted });
    track("circle_muted", { muted });
  };
  return {
    setMuted: useMutation(setMuted),
    say: useMutation(say),
    react: useMutation(react),
    removeMessage: useMutation(remove),
    setLabel: useMutation(setLabel),
  };
};

/**
 * Talk photos as local object URLs, by path, fetched once per page load. They're fetched
 * with getBlob, through storage.rules (members only) on every load, never with
 * getDownloadURL: a download link carries its own token and skips the rules, so it would
 * keep working after someone left the circle.
 */
const photoUrls = new Map<string, Promise<string>>();
/** How many talk photos download at once, so a long talk doesn't fetch them all together. */
export const CIRCLE_PHOTO_LOADS = 3;
const photoLoads = limitConcurrency(CIRCLE_PHOTO_LOADS);

/**
 * A talk photo to show: its URL, "gone" if it can't be had (deleted, over the circle's
 * limits, or no longer yours to see), or undefined while it loads. Nothing is fetched
 * until `wanted` (it's near the screen), and then only CIRCLE_PHOTO_LOADS at a time.
 */
export const useCirclePhotoUrl = (path: string | undefined, wanted = true) => {
  const [url, setUrl] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path || !wanted) return;
    let live = true;
    let pending = photoUrls.get(path);
    if (!pending) {
      const from = path;
      pending = photoLoads(() => getBlob(storageRef(storage, from))).then((blob) =>
        URL.createObjectURL(blob),
      );
      photoUrls.set(path, pending);
      // Not kept when it fails, so a later look can try again.
      pending.catch(() => photoUrls.delete(path));
    }
    pending.then(
      (u) => live && setUrl({ path, url: u }),
      (error: unknown) => {
        // Deleted, or no longer yours to see: nothing to show, nothing to report.
        const code = (error as { code?: string })?.code;
        if (code !== "storage/object-not-found" && code !== "storage/unauthorized") {
          report("load_circle_photo")(error);
        }
        if (live) setUrl({ path, url: "gone" });
      },
    );
    return () => {
      live = false;
    };
  }, [path, wanted]);
  return url && url.path === path ? url.url : undefined;
};

/** The circles you're in and the invites waiting for you, live. */
export const useCirclesAndInvites = () => {
  const { user } = useCurrentUser();
  const circles = useMyCircles(user?.userId);
  const invites = useMyCircleInvites(user?.userId);
  return {
    circles: circles.data,
    invites: invites.data,
    isLoading: circles.isLoading || invites.isLoading,
  };
};
