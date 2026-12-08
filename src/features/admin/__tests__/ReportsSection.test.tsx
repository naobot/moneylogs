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
vi.mock("@/components/Markdown", () => ({
  default: ({ source }: { source: string }) => <div className="md">{source}</div>,
}));
vi.mock("../adminApi", () => ({
  adminReportsList: state.list,
  adminReportDetail: state.detail,
  adminResolveReport: state.resolve,
  adminErrorMessage: () => "failed",
  isExpectedAdminError: () => false,
  REPORT_SNAPSHOT_MAX: 4000,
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
  reporterUserDocId: "u2",
  reporterUid: "uid2",
  reporterName: "Ana",
  logId: "L",
  logTitle: "Tokyo trip",
  postDate: "2026-12-02T08:00:00.000Z",
  onPost: null,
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
    state.detail.mockResolvedValue(detail());
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });

  const render = async (onSummary = vi.fn()) => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <ReportsSection onLookUp={vi.fn()} onSummary={onSummary} />
        </MemoryRouter>,
      ),
    );
  };
  const text = () => container.textContent!.replace(/\s+/g, " ");
  const buttonText = (label: string, within: ParentNode = container) =>
    [...within.querySelectorAll("button")].find(
      (b) => b.textContent?.trim().toLowerCase() === label.toLowerCase(),
    )!;
  const modal = () => document.querySelector<HTMLElement>(".Admin__modal");

  it("says who wrote it, where, and who reported it why", async () => {
    await render();
    expect(text()).toContain("a post by Bo");
    expect(text()).toContain("“Tokyo trip”");
    expect(text()).toContain("Ana · harassment or hate");
  });

  it("shows one card for several reports on the same thing, with each reason once", async () => {
    state.list.mockResolvedValue({
      data: {
        reports: [
          { ...report, id: "r2", reporterName: "Cy", reason: "spam", note: "bot" },
          { ...report, id: "r4", reporterName: "Di", reason: "spam" },
          report,
          { ...report, id: "r3", targetPath: "users/u1", targetType: "profile" },
        ],
      },
    });
    await render();
    expect(container.querySelectorAll(".Admin__reports > li")).toHaveLength(2);
    expect(text()).toContain("spam or scam ×2 · harassment or hate");
    expect(text()).toContain("Cy · spam or scam · bot");
  });

  it("names the post a comment is on, and draws the comment as a bubble", async () => {
    state.list.mockResolvedValue({
      data: {
        reports: [
          {
            ...report,
            targetType: "comment",
            targetPath: "log_posts/p1/comments/c1",
            onPost: { authorName: "Dee", excerpt: "ramen day" },
          },
        ],
      },
    });
    await render();
    expect(text()).toContain("a comment by Bo on Dee’s post");
    expect(container.querySelector(".Admin__onPost")!.textContent).toContain("ramen day");
    expect(container.querySelector(".Admin__bubble")!.textContent).toContain("mean words");
  });

  it("shows the list's excerpt until the full copy loads, then the full text and images", async () => {
    let loaded: (value: unknown) => void = () => {};
    state.detail.mockReturnValue(new Promise((resolve) => (loaded = resolve)));
    state.list.mockResolvedValue({ data: { reports: [{ ...report, images: 2 }] } });
    await render();
    expect(container.querySelector(".Admin__post")!.textContent).toContain("mean words");
    expect(text()).toContain("2 images…");
    await act(async () =>
      loaded(
        detail({
          reportedContent: "mean words, and more of them ![x](https://img/inline.png)",
          currentContent: "mean words, and more of them ![x](https://img/inline.png)",
          reportedImages: ["https://img/1.png", "https://img/inline.png"],
          currentImages: ["https://img/1.png", "https://img/inline.png"],
        }),
      ),
    );
    // Inline images come out of the text and show once, with the photos.
    expect(container.querySelector(".md")!.textContent).toBe("mean words, and more of them");
    expect(container.querySelectorAll(".Admin__images img")).toHaveLength(2);
  });

  it("puts what it said beside what it says now, only when the server says it was edited", async () => {
    state.detail.mockResolvedValue(detail({ currentContent: "nice words", changed: true }));
    await render();
    const compare = container.querySelector(".Admin__compare")!;
    expect(compare.textContent).toContain("as reported");
    expect(compare.textContent).toContain("mean words");
    expect(compare.textContent).toContain("now");
    expect(compare.textContent).toContain("nice words");
  });

  it("reads each card again when the queue is refreshed", async () => {
    await render();
    expect(text()).not.toContain("already deleted");

    state.list.mockResolvedValue({ data: { reports: [{ ...report, gone: true }] } });
    state.detail.mockResolvedValue(detail({ currentContent: null }));
    await act(async () => buttonText("Refresh").click());
    expect(state.detail).toHaveBeenCalledTimes(2);
    expect(text()).toContain("already deleted");
    // Nothing left to delete: only closing it.
    expect(buttonText("Delete post")).toBeUndefined();
    expect(buttonText("Close")).toBeDefined();
  });

  it("shows a long unedited post in full, not the kept copy cut at 4,000 characters", async () => {
    const long = "a".repeat(4500);
    state.detail.mockResolvedValue(
      detail({ reportedContent: long.slice(0, 4000), currentContent: long }),
    );
    await render();
    expect(container.querySelector(".md")!.textContent).toHaveLength(4500);
    expect(text()).not.toContain("characters were kept");
  });

  it("says when the copy kept of an edited or deleted post was cut", async () => {
    state.detail.mockResolvedValue(
      detail({ reportedContent: "a".repeat(4000), currentContent: "short now", changed: true }),
    );
    await render();
    expect(text()).toContain("Only its first 4,000 characters were kept when it was reported.");
  });

  it("loads a card's full copy only once it comes near the screen", async () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      await render();
      expect(state.detail).not.toHaveBeenCalled();
      expect(container.querySelector(".md")!.textContent).toBe("mean words");
      await act(async () => seen([{ isIntersecting: true }]));
      expect(state.detail).toHaveBeenCalledWith({ reportId: "r1" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("deletes only after the confirmation, and closes the card", async () => {
    state.resolve.mockResolvedValue({ data: { status: "actioned", closed: 1 } });
    await render();
    await act(async () => buttonText("Delete post").click());
    expect(modal()!.textContent).toContain("A copy is kept for 30 days");
    await act(async () => buttonText("cancel", modal()!).click());
    expect(modal()).toBeNull();
    expect(state.resolve).not.toHaveBeenCalled();

    await act(async () => buttonText("Delete post").click());
    await act(async () => buttonText("Delete", modal()!).click());
    expect(state.resolve).toHaveBeenCalledWith({ reportId: "r1", action: "delete_content" });
    expect(container.querySelectorAll(".Admin__reports > li")).toHaveLength(0);
    expect(modal()).toBeNull();
  });

  it("leads with the oldest, frames an overdue one, and tells the nav", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-04T10:00:00.000Z"));
    state.list.mockResolvedValue({
      data: {
        reports: [
          // 2h old.
          {
            ...report,
            id: "new",
            targetPath: "log_posts/p2",
            createdAt: "2026-12-04T08:00:00.000Z",
          },
          // 26h old: 2h overdue.
          report,
        ],
      },
    });
    const onSummary = vi.fn();
    await render(onSummary);
    const cards = [...container.querySelectorAll(".Admin__reports > li")];
    expect(cards[0].classList).toContain("Admin__card--overdue");
    expect(cards[0].textContent).toContain("overdue 2h");
    expect(cards[1].classList).not.toContain("Admin__card--overdue");
    expect(cards[1].textContent).toContain("2h ago · act within 22h");
    expect(onSummary).toHaveBeenLastCalledWith("2 open · 1 overdue");
  });
});
