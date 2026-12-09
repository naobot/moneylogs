import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const { updateUserProfile, state } = vi.hoisted(() => ({
  updateUserProfile: vi.fn(async (_data: Record<string, unknown>) => undefined),
  state: {
    user: {
      id: "doc-1",
      userId: "uid-1",
      displayName: "nao",
      timezone: "Asia/Tokyo",
      timezonePlace: "Kyoto, Japan",
      placeCoords: { lat: 35, lon: 135.8 },
      placeCountry: "JP",
      placeKey: "Kyoto, Japan|Asia/Tokyo",
    } as Record<string, unknown>,
  },
}));

vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: state.user }) }));
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({ updateUserProfile: { mutate: updateUserProfile } }),
}));
vi.mock("@/hooks/useFirebase", () => ({
  useMutation: (fn: (data: unknown) => Promise<unknown>) => ({ mutate: fn, isLoading: false }),
}));
vi.mock("@/hooks/useLedgerQuery", () => ({ syncPersonalLedgerCurrency: async () => undefined }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/features/layout/components/CopyTextArea", () => ({ default: () => null }));
vi.mock("../avatar/AvatarEditorModal", () => ({ default: () => null }));
// A two-city list instead of the real ~1 MB one, and coordinates for its rows.
vi.mock("@/hooks/usePlaceIndex", async () => {
  const { buildPlaceIndex } = await import("@/utils/citySearch");
  const index = buildPlaceIndex(
    {
      v: 1,
      tz: ["Asia/Tokyo", "Europe/Paris"],
      regions: ["Kyoto", "Île-de-France"],
      countries: { JP: "Japan", FR: "France" },
      rows: [
        ["Kyoto", "JP", 0, 0],
        ["Paris", "FR", 1, 1],
      ],
    },
    [],
  );
  return { usePlaceIndex: () => ({ status: "ready", index }) };
});
vi.mock("@/data/city-coords.json", () => ({
  default: [
    [350, 1358],
    [489, 23],
  ],
}));

import { ProfileSection } from "@/features/account/ProfileSection";
import { choose, searchAndChoose } from "@/test/select";

describe("ProfileSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = () =>
    act(() =>
      root.render(
        <MemoryRouter>
          <ProfileSection />
        </MemoryRouter>,
      ),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const pickPlace = (typed: string, option: string) => {
    const named = Array.from(container.querySelectorAll("label, h3")).find(
      (el) => el.textContent?.toLowerCase() === "i'm based in",
    )!;
    const input = (
      named instanceof HTMLLabelElement
        ? container.querySelector(`[id="${named.htmlFor}"]`)
        : container.querySelector(`input[aria-labelledby="${named.id}"]`)
    ) as HTMLInputElement;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    act(() => {
      descriptor.set?.call(input, typed);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const li = Array.from(container.querySelectorAll<HTMLLIElement>("[role=option]")).find((el) =>
      el.textContent?.includes(option),
    );
    act(() => {
      li!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
  };
  const save = async () => {
    const button = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Set my user profile"),
    )!;
    await act(async () => button.click());
  };
  const lastSave = () => updateUserProfile.mock.calls.at(-1)![0];

  it("saves a picked city's coordinates with it", async () => {
    render();
    pickPlace("par", "Paris, France");
    await save();
    await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
    expect(lastSave()).toMatchObject({
      timezone: "Europe/Paris",
      timezonePlace: "Paris, France",
      placeFields: {
        placeCoords: { lat: 48.9, lon: 2.3 },
        placeCountry: "FR",
        placeKey: "Paris, France|Europe/Paris",
      },
    });
  });

  it("drops an unsaved pick when the profile reloads, so its coordinates don't stick", async () => {
    render();
    pickPlace("par", "Paris, France");
    // Something else saves the user doc (an avatar), and the form shows the saved place again.
    state.user = { ...state.user, avatar: ["x"] };
    render();
    await save();
    await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
    expect(lastSave()).toMatchObject({ timezone: "Asia/Tokyo", timezonePlace: "Kyoto, Japan" });
    expect(lastSave().placeFields).toBeUndefined();
  });
  describe("currencies", () => {
    const baseUser = state.user;
    afterEach(() => {
      state.user = baseUser;
    });

    const listed = () =>
      Array.from(container.querySelectorAll(".CurrencyList__code")).map((el) => el.textContent);
    const addSelect = () => {
      const label = Array.from(container.querySelectorAll("label")).find(
        (l) => l.textContent === "add a currency",
      )!;
      return container.querySelector<HTMLElement>(`[id="${label.htmlFor}"]`)!;
    };

    it("leaves an account that never set a list on the common ones when untouched", async () => {
      state.user = { ...baseUser, defaultCurrency: "CAD" };
      render();
      // What pickers offer now, besides the default.
      expect(listed()).toContain("JPY");
      await save();
      await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
      expect(lastSave().currencies).toBeUndefined();
    });

    it("saves added and removed currencies, the default first", async () => {
      state.user = { ...baseUser, defaultCurrency: "CAD", currencies: ["CAD", "JPY"] };
      render();
      expect(listed()).toEqual(["JPY"]);
      searchAndChoose(addSelect(), "baht", "THB");
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[aria-label="remove JPY"]')!.click(),
      );
      expect(listed()).toEqual(["THB"]);
      await save();
      await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
      expect(lastSave()).toMatchObject({ defaultCurrency: "CAD", currencies: ["CAD", "THB"] });
    });

    it("keeps the old default among the others when the default changes", async () => {
      state.user = { ...baseUser, defaultCurrency: "CAD", currencies: ["CAD", "JPY"] };
      render();
      choose(container.querySelector<HTMLElement>("#profile-default-currency")!, "JPY");
      expect(listed()).toEqual(["CAD"]);
      await save();
      await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
      // The saved list already holds both; the default comes first wherever it's read.
      expect(lastSave()).toMatchObject({ defaultCurrency: "JPY" });
      expect(lastSave().currencies).toBeUndefined();
      // A default you didn't use before: the saved one and the rest stay, removable.
      updateUserProfile.mockClear();
      choose(container.querySelector<HTMLElement>("#profile-default-currency")!, "USD");
      expect(listed()).toEqual(["CAD", "JPY"]);
      for (const code of ["CAD", "JPY"]) {
        await act(async () =>
          container.querySelector<HTMLButtonElement>(`[aria-label="remove ${code}"]`)!.click(),
        );
      }
      await save();
      await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
      expect(lastSave()).toMatchObject({ defaultCurrency: "USD", currencies: ["USD"] });
    });
  });
});

describe("ProfileSection and the weather switch", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("never turns it back on by saving the profile", async () => {
    state.user = { ...state.user, buddyLocal: false };
    act(() =>
      root.render(
        <MemoryRouter>
          <ProfileSection />
        </MemoryRouter>,
      ),
    );
    const button = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Set my user profile"),
    )!;
    await act(async () => button.click());
    await vi.waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
    expect(updateUserProfile.mock.calls.at(-1)![0].buddyLocal).toBeUndefined();
  });
});
