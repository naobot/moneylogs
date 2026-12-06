import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const currentUser = vi.hoisted(() => ({
  user: { id: "u1", userId: "auth1" } as { id: string; userId: string } | null,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => currentUser,
}));
vi.mock("@/hooks/useLogPostQuery", () => ({
  useLogPostQuery: () => ({ addComment: { mutate: vi.fn(), isLoading: false } }),
}));
const platform = vi.hoisted(() => ({ native: null as "ios" | "android" | null }));
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => platform.native !== null,
    getPlatform: () => platform.native ?? "web",
  },
}));
vi.mock("@uiw/react-md-editor", () => ({
  default: Object.assign(() => null, { Markdown: () => null }),
}));

import LogPostComments from "@/features/moneylog/components/LogPosts/LogPostComments";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const baseProps = {
  currentLogAuthorId: "author1",
  postId: "post1",
  comments: [],
  isLoadingComments: false,
  isSuccessComments: true,
  refreshComments: vi.fn(),
};

describe("LogPostComments — commenting affordance", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    currentUser.user = { id: "u1", userId: "auth1" };
    platform.native = null;
    act(() => root.unmount());
    container.remove();
  });

  const buttonLabels = () =>
    Array.from(container.querySelectorAll("button")).map((b) => b.textContent);

  it("tells a signed-in non-member that only members can comment", () => {
    act(() =>
      root.render(<LogPostComments {...baseProps} isReadOnly={false} isSpectator={true} />),
    );
    const notice = container.querySelector(".LogPostComments__item--notice");
    expect(notice?.textContent).toBe("Only members can comment.");
    expect(buttonLabels()).not.toContain("Send");
  });

  it("asks a signed-out visitor to sign in if they're a member", () => {
    currentUser.user = null;
    act(() =>
      root.render(<LogPostComments {...baseProps} isReadOnly={false} isSpectator={true} />),
    );
    const notice = container.querySelector(".LogPostComments__item--notice");
    expect(notice?.textContent).toBe("Only members can comment. Sign in if you're one.");
    expect(buttonLabels()).not.toContain("Send");
  });

  it("shows the add-comment box for a participant on an ongoing log", () => {
    act(() =>
      root.render(<LogPostComments {...baseProps} isReadOnly={false} isSpectator={false} />),
    );
    expect(container.querySelector(".LogPostComments__item--notice")).toBeNull();
    expect(buttonLabels()).toContain("Send");
  });

  it("shows neither the box nor the notice on a completed (read-only) log", () => {
    act(() => root.render(<LogPostComments {...baseProps} isReadOnly={true} isSpectator={true} />));
    expect(container.querySelector(".LogPostComments__item--notice")).toBeNull();
    expect(buttonLabels()).not.toContain("Send");
  });

  const replySpellcheck = () => container.querySelector("textarea")?.getAttribute("spellcheck");

  it("keeps spell-check in the reply box on the web and in the iOS app", () => {
    act(() => root.render(<LogPostComments {...baseProps} isReadOnly={false} />));
    expect(replySpellcheck()).toBe("true");
    platform.native = "ios";
    act(() => root.render(<LogPostComments {...baseProps} isReadOnly={false} postId="p2" />));
    expect(replySpellcheck()).toBe("true");
  });

  it("turns spell-check off in the reply box in the Android app", () => {
    platform.native = "android";
    act(() => root.render(<LogPostComments {...baseProps} isReadOnly={false} />));
    expect(replySpellcheck()).toBe("false");
  });
});
