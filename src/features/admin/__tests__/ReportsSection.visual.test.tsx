import { describe, it, expect, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { useVisualHarness } from "@/test/visual";

// The /admin reports queue: a post reported twice, a comment (with the post it's on),
// and a profile, so each kind of context line and the reporters list show at each size.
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
    },
  ];
  return { REPORTS };
});

vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/utils/reportError", () => ({ reportError: vi.fn() }));
vi.mock("../adminApi", () => ({
  adminReportsList: () => Promise.resolve({ data: { reports: REPORTS } }),
  adminReportDetail: vi.fn(),
  adminResolveReport: vi.fn(),
  adminErrorMessage: () => "failed",
  isExpectedAdminError: () => false,
}));

import { ReportsSection } from "../ReportsSection";
import "../AdminPage.scss";

describe("admin reports (visual)", () => {
  const v = useVisualHarness();

  it("renders the queue at every text and UI size", async () => {
    v.render(
      <MemoryRouter>
        <div className="Window Admin">
          <ReportsSection onLookUp={() => {}} />
        </div>
      </MemoryRouter>,
    );
    await vi.waitFor(() =>
      expect(v.container.querySelectorAll(".Admin__reports > li")).toHaveLength(3),
    );
    await v.sizes("admin reports");
  });
});
