import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

import type { Group } from "@/types/user";

let count = 0;
const getCountFromServer = vi.fn(async () => ({ data: () => ({ count }) }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  Timestamp: { fromMillis: (ms: number) => ({ ms }) },
  getCountFromServer: () => getCountFromServer(),
}));
vi.mock("@/config/firebase-config", () => ({ db: {} }));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));

const NOW = 1_700_000_000_000;
const user = {
  id: "doc-1",
  userId: "uid-1",
  logLastViewedAt: { l1: { seconds: (NOW - 3_600_000) / 1000 } },
  viewTracking: { g1: { ana: { lastViewedAt: { seconds: (NOW - 3_600_000) / 1000 } } } },
};
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user }) }));

import { ACTIVITY_RECOUNT_MIN_GAP_MS, useLogActivity } from "@/hooks/useLogActivity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noGroups: Group[] = [];
const ledgers = [{ id: "l1" }];
const Probe = ({ groups = noGroups }: { groups?: Group[] }) => (
  <span>{JSON.stringify(useLogActivity({ groups, ledgers }).activity)}</span>
);

const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

const flush = () => act(async () => {});

describe("useLogActivity recount", () => {
  let root: Root;
  let container: HTMLDivElement;
  const shown = () => JSON.parse(container.textContent || "{}");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    getCountFromServer.mockClear();
    count = 0;
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("counts on mount", async () => {
    count = 2;
    act(() => root.render(<Probe />));
    await flush();
    expect(getCountFromServer).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual({ l1: 2 });
  });

  it("recounts when the app comes back into view, keeping the old count meanwhile", async () => {
    act(() => root.render(<Probe />));
    await flush();
    expect(shown()).toEqual({ l1: 0 });

    count = 3;
    vi.setSystemTime(NOW + ACTIVITY_RECOUNT_MIN_GAP_MS);
    act(() => setVisibility("hidden"));
    act(() => setVisibility("visible"));
    expect(shown()).toEqual({ l1: 0 });
    await flush();
    expect(getCountFromServer).toHaveBeenCalledTimes(2);
    expect(shown()).toEqual({ l1: 3 });
  });

  it("doesn't recount on a quick switch away and back", async () => {
    act(() => root.render(<Probe />));
    await flush();
    vi.setSystemTime(NOW + 5_000);
    act(() => setVisibility("visible"));
    await flush();
    expect(getCountFromServer).toHaveBeenCalledTimes(1);
  });

  it("sums a social log's per-member counts", async () => {
    count = 2;
    const at = (ms: number) => ({ toDate: () => new Date(ms), seconds: ms / 1000 });
    const g1 = {
      id: "g1",
      start: at(NOW - 86_400_000),
      end: at(NOW + 86_400_000),
      members: [{ id: "doc-1" }, { id: "ana" }, { id: "bo" }],
    } as unknown as Group;
    act(() => root.render(<Probe groups={[g1]} />));
    await flush();
    // ana and bo (not the user), plus the ledger.
    expect(getCountFromServer).toHaveBeenCalledTimes(3);
    expect(shown()).toEqual({ g1: 4, l1: 2 });
  });
});
