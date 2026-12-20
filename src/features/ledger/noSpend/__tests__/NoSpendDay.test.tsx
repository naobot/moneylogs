import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const state = vi.hoisted(() => ({
  days: new Set<string>(),
  isSuccess: true,
  confirm: vi.fn(async () => ({ data: { ok: true } })),
  showToast: vi.fn(),
  elsewhere: new Map<string, string>(),
  elsewhereLoading: false,
  now: "2026-11-18T18:00:00Z",
}));

vi.mock("@/hooks/useNow", async () => {
  const { default: dayjs } = await import("@/utils/configuredDayjs");
  return { useNow: () => dayjs(state.now) };
});
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { timezone: "UTC" } }),
}));

vi.mock("@/hooks/useNoSpendDays", () => ({
  useNoSpendDays: () => ({ days: state.days, isSuccess: state.isSuccess }),
}));
vi.mock("@/hooks/useLoggedDaysElsewhere", () => ({
  useLoggedDaysElsewhere: () => ({
    days: state.elsewhere,
    isLoading: state.elsewhereLoading,
  }),
}));
vi.mock("@/hooks/useToastContext", () => ({
  useToastContext: () => ({ showToast: state.showToast }),
}));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));
vi.mock("../noSpendDays", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../noSpendDays")>()),
  confirmNoSpendDay: state.confirm,
}));

import { NoSpendDay } from "../NoSpendDay";
import { daysFromTo, useNoSpendMonth } from "../useNoSpendMonth";

// Each day's check, as the log puts them under their day headers.
const Harness = (props: Parameters<typeof useNoSpendMonth>[0]) => (
  <>
    {useNoSpendMonth(props).map((offer) => (
      <div key={offer.day} data-day={offer.day}>
        <NoSpendDay offer={offer} />
      </div>
    ))}
  </>
);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = "2026-11-18";

describe("NoSpendDay", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    state.days = new Set();
    state.isSuccess = true;
    state.elsewhere = new Map();
    state.elsewhereLoading = false;
    state.now = "2026-11-18T18:00:00Z";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // Today alone (a log made today), unless the test says otherwise.
  const render = (loggedToday = false, firstDay = TODAY, loggedDays: string[] = []) =>
    act(() =>
      root.render(
        <Harness
          ledgerId="here"
          today={TODAY}
          firstDay={firstDay}
          loggedDays={new Set(loggedToday ? [TODAY, ...loggedDays] : loggedDays)}
        />,
      ),
    );
  const button = () => container.querySelector("button");

  it("offers to confirm a day with nothing logged", async () => {
    render();
    expect(button()!.textContent).toBe("[ ]nothing spent today");
    await act(async () => button()!.click());
    expect(state.confirm).toHaveBeenCalledTimes(1);
    expect(state.showToast).not.toHaveBeenCalled();
  });

  it("says nothing else was spent under a day whose only entries don't count", () => {
    act(() =>
      root.render(
        <Harness
          ledgerId="here"
          today={TODAY}
          firstDay={TODAY}
          loggedDays={new Set()}
          otherEntryDays={new Set([TODAY])}
        />,
      ),
    );
    expect(button()!.textContent).toBe("[ ]nothing else spent today");
  });

  it("types out dots while the server answers, then settles", async () => {
    let answer!: () => void;
    state.confirm.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ data: { ok: true } }))),
    );
    render();
    await act(async () => button()!.click());
    expect(button()!.disabled).toBe(true);
    expect(button()!.getAttribute("aria-busy")).toBe("true");
    expect(button()!.querySelector(".LoadingDots")).not.toBeNull();
    await act(async () => answer());
    expect(button()!.querySelector(".LoadingDots")).toBeNull();
    expect(button()!.disabled).toBe(false);
  });

  it("isn't offered before 17:00 in the person's timezone", () => {
    state.now = "2026-11-18T16:59:00Z";
    render();
    expect(button()).toBeNull();
    state.now = "2026-11-18T17:00:00Z";
    render();
    expect(button()!.textContent).toBe("[ ]nothing spent today");
  });

  it("still shows a confirmed day before 17:00", () => {
    state.now = "2026-11-18T09:00:00Z";
    state.days = new Set([TODAY]);
    render();
    expect(container.textContent).toBe("✓no-spend day");
  });

  it("shows a confirmed day instead of the button", () => {
    state.days = new Set([TODAY]);
    render();
    expect(button()).toBeNull();
    expect(container.textContent).toBe("✓no-spend day");
  });

  it("asks about today without a day, so the server's clock decides it", async () => {
    render();
    await act(async () => button()!.click());
    expect(state.confirm).toHaveBeenCalledWith(undefined);
  });

  it("stays out of the way once something's logged today, or while loading", () => {
    render(true);
    expect(container.textContent).toBe("");
    state.isSuccess = false;
    render();
    expect(container.textContent).toBe("");
  });

  it("isn't offered once something's logged today in another log, or while that's checked", () => {
    state.elsewhereLoading = true;
    render();
    expect(button()).toBeNull();
    state.elsewhereLoading = false;
    state.elsewhere = new Map([[TODAY, "main"]]);
    render();
    expect(button()).toBeNull();
  });

  it("names the log when the server finds an entry there after all", async () => {
    state.confirm.mockRejectedValueOnce({
      code: "functions/failed-precondition",
      details: { ledgerTitle: "main" },
    });
    render();
    await act(async () => button()!.click());
    expect(state.showToast).toHaveBeenCalledWith(
      "You logged something in main today, so it can't be a no-spend day.",
      "error",
    );
    expect(button()!.disabled).toBe(false);
  });

  it("falls back to the plain message from a server that doesn't name the log", async () => {
    state.confirm.mockRejectedValueOnce({ code: "functions/failed-precondition" });
    render();
    await act(async () => button()!.click());
    expect(state.showToast).toHaveBeenCalledWith("You've logged something today already.", "error");
  });

  describe("earlier days this month", () => {
    const day = (d: string) => container.querySelector(`[data-day="${d}"]`)!;
    const MONTH_START = "2026-11-01";

    it("offers each earlier day this month, by name, at any hour", async () => {
      state.now = "2026-11-18T09:00:00Z";
      render(false, MONTH_START);
      // Today waits for the evening; the 17 days before it don't.
      const days = [...container.querySelectorAll("[data-day]")].map((d) =>
        d.getAttribute("data-day"),
      );
      expect(days).toEqual(daysFromTo(MONTH_START, TODAY));
      expect(day(TODAY).textContent).toBe("");
      expect(day("2026-11-12").textContent).toBe("[ ]nothing spent on thu 12");
      expect(day(MONTH_START).textContent).toBe("[ ]nothing spent on sun 1");
      await act(async () => day("2026-11-12").querySelector("button")!.click());
      expect(state.confirm).toHaveBeenCalledWith("2026-11-12");
    });

    it("starts at the day the log was made", () => {
      render(false, "2026-11-16");
      expect(container.querySelectorAll("[data-day]")).toHaveLength(3);
    });

    it("leaves out days logged here or in another log, and shows confirmed ones", () => {
      state.days = new Set(["2026-11-14"]);
      state.elsewhere = new Map([["2026-11-16", "main"]]);
      render(false, "2026-11-14", ["2026-11-15"]);
      expect(day("2026-11-14").textContent).toBe("✓no-spend day");
      expect(day("2026-11-15").textContent).toBe("");
      expect(day("2026-11-16").textContent).toBe("");
      expect(day("2026-11-17").textContent).toBe("[ ]nothing spent on tue 17");
    });

    it("names the day when the server refuses it", async () => {
      state.confirm.mockRejectedValueOnce({
        code: "functions/failed-precondition",
        details: { ledgerTitle: "main" },
      });
      render(false, "2026-11-17");
      await act(async () => day("2026-11-17").querySelector("button")!.click());
      expect(state.showToast).toHaveBeenCalledWith(
        "You logged something in main on tue 17, so it can't be a no-spend day.",
        "error",
      );
    });
  });
});
