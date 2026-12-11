import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-1", userId: "uid-1", archivedLogs: {} } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => ({ data: {} }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => () => {} }));
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({
    archiveLog: { mutate: async () => {}, isLoading: false },
    unarchiveLog: { mutate: async () => {}, isLoading: false },
    setLogTracked: { mutate: async () => {}, isLoading: false },
  }),
}));
vi.mock("@/hooks/useLedgerQuery", () => ({
  useLedgerQuery: () => ({ updateLedgerTitle: { mutate: async () => true, isLoading: false } }),
}));
vi.mock("@/hooks/useLogGroupQuery", () => ({
  useLogGroupQuery: () => ({
    updateLogGroupTitle: { mutate: async () => true, isLoading: false },
    updateLogGroupVisibility: { mutate: async () => true, isLoading: false },
  }),
}));

vi.mock("@/hooks/useProfiles", () => ({
  useProfile: (id?: string) => ({
    profile: id ? { id, displayName: "mika" } : null,
    isLoading: false,
  }),
}));

import LogActionsModal from "../LogActionsModal";
import { useVisualHarness } from "@/test/visual";

const modal = (
  <LogActionsModal
    isOpen
    onClose={() => {}}
    logId="g1"
    logTitle="household"
    kind="financial"
    creatorUid="uid-1"
  />
);

const exitRow = (verb: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(".LogActions__exit")).find((b) =>
    b.textContent!.startsWith(verb),
  )!;

// Manage a log (S8, rethought Dec 2026): the name and where you stand, short sections
// (who can read it, just for you), then leave / delete as rows under the 3px rule.
describe("LogActionsModal (visual)", () => {
  const v = useVisualHarness();

  it("phone: a sheet with the name, archive switch and a delete row", async () => {
    await page.viewport(390, 844);
    v.render(modal);
    await v.settled();
    expect(document.querySelector(".LogActions__name")?.textContent).toBe("household");
    expect(document.querySelector(".LogActions__archive [role=switch]")).not.toBeNull();
    const danger = document.querySelector(".LogActions__danger")!;
    expect(getComputedStyle(danger).borderTopWidth).toBe("3px");
    expect(danger.querySelector("h4")?.textContent).toBe("! delete");
    expect(exitRow("delete").textContent).toContain("delete this financial log");
    await v.sizes("manage log sheet");
  });

  it("wide: the confirm step in a 450px box", async () => {
    await page.viewport(1440, 900);
    v.render(modal);
    await v.settled();
    act(() => exitRow("delete").click());
    await v.settled();
    expect(document.querySelector(".Modal__title")?.textContent).toBe("delete financial log");
    expect(document.querySelector(".LogActions__confirm .Field__box")).not.toBeNull();
    await v.snapshot("delete log wide");
  });

  // Who can read a social log: a three-way pick for its creator, then ✓ / × lines.
  it("phone: a social log's creator choosing who can read it", async () => {
    await page.viewport(390, 844);
    v.render(
      <LogActionsModal
        isOpen
        onClose={() => {}}
        logId="g1"
        logTitle="tokyo trip"
        kind="social"
        creatorUid="uid-1"
        visibility="members"
      />,
    );
    await v.settled();
    const section = document.querySelector(".LogActions__visibility")!;
    expect(section.querySelector("h4")?.textContent).toBe("who can read it");
    expect(section.querySelector(".Segmented")).not.toBeNull();
    expect(section.querySelectorAll(".LogActions__audience li")).toHaveLength(3);
    // No join link in Manage any more: that's the invite sheet's.
    expect(section.querySelector("input")).toBeNull();
    await v.sizes("manage social log visibility");
  });

  it("phone: another member sees the setting, read-only", async () => {
    await page.viewport(390, 844);
    v.render(
      <LogActionsModal
        isOpen
        onClose={() => {}}
        logId="g1"
        logTitle="tokyo trip"
        kind="social"
        creatorUid="uid-someone-else"
        visibility="signed_in"
      />,
    );
    await v.settled();
    const section = document.querySelector(".LogActions__visibility")!;
    expect(section.querySelector(".Segmented")).toBeNull();
    expect(section.textContent).toContain("Only the log's creator can change this.");
    expect(section.textContent).toContain("copy its address");
    await v.snapshot("manage social log visibility member");
  });

  // Leaving a shared log: a leave row above delete, a dashed line between them.
  const shared = (
    <LogActionsModal
      isOpen
      onClose={() => {}}
      logId="g1"
      logTitle="household"
      kind="financial"
      creatorUid="uid-1"
      memberIds={["doc-1", "doc-2"]}
      onInvite={() => {}}
    />
  );

  it("phone: a shared log's creator sees leave above delete", async () => {
    await page.viewport(390, 844);
    v.render(shared);
    await v.settled();
    expect(document.querySelector(".LogActions__identity .LogActions__invite")).not.toBeNull();
    const danger = document.querySelector(".LogActions__danger")!;
    expect(danger.querySelector("h4")?.textContent).toBe("! leave or delete");
    const rows = Array.from(danger.querySelectorAll(".LogActions__exit"));
    expect(rows.map((r) => r.textContent!.split(" this")[0])).toEqual(["leave", "delete"]);
    await v.sizes("manage shared log leave");
  });

  // Wide screens: a 720px box with the sections listed down the left; the list marks
  // the one in view and scrolls the column to the one tapped.
  it("wide: a shared log's sections listed beside a scrolling column", async () => {
    await page.viewport(1440, 900);
    const filler = (label: string) => (
      <section className="LogActions__section">
        <h4>{label}</h4>
        <p>
          A setting this log has. It takes a few lines here, as the real ones do, so the column has
          something to scroll.
        </p>
        <p style={{ height: 120 }} />
      </section>
    );
    v.render(
      <LogActionsModal
        isOpen
        onClose={() => {}}
        logId="g1"
        logTitle="household"
        kind="financial"
        creatorUid="uid-1"
        memberIds={["doc-1", "doc-2"]}
        onInvite={() => {}}
        settings={
          <>
            {filler("currency")}
            {filler("split costs")}
            {filler("part of another log")}
          </>
        }
      />,
    );
    await v.settled();
    const box = document.querySelector<HTMLElement>(".Modal__content.LogActions--hub")!;
    expect(box.getBoundingClientRect().width).toBe(720);
    const items = () => [...document.querySelectorAll<HTMLElement>(".LogActions__navItem")];
    expect(items().map((b) => b.textContent)).toEqual([
      "currency",
      "split costs",
      "part of another log",
      "just for you",
      "leave or delete",
    ]);
    expect(items()[0].getAttribute("aria-current")).toBe("true");
    await v.snapshot("manage log wide");

    const column = document.querySelector<HTMLElement>(".LogActions__column")!;
    act(() => items()[4].click());
    await expect.poll(() => column.scrollTop).toBeGreaterThan(0);
    await expect.poll(() => items()[4].getAttribute("aria-current")).toBe("true");
    await v.snapshot("manage log wide scrolled");
  });

  it("phone: the leave confirm names who takes over", async () => {
    await page.viewport(390, 844);
    v.render(shared);
    await v.settled();
    act(() => exitRow("leave").click());
    await v.settled();
    expect(document.querySelector(".Modal__title")?.textContent).toBe("leave financial log");
    expect(document.body.textContent).toContain("mika becomes its creator");
    await v.sizes("leave log confirm");
  });
});
