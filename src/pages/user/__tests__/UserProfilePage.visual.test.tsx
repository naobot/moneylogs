import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import dayjs from "@/utils/configuredDayjs";

// S13: a profile in every friend state (phone), and a friend's on wide screens; plus
// someone you've blocked, and the report sheet from the ⋯.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const DAY = 86_400_000;
const NOW = new Date("2026-11-26T19:00:00+09:00").getTime();
const state = vi.hoisted(() => ({ friend: "friends" as string, blocked: false }));

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "me", userId: "uid-me", timezone: "Asia/Tokyo", displayName: "nao" },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useNow", () => ({ useNow: () => dayjs(NOW) }));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfile: (id?: string) => ({
    profile: {
      id,
      displayName: id === "me" ? "nao" : "mika",
      avatar: null,
      displayLocation: id === "me" ? "tokyo" : "osaka",
      timezone: "Asia/Tokyo",
    },
    isLoading: false,
  }),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useGetCurrentGroups", () => ({
  useGetCurrentGroups: () => ({
    allGroups: ["trip to osaka", "book club"].map((title, i) => ({
      id: `g${i}`,
      title,
      members: [{ id: "me" }, { id: "mika" }],
      start: { toMillis: () => NOW - i * DAY },
    })),
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useFriendships", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useFriendships")>()),
  useFriendships: () => ({
    friends: state.friend === "friends" ? ["mika"] : [],
    isLoading: false,
    stateWith: () => state.friend,
    uidOf: () => (state.friend === "friends" ? "uid-mika" : null),
  }),
}));
vi.mock("@/features/profile/useFriendAction", () => ({
  useFriendAction: () => ({ run: async () => {}, pending: null }),
}));
vi.mock("@/features/nudges/useSendNudge", () => ({
  useSendNudge: () => ({ poke: () => {}, cheer: async () => {}, sent: 0, canSend: true }),
}));
vi.mock("@/features/profile/useFriendList", () => ({
  useFriendList: () => ({ friends: ["nao", "sora"], isLoading: false }),
}));
vi.mock("@/features/profile/useShelf", () => ({
  useShelf: () => ({
    slots: [
      { item: "persimmon", provenance: { kind: "gift", atMs: NOW - 23 * DAY, fromId: "me" } },
      { item: "osmanthus", provenance: { kind: "found", atMs: NOW - 45 * DAY } },
      { item: "copper_coin", provenance: { kind: "earned", atMs: NOW - 56 * DAY } },
    ],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/features/profile/useGiftsInTransit", () => ({
  useGiftsInTransit: () => ({ gifts: [], isLoading: false }),
}));
vi.mock("@/features/moderation/useBlocks", () => ({
  useBlocks: () => ({
    ids: new Set(state.blocked ? ["mika"] : []),
    has: (id?: string | null) => state.blocked && id === "mika",
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({ ensureConfirmed: async () => true, showConfirmEmail: () => {} }),
}));

import UserProfilePage from "../index";
import { PHONE, useVisualHarness } from "@/test/visual";

const WIDE = { width: 1440, height: 900 };

const page = (id = "mika") => (
  <MemoryRouter initialEntries={[`/u/${id}`]}>
    <div className="Content">
      <Routes>
        <Route path="/u/:userDocId" element={<UserProfilePage />} />
      </Routes>
    </div>
  </MemoryRouter>
);

describe("profile page (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    state.friend = "friends";
    state.blocked = false;
  });

  it("phone: your own, with edit profile", async () => {
    await v.viewport(PHONE);
    v.render(page("me"));
    await v.settled();
    expect(v.container.querySelector(".ProfilePage__edit")).not.toBeNull();
    // Nothing to report or block on your own: no ⋯, and no empty actions label.
    expect(v.container.querySelector(".TitleBar__actions")).toBeNull();
    await v.sizes("profile me");
  });

  for (const friend of ["none", "outgoing", "incoming", "friends"]) {
    it(`phone: ${friend}`, async () => {
      state.friend = friend;
      await v.viewport(PHONE);
      v.render(page());
      await v.settled();
      expect(v.container.querySelector(`.FriendControls--${friend}`)).not.toBeNull();
      // Everyone else's profile gets the title bar's ⋯ (report, block; unfriend for a
      // friend). Only friends get "✓ friends" by the avatar.
      const isFriend = friend === "friends";
      expect(v.container.querySelector(".TitleBar .FriendMenu")).not.toBeNull();
      expect(v.container.querySelector(".ProfilePage__identity .FriendStatus")?.textContent).toBe(
        isFriend ? "✓ friends" : undefined,
      );
      await v.sizes(`profile ${friend}`);
    });
  }

  it("phone: a friend's ⋯ open, and the unfriend sheet", async () => {
    await v.viewport(PHONE);
    v.render(page());
    await v.settled();
    const more = v.container.querySelector<HTMLElement>(".TitleBar .FriendMenu")!;
    act(() => more.click());
    await v.snapshot("profile friends · ⋯ open");
    const unfriend = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (b) => b.textContent?.trim() === "unfriend",
    )!;
    act(() => unfriend.click());
    await v.settled();
    const sheet = document.querySelector("#modal-root .Modal__content")!;
    expect(sheet.textContent).toContain("Stop being friends with mika?");
    expect(getComputedStyle(sheet.querySelector(".Button--danger")!).borderTopWidth).toBe("3px");
    await v.snapshot("profile friends · unfriend sheet");
  });

  it("phone: the ⋯'s report sheet", async () => {
    state.friend = "none";
    await v.viewport(PHONE);
    v.render(page());
    await v.settled();
    act(() => v.container.querySelector<HTMLElement>(".TitleBar .FriendMenu")!.click());
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((b) => b.textContent?.trim())).toEqual(["report profile", "block"]);
    act(() => items[0].click());
    await v.settled();
    const sheet = document.querySelector("#modal-root .Modal__content")!;
    expect(sheet.textContent).toContain("Report profile");
    expect(sheet.querySelectorAll(".RadioRows__row")).toHaveLength(4);
    await v.sizes("profile · report sheet");
  });

  it("phone: the block sheet says what blocking does", async () => {
    await v.viewport(PHONE);
    v.render(page());
    await v.settled();
    act(() => v.container.querySelector<HTMLElement>(".TitleBar .FriendMenu")!.click());
    const block = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (b) => b.textContent?.trim() === "block",
    )!;
    act(() => block.click());
    await v.settled();
    const sheet = document.querySelector("#modal-root .Modal__content")!;
    expect(sheet.textContent).toContain("Block mika?");
    expect(getComputedStyle(sheet.querySelector(".Button--danger")!).borderTopWidth).toBe("3px");
    await v.sizes("profile · block sheet");
  });

  it("phone: someone you've blocked, just who they are and unblock", async () => {
    state.friend = "none";
    state.blocked = true;
    await v.viewport(PHONE);
    v.render(page());
    await v.settled();
    expect(v.container.querySelector(".ProfilePage__blocked")?.textContent).toContain(
      "you've blocked them.",
    );
    expect(v.container.querySelector(".ProfilePage__main")).toBeNull();
    expect(v.container.querySelector(".FriendControls")).toBeNull();
    await v.sizes("profile blocked");
  });

  it("wide: a friend's, who they are in a column beside the sections", async () => {
    await v.viewport(WIDE);
    v.render(page());
    await v.settled();
    const aside = v.container.querySelector(".ProfilePage__aside")!.getBoundingClientRect();
    const main = v.container.querySelector(".ProfilePage__main")!.getBoundingClientRect();
    expect(Math.round(aside.width)).toBe(300);
    expect(main.left).toBeGreaterThan(aside.right);
    // The ⋯ stays a lone glyph on wide screens too; its word is only its name.
    const word = v.container.querySelector(".FriendMenu .TitleBar__word")!;
    expect(word.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await v.snapshot("profile friends wide");
  });
});
