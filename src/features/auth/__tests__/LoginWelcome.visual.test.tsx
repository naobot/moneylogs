import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act, ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

// S10: the login page (log in and register) and the welcome wizard's steps.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("react-firebase-hooks/auth", () => ({ useAuthState: () => [null, false] }));
// Register shows what the password still needs (the real check asks Firebase).
vi.mock("@/features/auth/hooks/useValidatePassword", () => ({
  default: (password: string) => ({
    isValid: false,
    status: password
      ? { isValid: false, containsNumericCharacter: false, containsUppercaseLetter: false }
      : undefined,
  }),
}));
vi.mock("@/hooks/useRegisterNewUser", () => ({
  useRegisterNewUser: () => ({
    addNewUser: { mutate: async () => {} },
    addNewUserFn: async () => {},
  }),
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "doc-1",
      userId: "uid-1",
      displayName: "Nao",
      timezone: "Asia/Tokyo",
      timezonePlace: "Kyoto, Japan",
      displayLocation: "Kyoto",
      onboardingPending: true,
    },
  }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));
vi.mock("@/hooks/useLedgerQuery", () => ({ ensurePersonalLedger: async () => "p" }));
vi.mock("@/hooks/usePlaceIndex", async () => {
  const { buildPlaceIndex } = await import("@/utils/citySearch");
  const index = buildPlaceIndex(
    {
      v: 1,
      tz: ["Asia/Tokyo"],
      regions: ["Kyoto", "Tokyo"],
      countries: { JP: "Japan" },
      rows: [
        ["Kyoto", "JP", 0, 0],
        ["Tokyo", "JP", 1, 0],
      ],
    },
    [],
  );
  return { usePlaceIndex: () => ({ status: "ready", index }) };
});

import { Auth } from "@/pages/auth";
import { WelcomeWizard } from "@/features/onboarding/WelcomeWizard";
import { PHONE, useVisualHarness } from "@/test/visual";
import { searchAndChoose } from "@/test/select";

const WIDE = { width: 1440, height: 900 };

describe("login + welcome (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00+09:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // As Layout lays out a "roomy" page: the bounded .Content the page scrolls inside.
  const screen = (path: string, element: ReactNode, height: number) => (
    <div className="Content" data-text="roomy" style={{ height }}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={element} />
          <Route path="/welcome" element={element} />
        </Routes>
      </MemoryRouter>
    </div>
  );
  const button = (text: string) =>
    [...v.container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === text,
    )!;
  const type = (input: HTMLInputElement, value: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("phone: log in, the guest option at the bottom", async () => {
    await v.viewport(PHONE);
    v.render(screen("/login", <Auth />, PHONE.height));
    await v.settled();
    expect(v.container.querySelector(".Window")).toBeNull();
    expect(v.container.querySelector(".LoginPage__choice [aria-pressed='true']")?.textContent).toBe(
      "I have an account",
    );
    expect(button("forgot password")).toBeDefined();
    await v.sizes("login");
  });

  it("phone: register, with what the password still needs", async () => {
    await v.viewport(PHONE);
    v.render(screen("/login", <Auth />, PHONE.height));
    act(() => button("I'm a new user").click());
    type(v.container.querySelector<HTMLInputElement>("input[type=password]")!, "moneylog");
    await v.settled();
    expect(v.container.querySelector(".Field__hint")?.textContent).toBe(
      "Needs an uppercase letter and a number.",
    );
    await v.sizes("login register");
  });

  it("wide: log in, a phone-width column", async () => {
    await v.viewport(WIDE);
    v.render(screen("/login", <Auth />, WIDE.height - 120));
    await v.settled();
    expect(v.container.querySelector(".LoginPage")!.getBoundingClientRect().width).toBe(420);
    await v.snapshot("login wide");
  });

  it("phone: welcome, the name step", async () => {
    await v.viewport(PHONE);
    v.render(screen("/welcome", <WelcomeWizard />, PHONE.height));
    await v.settled();
    expect(v.container.querySelector(".TitleBar")?.textContent).toContain("welcome");
    await v.sizes("welcome name");
  });

  it("phone: welcome, the location step's listbox", async () => {
    await v.viewport(PHONE);
    v.render(screen("/welcome?step=1", <WelcomeWizard />, PHONE.height));
    type(v.container.querySelector<HTMLInputElement>(".PlacePicker__search input")!, "kyo");
    await v.settled();
    const chosen = v.container.querySelector(".PlacePicker__option--chosen");
    expect(chosen?.textContent).toContain("Kyoto, Japan");
    expect(chosen?.getAttribute("aria-selected")).toBe("true");
    await v.sizes("welcome location");
  });

  it("phone: welcome, the currency step with other currencies", async () => {
    await v.viewport(PHONE);
    v.render(screen("/welcome?step=3", <WelcomeWizard />, PHONE.height));
    const add = () => {
      const label = [...v.container.querySelectorAll("label")].find(
        (l) => l.textContent === "add a currency",
      )!;
      return v.container.querySelector<HTMLElement>(`[id="${label.htmlFor}"]`)!;
    };
    searchAndChoose(add(), "cad", "CAD");
    searchAndChoose(add(), "baht", "THB");
    // At rest: picking leaves focus on the control.
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    await v.settled();
    const rows = [...v.container.querySelectorAll(".CurrencyList__row")];
    expect(rows.map((r) => r.querySelector(".CurrencyList__code")?.textContent)).toEqual([
      "CAD",
      "THB",
    ]);
    // Code and name on the left, × at the right edge.
    const row = rows[0].getBoundingClientRect();
    const remove = rows[0].querySelector(".CurrencyList__remove")!.getBoundingClientRect();
    expect(row.right - remove.right).toBeLessThan(1);
    expect(remove.height).toBeGreaterThanOrEqual(44);
    await v.sizes("welcome currency");
  });

  it("phone: welcome, adding a currency opens to a blank search line", async () => {
    await v.viewport(PHONE);
    v.render(screen("/welcome?step=3", <WelcomeWizard />, PHONE.height));
    const label = [...v.container.querySelectorAll("label")].find(
      (l) => l.textContent === "add a currency",
    )!;
    const add = v.container.querySelector<HTMLElement>(`[id="${label.htmlFor}"]`)!;
    act(() => add.click());
    await v.settled();
    // No list of common ones: just the search line, ready to type in.
    expect(document.querySelectorAll('.SelectList [role="option"]')).toHaveLength(0);
    expect(document.activeElement).toBe(document.querySelector(".SelectList__search input"));
    await v.sizes("welcome add currency");
  });
});
