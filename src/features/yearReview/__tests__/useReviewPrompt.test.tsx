import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const state = vi.hoisted(() => ({
  today: "2026-12-24",
  user: { id: "me", userId: "uid-me", timezone: "UTC" } as Record<string, unknown>,
  counts: [3, 5] as number[],
  modalOpen: false,
}));

vi.mock("@/config/firebase-config", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, ...path: string[]) => path.join("/"),
  query: (ref: string) => ref,
  where: () => null,
  getCountFromServer: vi.fn(async (ref: string) => ({
    data: () => ({ count: state.counts[Number(ref.split("/")[1].slice(1))] ?? 0 }),
  })),
}));
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: state.user }) }));
vi.mock("@/components/Modal", () => ({ anyModalOpen: () => state.modalOpen }));
vi.mock("../reviewDate", () => ({ reviewToday: () => state.today }));
vi.mock("@/utils/reportError", () => ({ reportError: () => {} }));
const marked = vi.hoisted(() => ({ eligible: [] as Array<[string, number]> }));
vi.mock("../reviewSeen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../reviewSeen")>()),
  markReviewEligible: async (id: string, year: number) => {
    marked.eligible.push([id, year]);
  },
}));

import { resetReviewCounts, useReviewEligible, useReviewPrompt } from "../useReviewPrompt";
import { getCountFromServer } from "firebase/firestore";
import { forgetShortCount } from "../reviewCounts";

let root: Root | undefined;

/** Mounts the hook and lets the counts and the settle wait run; `result.current` is its value. */
const run = async (ids = ["l0", "l1"]) => {
  const result = { current: null as number | null };
  const Probe = () => {
    result.current = useReviewPrompt(ids);
    return null;
  };
  act(() => root?.unmount());
  root = createRoot(document.createElement("div"));
  act(() => root!.render(<Probe />));
  // The counts land first (that's when the settle wait starts), then the wait.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  return { result };
};

describe("useReviewPrompt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.today = "2026-12-24";
    state.user = { id: "me", userId: "uid-me", timezone: "UTC" };
    state.counts = [3, 5];
    state.modalOpen = false;
    resetReviewCounts();
    vi.mocked(getCountFromServer).mockClear();
    marked.eligible = [];
    localStorage.clear();
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    vi.useRealTimers();
  });

  it("asks from 24 Dec with seven entries across the logs", async () => {
    expect((await run()).result.current).toBe(2026);
  });

  it("stays quiet before the 24th, after January, and under seven entries", async () => {
    state.today = "2026-12-23";
    expect((await run()).result.current).toBeNull();
    state.today = "2027-02-01";
    expect((await run()).result.current).toBeNull();
    state.today = "2027-01-15";
    state.counts = [3, 3];
    resetReviewCounts();
    localStorage.clear();
    expect((await run()).result.current).toBeNull();
  });

  it("stays quiet once answered or opened", async () => {
    state.user = { ...state.user, yearReview: { "2026": { promptedAt: { seconds: 1 } } } };
    expect((await run()).result.current).toBeNull();
    state.user = { ...state.user, yearReview: { "2026": { openedAt: { seconds: 1 } } } };
    expect((await run()).result.current).toBeNull();
  });

  it("waits for another sheet (a gift waiting) to close", async () => {
    state.modalOpen = true;
    const { result } = await run();
    expect(result.current).toBeNull();
    state.modalOpen = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current).toBe(2026);
  });
});

describe("useReviewEligible", () => {
  beforeEach(() => {
    state.user = { id: "me", userId: "uid-me", timezone: "UTC" };
    state.today = "2026-12-24";
    state.counts = [3, 5];
    resetReviewCounts();
    vi.mocked(getCountFromServer).mockClear();
    marked.eligible = [];
    localStorage.clear();
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
  });

  it("counts once for the pop-up and the row together", async () => {
    const seen: Array<boolean | null> = [];
    const Probe = () => {
      seen.push(useReviewEligible(["l0", "l1"], 2026), useReviewEligible(["l0", "l1"], 2026));
      return null;
    };
    root = createRoot(document.createElement("div"));
    await act(async () => root!.render(<Probe />));
    expect(seen.slice(-2)).toEqual([true, true]);
    expect(getCountFromServer).toHaveBeenCalledTimes(2); // one per log, not per caller
  });

  it("counts nothing when not wanted", async () => {
    const seen: Array<boolean | null> = [];
    const Probe = () => {
      seen.push(useReviewEligible(["l0"], 2026, false));
      return null;
    };
    root = createRoot(document.createElement("div"));
    await act(async () => root!.render(<Probe />));
    expect(seen.at(-1)).toBeNull();
    expect(getCountFromServer).not.toHaveBeenCalled();
  });

  const mount = async (ids = ["l0", "l1"]) => {
    const seen: Array<boolean | null> = [];
    const Probe = () => {
      seen.push(useReviewEligible(ids, 2026));
      return null;
    };
    act(() => root?.unmount());
    root = createRoot(document.createElement("div"));
    await act(async () => root!.render(<Probe />));
    return seen.at(-1);
  };

  it("remembers a yes on the user doc, and doesn't count once it's there", async () => {
    expect(await mount()).toBe(true);
    expect(marked.eligible).toEqual([["me", 2026]]);
    // Another session or device: the user doc already says so.
    resetReviewCounts();
    vi.mocked(getCountFromServer).mockClear();
    state.user = { ...state.user, yearReview: { "2026": { eligibleAt: { seconds: 1 } } } };
    expect(await mount()).toBe(true);
    expect(getCountFromServer).not.toHaveBeenCalled();
  });

  it("doesn't count for someone who already opened the review", async () => {
    state.user = { ...state.user, yearReview: { "2026": { openedAt: { seconds: 1 } } } };
    expect(await mount()).toBe(true);
    expect(getCountFromServer).not.toHaveBeenCalled();
  });

  it("counts a short year once a day on this device", async () => {
    state.counts = [3, 3];
    state.today = "2026-12-26";
    expect(await mount()).toBe(false);
    expect(getCountFromServer).toHaveBeenCalledTimes(2);
    expect(marked.eligible).toEqual([]);
    // Reloaded the same day: the answer stands, nothing counted.
    resetReviewCounts();
    vi.mocked(getCountFromServer).mockClear();
    expect(await mount()).toBe(false);
    expect(getCountFromServer).not.toHaveBeenCalled();
    // The next day (more may be logged): counted again.
    state.today = "2026-12-27";
    state.counts = [3, 5];
    expect(await mount()).toBe(true);
    expect(getCountFromServer).toHaveBeenCalledTimes(2);
  });

  it("counts again the same day once an entry is logged here", async () => {
    state.counts = [3, 3];
    expect(await mount()).toBe(false);
    // The 7th entry, logged on this device.
    state.counts = [3, 4];
    forgetShortCount("me", "2026-12-24");
    vi.mocked(getCountFromServer).mockClear();
    expect(await mount()).toBe(true);
    expect(getCountFromServer).toHaveBeenCalledTimes(2);
  });

  it("counts no more than the cap of logs, the personal log first", async () => {
    state.counts = [];
    state.user = { ...state.user, personalLedgerId: "l11" };
    const ids = Array.from({ length: 14 }, (_, i) => `l${i}`);
    expect(await mount(ids)).toBe(false);
    const calls = vi.mocked(getCountFromServer).mock.calls.map(([ref]) => String(ref));
    expect(calls).toHaveLength(10);
    expect(calls[0]).toContain("l11");
  });
});
