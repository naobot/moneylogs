import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  removeFriend: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ stateWith: () => "friends", uidOf: () => null, isLoading: false }),
  removeFriend: (...args: unknown[]) => state.removeFriend(...args),
  requestFriend: vi.fn(),
  respondFriend: vi.fn(),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({
    confirmed: true,
    ensureConfirmed: () => Promise.resolve(true),
    showConfirmEmail: vi.fn(),
  }),
}));

vi.mock("@/features/gifts/GiftModal", () => ({
  default: ({ item, toUserDocId }: { item?: string; toUserDocId?: string }) => (
    <div className="mock-gift-modal">
      give {item ?? "a pick"} to {toUserDocId}
    </div>
  ),
}));

import { FriendControls, FriendMenu, FriendStatus } from "../FriendControls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("FriendControls (friends)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.removeFriend.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <FriendMenu userDocId="mina" name="Mina" />
          <FriendStatus userDocId="mina" />
          <FriendControls userDocId="mina" name="Mina" />
        </MemoryRouter>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.getElementById("modal-root")?.replaceChildren();
  });

  const buttons = (label: string) =>
    [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === label);
  const click = (el: Element) =>
    act(() => {
      (el as HTMLElement).click();
    });

  it("keeps unfriend out of sight and opens the gift picker right here", () => {
    expect(buttons("unfriend")).toHaveLength(0);
    // Where you stand is plain text, not a control.
    const status = container.querySelector(".FriendStatus")!;
    expect(status.tagName).toBe("SPAN");
    expect(status.textContent).toBe("✓ friends");
    // No trip to the dashboard's drawer: the gift sheet opens on the profile, for them.
    const gift = buttons("Send a gift")[0];
    expect(gift.tagName).toBe("BUTTON");
    expect(gift.querySelector(".Icon")).not.toBeNull();
    expect(container.querySelector(".mock-gift-modal")).toBeNull();
    click(gift);
    expect(container.querySelector(".mock-gift-modal")!.textContent).toBe("give a pick to mina");
  });

  it("unfriends only after the title bar's ⋯ and the confirm sheet", async () => {
    const trigger = container.querySelector(".FriendMenu")!;
    expect(trigger.getAttribute("aria-label")).toBe("more for Mina");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    click(buttons("unfriend")[0]);
    expect(buttons("unfriend")).toHaveLength(0); // menu closed
    expect(state.removeFriend).not.toHaveBeenCalled();

    const confirm = document.querySelector("#modal-root button.Button--danger")!;
    await act(async () => {
      (confirm as HTMLElement).click();
    });
    expect(state.removeFriend).toHaveBeenCalledWith("mina");
  });
});
