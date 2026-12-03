import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import {
  BURST_MS,
  CAUGHT_ERROR_MESSAGE,
  SETTLE_MS,
  noteErrorToastShown,
  registerErrorToast,
  resetErrorToastForTests,
  toastCaughtError,
} from "@/utils/errorToast";

describe("toastCaughtError", () => {
  const show = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    resetErrorToastForTests();
    show.mockReset();
    registerErrorToast(show);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the generic toast once the call site has had its chance", () => {
    toastCaughtError(new Error("Function where() called with invalid data"));
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).toHaveBeenCalledWith(CAUGHT_ERROR_MESSAGE);
  });

  it("stands down when the call site shows its own error toast afterwards", () => {
    toastCaughtError(new Error("boom"));
    noteErrorToastShown();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).not.toHaveBeenCalled();
  });

  it("stands down when the call site showed its own error toast just before", () => {
    noteErrorToastShown();
    vi.advanceTimersByTime(SETTLE_MS - 50);
    toastCaughtError(new Error("boom"));
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).not.toHaveBeenCalled();
  });

  it("isn't put off by an error toast from a while ago", () => {
    noteErrorToastShown();
    vi.advanceTimersByTime(SETTLE_MS * 2);
    toastCaughtError(new Error("boom"));
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("shows one toast for a burst of failures", () => {
    toastCaughtError(new Error("one"));
    toastCaughtError(new Error("two"));
    vi.advanceTimersByTime(SETTLE_MS);
    toastCaughtError(new Error("three"));
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(BURST_MS);
    toastCaughtError(new Error("later"));
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("never toasts network noise", () => {
    toastCaughtError(new TypeError("Failed to fetch"));
    toastCaughtError(new Error("Tab not found"));
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).not.toHaveBeenCalled();
  });

  it("does nothing before the app registers its toast", () => {
    registerErrorToast(null);
    toastCaughtError(new Error("boom"));
    vi.advanceTimersByTime(SETTLE_MS);
    expect(show).not.toHaveBeenCalled();
  });
});
