import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "me", userId: "meUid" } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/config/firebase-config", () => ({ functions: {}, auth: { currentUser: null } }));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({
    confirmed: true,
    ensureConfirmed: async () => true,
    showConfirmEmail: () => {},
  }),
}));
vi.mock("../friendCodes", () => ({
  getFriendCode: async () => "K7QM3XPD",
  lookupFriendCode: async () => ({ userDocId: "mika", self: false }),
  isFriendCodeNotFound: () => false,
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ stateWith: () => "none", isLoading: false }),
  requestFriend: async () => "outgoing",
  respondFriend: async () => "friends",
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: string[]) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));

import { AddFriendSheet } from "../AddFriendSheet";
import { PHONE, useVisualHarness } from "@/test/visual";

// Add a friend (from the dashboard's dashed +): someone's code, then yours to give, then
// a way to the invite link for people not on moneylogs yet.
describe("AddFriendSheet (visual)", () => {
  const v = useVisualHarness();

  const render = () =>
    v.render(
      <MemoryRouter>
        <AddFriendSheet isOpen onClose={() => {}} />
      </MemoryRouter>,
    );

  it("phone: an empty code field, and your code to copy", async () => {
    await v.viewport(PHONE);
    render();
    await v.settled();
    const yours = document.querySelector<HTMLInputElement>(".FriendCode__code input")!;
    expect(yours.value).toBe("K7QM-3XPD");
    expect(document.querySelector(".AddByCode__found")).toBeNull();
    await v.sizes("add friend sheet");
  });

  it("phone: who a code found, with send request beside them", async () => {
    await v.viewport(PHONE);
    render();
    const input = document.querySelector<HTMLInputElement>(".AddByCode input")!;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "er1k0000");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const find = [...document.querySelectorAll("button")].find((b) => b.textContent === "find")!;
    await act(async () => find.click());
    await v.settled();
    const found = document.querySelector<HTMLElement>(".AddByCode__found")!;
    expect(found.textContent).toContain("mika");
    expect(found.textContent).toContain("send request");
    // The find button sits level with the box, not the label.
    const box = document.querySelector(".AddByCode .Field__box")!.getBoundingClientRect();
    const button = find.getBoundingClientRect();
    expect(Math.abs(button.top - box.top)).toBeLessThanOrEqual(1);
    await v.sizes("add friend sheet · found");
  });
});
