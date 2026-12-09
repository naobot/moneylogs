import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const archive = vi.fn(async () => {});
const unarchive = vi.fn(async () => {});
const showToast = vi.fn();
let archivedLogs: Record<string, unknown> = {};

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-1", userId: "uid-1", archivedLogs, logTracking } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast }) }));
// Hoisted: the modal creates its callable at import time.
const { deleteCall, leaveCall, navigate } = vi.hoisted(() => ({
  deleteCall: vi.fn(async () => ({ data: { deleted: true } })),
  leaveCall: vi.fn(async () => ({ data: { left: true } })),
  navigate: vi.fn(),
}));
vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) =>
    name === "leaveLog" ? leaveCall : deleteCall,
}));
vi.mock("@/hooks/useProfiles", () => ({
  useProfile: (id?: string) => ({
    profile: id ? { id, displayName: `name of ${id}` } : null,
    isLoading: false,
  }),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
const setTracked = vi.fn(
  async (_args: { userId: string; logId: string; tracked: boolean; archived: boolean }) => {},
);
let logTracking: Record<string, boolean> | undefined;
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({
    archiveLog: { mutate: archive, isLoading: false },
    unarchiveLog: { mutate: unarchive, isLoading: false },
    setLogTracked: { mutate: setTracked, isLoading: false },
  }),
}));

const renameLedger = vi.fn<(args: { ledgerId: string; title: string }) => Promise<boolean>>(
  async () => true,
);
const renameGroup = vi.fn<(args: { groupId: string; title: string }) => Promise<boolean>>(
  async () => true,
);
vi.mock("@/hooks/useLedgerQuery", () => ({
  useLedgerQuery: () => ({ updateLedgerTitle: { mutate: renameLedger, isLoading: false } }),
}));
const setVisibility = vi.fn(async () => true);
vi.mock("@/hooks/useLogGroupQuery", () => ({
  useLogGroupQuery: () => ({
    updateLogGroupTitle: { mutate: renameGroup, isLoading: false },
    updateLogGroupVisibility: { mutate: setVisibility, isLoading: false },
  }),
}));
const { copyText } = vi.hoisted(() => ({ copyText: vi.fn(async (_text: string) => true) }));
vi.mock("@/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform")>()),
  copyText,
}));

import LogActionsModal from "@/features/logActions/LogActionsModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("LogActionsModal", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = vi.fn();

  beforeEach(() => {
    archive.mockClear();
    unarchive.mockClear();
    onClose.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  const render = (creatorUid?: string) =>
    act(() =>
      root.render(
        <LogActionsModal
          isOpen
          onClose={onClose}
          logId="g1"
          logTitle="Tokyo"
          kind="social"
          creatorUid={creatorUid}
        />,
      ),
    );
  const button = (text: string) =>
    Array.from(document.querySelectorAll("button")).find((b) => b.textContent === text);
  /** One of Manage's leave / delete rows, by its first word. */
  const exit = (verb: "leave" | "delete") =>
    Array.from(document.querySelectorAll<HTMLButtonElement>(".LogActions__exit")).find((b) =>
      b.textContent!.startsWith(verb),
    );
  const archiveSwitch = () =>
    document.querySelector<HTMLButtonElement>(".LogActions__archive [role=switch]")!;

  it("names the log at the top, in its own case, with what it is and where you stand", () => {
    archivedLogs = {};
    act(() =>
      root.render(
        <LogActionsModal
          isOpen
          onClose={onClose}
          logId="g1"
          logTitle="Tokyo"
          kind="social"
          creatorUid="uid-1"
          memberIds={["doc-1", "doc-2", "doc-3"]}
        />,
      ),
    );
    expect(document.querySelector(".Modal__title")!.textContent).toBe("manage log group");
    const name = document.querySelector(".LogActions__name")!;
    expect(name.textContent).toBe("Tokyo");
    expect(name.classList.contains("keep-case")).toBe(true);
    expect(document.querySelector(".LogActions__meta")!.textContent).toBe(
      "log group · 3 members · you started it",
    );
  });

  it("shows log-specific settings when given", () => {
    archivedLogs = {};
    act(() =>
      root.render(
        <LogActionsModal
          isOpen
          onClose={onClose}
          logId="l1"
          logTitle="Trip"
          kind="financial"
          settings={<section className="LogActions__section">currency here</section>}
        />,
      ),
    );
    expect(document.body.textContent).toContain("currency here");
  });

  it("archives for the current user only", async () => {
    archivedLogs = {};
    render();
    expect(document.body.textContent).toContain("Archives it for you only");
    expect(archiveSwitch().getAttribute("aria-checked")).toBe("false");
    await act(async () => archiveSwitch().click());
    expect(archive).toHaveBeenCalledWith({ userId: "doc-1", logId: "g1", clearTracked: false });
    expect(unarchive).not.toHaveBeenCalled();
    // A switch saves in place: Manage stays open.
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers unarchive when already archived", async () => {
    archivedLogs = { g1: null };
    render();
    expect(archiveSwitch().getAttribute("aria-checked")).toBe("true");
    await act(async () => archiveSwitch().click());
    expect(unarchive).toHaveBeenCalledWith({ userId: "doc-1", logId: "g1" });
  });

  it("keeps the modal open with an error if the write fails", async () => {
    archivedLogs = {};
    archive.mockRejectedValueOnce(new Error("offline"));
    render();
    await act(async () => archiveSwitch().click());
    expect(document.body.textContent).toContain("Couldn't update that");
    expect(onClose).not.toHaveBeenCalled();
  });

  describe("tracked", () => {
    const renderKind = (kind: "financial" | "social") =>
      act(() =>
        root.render(
          <LogActionsModal isOpen onClose={onClose} logId="l1" logTitle="Trip" kind={kind} />,
        ),
      );
    const trackedSwitch = () =>
      document.querySelector<HTMLButtonElement>(".LogActions__tracked [role=switch]");

    beforeEach(() => {
      archivedLogs = {};
      logTracking = undefined;
      setTracked.mockClear();
      showToast.mockClear();
    });

    it("is offered for financial logs only, on until turned off", () => {
      renderKind("social");
      expect(trackedSwitch()).toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      renderKind("financial");
      expect(trackedSwitch()!.getAttribute("aria-checked")).toBe("true");
      expect(document.body.textContent).toContain("counts in your year in review");
    });

    it("untracks for this user only, and says what that means", async () => {
      renderKind("financial");
      await act(async () => trackedSwitch()!.click());
      expect(setTracked).toHaveBeenCalledWith({
        userId: "doc-1",
        logId: "l1",
        tracked: false,
        archived: false,
      });
      expect(showToast).toHaveBeenCalledWith("Untracked Trip", "success");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("says an archived log is untracked by default, and can be turned back on", async () => {
      archivedLogs = { l1: null };
      renderKind("financial");
      expect(trackedSwitch()!.getAttribute("aria-checked")).toBe("false");
      expect(document.body.textContent).toContain("Archived logs are untracked");
      await act(async () => trackedSwitch()!.click());
      expect(setTracked).toHaveBeenCalledWith({
        userId: "doc-1",
        logId: "l1",
        tracked: true,
        archived: true,
      });
    });

    it("archiving a financial log says it untracks it, and drops a choice to track it", async () => {
      logTracking = { l1: true };
      renderKind("financial");
      expect(document.body.textContent).toContain("and untracks it");
      await act(async () =>
        document.querySelector<HTMLButtonElement>(".LogActions__archive [role=switch]")!.click(),
      );
      expect(archive).toHaveBeenCalledWith({ userId: "doc-1", logId: "l1", clearTracked: true });
    });

    it("tracks an untracked log again", async () => {
      logTracking = { l1: false };
      renderKind("financial");
      expect(trackedSwitch()!.getAttribute("aria-checked")).toBe("false");
      expect(document.body.textContent).toContain("your year in review skips it");
      await act(async () => trackedSwitch()!.click());
      expect(setTracked).toHaveBeenCalledWith({
        userId: "doc-1",
        logId: "l1",
        tracked: true,
        archived: false,
      });
    });
  });

  describe("invite people", () => {
    const onInvite = vi.fn();
    const renderLedger = (invite?: () => void) =>
      act(() =>
        root.render(
          <LogActionsModal
            isOpen
            onClose={onClose}
            logId="l1"
            logTitle="Trip"
            kind="financial"
            creatorUid="uid-1"
            memberIds={["doc-1", "doc-2"]}
            onInvite={invite}
          />,
        ),
      );

    beforeEach(() => {
      archivedLogs = {};
      onInvite.mockClear();
    });

    it("sits under a financial log's name and opens the invite sheet", () => {
      renderLedger(onInvite);
      const invite = button("invite people")!;
      expect(invite.closest(".LogActions__identity")).not.toBeNull();
      act(() => invite.click());
      expect(onInvite).toHaveBeenCalled();
    });

    it("isn't offered when the log has no room (no onInvite)", () => {
      renderLedger(undefined);
      expect(button("invite people")).toBeUndefined();
    });
  });

  describe("who can read it", () => {
    const onInvite = vi.fn();
    const renderSocial = (visibility: "link" | "signed_in" | "members", creatorUid = "uid-1") =>
      act(() =>
        root.render(
          <LogActionsModal
            isOpen
            onClose={onClose}
            logId="g1"
            logTitle="Tokyo"
            kind="social"
            creatorUid={creatorUid}
            visibility={visibility}
            onInvite={onInvite}
          />,
        ),
      );
    const marks = () =>
      Array.from(document.querySelectorAll(".LogActions__audience .LogActions__mark")).map(
        (m) => m.textContent,
      );

    beforeEach(() => {
      archivedLogs = {};
      setVisibility.mockClear();
      copyText.mockClear();
      onInvite.mockClear();
    });

    it("ticks each audience the setting lets in, narrowest first", () => {
      renderSocial("members");
      expect(marks()).toEqual(["✓", "×", "×"]);
      act(() => root.unmount());
      root = createRoot(container);
      renderSocial("signed_in");
      expect(marks()).toEqual(["✓", "✓", "×"]);
      act(() => root.unmount());
      root = createRoot(container);
      renderSocial("link");
      expect(marks()).toEqual(["✓", "✓", "✓"]);
    });

    it("lets the creator pick, and saves at once", async () => {
      renderSocial("members");
      await act(async () => button("anyone")!.click());
      expect(setVisibility).toHaveBeenCalledWith({ groupId: "g1", visibility: "link" });
    });

    it("shows other members the setting without the pick", () => {
      renderSocial("signed_in", "someone-else");
      expect(button("anyone")).toBeUndefined();
      expect(document.body.textContent).toContain("Only the log's creator can change this.");
    });

    it("offers no join link: invites go through the invite sheet", () => {
      renderSocial("link");
      expect(document.body.textContent).not.toContain("/join/");
      act(() => button("invite people")!.click());
      expect(onInvite).toHaveBeenCalled();
    });

    it("copies the log's own address, but not when only members can read it", async () => {
      renderSocial("signed_in");
      await act(async () => button("copy its address")!.click());
      expect(copyText.mock.calls[0][0]).toMatch(/\/g\/g1$/);
      expect(showToast).toHaveBeenCalledWith("Address copied", "success");
      act(() => root.unmount());
      root = createRoot(container);
      renderSocial("members");
      expect(button("copy its address")).toBeUndefined();
    });
  });

  describe("rename", () => {
    const nameInput = () =>
      document.querySelector("input[aria-label='log name']") as HTMLInputElement | null;
    const type = (value: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
      act(() => {
        descriptor.set?.call(nameInput(), value);
        nameInput()!.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    beforeEach(() => {
      archivedLogs = {};
      renameLedger.mockClear();
      renameGroup.mockClear();
      showToast.mockClear();
    });

    const startRename = () => act(() => button("rename")!.click());

    it("is offered only to the log's creator", () => {
      render("someone-else");
      expect(button("rename")).toBeUndefined();
      act(() => root.unmount());
      root = createRoot(container);
      render(undefined);
      expect(button("rename")).toBeUndefined();
    });

    it("turns the name into a field in place, and back without saving", () => {
      render("uid-1");
      expect(nameInput()).toBeNull();
      startRename();
      type("Kyoto");
      act(() => button("keep the name")!.click());
      expect(nameInput()).toBeNull();
      expect(document.querySelector(".LogActions__name")!.textContent).toBe("Tokyo");
      expect(renameGroup).not.toHaveBeenCalled();
    });

    it("starts with the current name and saves only a changed, valid one", () => {
      render("uid-1");
      startRename();
      expect(nameInput()!.value).toBe("Tokyo");
      expect(button("save")!.disabled).toBe(true);
      type("   ");
      expect(button("save")!.disabled).toBe(true);
      expect(document.body.textContent).toContain("A log needs a name.");
      type("Tokyo ");
      expect(button("save")!.disabled).toBe(true);
      type("Kyoto");
      expect(button("save")!.disabled).toBe(false);
    });

    it("renames a social log through the group mutation, trimmed", async () => {
      render("uid-1");
      startRename();
      type("  Kyoto ");
      await act(async () => button("save")!.click());
      expect(renameGroup).toHaveBeenCalledWith({ groupId: "g1", title: "Kyoto" });
      expect(renameLedger).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledWith("Renamed to Kyoto", "success");
    });

    it("renames a financial log through the ledger mutation", async () => {
      act(() =>
        root.render(
          <LogActionsModal
            isOpen
            onClose={onClose}
            logId="l1"
            logTitle="Trip"
            kind="financial"
            creatorUid="uid-1"
          />,
        ),
      );
      startRename();
      type("Groceries");
      await act(async () => button("save")!.click());
      expect(renameLedger).toHaveBeenCalledWith({ ledgerId: "l1", title: "Groceries" });
      expect(renameGroup).not.toHaveBeenCalled();
    });

    it("keeps the typed name with an error if the write fails", async () => {
      renameGroup.mockRejectedValueOnce(new Error("offline"));
      render("uid-1");
      startRename();
      type("Kyoto");
      await act(async () => button("save")!.click());
      expect(document.body.textContent).toContain("Couldn't rename the log");
      expect(nameInput()!.value).toBe("Kyoto");
    });
  });

  describe("delete", () => {
    const confirmInput = () =>
      document.querySelector(".LogActions__confirm input") as HTMLInputElement;
    // Manage's "delete this log group" row, then the confirmation's "delete log group".
    const deleteButton = () => (exit("delete") ?? button("delete log group"))!;
    const type = (value: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
      act(() => {
        descriptor.set?.call(confirmInput(), value);
        confirmInput().dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    /** Step one: the Manage modal's button, which opens the confirmation. */
    const startDelete = () => act(() => deleteButton().click());

    beforeEach(() => {
      archivedLogs = {};
      deleteCall.mockClear();
      navigate.mockClear();
    });

    it("is hidden from members who didn't create the log, and when the creator is unknown", () => {
      render("someone-else");
      expect(document.body.textContent).not.toContain("delete this log group");
      act(() => root.unmount());
      root = createRoot(container);
      render(undefined);
      expect(document.body.textContent).not.toContain("delete this log group");
    });

    it("says in one line that it affects everyone, with no field to type in yet", () => {
      render("uid-1");
      expect(deleteButton().textContent).toContain("Gone for everyone in it");
      expect(deleteButton().textContent).toContain("Can't be undone");
      expect(deleteButton().disabled).toBe(false);
      expect(confirmInput()).toBeNull();
    });

    it("names the whole blast radius on the confirmation", () => {
      render("uid-1");
      startDelete();
      expect(document.body.textContent).toContain("every post, comment and uploaded image");
      expect(document.body.textContent).toContain("achievements");
    });

    it("goes back to Manage from the header's ‹ too", () => {
      render("uid-1");
      startDelete();
      act(() => document.querySelector<HTMLButtonElement>(".Modal__back")!.click());
      expect(document.body.textContent).toContain("hide from my lists");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("asks for the title in a second modal, which replaces Manage", () => {
      render("uid-1");
      startDelete();
      expect(document.body.textContent).toContain("Delete Tokyo? This can't be undone.");
      expect(document.body.textContent).not.toContain("hide from my lists");
      expect(deleteButton().disabled).toBe(true);
      type("Toky");
      expect(deleteButton().disabled).toBe(true);
      type("tokyo ");
      expect(deleteButton().disabled).toBe(false);
      expect(deleteCall).not.toHaveBeenCalled();
    });

    it("goes back to Manage, cleared, without deleting", () => {
      render("uid-1");
      startDelete();
      type("Tokyo");
      act(() => button("back")!.click());
      expect(document.body.textContent).toContain("hide from my lists");
      expect(onClose).not.toHaveBeenCalled();
      startDelete();
      expect(confirmInput().value).toBe("");
      expect(deleteCall).not.toHaveBeenCalled();
    });

    it("leaves altogether from the confirmation's ×, without deleting", () => {
      render("uid-1");
      startDelete();
      type("Tokyo");
      act(() => document.querySelector<HTMLButtonElement>(".Modal__button--close")!.click());
      expect(onClose).toHaveBeenCalled();
      expect(deleteCall).not.toHaveBeenCalled();
    });

    it("starts at Manage again after being closed and reopened", () => {
      render("uid-1");
      startDelete();
      act(() =>
        root.render(
          <LogActionsModal
            isOpen={false}
            onClose={onClose}
            logId="g1"
            logTitle="Tokyo"
            kind="social"
            creatorUid="uid-1"
          />,
        ),
      );
      render("uid-1");
      expect(document.body.textContent).toContain("hide from my lists");
      expect(confirmInput()).toBeNull();
    });

    it("calls the function, then goes home", async () => {
      render("uid-1");
      startDelete();
      type("Tokyo");
      await act(async () => deleteButton().click());
      expect(deleteCall).toHaveBeenCalledWith({ kind: "social", id: "g1" });
      expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    });

    it("calls onDeleted instead of going home when managed from a list", async () => {
      const onDeleted = vi.fn();
      act(() =>
        root.render(
          <LogActionsModal
            isOpen
            onClose={onClose}
            onDeleted={onDeleted}
            logId="g1"
            logTitle="Tokyo"
            kind="social"
            creatorUid="uid-1"
          />,
        ),
      );
      startDelete();
      type("Tokyo");
      await act(async () => deleteButton().click());
      expect(deleteCall).toHaveBeenCalledWith({ kind: "social", id: "g1" });
      expect(onDeleted).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it("explains a refusal and stays put", async () => {
      const { FirebaseError } = await import("firebase/app");
      deleteCall.mockRejectedValueOnce(new FirebaseError("functions/permission-denied", "no"));
      render("uid-1");
      startDelete();
      type("Tokyo");
      await act(async () => deleteButton().click());
      expect(document.body.textContent).toContain("Only the person who created this log");
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe("leave", () => {
    const renderLeave = (
      props: Partial<{
        creatorUid: string;
        memberIds: string[];
        logId: string;
        onLeft: () => void;
      }>,
      kind: "social" | "financial" = "social",
    ) =>
      act(() =>
        root.render(
          <LogActionsModal
            isOpen
            onClose={onClose}
            logId={props.logId ?? "g1"}
            logTitle="Tokyo"
            kind={kind}
            creatorUid={props.creatorUid}
            memberIds={props.memberIds}
            onLeft={props.onLeft}
          />,
        ),
      );
    const startLeave = () => act(() => exit("leave")!.click());
    const confirmLeave = () =>
      act(async () => button("leave log group")!.click() as unknown as Promise<void>);

    beforeEach(() => {
      archivedLogs = {};
      leaveCall.mockClear();
      navigate.mockClear();
    });

    it("is offered to a member of a shared log", () => {
      renderLeave({ creatorUid: "uid-9", memberIds: ["doc-2", "doc-1"] });
      expect(document.body.textContent).toContain("leave this log group");
      expect(document.body.textContent).not.toContain("Someone else becomes its creator");
    });

    it("isn't offered to the last member, nor without member ids", () => {
      renderLeave({ creatorUid: "uid-1", memberIds: ["doc-1"] });
      expect(exit("leave")).toBeUndefined();
      renderLeave({ creatorUid: "uid-1" });
      expect(exit("leave")).toBeUndefined();
    });

    it("isn't offered on the personal ledger, even when shared", () => {
      renderLeave(
        { creatorUid: "uid-1", memberIds: ["doc-1", "doc-2"], logId: "personal-uid-1" },
        "financial",
      );
      expect(exit("leave")).toBeUndefined();
    });

    it("names who takes over when the creator of a social log leaves", () => {
      // Social logs list newest first: the longest-standing member is last.
      renderLeave({ creatorUid: "uid-1", memberIds: ["doc-new", "doc-1", "doc-old"] });
      expect(document.body.textContent).toContain("Someone else becomes its creator");
      startLeave();
      expect(document.body.textContent).toContain("name of doc-old becomes its creator");
      expect(leaveCall).not.toHaveBeenCalled();
    });

    it("hands a ledger to its first remaining member", () => {
      renderLeave({ creatorUid: "uid-1", memberIds: ["doc-1", "doc-old", "doc-new"] }, "financial");
      startLeave();
      expect(document.body.textContent).toContain("name of doc-old becomes its creator");
      expect(document.body.textContent).toContain("Your entries stay in it");
    });

    it("goes back to Manage without leaving", () => {
      renderLeave({ memberIds: ["doc-2", "doc-1"] });
      startLeave();
      act(() => button("back")!.click());
      expect(document.body.textContent).toContain("hide from my lists");
      expect(leaveCall).not.toHaveBeenCalled();
    });

    it("calls the function, then goes home", async () => {
      renderLeave({ memberIds: ["doc-2", "doc-1"] });
      startLeave();
      await confirmLeave();
      expect(leaveCall).toHaveBeenCalledWith({ kind: "social", id: "g1" });
      expect(showToast).toHaveBeenCalledWith("Left Tokyo", "success");
      expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    });

    it("calls onLeft instead when managed from a list", async () => {
      const onLeft = vi.fn();
      renderLeave({ memberIds: ["doc-2", "doc-1"], onLeft });
      startLeave();
      await confirmLeave();
      expect(onLeft).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it("explains a refusal and stays put", async () => {
      const { FirebaseError } = await import("firebase/app");
      leaveCall.mockRejectedValueOnce(new FirebaseError("functions/failed-precondition", "no"));
      renderLeave({ memberIds: ["doc-2", "doc-1"] });
      startLeave();
      await confirmLeave();
      expect(document.body.textContent).toContain("You're the only member left");
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});
