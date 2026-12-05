import { KeyboardEvent, MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import cx from "classnames";

import Button from "@/components/Button";
import { LoadingDots } from "@/components/LoadingDots";
import Modal from "@/components/Modal";
import { useCurrentUser } from "@/contexts";
import { useProfiles } from "@/hooks/useProfiles";
import { useYearReview } from "@/hooks/useYearReview";
import { track, YearReviewFrom } from "@/utils/analytics";

import { reviewDateOverride } from "./reviewDate";
import { hasOpenedReview, markReviewOpened } from "./reviewSeen";
import { pickSlides } from "./slides";
import SlideBody from "./SlideBody";
import { YEAR_CARD_NAMES, YearCardKind, yearCardsFor } from "./yearCards";
import YearShareModal from "./YearShareModal";
import "./YearReview.scss";

type YearReviewModalProps = {
  year: number;
  from: YearReviewFrom;
  onClose: () => void;
};

const NO_IDS: string[] = [];

/**
 * The year in review as slides (mockups: https://claude.ai/artifact/Ra2dUTu8ML96aKbWd4gVUw):
 * a tall sheet on phones and a box over the page on wide screens, both the app's Modal.
 * Tap the right of a slide (or ›, →) for the next one, the left (‹, ←) to go back. The
 * review is built server-side on first open (useYearReview), with dots while it is.
 */
export const YearReviewModal = ({ year, from, onClose }: YearReviewModalProps) => {
  const { user } = useCurrentUser();
  const state = useYearReview(year, reviewDateOverride());
  const review = state.status === "ready" ? state.review : null;
  const slides = useMemo(() => (review ? pickSlides(review) : []), [review]);
  const [index, setIndex] = useState(0);
  // A card being shared: its sheet stands in for the slides until back.
  const [sharing, setSharing] = useState<YearCardKind | null>(null);
  const cards = useMemo(() => (review ? yearCardsFor(review) : []), [review]);
  const last = slides.length - 1;
  const atEnd = index >= last;
  const id = slides[Math.min(index, Math.max(last, 0))];

  const avatarIds = useMemo(
    () =>
      review
        ? [...review.friends.map((f) => f.id), ...review.sharedLogs.flatMap((l) => l.memberIds)]
        : NO_IDS,
    [review],
  );
  const { profiles } = useProfiles(avatarIds);

  // Counted once per opening, when the slides are known.
  const opened = useRef(false);
  useEffect(() => {
    if (!review || opened.current) return;
    opened.current = true;
    track("year_review", { action: "open", from, slides: slides.length });
    // The stats card stops looking fresh once it's been seen, on every device.
    if (user && !hasOpenedReview(user, year)) void markReviewOpened(user.id, year);
  }, [review, from, slides.length, user, year]);

  const close = () => {
    if (review) track("year_review", { action: atEnd ? "finish" : "leave", slides: slides.length });
    onClose();
  };
  const go = (delta: number) => setIndex((i) => Math.min(Math.max(i + delta, 0), last));

  // Tapping the slide: the left third goes back, the rest forward. Controls inside keep
  // their own clicks.
  const onSlideClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a, input, label")) return;
    const box = e.currentTarget.getBoundingClientRect();
    go(e.clientX - box.left < box.width / 3 ? -1 : 1);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else return;
    e.preventDefault();
  };

  if (review && sharing)
    return (
      <YearShareModal
        review={review}
        card={sharing}
        onBack={() => setSharing(null)}
        // Shared, or closed: back to the slides, which are still under it.
        onClose={() => setSharing(null)}
      />
    );

  return (
    <Modal isOpen onClose={close} className="YearReview">
      <Modal.Header title={`your ${year} in review`} />
      <Modal.Body className="YearReview__body">
        {state.status === "loading" && (
          <div className="YearReview__loading">
            <LoadingDots label={`looking back at ${year}`} />
            <p className="YearReview__muted">looking back at {year}…</p>
          </div>
        )}
        {state.status === "error" && (
          <p className="YearReview__loading">
            your year in review didn't load. close this and try again in a moment.
          </p>
        )}
        {review && id && (
          <span
            className="YearReview__progress"
            role="img"
            aria-label={`slide ${index + 1} of ${slides.length}`}
          >
            {slides.map((s, i) => (
              <span key={s} className={cx({ "YearReview__progress--on": i <= index })} />
            ))}
          </span>
        )}
        {review && id && (
          <div
            className="YearReview__stage"
            onClick={onSlideClick}
            onKeyDown={onKeyDown}
            tabIndex={0}
            aria-roledescription="slideshow"
            aria-label={`slide ${index + 1} of ${slides.length}`}
          >
            <SlideBody
              key={id}
              id={id}
              review={review}
              profiles={profiles}
              onShare={
                (cards as readonly string[]).includes(id)
                  ? () => setSharing(id as YearCardKind)
                  : undefined
              }
              finale={
                cards.length > 0 && (
                  <div className="YearReview__cards">
                    <p className="YearReview__muted">
                      share a card: percentages and counts, no amounts unless you add them.
                    </p>
                    <ul>
                      {cards.map((card) => (
                        <li key={card}>
                          <Button
                            text={YEAR_CARD_NAMES[card]}
                            size="sm"
                            variant="secondary"
                            onClick={() => setSharing(card)}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              }
            />
          </div>
        )}
      </Modal.Body>
      {review && (
        // As Slides: back after the first, next filling the rest, Done on the last.
        <Modal.Actions className="YearReview__foot">
          {index > 0 && <Button text="back" size="sm" variant="secondary" onClick={() => go(-1)} />}
          {atEnd ? (
            <Button text="Done" size="sm" onClick={close} />
          ) : (
            <Button text="Next" size="sm" onClick={() => go(1)} />
          )}
        </Modal.Actions>
      )}
    </Modal>
  );
};

export default YearReviewModal;
