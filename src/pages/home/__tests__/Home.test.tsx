import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  user: {} as Record<string, unknown>,
  ledgers: [] as { id: string; title: string }[],
  banners: [] as { ledgers: string[]; scope: string }[],
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: state.user, isLoading: false }),
}));
vi.mock("@/hooks/useGetCurrentGroups", () => ({
  useGetCurrentGroups: () => ({ allGroups: [], isSuccess: true, isLoading: false }),
}));
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: () => ({ ledgers: state.ledgers, isLoading: false, isError: false }),
}));
// What the banner was given, and a marker where it went.
vi.mock("@/features/ledger/buddy/BuddyAlerts", () => ({
  default: ({ ledgers, scope }: { ledgers: { id: string }[]; scope: string }) => {
    state.banners.push({ ledgers: ledgers.map((l) => l.id), scope });
    return <div className="mock-buddy-alerts" />;
  },
}));
vi.mock("@/features/dashboard/KnickKnackDrawer", () => ({
  KnickKnackDrawer: () => <div className="mock-drawer" />,
}));
vi.mock("@/features/dashboard/Dashboard", () => ({ Dashboard: () => null }));
vi.mock("@/features/dashboard/GuestBanner", () => ({ GuestBanner: () => null }));
vi.mock("@/features/ledger/tour/PersonalLogNudge", () => ({ PersonalLogNudge: () => null }));
vi.mock("@/features/ledger/sublogs/HomeSublogIntro", () => ({ HomeSublogIntro: () => null }));
vi.mock("@/features/yearReview/YearReviewPrompt", () => ({ default: () => null }));

import { Home } from "../index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Home with nothing on now", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.banners = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("still has the buddy banner, above the drawer, with the archived logs still tracked", () => {
    // Every log archived: the trip turned back on, the old one left untracked.
    state.ledgers = [
      { id: "trip", title: "trip" },
      { id: "old", title: "old" },
    ];
    state.user = {
      id: "doc-1",
      archivedLogs: { trip: { seconds: 1 }, old: { seconds: 1 } },
      logTracking: { trip: true },
    };
    act(() =>
      root.render(
        <MemoryRouter>
          <Home />
        </MemoryRouter>,
      ),
    );
    expect(container.textContent).toContain("All your logs are archived");
    const banner = container.querySelector(".mock-buddy-alerts");
    const drawer = container.querySelector(".mock-drawer");
    expect(banner).not.toBeNull();
    expect(
      banner!.compareDocumentPosition(drawer!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(state.banners.at(-1)).toEqual({ ledgers: ["trip"], scope: "home" });
  });
});
