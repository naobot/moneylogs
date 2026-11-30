import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import dayjs from "@/utils/configuredDayjs";

// S13: a profile in every friend state (phone), and a friend's on wide screens.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const DAY = 86_400_000;
const NOW = new Date("2026-11-26T19:00:00+09:00").getTime();
const state = vi.hoisted(() => ({ friend: "friends" as string }));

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
  });

  it("phone: your own, with edit profile", async () => {
    await v.viewport(PHONE);
    v.render(page("me"));
    await v.settled();
    expect(v.container.querySelector(".ProfilePage__edit")).not.toBeNull();
    await v.sizes("profile me");
  });

  for (const friend of ["none", "outgoing", "incoming", "friends"]) {
    it(`phone: ${friend}`, async () => {
      state.friend = friend;
      await v.viewport(PHONE);
      v.render(page());
      await v.settled();
      expect(v.container.querySelector(`.FriendControls--${friend}`)).not.toBeNull();
      await v.sizes(`profile ${friend}`);
    });
  }

  it("wide: a friend's, who they are in a column beside the sections", async () => {
    await v.viewport(WIDE);
    v.render(page());
    await v.settled();
    const aside = v.container.querySelector(".ProfilePage__aside")!.getBoundingClientRect();
    const main = v.container.querySelector(".ProfilePage__main")!.getBoundingClientRect();
    expect(Math.round(aside.width)).toBe(300);
    expect(main.left).toBeGreaterThan(aside.right);
    await v.snapshot("profile friends wide");
  });
});
