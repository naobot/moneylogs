import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";

// The year in review (mockups: https://claude.ai/artifact/Ra2dUTu8ML96aKbWd4gVUw).
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "me", userId: "uid-me", timezone: "America/Vancouver" } }),
}));
vi.mock("@/hooks/useYearReview", async () => {
  const { FULL_YEAR } = await import("./fixture");
  return { useYearReview: () => ({ status: "ready", review: FULL_YEAR }) };
});
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id.slice(-1), avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", () => ({
  useUnseenFinds: () => [],
  useKnickKnackFinds: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("../reviewSeen", () => ({
  hasOpenedReview: () => true,
  markReviewOpened: async () => {},
}));

import YearReviewModal from "../YearReviewModal";
import YearReviewTeaser from "../YearReviewTeaser";
import { pickSlides, SLIDE_IDS } from "../slides";
import { FULL_YEAR } from "./fixture";
import { PHONE, useVisualHarness } from "@/test/visual";

const WIDE = { width: 1440, height: 900 };
const noop = () => {};

const next = () =>
  act(() =>
    [...document.querySelectorAll<HTMLButtonElement>(".YearReview__foot .Button")].at(-1)!.click(),
  );
const goTo = (id: string) => {
  const at = pickSlides(FULL_YEAR).indexOf(id as (typeof SLIDE_IDS)[number]);
  for (let i = 0; i < at; i++) next();
};

describe("year in review (visual)", () => {
  const v = useVisualHarness();

  it("shows every slide for a full year, in order", async () => {
    expect(pickSlides(FULL_YEAR)).toEqual([...SLIDE_IDS]);
  });

  for (const id of ["hello", "categories", "habit", "days", "friends", "together"]) {
    it(`${id} on phones, at every size`, async () => {
      await v.viewport(PHONE);
      v.render(<YearReviewModal year={2026} from="link" onClose={noop} />);
      goTo(id);
      await v.settled();
      expect(document.querySelector(`.YearReview__slide--${id}`)).not.toBeNull();
      await v.sizes(`year review ${id}`);
    });
  }

  for (const id of ["total", "months", "rhythm", "big", "shelf"]) {
    it(`${id} on phones`, async () => {
      await v.viewport(PHONE);
      v.render(<YearReviewModal year={2026} from="link" onClose={noop} />);
      goTo(id);
      await v.settled();
      expect(document.querySelector(`.YearReview__slide--${id}`)).not.toBeNull();
      await v.snapshot(`year review ${id}`);
    });
  }

  it("months on wide screens: a box over the page", async () => {
    await v.viewport(WIDE);
    v.render(<YearReviewModal year={2026} from="link" onClose={noop} />);
    goTo("months");
    await v.settled();
    await v.snapshot("year review months wide");
  });

  it("finale: the cards to share, one opens in the share sheet and back returns", async () => {
    await v.viewport(PHONE);
    v.render(<YearReviewModal year={2026} from="link" onClose={noop} />);
    goTo("finale");
    await v.settled();
    const cards = [...document.querySelectorAll<HTMLButtonElement>(".YearReview__cards .Button")];
    expect(cards.map((b) => b.textContent)).toContain("everything");
    await v.sizes("year review finale cards");
    act(() => cards[0].click());
    await v.settled();
    expect(document.querySelector(".ShareCardModal")).not.toBeNull();
    await v.snapshot("year review share everything");
    act(() => document.querySelector<HTMLButtonElement>(".Modal__back")!.click());
    expect(document.querySelector(".YearReview__slide--finale")).not.toBeNull();
  });

  it("a shareable slide offers share this", async () => {
    await v.viewport(PHONE);
    v.render(<YearReviewModal year={2026} from="link" onClose={noop} />);
    goTo("months");
    await v.settled();
    act(() => document.querySelector<HTMLButtonElement>(".YearReview__shareThis")!.click());
    await v.settled();
    expect(document.querySelector(".ShareCardModal .Modal__title")?.textContent).toContain(
      "month by month",
    );
  });

  it("the dashboard's pop-up", async () => {
    await v.viewport(PHONE);
    v.render(<YearReviewTeaser year={2026} onLook={noop} onClose={noop} />);
    await v.settled();
    expect(document.querySelector(".YearReviewTeaser .Modal__button--close")).not.toBeNull();
    await v.sizes("year review pop-up");
  });

  it("the dashboard's pop-up on wide screens", async () => {
    await v.viewport(WIDE);
    v.render(<YearReviewTeaser year={2026} onLook={noop} onClose={noop} />);
    await v.settled();
    await v.snapshot("year review pop-up wide");
  });

  it("taps: the right of the slide goes on, the left goes back", async () => {
    await v.viewport(PHONE);
    v.render(<YearReviewModal year={2026} from="link" onClose={noop} />);
    await v.settled();
    const stage = document.querySelector<HTMLElement>(".YearReview__stage")!;
    const box = stage.getBoundingClientRect();
    const tap = (x: number) =>
      act(() => {
        stage.dispatchEvent(
          new MouseEvent("click", { bubbles: true, clientX: box.left + x, clientY: box.top + 40 }),
        );
      });
    tap(box.width * 0.9);
    expect(document.querySelector(".YearReview__slide--total")).not.toBeNull();
    tap(box.width * 0.1);
    expect(document.querySelector(".YearReview__slide--hello")).not.toBeNull();
  });
});
