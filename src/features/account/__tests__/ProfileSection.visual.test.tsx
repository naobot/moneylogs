import { describe, it, expect, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";

// /me → profile, as the page lays it out: the section nav beside the pane on wide screens.
const { updateUserProfile, state } = vi.hoisted(() => ({
  updateUserProfile: async (_data: Record<string, unknown>) => undefined,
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
      displayLocation: "Kyoto",
      defaultCurrency: "JPY",
      currencies: ["JPY", "CAD", "THB"],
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
vi.mock("@/features/account/avatar/AvatarEditorModal", () => ({ default: () => null }));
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

vi.mock("@/config/firebase-config", () => ({ auth: {}, db: {}, storage: {}, functions: {} }));

import { ProfileSection } from "@/features/account/ProfileSection";
import { SettingsLayout } from "@/pages/me/SettingsLayout";
import { useVisualHarness } from "@/test/visual";
import "@/pages/me/me.scss";

const DESKTOP = { width: 1440, height: 900 };

/** The avatar and the profile link's box. */
const identity = (root: HTMLElement) => ({
  avatar: root.querySelector(".UserSettings__avatar")!.getBoundingClientRect(),
  link: root.querySelector(".UserSettings__profileLink")!.getBoundingClientRect(),
});

/** How far the page body scrolls sideways (it shouldn't). */
const sideways = (root: HTMLElement) => {
  const content = root.querySelector<HTMLElement>(".Content")!;
  return content.scrollWidth - content.clientWidth;
};

describe("ProfileSection (visual)", () => {
  const v = useVisualHarness();

  const render = () =>
    v.render(
      <div className="Content" data-text="roomy">
        <MemoryRouter initialEntries={["/me#profile"]}>
          <SettingsLayout
            sections={[
              {
                id: "profile",
                title: "profile",
                summary: "nao · kyoto",
                content: <ProfileSection />,
              },
            ]}
          />
        </MemoryRouter>
      </div>,
    );

  it("wide: the profile link beside the avatar, the currencies side by side", async () => {
    await v.viewport(DESKTOP);
    render();
    await v.settled();
    const select = v.container.querySelector(".ProfileCurrencies .Field")!.getBoundingClientRect();
    const list = v.container
      .querySelector(".ProfileCurrencies .CurrencyList")!
      .getBoundingClientRect();
    expect(list.left).toBeGreaterThan(select.right);
    expect(Math.abs(list.top - select.top)).toBeLessThan(2);
    const { avatar, link } = identity(v.container);
    expect(link.left).toBeGreaterThan(avatar.right);
    expect(Math.abs(link.top - avatar.top)).toBeLessThan(2);
    expect(sideways(v.container)).toBe(0);
    await v.snapshot("profile currencies wide");
  });

  it("phone: stacked, with room before my other currencies, and no sideways scroll", async () => {
    render();
    await v.settled();
    const select = v.container.querySelector(".ProfileCurrencies .Field")!.getBoundingClientRect();
    const list = v.container
      .querySelector(".ProfileCurrencies .CurrencyList")!
      .getBoundingClientRect();
    expect(list.top - select.bottom).toBeGreaterThanOrEqual(16);
    // No room for the link beside the avatar: it wraps under it.
    const { avatar, link } = identity(v.container);
    expect(link.top).toBeGreaterThan(avatar.bottom);
    // The rows' × used to hang 12px past the row, past the page's padding.
    expect(sideways(v.container)).toBe(0);
    await v.sizes("profile currencies");
  });

  it("tablet: the place input stays inside its box (it hung 5px past and /me scrolled sideways)", async () => {
    await v.viewport({ width: 1024, height: 768 });
    render();
    await v.settled();
    const combo = v.container.querySelector(".PlacePicker__combo")!.getBoundingClientRect();
    const input = v.container.querySelector(".PlacePicker__combo input")!.getBoundingClientRect();
    expect(input.right).toBeLessThanOrEqual(combo.right + 0.5);
    expect(sideways(v.container)).toBe(0);
  });
});
