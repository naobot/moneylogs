import { ReactNode, useState } from "react";
import cx from "classnames";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import TextButton from "@/components/TextButton";
import "./Slides.scss";

export type Slide = {
  /** Stable key, e.g. "one-log-feeds-another". */
  id: string;
  /** Lowercase, like every heading. */
  heading: string;
  /** The picture: built from the app's own pieces, never decoration only. */
  art?: ReactNode;
  /** The point of the slide, in sentence case. */
  text: ReactNode;
  /** A worked example, after the text. */
  example?: ReactNode;
};

/** How the slides were closed: read to the end, or left before it. */
export type SlidesResult = "finished" | "skipped";

type SlidesProps = {
  isOpen: boolean;
  /** The window's title, e.g. "what's a sublog?". */
  title: ReactNode;
  slides: ReadonlyArray<Slide>;
  onClose: (result: SlidesResult) => void;
  /**
   * An extra button on the last slide, e.g. to start doing the thing just explained. A
   * "later" text button sits beside it, so closing without it doesn't depend on the ×.
   */
  action?: { text: string; onClick: () => void };
};

/**
 * A short introduction to a feature, one slide at a time (design-system Slides, 2026-11
 * audit): a tall bottom sheet on phones, a centred box on wide screens, under the
 * modal's black header. Each slide: a picture, a sentence or two, an example in a 1px
 * card. Footer: square dots for where you are, skip (a TextButton) until the end, back
 * (1px) after the first, next (2px), which the last slide swaps for its action (with
 * "later" in skip's place, to close without it). For features whose screens are familiar but whose idea
 * is new; for pointing at controls on a page, use TutorialTooltip instead.
 */
export const Slides = ({ isOpen, title, slides, onClose, action }: SlidesProps) => {
  const [index, setIndex] = useState(0);
  // Each opening starts from the first slide.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setIndex(0);
  }

  const last = slides.length - 1;
  const atEnd = index >= last;
  const slide = slides[Math.min(index, last)];
  if (!slide) return null;

  const close = () => onClose(atEnd ? "finished" : "skipped");

  return (
    <Modal isOpen={isOpen} onClose={close} className="Slides">
      <Modal.Header title={title} />
      <Modal.Body className="Slides__body">
        <section className="Slides__slide" aria-roledescription="slide" aria-live="polite">
          <h3 className="Slides__heading">{slide.heading}</h3>
          {slide.art && <div className="Slides__art">{slide.art}</div>}
          <p className="Slides__text">{slide.text}</p>
          {slide.example && <p className="Slides__example">{slide.example}</p>}
        </section>
      </Modal.Body>
      <Modal.Actions className="Slides__foot">
        <span
          className="Slides__dots"
          role="img"
          aria-label={`slide ${index + 1} of ${slides.length}`}
        >
          {slides.map((s, i) => (
            <span key={s.id} className={cx("Slides__dot", { "Slides__dot--on": i === index })} />
          ))}
        </span>
        {!atEnd ? (
          <TextButton className="Slides__skip" onClick={() => onClose("skipped")}>
            skip
          </TextButton>
        ) : (
          action && (
            // Read to the end, but not now: a plain way out beside the action.
            <TextButton className="Slides__skip" onClick={() => onClose("finished")}>
              later
            </TextButton>
          )
        )}
        {index > 0 && (
          <Button
            text="back"
            size="sm"
            variant="secondary"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
          />
        )}
        {!atEnd ? (
          <Button text="Next" size="sm" onClick={() => setIndex((i) => Math.min(last, i + 1))} />
        ) : action ? (
          // The last slide swaps next for its action; "later" and × close without it.
          <Button
            text={action.text}
            size="sm"
            onClick={() => {
              onClose("finished");
              action.onClick();
            }}
          />
        ) : (
          <Button text="Done" size="sm" onClick={close} />
        )}
      </Modal.Actions>
    </Modal>
  );
};

export default Slides;
