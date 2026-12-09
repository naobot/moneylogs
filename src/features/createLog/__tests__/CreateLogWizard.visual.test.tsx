import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";
import { MemoryRouter, Route, Routes } from "react-router-dom";

// The create-log wizard and the invite sheet (S9), with their data mocked.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "doc-1",
      userId: "uid-1",
      displayName: "Nao",
      timezone: "Asia/Tokyo",
      personalLedgerId: "personal-uid-1",
      tutorials: { sublogIntro: { seconds: 1 } },
    },
  }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: () => ({
    ledgers: [{ id: "personal-uid-1", title: "household", memberUids: ["uid-1"], categories: [] }],
  }),
}));
vi.mock("@/features/invites/logInvites", () => ({
  inviteFriendsToLog: async () => ({ invited: [] }),
}));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({
    confirmed: true,
    ensureConfirmed: async () => true,
    showConfirmEmail: () => {},
  }),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: ["mika", "ken", "sora", "yuki"], isLoading: false }),
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useGetLedger", () => ({
  useGetLedger: (id?: string) => ({
    ledger: id ? { id: "personal-uid-1", title: "household" } : undefined,
  }),
}));
vi.mock("@/hooks/useLedgerQuery", () => ({
  useLedgerQuery: () => ({ createLedger: { mutate: async () => "x", isLoading: false } }),
}));
vi.mock("@/hooks/useLogGroupQuery", () => ({
  useLogGroupQuery: () => ({ addNewLogGroup: { mutate: async () => "x", isLoading: false } }),
}));

import { CreateLogWizard } from "../CreateLogWizard";
import InviteSheet from "@/features/invites/InviteSheet";
import { useVisualHarness } from "@/test/visual";

const PHONE = { width: 390, height: 844 };
const NOW = new Date("2026-11-30T10:00:00");

describe("create log wizard (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const wizard = () => (
    <MemoryRouter initialEntries={["/create"]}>
      <Routes>
        <Route path="/create" element={<CreateLogWizard />} />
      </Routes>
    </MemoryRouter>
  );
  const button = (text: string) =>
    [...v.container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === text,
    )!;
  const click = (el: Element) => act(() => (el as HTMLElement).click());
  const type = (label: string, value: string) => {
    const input = [...v.container.querySelectorAll(".Field")]
      .find((f) => f.querySelector(".Field__label")?.textContent === label)!
      .querySelector("input")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const pickType = (n: 1 | 2) =>
    click(v.container.querySelector(`[aria-label="Log type"] [role="radio"]:nth-child(${n})`)!);

  // A financial log starts just for you (1 member), so there's no friends step.
  it("phone: the type step, financial picked, five steps", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    v.render(<div style={{ height: PHONE.height }}>{wizard()}</div>);
    pickType(2);
    await v.settled();
    expect(v.container.querySelectorAll(".Steps__step")).toHaveLength(5);
    expect(v.container.querySelector(".ChoiceCard--chosen")?.textContent).toContain(
      "(•) financial",
    );
    expect(v.container.querySelector(".TitleBar")?.textContent).toContain("new log");
    await v.sizes("create log type");
  });

  it("phone: the dates step, starts and ends, how long it runs", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    v.render(<div style={{ height: PHONE.height }}>{wizard()}</div>);
    pickType(1);
    click(button("next"));
    type("title", "trip to osaka");
    click(button("next"));
    type("date", "2026-12-04");
    await v.settled();
    expect(v.container.querySelector(".CreateLogWizard__runs")?.textContent).toContain("runs");
    await v.snapshot("create log dates");
  });

  it("phone: the friends step, [x] rows with spots left", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    v.render(<div style={{ height: PHONE.height }}>{wizard()}</div>);
    pickType(1);
    click(button("next"));
    type("title", "trip to osaka");
    type("up to how many people, you included", "6");
    click(button("next"));
    click(button("next"));
    click(v.container.querySelector('[aria-label="invite mika"]')!);
    click(v.container.querySelector('[aria-label="invite ken"]')!);
    await v.settled();
    expect(v.container.querySelector(".CreateLogWizard__aside")?.textContent).toBe(
      "2 picked · 3 spots left",
    );
    expect(button("next · review")).toBeDefined();
    await v.snapshot("create log friends");
  });

  it("phone: the invite sheet", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    v.render(
      <MemoryRouter>
        <InviteSheet
          isOpen
          onClose={() => {}}
          logId="g1"
          logKind="social"
          logTitle="trip to osaka"
          memberIds={["mika"]}
          spotsLeft={1}
          url="https://moneylogs.app/g/8fK2qT/invite"
          linkNotes={<p>Send it to those you want to invite to post in this log group.</p>}
        />
      </MemoryRouter>,
    );
    act(() => document.querySelector<HTMLElement>('[aria-label="invite sora"]')!.click());
    await v.settled();
    expect(
      [...document.querySelectorAll("button")].find((b) => b.textContent === "invite 1"),
    ).toBeDefined();
    await v.sizes("invite sheet");
  });
});
