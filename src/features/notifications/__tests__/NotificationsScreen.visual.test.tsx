import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";
import { MemoryRouter } from "react-router-dom";
import { Timestamp } from "firebase/firestore";
import type { AppNotification } from "@/types/notification";

// /notifications and the bell's pop-up (S7), with the inbox mocked.
vi.mock("@/config/firebase-config", () => ({ auth: {}, db: {}, storage: {}, functions: {} }));

const NOW = new Date("2026-11-26T19:00:00");
const at = (minutesAgo: number) => Timestamp.fromMillis(NOW.getTime() - minutesAgo * 60_000);

const NOTES = [
  {
    id: "n1",
    type: "comment",
    groupId: "g1",
    groupName: "trip to osaka",
    logKind: "social",
    postId: "p1",
    commentId: "c1",
    actorId: "ken",
    actorName: "ken",
    excerpt: "someone double dipped. it was ken.",
    createdAt: at(12),
    readAt: null,
  },
  {
    id: "n2",
    type: "budget_approaching",
    groupId: "l1",
    groupName: "household",
    logKind: "ledger",
    month: "2026-11",
    currency: "JPY",
    spent: 20000,
    budget: 25000,
    categoryId: "food",
    categoryName: "groceries",
    createdAt: at(60),
    readAt: null,
  },
  {
    id: "n3",
    type: "friend_request",
    actorId: "sora",
    actorName: "sora",
    createdAt: at(180),
    readAt: null,
  },
  {
    id: "n4",
    type: "log_ending",
    groupId: "g1",
    groupName: "trip to osaka",
    logKind: "social",
    endsAt: at(-60 * 24 * 3),
    createdAt: at(60 * 22),
    readAt: at(60 * 20),
  },
  {
    id: "n5",
    type: "scheduled_logged",
    groupId: "l1",
    groupName: "household",
    logKind: "ledger",
    entryId: "e1",
    label: "rent",
    amount: 98000,
    currency: "JPY",
    date: "2026-11-23",
    month: "2026-11",
    categoryName: "home",
    createdAt: at(60 * 24 * 3),
    readAt: at(60 * 24 * 3),
  },
] as unknown as AppNotification[];

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "u1", userId: "auth1", timezone: "Asia/Tokyo" },
    isUserDocSaved: true,
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useNotifications", () => ({
  useLatestNotifications: () => ({
    items: NOTES,
    unreadCount: 3,
    isLoading: false,
  }),
  useNotificationFeed: () => ({
    items: NOTES,
    isLoading: false,
    isError: false,
    hasMore: true,
    isLoadingMore: false,
    loadMore: async () => {},
  }),
  markNotificationRead: async () => {},
  // Leave them unread, so the page shows new · 3 the way it does on arrival.
  markAllNotificationsRead: async () => {},
}));

import { Notifications } from "@/pages/notifications";
import { NotificationBell } from "../NotificationBell";
import { useVisualHarness } from "@/test/visual";

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

describe("notifications screen (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("phone: the title bar, new · 3, earlier, load older", async () => {
    await page.viewport(390, 844);
    v.render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <Notifications />
      </MemoryRouter>,
    );
    await v.settled();
    const c = v.container;
    const sections = [...c.querySelectorAll(".Notifications__section")];
    expect(sections.map((s) => text(s.querySelector(".SectionLabel")))).toEqual([
      "new3",
      "earlier",
    ]);
    const [newOnes, earlier] = sections.map((s) => [...s.querySelectorAll(".NotificationItem")]);
    expect(newOnes).toHaveLength(3);
    expect(earlier).toHaveLength(2);
    expect(getComputedStyle(newOnes[0]).borderLeftColor).not.toBe(
      getComputedStyle(earlier[0]).borderLeftColor,
    );
    expect(newOnes.map((n) => text(n.querySelector(".NotificationItem__time")))).toEqual([
      "12m",
      "1h",
      "3h",
    ]);
    expect(text(earlier[0].querySelector(".NotificationItem__time"))).toBe("yesterday");
    expect(text(c.querySelector(".Notifications__more"))).toBe("load older");
    await v.sizes("notifications page");
  });

  it("wide: the bell's pop-up, with its header bar and see all", async () => {
    await page.viewport(1440, 900);
    v.render(
      <MemoryRouter>
        <div style={{ padding: "8px 0 0 60px" }}>
          <NotificationBell />
        </div>
      </MemoryRouter>,
    );
    const link = v.container.querySelector<HTMLAnchorElement>(".NotificationBell a")!;
    expect(text(v.container.querySelector(".NotificationBell__badge"))).toBe("3");
    act(() => {
      link.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    });
    await vi.waitFor(() => expect(document.querySelector(".NotificationPopup")).not.toBeNull(), {
      timeout: 2000,
    });
    await v.settled();
    const popup = document.querySelector(".NotificationPopup")!;
    expect(text(popup.querySelector(".NotificationPopup__head"))).toBe("notifications3 new");
    expect(popup.querySelector('a[aria-label="see all notifications"]')).not.toBeNull();
    await v.snapshot("notifications pop-up wide");
  });
});
