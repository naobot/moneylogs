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

vi.mock("@/features/invites/logInviteLinks", () => ({
  useLogInviteLink: () => ({
    url: "https://moneylogs.app/g/g1/join/abcdefghij",
    failed: false,
    resetting: false,
    reset: async () => true,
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

// Manage a log (S8): name, archive, then the danger zone under its 3px rule.
describe("LogActionsModal (visual)", () => {
  const v = useVisualHarness();

  it("phone: a sheet with name, archive and the danger zone", async () => {
    await page.viewport(390, 844);
    v.render(modal);
    await v.settled();
    const danger = document.querySelector(".LogActions__danger")!;
    expect(getComputedStyle(danger).borderTopWidth).toBe("3px");
    expect(danger.querySelector("h4")?.textContent).toBe("! delete this financial log");
    const del = danger.querySelector<HTMLElement>(".Button--danger")!;
    expect(del.textContent).toBe("delete…");
    expect(getComputedStyle(del).borderTopWidth).toBe("3px");
    await v.sizes("manage log sheet");
  });

  it("wide: the confirm step in a 450px box", async () => {
    await page.viewport(1440, 900);
    v.render(modal);
    await v.settled();
    act(() => document.querySelector<HTMLElement>(".LogActions__danger .Button--danger")!.click());
    await v.settled();
    expect(document.querySelector(".Modal__title")?.textContent).toBe("delete financial log");
    expect(document.querySelector(".LogActions__confirm .Field__box")).not.toBeNull();
    await v.snapshot("delete log wide");
  });

  // Who can see a social log: three radio rows for its creator, the chosen one inverted.
  it("phone: a social log's creator choosing who can see it", async () => {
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
    expect(section.querySelector("h4")?.textContent).toBe("who can see it");
    const rows = section.querySelectorAll(".RadioRows__row");
    expect(rows).toHaveLength(3);
    expect(rows[2].classList.contains("RadioRows__row--chosen")).toBe(true);
    const link = document.querySelector(".LogActions__inviteLink")!;
    expect(link.querySelector("input")?.value).toContain("/join/");
    expect(link.textContent).toContain("reset link");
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
    expect(section.querySelector(".RadioRows")).toBeNull();
    expect(section.textContent).toContain("Only the log's creator can change this.");
    // Any member can share the link; only the creator can reset it.
    const link = document.querySelector(".LogActions__inviteLink")!;
    expect(link.querySelector("input")).not.toBeNull();
    expect(link.textContent).not.toContain("reset link");
    await v.snapshot("manage social log visibility member");
  });

  // Leaving a shared log: its own danger section above delete, a hairline between them.
  const shared = (
    <LogActionsModal
      isOpen
      onClose={() => {}}
      logId="g1"
      logTitle="household"
      kind="financial"
      creatorUid="uid-1"
      memberIds={["doc-1", "doc-2"]}
    />
  );

  it("phone: a shared log's creator sees leave above delete", async () => {
    await page.viewport(390, 844);
    v.render(shared);
    await v.settled();
    const [leave, del] = Array.from(document.querySelectorAll(".LogActions__danger"));
    expect(leave.querySelector("h4")?.textContent).toBe("! leave this financial log");
    expect(getComputedStyle(leave).borderTopWidth).toBe("3px");
    expect(getComputedStyle(del).borderTopWidth).toBe("1px");
    await v.sizes("manage shared log leave");
  });

  it("phone: the leave confirm names who takes over", async () => {
    await page.viewport(390, 844);
    v.render(shared);
    await v.settled();
    act(() => document.querySelector<HTMLElement>(".LogActions__danger .Button--danger")!.click());
    await v.settled();
    expect(document.querySelector(".Modal__title")?.textContent).toBe("leave financial log");
    expect(document.body.textContent).toContain("mika becomes its creator");
    await v.sizes("leave log confirm");
  });
});
