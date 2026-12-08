import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { PHONE, useVisualHarness } from "@/test/visual";

// The /admin page: a post reported twice (overdue), a comment edited since (with the
// post it's on), and a profile, so each kind of card shows at each size.
const { REPORTS } = vi.hoisted(() => {
  const base = {
    targetUserDocId: "u1",
    targetUid: "uid1",
    targetName: "Bo",
    reporterUserDocId: "u2",
    reporterUid: "uid2",
    reporterName: "Ana",
    logId: "L",
    logTitle: "Tokyo trip",
    postDate: "2026-12-02T08:00:00.000Z",
    onPost: null,
    note: null,
    images: 0,
    reported: null,
    gone: false,
    createdAt: "2026-12-03T08:00:00.000Z",
  };
  const REPORTS = [
    {
      ...base,
      id: "r1",
      targetType: "post",
      targetPath: "log_posts/p1",
      reason: "spam",
      reporterName: "Cy",
      note: "same link posted in three logs",
      excerpt: "Cheap flights to anywhere, click the link in my profile",
      images: 1,
    },
    {
      ...base,
      id: "r2",
      targetType: "post",
      targetPath: "log_posts/p1",
      reason: "spam",
      excerpt: "Cheap flights to anywhere, click the link in my profile",
      images: 1,
    },
    {
      ...base,
      id: "r3",
      targetType: "comment",
      targetPath: "log_posts/p2/comments/c1",
      reason: "harassment",
      excerpt: "nobody asked",
      reported: "something much meaner than this",
      createdAt: "2026-12-04T04:00:00.000Z",
      onPost: { authorName: "Dee", excerpt: "Day 3: the ramen place by the station" },
    },
    {
      ...base,
      id: "r4",
      targetType: "profile",
      targetPath: "users/u1",
      reason: "other",
      targetName: "Alexandria-Rose",
      excerpt: "Alexandria-Rose · somewhere",
      postDate: null,
      createdAt: "2026-12-04T09:00:00.000Z",
    },
  ];
  return { REPORTS };
});

// Full copies (adminReportDetail), by report id: the spam post's photos, the comment as
// it was before its author softened it.
const DETAILS: Record<string, unknown> = {
  r2: {
    reportedContent:
      "Cheap flights to anywhere, click the link in my profile!!\n\nLimited time only. " +
      "Message me for the code.",
    currentContent:
      "Cheap flights to anywhere, click the link in my profile!!\n\nLimited time only. " +
      "Message me for the code.",
    changed: false,
    reportedImages: ["/icons/moneylogs-gift.svg", "/icons/moneylogs-wallet.svg"],
    currentImages: ["/icons/moneylogs-gift.svg", "/icons/moneylogs-wallet.svg"],
  },
  r3: {
    reportedContent: "something much meaner than this",
    currentContent: "nobody asked",
    changed: true,
    reportedImages: [],
    currentImages: [],
  },
  r4: {
    reportedContent: "Alexandria-Rose · somewhere",
    currentContent: "Alexandria-Rose · somewhere",
    changed: false,
    reportedImages: [],
    currentImages: [],
  },
};

const USER = {
  uid: "uid1",
  email: "bo@example.com",
  guest: false,
  emailVerified: true,
  authExists: true,
  displayName: "Bo",
  createdAt: "2026-10-01T08:00:00.000Z",
  lastSignInAt: "2026-12-03T08:00:00.000Z",
  userDocIds: ["u1"],
  knickknacks: {},
  logs: [
    { kind: "social", id: "L", title: "Tokyo trip", members: 4, isCreator: false, archived: false },
  ],
  preview: { purge: [], leave: [{ kind: "social", id: "L", title: "Tokyo trip", others: 3 }] },
};

vi.mock("@/config/firebase-config", () => ({ functions: {}, auth: {} }));
vi.mock("../useIsAdmin", () => ({ useIsAdmin: () => true }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));
vi.mock("../adminApi", () => ({
  adminReportsList: () => Promise.resolve({ data: { reports: REPORTS } }),
  adminReportDetail: ({ reportId }: { reportId: string }) =>
    Promise.resolve({ data: DETAILS[reportId] }),
  adminResolveReport: vi.fn(),
  adminLookupUser: () => Promise.resolve({ data: USER }),
  adminRemovedList: () => Promise.resolve({ data: { removed: [] } }),
  adminCleanupList: () =>
    Promise.resolve({
      data: { candidates: [], total: 0, inactiveDays: 30, listedAt: "2026-12-04T03:00:00.000Z" },
    }),
  adminErrorMessage: () => "failed",
  isExpectedAdminError: () => false,
  REPORT_SNAPSHOT_MAX: 4000,
}));

import { AdminPage } from "../AdminPage";

const WIDE = { width: 1440, height: 900 };
// The queue's clock: the spam post's first report is 26 hours old (overdue).
const NOW = Date.parse("2026-12-04T10:00:00.000Z");

describe("admin page (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const page = (at: string) =>
    v.render(
      <MemoryRouter initialEntries={[at]}>
        <AdminPage />
      </MemoryRouter>,
    );
  const cards = () => [...v.container.querySelectorAll<HTMLElement>(".Admin__reports > li")];
  const listed = () => vi.waitFor(() => expect(cards()).toHaveLength(3));
  // Each card fetches its full copy once it's near the screen.
  const loaded = () =>
    vi.waitFor(() => {
      expect(cards()).toHaveLength(3);
      expect(v.container.querySelectorAll(".Admin__images img")).toHaveLength(2);
    });

  it("wide: the section nav beside the reports queue, each thing drawn as it looks", async () => {
    await v.viewport(WIDE);
    page("/admin");
    await loaded();
    const nav = v.container.querySelector(".SettingsLayout__nav")!;
    expect(nav.getAttribute("aria-label")).toBe("admin sections");
    expect(
      [...nav.querySelectorAll(".SettingsLayout__navTitle")].map((t) => t.textContent),
    ).toEqual(["reports", "accounts", "removed", "account cleanup"]);
    await vi.waitFor(() =>
      expect(nav.querySelector(".SettingsLayout__navHint")!.textContent).toBe("3 open · 1 overdue"),
    );
    // Oldest first: the overdue spam post leads, in the heavy frame.
    const [post, comment, profile] = cards();
    expect(post.classList).toContain("Admin__card--overdue");
    expect(post.querySelector(".Admin__post")).not.toBeNull();
    expect(comment.querySelector(".Admin__bubble")).not.toBeNull();
    expect(comment.querySelector(".Admin__onPost")).not.toBeNull();
    // Edited since: what it said and what it says now, side by side.
    const halves = [...comment.querySelectorAll<HTMLElement>(".Admin__compare > div")];
    expect(halves).toHaveLength(2);
    expect(halves[0].getBoundingClientRect().top).toBe(halves[1].getBoundingClientRect().top);
    expect(profile.querySelector(".Admin__profile")).not.toBeNull();
    await v.snapshot("admin wide · reports");

    // "author's account" opens them under accounts.
    act(() => (post.querySelector(".Admin__lookUp") as HTMLElement).click());
    await vi.waitFor(() =>
      expect(v.container.querySelector(".Admin__account h3")?.textContent).toBe("Bo"),
    );
    const accounts = v.container.querySelector<HTMLElement>("#admin-accounts")!;
    expect(accounts.hidden).toBe(false);
    expect(v.container.querySelector<HTMLElement>("#admin-reports")!.hidden).toBe(true);
    await v.snapshot("admin wide · accounts");
  });

  it("phone: the section list, then the reports queue at every text and UI size", async () => {
    await v.viewport(PHONE);
    page("/admin");
    await listed();
    expect(
      v.container.querySelector<HTMLElement>(".SettingsLayout__pane")!.offsetParent,
    ).toBeNull();
    // The list is all a phone shows at /admin: open reports stand out in it.
    await vi.waitFor(() =>
      expect(v.container.querySelector(".SettingsLayout__navHint strong")?.textContent).toBe(
        "3 open · 1 overdue",
      ),
    );
    await v.snapshot("admin phone · sections");
    act(() => v.container.querySelector<HTMLElement>(".SettingsLayout__navItem")!.click());
    await loaded();
    await v.settled();
    expect(v.container.querySelector(".SettingsLayout__back")!.textContent).toBe("‹ admin");
    await v.sizes("admin reports");
  });
});
