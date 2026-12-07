import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  ensureConfirmed: vi.fn(() => Promise.resolve(true)),
  showConfirmEmail: vi.fn(),
  lookup: vi.fn((_code: string) => Promise.resolve({ userDocId: "mina", self: false })),
  requestFriend: vi.fn((_id: string) => Promise.resolve("outgoing")),
  respondFriend: vi.fn((_id: string, _accept: boolean) => Promise.resolve("friends")),
  friendState: "none" as string,
  track: vi.fn(),
  reportError: vi.fn(),
}));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({
    confirmed: true,
    ensureConfirmed: state.ensureConfirmed,
    showConfirmEmail: state.showConfirmEmail,
  }),
}));
vi.mock("../friendCodes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../friendCodes")>()),
  lookupFriendCode: state.lookup,
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ stateWith: () => state.friendState, isLoading: false }),
  requestFriend: state.requestFriend,
  respondFriend: state.respondFriend,
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: string[]) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: "Mina", avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/features/profile/useFriendAction", () => ({
  useFriendAction: () => ({
    run: (_key: string, action: () => Promise<unknown>) => action(),
    pending: null,
  }),
}));
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));
vi.mock("@/utils/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/analytics")>()),
  track: state.track,
}));
vi.mock("@/utils/reportError", () => ({ reportError: state.reportError }));

import { AddByCode } from "../AddByCode";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AddByCode", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    state.friendState = "none";
    state.lookup.mockImplementation(() => Promise.resolve({ userDocId: "mina", self: false }));
    container = document.createElement("div");
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <AddByCode />
        </MemoryRouter>,
      ),
    );
  });
  afterEach(() => act(() => root.unmount()));

  const button = (text: string) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  const type = (value: string) => {
    const input = container.querySelector("input")!;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const find = async (value: string) => {
    type(value);
    await act(async () => button("find")!.click());
  };

  it("says what a code looks like, without asking the server, if it can't be one", async () => {
    await find("hello");
    expect(state.lookup).not.toHaveBeenCalled();
    expect(container.textContent).toContain("8 letters and numbers");
  });

  it("looks up the code however it was typed, shows who, then sends a request", async () => {
    await find("k7qm 3xpd");
    expect(state.lookup).toHaveBeenCalledWith("K7QM3XPD");
    expect(state.track).toHaveBeenCalledWith("find_by_friend_code", { result: "found" });
    expect(container.textContent).toContain("Mina");

    await act(async () => button("send request")!.click());
    expect(state.requestFriend).toHaveBeenCalledWith("mina");
  });

  it("accepts instead when they already asked", async () => {
    state.friendState = "incoming";
    await find("K7QM-3XPD");
    await act(async () => button("accept")!.click());
    expect(state.respondFriend).toHaveBeenCalledWith("mina", true);
  });

  it.each([
    ["outgoing", "request sent"],
    ["friends", "✓ friends"],
  ])("offers nothing to press when %s", async (friendState, status) => {
    state.friendState = friendState;
    await find("K7QM-3XPD");
    expect(container.textContent).toContain(status);
    expect(button("send request")).toBeUndefined();
  });

  it("knows your own code", async () => {
    state.lookup.mockImplementation(() => Promise.resolve({ userDocId: "me", self: true }));
    await find("K7QM-3XPD");
    expect(container.textContent).toContain("that's your own code");
    expect(button("send request")).toBeUndefined();
  });

  it("says no one has it, without reporting an error", async () => {
    state.lookup.mockImplementation(() => Promise.reject({ code: "functions/not-found" }));
    await find("K7QM-3XPD");
    expect(container.textContent).toContain("No one has that code");
    expect(state.track).toHaveBeenCalledWith("find_by_friend_code", { result: "not_found" });
    expect(state.reportError).not.toHaveBeenCalled();
  });

  it("asks to confirm the email when the server wants it", async () => {
    state.lookup.mockImplementation(() =>
      Promise.reject({
        code: "functions/failed-precondition",
        details: { reason: "email_unconfirmed" },
      }),
    );
    await find("K7QM-3XPD");
    expect(state.showConfirmEmail).toHaveBeenCalled();
  });

  it("forgets who it found once the code is edited", async () => {
    await find("K7QM-3XPD");
    expect(container.textContent).toContain("Mina");
    type("K7QM-3XP");
    expect(container.textContent).not.toContain("Mina");
  });
});
