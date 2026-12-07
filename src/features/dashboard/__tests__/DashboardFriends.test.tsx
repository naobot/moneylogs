import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { Timestamp } from "firebase/firestore";

const state = vi.hoisted(() => ({
  friends: [] as string[],
  isLoading: false,
  nudges: new Map<string, unknown>(),
}));
const dismissNudge = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../useFriendsByActivity", () => ({
  useFriendsByActivity: () => ({
    friends: state.friends,
    uidOf: (id: string) => `${id}Uid`,
    isLoading: state.isLoading,
  }),
  heardFromIn: () => new Map(),
}));
vi.mock("@/hooks/useNotifications", () => ({
  useLatestNotifications: () => ({ items: [], unreadCount: 0, isLoading: false, isError: false }),
}));
vi.mock("@/features/nudges/useNudges", () => ({ useNudges: () => state.nudges }));
vi.mock("@/features/nudges/nudgeStore", () => ({ dismissNudge, sendNudge: vi.fn() }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/hooks/useProfiles", () => ({
  useProfiles: (ids: string[]) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id.toUpperCase(), avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/features/friendCodes/AddFriendSheet", () => ({
  default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div role="dialog">add a friend</div> : null,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "me", userId: "meUid" } }),
}));

import { DASHBOARD_FRIENDS, DashboardFriends } from "../DashboardFriends";
import { orderFriends } from "@/utils/friends";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("orderFriends", () => {
  it("follows the server's order, new friends first and old ones dropped", () => {
    expect(orderFriends(["a", "b", "c", "d"], ["c", "x", "a"])).toEqual(["b", "d", "c", "a"]);
  });

  it("puts friends heard from since first, most recent first, then new friends", () => {
    const heard = new Map([
      ["a", 10],
      ["d", 20],
      ["x", 30],
    ]);
    expect(orderFriends(["a", "b", "c", "d"], ["c", "b", "a"], heard)).toEqual([
      "d",
      "a",
      "c",
      "b",
    ]);
    expect(orderFriends(["a", "b"], null, new Map([["b", 1]]))).toEqual(["b", "a"]);
  });

  it("keeps the usual order without one", () => {
    expect(orderFriends(["a", "b"], null)).toEqual(["a", "b"]);
  });
});

describe("DashboardFriends", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.friends = [];
    state.isLoading = false;
    state.nudges = new Map();
    dismissNudge.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = () =>
    act(() =>
      root.render(
        <MemoryRouter>
          <DashboardFriends />
        </MemoryRouter>,
      ),
    );
  const names = () =>
    [...container.querySelectorAll(".DashboardFriends__friend .DashboardFriends__name")].map(
      (n) => n.textContent,
    );

  it("lists friends in the order given, without saying what the order is", () => {
    state.friends = ["b", "a", "c"];
    render();
    expect(names()).toEqual(["B", "A", "C"]);
    expect(container.textContent).not.toMatch(/recent|signed|active|last/i);
  });

  it("caps the list and links to the rest", () => {
    state.friends = Array.from({ length: DASHBOARD_FRIENDS + 3 }, (_, i) => `f${i}`);
    render();
    expect(names()).toHaveLength(DASHBOARD_FRIENDS);
    expect(container.textContent).toContain("and 3 more");
  });

  it("ends the row on a dashed add, opening the add-a-friend sheet", () => {
    state.friends = ["a"];
    render();
    const add = container.querySelector<HTMLButtonElement>(".DashboardFriends__tile--add")!;
    expect(add.textContent).toContain("add");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    act(() => add.click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toBe("add a friend");
  });

  it("points to friend codes when there are no friends yet", () => {
    render();
    expect(container.textContent).toContain("no friends yet");
    expect(container.textContent).toContain("friend code");
    expect(container.querySelector(".DashboardFriends__tile--add")).not.toBeNull();
  });

  it("holds back until the order is in, so the list doesn't jump", () => {
    state.friends = ["a", "b"];
    state.isLoading = true;
    render();
    expect(names()).toEqual([]);
  });

  it("opens a menu to poke, cheer or visit a friend", () => {
    state.friends = ["a"];
    render();
    act(() =>
      container.querySelector<HTMLButtonElement>(".DashboardFriends__friend button")!.click(),
    );
    const menu = document.querySelector(".DashboardFriends__menu")!;
    expect(menu.textContent).toContain("poke");
    expect(menu.textContent).toContain("cheer");
    expect(menu.querySelector('a[href="/u/a"]')).not.toBeNull();
  });

  it("brings friends who sent something to the front, with a ! that opens what they said", () => {
    state.friends = ["a", "b"];
    const nudge = {
      id: "b__me",
      from: "b",
      to: "me",
      pokes: 3,
      cheer: "got_this",
      at: Timestamp.fromMillis(1),
    };
    state.nudges = new Map([["b", nudge]]);
    render();
    expect(names()).toEqual(["B", "A"]);
    const alerts = container.querySelectorAll<HTMLButtonElement>(".NudgeBubble__alert");
    expect(alerts).toHaveLength(1);

    act(() => alerts[0].click());
    const bubble = document.querySelector(".NudgeBubble")!;
    expect(bubble.textContent).toContain("B poked you ×3 · you've got this");
    expect(dismissNudge).not.toHaveBeenCalled();

    act(() => bubble.querySelector<HTMLButtonElement>(".NudgeBubble__close")!.click());
    expect(dismissNudge).toHaveBeenCalledWith(nudge);
    expect(document.querySelector(".NudgeBubble")).toBeNull();
  });

  const press = (el: Element) =>
    act(() => {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      (el as HTMLElement).click();
    });

  it("opens what they sent from their face too, then the menu once it's read", () => {
    state.friends = ["b"];
    const nudge = { id: "b__me", from: "b", to: "me", pokes: 1, at: Timestamp.fromMillis(1) };
    state.nudges = new Map([["b", nudge]]);
    render();
    const face = container.querySelector<HTMLButtonElement>(".DashboardFriends__tile")!;
    expect(face.getAttribute("aria-haspopup")).toBe("dialog");
    press(face);
    expect(document.querySelector(".NudgeBubble")).not.toBeNull();
    expect(document.querySelector(".DashboardFriends__menu")).toBeNull();
    // The "!" closes it again: a press on it isn't a press outside, so it doesn't reopen.
    press(container.querySelector(".NudgeBubble__alert")!);
    expect(document.querySelector(".NudgeBubble")).toBeNull();
    expect(dismissNudge).toHaveBeenCalledTimes(1);

    // Read: the face opens the menu.
    state.nudges = new Map();
    render();
    expect(face.getAttribute("aria-haspopup")).toBe("menu");
    press(face);
    expect(document.querySelector(".DashboardFriends__menu")).not.toBeNull();
  });
});
