import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const { inviteFriendsToLog, showToast } = vi.hoisted(() => ({
  inviteFriendsToLog: vi.fn(async (_logId: string, _kind: string, ids: string[]) => ({
    invited: ids,
  })),
  showToast: vi.fn(),
}));
vi.mock("@/features/invites/logInvites", () => ({ inviteFriendsToLog }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast }) }));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({ ensureConfirmed: async () => true, showConfirmEmail: vi.fn() }),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: ["sora", "yuki", "ken"], isLoading: false }),
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: { id: "me" } }) }));

import InviteSheet from "../InviteSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("InviteSheet", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    inviteFriendsToLog.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <InviteSheet
            isOpen
            onClose={() => {}}
            logId="g1"
            logKind="social"
            logTitle="trip to osaka"
            memberIds={["ken"]}
            spotsLeft={2}
            url="https://moneylogs.app/g/g1/invite"
            linkNotes={<p>send it</p>}
          />
        </MemoryRouter>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  const pick = (name: string) =>
    act(() => document.querySelector<HTMLInputElement>(`[aria-label="invite ${name}"]`)!.click());

  it("lists friends not in the log, with the spots left, and the link to copy", () => {
    expect(document.querySelector(".Modal__title")?.textContent).toBe("invite to trip to osaka");
    expect(document.querySelector('[aria-label="invite ken"]')).toBeNull();
    expect(document.body.textContent).toContain("2 spots left");
    expect(document.querySelector<HTMLInputElement>('[aria-label="Invite link"]')!.value).toBe(
      "https://moneylogs.app/g/g1/invite",
    );
    expect(button("invite")!.disabled).toBe(true);
  });

  it("says how many it invites, sends them, and marks them invited", async () => {
    pick("sora");
    expect(button("invite 1")!.disabled).toBe(false);
    await act(async () => button("invite 1")!.click());
    expect(inviteFriendsToLog).toHaveBeenCalledWith("g1", "social", ["sora"]);
    expect(document.body.textContent).toContain("1 spot left");
    const sora = document.querySelector<HTMLInputElement>('[aria-label="invite sora"]')!;
    expect(sora.disabled).toBe(true);
    expect(sora.closest("label")?.textContent).toContain("invited");
  });

  it("closes from the footer when opened on its own", () => {
    expect(button("close")).toBeDefined();
    expect(document.querySelector(".Modal__back")).toBeNull();
  });

  it("goes back to the window it came from, from the header ‹ and the footer", () => {
    const back = vi.fn();
    const onClose = vi.fn();
    act(() =>
      root.render(
        <MemoryRouter>
          <InviteSheet
            isOpen
            onClose={onClose}
            back={{ label: "manage", onClick: back }}
            logId="g1"
            logKind="social"
            logTitle="trip to osaka"
            memberIds={["ken"]}
            spotsLeft={2}
            url="https://moneylogs.app/g/g1/invite"
            linkNotes={<p>send it</p>}
          />
        </MemoryRouter>,
      ),
    );
    expect(button("close")).toBeUndefined();
    act(() => button("back")!.click());
    act(() => document.querySelector<HTMLButtonElement>(".Modal__back")!.click());
    expect(back).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });
});
