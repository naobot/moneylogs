import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const state = vi.hoisted(() => ({
  friends: [] as string[],
  friendsLoading: false,
  call: vi.fn<() => Promise<{ data: { friends: string[] } }>>(),
}));
vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => () => state.call() }));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "me", userId: "meUid" } }),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({
    friends: state.friends,
    uidOf: () => null,
    isLoading: state.friendsLoading,
  }),
}));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));

import { Timestamp } from "firebase/firestore";
import type { AppNotification } from "@/types/notification";
import {
  heardFromIn,
  ORDER_FRESH_MS,
  orderCacheKey,
  readCachedOrder,
  useFriendsByActivity,
} from "../useFriendsByActivity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let seen: ReturnType<typeof useFriendsByActivity>;
let heardFrom: ReadonlyMap<string, number> = new Map();
const Probe = () => {
  seen = useFriendsByActivity(heardFrom);
  return null;
};

let container: HTMLDivElement;
let root: Root;
const render = async () => {
  await act(async () => root.render(<Probe />));
};
const setCache = (at: number, order: string[]) =>
  window.localStorage.setItem(orderCacheKey("meUid"), JSON.stringify({ at, order }));

beforeEach(() => {
  window.localStorage.clear();
  state.friends = ["a", "b", "c"];
  state.friendsLoading = false;
  state.call.mockReset();
  heardFrom = new Map();
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
});

describe("useFriendsByActivity", () => {
  it("with no cache, waits for the server order and stores it", async () => {
    let resolve!: (v: { data: { friends: string[] } }) => void;
    state.call.mockReturnValue(new Promise((r) => (resolve = r)));
    await render();
    expect(seen.isLoading).toBe(true);
    await act(async () => resolve({ data: { friends: ["c", "a", "b"] } }));
    expect(seen.isLoading).toBe(false);
    expect(seen.friends).toEqual(["c", "a", "b"]);
    expect(readCachedOrder("meUid")?.order).toEqual(["c", "a", "b"]);
    expect(state.call).toHaveBeenCalledTimes(1);
  });

  it("uses a fresh cache without calling the server", async () => {
    setCache(Date.now() - 60_000, ["b", "c", "a"]);
    await render();
    expect(seen.isLoading).toBe(false);
    expect(seen.friends).toEqual(["b", "c", "a"]);
    expect(state.call).not.toHaveBeenCalled();
  });

  it("shows a stale cache at once and refreshes it for next time without reshuffling", async () => {
    setCache(Date.now() - ORDER_FRESH_MS - 1, ["b", "c", "a"]);
    state.call.mockResolvedValue({ data: { friends: ["a", "b", "c"] } });
    await render();
    expect(seen.isLoading).toBe(false);
    expect(seen.friends).toEqual(["b", "c", "a"]);
    expect(state.call).toHaveBeenCalledTimes(1);
    expect(readCachedOrder("meUid")?.order).toEqual(["a", "b", "c"]);
  });

  it("with a cache, asks while friendships are still loading", async () => {
    setCache(Date.now() - ORDER_FRESH_MS - 1, ["b"]);
    state.friends = [];
    state.friendsLoading = true;
    state.call.mockResolvedValue({ data: { friends: ["b"] } });
    await render();
    expect(state.call).toHaveBeenCalledTimes(1);
  });

  it("never asks for someone with no friends and no cache", async () => {
    state.friends = [];
    await render();
    expect(seen.isLoading).toBe(false);
    expect(state.call).not.toHaveBeenCalled();
  });

  it("falls back to the usual order when the call fails", async () => {
    state.call.mockRejectedValue(new Error("down"));
    await render();
    expect(seen.isLoading).toBe(false);
    expect(seen.friends).toEqual(["a", "b", "c"]);
  });

  it("ignores a malformed cache", () => {
    window.localStorage.setItem(orderCacheKey("meUid"), JSON.stringify({ at: "x", order: [1] }));
    expect(readCachedOrder("meUid")).toBeUndefined();
  });

  it("refreshes a fresh cache that's missing a friend added since, showing them first", async () => {
    setCache(Date.now() - 60_000, ["b", "a"]);
    state.call.mockResolvedValue({ data: { friends: ["a", "c", "b"] } });
    await render();
    expect(seen.friends).toEqual(["c", "b", "a"]);
    expect(state.call).toHaveBeenCalledTimes(1);
    expect(readCachedOrder("meUid")?.order).toEqual(["a", "c", "b"]);
  });

  it("puts friends heard from since the order first, and remembers them", async () => {
    const at = Date.now() - 60_000;
    setCache(at, ["a", "b", "c"]);
    heardFrom = new Map([
      ["c", at + 1000],
      ["b", at - 1000], // already in the order
    ]);
    await render();
    expect(seen.friends).toEqual(["c", "a", "b"]);
    expect(readCachedOrder("meUid")?.heard).toEqual({ c: at + 1000 });
    expect(state.call).not.toHaveBeenCalled();

    // The poke is read (and deleted): c stays up front, now and next visit.
    heardFrom = new Map();
    await render();
    expect(seen.friends).toEqual(["c", "a", "b"]);
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(seen.friends).toEqual(["c", "a", "b"]);
  });

  it("drops what a refreshed order already covers", async () => {
    window.localStorage.setItem(
      orderCacheKey("meUid"),
      JSON.stringify({ at: 1, order: ["a", "b", "c"], heard: { c: 2 } }),
    );
    state.call.mockResolvedValue({ data: { friends: ["c", "a", "b"] } });
    await render();
    expect(seen.friends).toEqual(["c", "a", "b"]);
    expect(readCachedOrder("meUid")?.heard).toEqual({});
  });
});

describe("heardFromIn", () => {
  it("takes the latest time per actor from notifications and nudges", () => {
    const ts = (ms: number) => Timestamp.fromMillis(ms);
    const notifications = [
      { type: "gift_received", actorId: "a", createdAt: ts(5) },
      { type: "comment", actorId: "a", createdAt: ts(3) },
      { type: "budget_exceeded", createdAt: ts(9) },
      { type: "friend_accepted", actorId: "b", createdAt: ts(4) },
    ] as unknown as AppNotification[];
    const nudges = new Map([
      ["b", { at: ts(7) }],
      ["c", { at: null }],
    ]);
    expect(heardFromIn(notifications, nudges)).toEqual(
      new Map([
        ["a", 5],
        ["b", 7],
      ]),
    );
  });
});
