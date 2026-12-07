import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const me = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    onboardingPending?: boolean;
    tutorials?: { categoryEmojiIntro?: unknown };
  },
}));
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: me.user }) }));
const updateUserFields = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/utils/analytics", () => ({ track }));

import CategoryEmojiIntro from "../CategoryEmojiIntro";
import { shouldShowCategoryEmojiIntro } from "../emojiIntroRules";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("shouldShowCategoryEmojiIntro", () => {
  it("is for signed-in people who haven't seen it, once onboarding is done", () => {
    expect(shouldShowCategoryEmojiIntro({ tutorials: {} })).toBe(true);
    expect(shouldShowCategoryEmojiIntro({})).toBe(true);
    expect(shouldShowCategoryEmojiIntro({ tutorials: { categoryEmojiIntro: {} } })).toBe(false);
    expect(shouldShowCategoryEmojiIntro({ onboardingPending: true })).toBe(false);
    expect(shouldShowCategoryEmojiIntro(null)).toBe(false);
  });
});

describe("CategoryEmojiIntro", () => {
  let root: Root;
  let onPick: ReturnType<typeof vi.fn<() => void>>;
  beforeEach(() => {
    me.user = { id: "doc-1", tutorials: {} };
    updateUserFields.mockClear();
    track.mockClear();
    onPick = vi.fn<() => void>();
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  const render = (ready = true) =>
    act(() => root.render(<CategoryEmojiIntro ready={ready} onPick={onPick} />));
  const isOpen = () => !!document.querySelector(".CategoryEmojiIntro");
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;

  it("waits until nothing else is opening on the log", () => {
    render(false);
    expect(isOpen()).toBe(false);
    expect(updateUserFields).not.toHaveBeenCalled();
    render(true);
    expect(isOpen()).toBe(true);
  });

  it("records it as seen as soon as it opens, once", () => {
    render();
    expect(updateUserFields).toHaveBeenCalledTimes(1);
    expect(updateUserFields).toHaveBeenCalledWith("doc-1", {
      "tutorials.categoryEmojiIntro": expect.anything(),
    });
  });

  it("stays up when the seen-flag lands on the user doc", () => {
    render();
    me.user = { id: "doc-1", tutorials: { categoryEmojiIntro: {} } };
    render();
    expect(isOpen()).toBe(true);
    expect(updateUserFields).toHaveBeenCalledTimes(1);
  });

  it("never opens for someone who has seen it (or signed up since)", () => {
    me.user = { id: "doc-1", tutorials: { categoryEmojiIntro: {} } };
    render();
    expect(isOpen()).toBe(false);
    expect(updateUserFields).not.toHaveBeenCalled();
  });

  it("doesn't come back in the same visit once closed", () => {
    render();
    act(() => button("close").click());
    expect(isOpen()).toBe(false);
    expect(track).toHaveBeenCalledWith("category_emoji_intro", { result: "closed" });
    expect(onPick).not.toHaveBeenCalled();
    me.user = { id: "doc-1", tutorials: {} }; // even before the flag arrives
    render();
    expect(isOpen()).toBe(false);
  });

  it("opens the categories window from Pick emojis", () => {
    render();
    act(() => button("Pick emojis").click());
    expect(isOpen()).toBe(false);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("category_emoji_intro", { result: "pick" });
  });
});
