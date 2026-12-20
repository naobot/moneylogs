import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { act } from "react";
import dayjs from "@/utils/configuredDayjs";
import type { Ledger } from "@/types/ledger";

// S12: the buddy's find bubble, the reveal, the closer look and the gift sheet.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const stamp = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
const fixtures = vi.hoisted(() => ({
  finds: [] as unknown[],
}));

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "me", userId: "uid-me", timezone: "Asia/Tokyo" } }),
}));
vi.mock("@/hooks/useNow", () => ({ useNow: () => dayjs("2026-11-26T01:00:00Z") }));
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: () => ({ byMonth: {}, isSuccess: true }),
}));
vi.mock("@/hooks/useNoSpendDays", () => ({
  useNoSpendDays: () => ({ days: new Set(), isSuccess: true }),
}));
vi.mock("@/hooks/useLoggedDaysElsewhere", () => ({
  useLoggedDaysElsewhere: () => ({ days: new Map(), isLoading: false }),
}));
vi.mock("@/hooks/useMonthReview", () => ({
  useMonthReview: () => ({ state: null, isLoaded: true }),
  saveMonthReview: async () => {},
}));
vi.mock("../useUnseenFinds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../useUnseenFinds")>()),
  useUnseenFind: () => ({ id: "f9", item: "persimmon", ledgerId: "l1", seenAt: null }),
  useKnickKnackFinds: () => ({ data: fixtures.finds, isLoading: false }),
  markFindSeen: async () => {},
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: ["mika", "ken"], isLoading: false }),
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/features/account/confirmEmail/confirmEmailContext", () => ({
  useConfirmEmail: () => ({ ensureConfirmed: async () => true, showConfirmEmail: () => {} }),
}));

import { BudgetBuddy } from "../../BudgetBuddy";
import KnickKnackReveal from "../KnickKnackReveal";
import KnickKnackDetails from "../KnickKnackDetails";
import GiftModal from "@/features/gifts/GiftModal";
import GiftTeaser from "@/features/dashboard/GiftTeaser";
import { PHONE, useVisualHarness } from "@/test/visual";
import type { KnickKnackFind } from "../useUnseenFinds";

const WIDE = { width: 1440, height: 900 };
const noop = () => {};

const find = (item: string, extra: Partial<KnickKnackFind> = {}) =>
  ({ id: `f-${item}`, item, ledgerId: "l1", seenAt: null, ...extra }) as KnickKnackFind;

const ledger = {
  id: "l1",
  categories: [{ id: "food", name: "Food", order: 0 }],
  memberUids: ["u1"],
} as unknown as Pick<Ledger, "id" | "categories" | "memberUids">;

describe("knick-knack sheets (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    fixtures.finds = [1, 2, 3].map((n) =>
      find("acorn", { id: `a${n}`, seenAt: stamp(n) as KnickKnackFind["seenAt"] }),
    );
  });

  it("the buddy's ! and its bubble: a row that opens the find", async () => {
    await v.viewport(PHONE);
    v.render(
      <div style={{ display: "flex", justifyContent: "flex-end", padding: "40px 12px 200px" }}>
        <BudgetBuddy ledger={ledger} />
      </div>,
    );
    await v.settled();
    const buddy = v.container.querySelector<HTMLButtonElement>(".BudgetBuddy")!;
    // The ! box sits to the left of the face.
    const found = buddy.querySelector(".BudgetBuddy__found")!;
    expect(found.textContent).toBe("!");
    expect(found.nextElementSibling).toHaveClass("BudgetBuddy__face");
    act(() => buddy.click());
    await v.settled();
    const teaser = document.querySelector(".BuddyBubble__teaser")!;
    expect(teaser.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(document.querySelector(".BuddyBubble")).not.toHaveClass("Bubble--inverse");
    await v.sizes("buddy find bubble");
  });

  it("reveal: a find, with the buddy's line in a bubble and one more waiting", async () => {
    await v.viewport(PHONE);
    v.render(
      <KnickKnackReveal
        userDocId="me"
        find={find("persimmon")}
        remaining={1}
        onNext={noop}
        onClose={noop}
      />,
    );
    await v.settled();
    expect(document.querySelector(".KnickKnackReveal .Bubble")).not.toBeNull();
    await v.sizes("knick-knack reveal");
  });

  it("reveal: a gift, its line plain", async () => {
    await v.viewport(PHONE);
    v.render(
      <KnickKnackReveal
        userDocId="me"
        find={find("cherry_blossom", { source: "gift", giftedBy: "mika", ledgerId: null })}
        fromName="mika"
        onClose={noop}
      />,
    );
    await v.settled();
    expect(document.querySelector(".KnickKnackReveal .Bubble")).toBeNull();
    await v.sizes("knick-knack reveal gift");
  });

  it("a gift is waiting: the dashboard's pop-up, who from but not what", async () => {
    await v.viewport(PHONE);
    v.render(<GiftTeaser givers={["mika", "ken"]} count={3} onUnwrap={noop} onClose={noop} />);
    await v.settled();
    expect(document.querySelector(".GiftTeaser .Modal__button--close")).not.toBeNull();
    await v.sizes("gift waiting");
  });

  it("a gift is waiting on wide screens", async () => {
    await v.viewport(WIDE);
    v.render(<GiftTeaser givers={["mika"]} count={1} onUnwrap={noop} onClose={noop} />);
    await v.settled();
    await v.snapshot("gift waiting wide");
  });

  it("details: yours, with give one", async () => {
    await v.viewport(PHONE);
    v.render(<KnickKnackDetails item="acorn" count={3} onGive={noop} onClose={noop} />);
    await v.settled();
    await v.sizes("knick-knack details");
  });

  it("details: an achievement's, which stays with you", async () => {
    await v.viewport(PHONE);
    v.render(<KnickKnackDetails item="copper_coin" stays onClose={noop} />);
    await v.settled();
    await v.sizes("knick-knack details earned");
  });

  it("details: one you've had but given away", async () => {
    await v.viewport(PHONE);
    v.render(<KnickKnackDetails item="holly" hadOnce onClose={noop} />);
    await v.settled();
    await v.sizes("knick-knack details had once");
  });

  it("details on wide screens: art left, the quote beside it", async () => {
    await v.viewport(WIDE);
    v.render(<KnickKnackDetails item="acorn" count={3} onGive={noop} onClose={noop} />);
    await v.settled();
    expect(document.querySelector(".KnickKnackDetails__quote")).not.toBeNull();
    await v.snapshot("knick-knack details wide");
  });

  it("gift: the art, who it goes to, how many you keep", async () => {
    await v.viewport(PHONE);
    v.render(<GiftModal item="acorn" onClose={noop} />);
    await v.settled();
    expect(document.querySelector<HTMLButtonElement>(".GiftModal [role=combobox]")!.value).toBe(
      "mika",
    );
    expect(document.querySelector(".GiftModal__note")!.textContent).toBe("you'll keep 2.");
    // The chosen friend's avatar sits before their name, in the box and in the list.
    expect(document.querySelector(".GiftModal .SelectButton__icon .Avatar")).not.toBeNull();
    await v.sizes("gift sheet");
    act(() => document.querySelector<HTMLButtonElement>(".GiftModal [role=combobox]")!.click());
    await v.settled();
    const option = document.querySelector('[role=option][data-value="mika"]')!;
    expect(option.querySelector(".SelectList__icon .Avatar")).not.toBeNull();
    expect(option.textContent).toContain("mika");
    await v.sizes("gift sheet friends");
  });

  it("gift on wide screens", async () => {
    await v.viewport(WIDE);
    v.render(<GiftModal item="acorn" onClose={noop} />);
    await v.settled();
    await v.snapshot("gift sheet wide");
  });

  it("gift from a profile: pick what to give, achievement things put away", async () => {
    fixtures.finds = [
      ...fixtures.finds,
      find("persimmon", { id: "p1", seenAt: stamp(4) as KnickKnackFind["seenAt"] }),
      find("copper_coin", {
        id: "c1",
        source: "milestone",
        seenAt: stamp(5) as KnickKnackFind["seenAt"],
      }),
    ];
    await v.viewport(PHONE);
    v.render(<GiftModal toUserDocId="mika" onClose={noop} />);
    await v.settled();
    expect(document.querySelector(".Modal__header")!.textContent).toContain("A gift for mika");
    expect(document.querySelectorAll(".GiftModal__items .KnickKnack")).toHaveLength(3);
    expect(document.querySelector(".GiftModal__items .KnickKnack--disabled")).not.toBeNull();
    await v.sizes("gift picker");

    act(() => document.querySelector<HTMLButtonElement>(".GiftModal__items .KnickKnack")!.click());
    await v.settled();
    // To mika, not a dropdown; ‹ back to the rest.
    expect(document.querySelector(".GiftModal [role=combobox]")).toBeNull();
    expect(document.querySelector(".GiftModal__words")!.textContent).toContain("to mika");
    expect(document.querySelector(".GiftModal__to .Avatar")).not.toBeNull();
    expect(document.querySelector(".Modal__back")).not.toBeNull();
    await v.sizes("gift picker picked");
  });
});
