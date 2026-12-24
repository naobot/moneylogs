import { doc, FieldPath, serverTimestamp, updateDoc } from "firebase/firestore";

import { db } from "@/config/firebase-config";

import type { UserData } from "@/hooks/useGetUserInfo";
import { reportError } from "@/utils/reportError";

/**
 * What a person has done with a year's review, on their user doc (synced across devices):
 * users.yearReview.{year}.openedAt (first opened) and .promptedAt (the dashboard pop-up
 * answered, either way). Owner-written like tutorials.
 */
export const hasOpenedReview = (user: Pick<UserData, "yearReview"> | undefined, year: number) =>
  !!user?.yearReview?.[String(year)]?.openedAt;

/** A count already found enough of the year logged: no device needs to count again. */
export const isKnownEligible = (user: Pick<UserData, "yearReview"> | undefined, year: number) =>
  !!user?.yearReview?.[String(year)]?.eligibleAt;

export const hasBeenPrompted = (user: Pick<UserData, "yearReview"> | undefined, year: number) =>
  !!user?.yearReview?.[String(year)]?.promptedAt;

const mark =
  (field: "openedAt" | "promptedAt" | "eligibleAt", action: string) =>
  (userDocId: string, year: number) =>
    // A FieldPath, so the year is one segment of the map.
    updateDoc(
      doc(db, "users", userDocId),
      new FieldPath("yearReview", String(year), field),
      serverTimestamp(),
    ).catch((error: unknown) =>
      // Only a "fresh" edge or a pop-up that might come back: not worth a toast.
      reportError(error, { feature: "year_review", action, level: "warning" }),
    );

export const markReviewOpened = mark("openedAt", "mark_review_opened");
export const markReviewPrompted = mark("promptedAt", "mark_review_prompted");
export const markReviewEligible = mark("eligibleAt", "mark_review_eligible");
