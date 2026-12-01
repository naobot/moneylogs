import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

// S12: the drawer (luck, the ? opened, alerts), giving mode, and a profile's shelf.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const DAY = 86_400_000;
const NOW = new Date("2026-11-26T19:00:00+09:00").getTime();
const stamp = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "me", userId: "uid-me", timezone: "Asia/Tokyo", displayName: "nao" },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: ["mika", "ken"], isLoading: false }),
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));
const fixtures = vi.hoisted(() => ({ finds: [] as unknown[] }));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/ledger/buddy/knickknacks/useUnseenFinds")>()),
  useKnickKnackFinds: () => ({ data: fixtures.finds, isLoading: false }),
  markFindSeen: async () => {},
}));
vi.mock("@/features/ledger/buddy/knickknacks/luck", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/ledger/buddy/knickknacks/luck")>()),
  useLuck: () => "pretty_lucky",
}));
vi.mock("@/features/profile/useShelf", () => ({
  useShelf: () => ({
    slots: [
      { item: "persimmon", provenance: { kind: "gift", atMs: NOW - 23 * DAY, fromId: "nao" } },
      { item: "osmanthus", provenance: { kind: "found", atMs: NOW - 45 * DAY } },
      { item: "copper_coin", provenance: { kind: "earned", atMs: NOW - 56 * DAY } },
      { item: "mushroom", provenance: { kind: "found", atMs: NOW - 6 * DAY } },
    ],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/features/profile/useGiftsInTransit", () => ({
  useGiftsInTransit: () => ({
    gifts: [{ id: "g1", item: "acorn", sentAtMs: NOW }],
    isLoading: false,
  }),
}));

import KnickKnackDrawer from "../KnickKnackDrawer";
import KnickKnackShelf from "@/features/profile/KnickKnackShelf";
import { PHONE, useVisualHarness } from "@/test/visual";
import "@/features/profile/profile.scss";

const WIDE = { width: 1440, height: 900 };

const seen = (n: number, item: string, extra: Record<string, unknown> = {}) => ({
  id: `f${n}`,
  item,
  ledgerId: "household",
  foundAt: stamp(NOW - n * DAY),
  seenAt: stamp(NOW),
  ...extra,
});

const drawer = (path = "/#knickknacks") => (
  <MemoryRouter initialEntries={[path]}>
    <div style={{ padding: "8px 12px" }}>
      <KnickKnackDrawer />
    </div>
  </MemoryRouter>
);

describe("knick-knack drawer + shelf (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    localStorage.clear();
    fixtures.finds = [
      seen(1, "persimmon"),
      seen(2, "acorn"),
      seen(3, "acorn"),
      seen(4, "cherry_blossom"),
      seen(5, "mushroom"),
      seen(6, "copper_coin", { source: "milestone" }),
      { ...seen(7, "tulip"), seenAt: null },
      { ...seen(8, "holly"), seenAt: null, source: "gift", giftedBy: "ken", ledgerId: null },
    ];
  });

  it("phone: open, with luck, the ? opened and the alerts", async () => {
    await v.viewport(PHONE);
    v.render(drawer());
    await v.settled();
    act(() =>
      v.container.querySelector<HTMLButtonElement>('[aria-label="About the drawer"]')!.click(),
    );
    await v.settled();
    expect(v.container.querySelectorAll(".KnickKnackDrawer__alert")).toHaveLength(2);
    expect(v.container.querySelector(".KnickKnackDrawer__help")).not.toBeNull();
    await v.sizes("knick-knack drawer");
  });

  it("phone: giving mode, the black banner and achievements put away", async () => {
    await v.viewport(PHONE);
    v.render(drawer("/?giftTo=mika#knickknacks"));
    await v.settled();
    expect(v.container.querySelectorAll(".KnickKnackDrawer__alert")).toHaveLength(0);
    expect(
      v.container.querySelector('.KnickKnack--disabled svg[aria-label="copper coin"]'),
    ).not.toBeNull();
    await v.sizes("knick-knack drawer giving");
  });

  it("wide: how many and see all on the label, the hint and luck under the things", async () => {
    await v.viewport(WIDE);
    v.render(drawer());
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".SectionLabel__aside")!.textContent).toMatch(/^5\/\d+see all$/);
    const items = c.querySelector(".KnickKnackDrawer__items")!.getBoundingClientRect();
    const hint = c.querySelector(".KnickKnackDrawer__hint")!.getBoundingClientRect();
    const luck = c.querySelector(".KnickKnackDrawer__luck")!.getBoundingClientRect();
    expect(hint.top).toBeGreaterThan(items.bottom);
    expect(luck.top).toBeGreaterThan(hint.bottom);
    await v.snapshot("knick-knack drawer wide");
  });

  it("phone: a friend's shelf as rows, your wrapped gift dotted", async () => {
    await v.viewport(PHONE);
    v.render(
      <div style={{ padding: "8px 12px" }}>
        <KnickKnackShelf userDocId="mika" />
      </div>,
    );
    await v.settled();
    const rows = [...v.container.querySelectorAll<HTMLElement>(".KnickKnackShelf .KnickKnack")];
    expect(rows).toHaveLength(5);
    expect(getComputedStyle(rows[0]).flexDirection).toBe("row");
    expect(rows[4]).toHaveClass("KnickKnack--wrapped");
    await v.sizes("knick-knack shelf");
  });

  it("wide: the shelf as tiles", async () => {
    await v.viewport(WIDE);
    v.render(
      <div style={{ padding: "16px 24px", maxWidth: 800 }}>
        <KnickKnackShelf userDocId="mika" />
      </div>,
    );
    await v.settled();
    await v.snapshot("knick-knack shelf wide");
  });
});
