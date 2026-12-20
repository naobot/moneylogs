import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { FirebaseError } from "firebase/app";

const fb = vi.hoisted(() => ({ addDoc: vi.fn(), updateDoc: vi.fn() }));
vi.mock("@/config/firebase-config", () => ({ db: {} }));
const reportError = vi.hoisted(() => vi.fn());
vi.mock("@/utils/reportError", () => ({ reportError }));
vi.mock("firebase/firestore", () => ({
  addDoc: fb.addDoc,
  updateDoc: fb.updateDoc,
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  doc: (_db: unknown, ...path: string[]) => path.join("/"),
  serverTimestamp: () => "now",
}));

import { useLedgerScheduleQuery } from "@/hooks/useLedgerScheduleQuery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const repeatEntry = () => {
  let hook!: ReturnType<typeof useLedgerScheduleQuery>;
  const Probe = () => {
    hook = useLedgerScheduleQuery();
    return null;
  };
  act(() => createRoot(document.createElement("div")).render(<Probe />));
  return (date: string, day: number, timezone?: string, entryId?: string) =>
    hook.repeatEntry.mutate({
      ledgerId: "l",
      input: {
        categoryId: "rent",
        label: "rent",
        amount: 1000,
        currency: "JPY",
        repeat: { every: "month", day },
      },
      owner: { uid: "u", userDocId: "d" },
      date,
      timezone,
      entryId,
    });
};

const created = () => fb.addDoc.mock.calls.map((c) => c[1] as Record<string, unknown>);
const denied = new FirebaseError("permission-denied", "Missing or insufficient permissions.");

/**
 * "Repeat this entry" must never log the entry's day twice, nor depend on the rules and
 * functions being deployed before the client.
 */
describe("useLedgerScheduleQuery: repeatEntry", () => {
  beforeEach(() => {
    // 6 dec, midday UTC (evening in Tokyo, still 6 dec there too).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
    fb.addDoc.mockReset().mockResolvedValue({ id: "s1" });
    fb.updateDoc.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("books plainly when the first due day is after the entry anyway, with after", async () => {
    const run = repeatEntry();
    expect(await act(() => run("2026-11-05", 5))).toBe("set");
    expect(created()[0]).toMatchObject({ after: "2026-11-05" });
    expect(created()[0]).not.toHaveProperty("paused");
    expect(fb.updateDoc).not.toHaveBeenCalled();
  });

  it("decides by the scheduler's today (UTC without a saved timezone), not the browser's", async () => {
    // 7 dec 07:00 in Tokyo is still 6 dec in UTC: a schedule on the 6th, booked new, would
    // be due today for the scheduler, so it's created paused and resumed.
    vi.setSystemTime(new Date("2026-12-06T22:00:00Z"));
    const run = repeatEntry();
    expect(await act(() => run("2026-12-06", 6))).toBe("set");
    expect(created()[0]).toMatchObject({ after: "2026-12-06", paused: true });
    expect(fb.updateDoc).toHaveBeenCalledOnce();
  });

  it("with a saved timezone, decides by that zone's today", async () => {
    vi.setSystemTime(new Date("2026-12-06T22:00:00Z"));
    const run = repeatEntry();
    // 7 dec in Tokyo: a plain booking on the 6th is next month, after the entry.
    expect(await act(() => run("2026-12-06", 6, "Asia/Tokyo"))).toBe("set");
    expect(created()[0]).not.toHaveProperty("paused");
    expect(created()[0]).toMatchObject({ after: "2026-12-06" });
  });

  it("books plainly without after where the rules don't know it", async () => {
    fb.addDoc.mockRejectedValueOnce(denied);
    const run = repeatEntry();
    expect(await act(() => run("2026-11-05", 5))).toBe("set");
    expect(created()[1]).not.toHaveProperty("after");
    expect(created()[1]).not.toHaveProperty("paused");
  });

  it("creates it paused with after, then resumes it", async () => {
    const run = repeatEntry();
    expect(await act(() => run("2026-12-06", 6))).toBe("set");
    expect(created()[0]).toMatchObject({ after: "2026-12-06", paused: true });
    expect(fb.updateDoc.mock.calls[0][1]).toMatchObject({ paused: false });
  });

  it("goes without after where the rules don't know it yet: a resume skips today", async () => {
    fb.addDoc.mockRejectedValueOnce(denied);
    const run = repeatEntry();
    expect(await act(() => run("2026-12-06", 6))).toBe("set");
    expect(created()[1]).not.toHaveProperty("after");
    expect(created()[1]).toMatchObject({ paused: true });
    expect(fb.updateDoc).toHaveBeenCalledOnce();
  });

  it("leaves it paused when, without after, a resume would log the entry's day", async () => {
    fb.addDoc.mockRejectedValueOnce(denied);
    const run = repeatEntry();
    expect(await act(() => run("2026-12-20", 20))).toBe("paused");
    expect(fb.updateDoc).not.toHaveBeenCalled();
  });

  it("doesn't retry other failures", async () => {
    fb.addDoc.mockRejectedValueOnce(new FirebaseError("unavailable", "offline"));
    const run = repeatEntry();
    await expect(act(() => run("2026-12-06", 6))).rejects.toThrow("offline");
    expect(fb.addDoc).toHaveBeenCalledOnce();
  });

  describe("the entry it repeats", () => {
    const marks = () =>
      fb.updateDoc.mock.calls.filter((c) => "scheduleId" in (c[1] as Record<string, unknown>));

    it("is marked as the schedule's, so it shows as scheduled", async () => {
      const run = repeatEntry();
      expect(await act(() => run("2026-11-05", 5, undefined, "e1"))).toBe("set");
      expect(marks()).toEqual([["ledgers/l/entries/e1", { scheduleId: "s1", updatedAt: "now" }]]);
    });

    it("is marked when the schedule is resumed or left paused too", async () => {
      const run = repeatEntry();
      expect(await act(() => run("2026-12-06", 6, undefined, "e1"))).toBe("set");
      expect(marks()).toHaveLength(1);
    });

    it("stays a fixed cost, quietly, where the rules don't take it yet", async () => {
      fb.updateDoc.mockImplementation(async (_ref, data: Record<string, unknown>) => {
        if ("scheduleId" in data) throw denied;
      });
      const run = repeatEntry();
      expect(await act(() => run("2026-11-05", 5, undefined, "e1"))).toBe("set");
      expect(reportError).not.toHaveBeenCalled();
    });

    it("doesn't undo the repeat when marking fails otherwise: it's reported", async () => {
      reportError.mockReset();
      fb.updateDoc.mockImplementation(async (_ref, data: Record<string, unknown>) => {
        if ("scheduleId" in data) throw new Error("offline");
      });
      const run = repeatEntry();
      expect(await act(() => run("2026-11-05", 5, undefined, "e1"))).toBe("set");
      expect(reportError).toHaveBeenCalledOnce();
    });

    it("isn't touched without an entry id", async () => {
      const run = repeatEntry();
      await act(() => run("2026-11-05", 5));
      expect(marks()).toHaveLength(0);
    });
  });
});
