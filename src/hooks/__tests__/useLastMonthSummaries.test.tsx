import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { getDoc } from "firebase/firestore";
import {
  clearLastMonthCache,
  LAST_MONTH_READ_LIMIT,
  LedgerMonthSummary,
  useLastMonthSummaries,
} from "@/hooks/useLedgerMonthTotals";

vi.mock("@/config/firebase-config", () => ({ db: {} }));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ id: path[1] })),
  getDoc: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen: { latest: Record<string, LedgerMonthSummary | null> } = { latest: {} };
const Probe = ({ ids }: { ids: string[] }) => {
  seen.latest = useLastMonthSummaries(ids, "2026-11");
  return null;
};

const ids = (n: number) => Array.from({ length: n }, (_, i) => `l${i}`);

describe("useLastMonthSummaries", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearLastMonthCache();
    vi.mocked(getDoc).mockReset();
    vi.mocked(getDoc).mockImplementation((async (ref: { id: string }) => ({
      exists: () => true,
      data: () => ({ totals: {}, byCategory: { housing: { JPY: ref.id === "l0" ? 95000 : 1 } } }),
    })) as never);
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  const mount = async (list: string[]) => {
    await act(async () => root.render(<Probe ids={list} />));
    await act(async () => undefined);
  };

  it("reads each log's last month once a session, not on every visit", async () => {
    await mount(ids(2));
    expect(getDoc).toHaveBeenCalledTimes(2);
    expect(seen.latest.l0?.byCategory.housing).toEqual({ JPY: 95000 });

    // Leave Home and come back: served from the session, no new reads.
    act(() => root.unmount());
    root = createRoot(container);
    await mount(ids(2));
    expect(getDoc).toHaveBeenCalledTimes(2);
    expect(seen.latest.l0?.byCategory.housing).toEqual({ JPY: 95000 });

    // A log new to the list is the only one read.
    await mount(ids(3));
    expect(getDoc).toHaveBeenCalledTimes(3);
  });

  it(`reads at most ${LAST_MONTH_READ_LIMIT} logs`, async () => {
    await mount(ids(LAST_MONTH_READ_LIMIT + 5));
    expect(getDoc).toHaveBeenCalledTimes(LAST_MONTH_READ_LIMIT);
    expect(Object.keys(seen.latest)).toHaveLength(LAST_MONTH_READ_LIMIT);
    expect(seen.latest[`l${LAST_MONTH_READ_LIMIT}`]).toBeUndefined();
  });

  it("doesn't keep a failed read, so the next visit tries again", async () => {
    vi.mocked(getDoc).mockRejectedValueOnce(Object.assign(new Error("x"), { code: "unavailable" }));
    await mount(["l0"]);
    expect(seen.latest.l0).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    await mount(["l0"]);
    expect(getDoc).toHaveBeenCalledTimes(2);
    expect(seen.latest.l0?.byCategory.housing).toEqual({ JPY: 95000 });
  });
});
