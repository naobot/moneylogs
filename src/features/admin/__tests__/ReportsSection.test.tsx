import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  list: vi.fn(),
  detail: vi.fn(),
  resolve: vi.fn(),
  showToast: vi.fn(),
}));
vi.mock("@/hooks/useToastContext", () => ({
  useToastContext: () => ({ showToast: state.showToast }),
}));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));
vi.mock("../adminApi", () => ({
  adminReportsList: state.list,
  adminReportDetail: state.detail,
  adminResolveReport: state.resolve,
  adminErrorMessage: () => "failed",
  isExpectedAdminError: () => false,
}));

import { ReportsSection } from "../ReportsSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const report = {
  id: "r1",
  targetType: "post",
  targetPath: "log_posts/p1",
  targetUserDocId: "u1",
  targetUid: "uid1",
  targetName: "Bo",
  logId: "L",
  reason: "harassment",
  note: null,
  excerpt: "mean words",
  images: 0,
  reported: null,
  gone: false,
  createdAt: "2026-12-03T08:00:00.000Z",
};

const detail = (over: Record<string, unknown> = {}) => ({
  data: {
    reportedContent: "mean words",
    currentContent: "mean words",
    changed: false,
    reportedImages: [],
    currentImages: [],
    ...over,
  },
});

describe("ReportsSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    state.list.mockResolvedValue({ data: { reports: [report] } });
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
  });

  const render = async () => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <ReportsSection onLookUp={vi.fn()} />
        </MemoryRouter>,
      ),
    );
  };
  const buttonText = (text: string) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === text)!;

  it("shows what it says now only when the server says it was edited", async () => {
    state.detail.mockResolvedValue(detail({ currentContent: "nice words", changed: true }));
    await render();
    await act(async () => buttonText("review").click());
    expect(container.textContent).toContain("as reported");
    expect(container.textContent).toContain("nice words");
  });

  it("reads an open review again when the queue is refreshed", async () => {
    state.detail.mockResolvedValueOnce(detail());
    await render();
    await act(async () => buttonText("review").click());
    expect(container.textContent).not.toContain("deleted since");

    state.list.mockResolvedValue({ data: { reports: [{ ...report, gone: true }] } });
    state.detail.mockResolvedValueOnce(detail({ currentContent: null }));
    await act(async () => buttonText("Refresh").click());
    expect(state.detail).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("deleted since");
  });
});
