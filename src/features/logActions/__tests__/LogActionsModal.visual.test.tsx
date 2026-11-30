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
  useLogGroupQuery: () => ({ updateLogGroupTitle: { mutate: async () => true, isLoading: false } }),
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
});
