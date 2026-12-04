import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

import type { LogPost } from "@/types/user";

const mark = vi.fn(async () => {});
type Entry = { lastViewedAt: { seconds: number } | null };
let currentUser: { id: string; commentSubscriptions?: Record<string, Entry> } | undefined;

vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: currentUser }) }));
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({ markCommentsAsViewedFn: mark }),
}));

import { useMarkCommentsViewed } from "@/hooks/useMarkCommentsViewed";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const post = (latest?: number) =>
  ({
    id: "p1",
    latestCommentAt: latest === undefined ? undefined : { seconds: latest },
  }) as unknown as LogPost;

const Probe = ({ p, spectator }: { p: LogPost | null; spectator?: boolean }) => {
  useMarkCommentsViewed(p, spectator);
  return null;
};

describe("useMarkCommentsViewed", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mark.mockClear();
    currentUser = { id: "doc-1", commentSubscriptions: { p1: { lastViewedAt: { seconds: 100 } } } };
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => act(() => root.unmount()));

  const render = (p: LogPost | null, spectator?: boolean) =>
    act(() => root.render(<Probe p={p} spectator={spectator} />));

  it("marks unseen comments when the post is opened", () => {
    render(post(200));
    expect(mark).toHaveBeenCalledExactlyOnceWith({ userId: "doc-1", logPostId: "p1" });
  });

  it("does nothing when caught up, with no post, or for spectators", () => {
    render(post(50));
    render(null);
    render(post(200), true);
    expect(mark).not.toHaveBeenCalled();
  });

  it("marks a comment that arrives while the post stays open", () => {
    render(post(50));
    expect(mark).not.toHaveBeenCalled();
    render(post(300));
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it("marks once latestCommentAt lands after opening", () => {
    render(post(undefined));
    render(post(200));
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it("writes once the viewer's user doc lands after opening", () => {
    currentUser = undefined;
    render(post(200));
    expect(mark).not.toHaveBeenCalled();
    currentUser = { id: "doc-1", commentSubscriptions: { p1: { lastViewedAt: { seconds: 50 } } } };
    render(post(200));
    expect(mark).toHaveBeenCalledExactlyOnceWith({ userId: "doc-1", logPostId: "p1" });
  });

  it("doesn't write again while its own write is in flight or after it lands", () => {
    render(post(200));
    currentUser = { id: "doc-1", commentSubscriptions: { p1: { lastViewedAt: null } } };
    render(post(200));
    currentUser = { id: "doc-1", commentSubscriptions: { p1: { lastViewedAt: { seconds: 201 } } } };
    render(post(200));
    expect(mark).toHaveBeenCalledTimes(1);
  });
});
