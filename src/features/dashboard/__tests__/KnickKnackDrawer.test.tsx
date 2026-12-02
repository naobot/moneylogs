import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  finds: [] as unknown[],
  isLoading: false,
  friends: [] as string[],
  markFindSeen: vi.fn((..._args: unknown[]) => Promise.resolve()),
  luck: null as string | null,
  everKept: undefined as string[] | undefined,
  // The side column (always open) unless a test says it's a phone.
  wide: true,
}));
vi.mock("@/hooks/useMediaQuery", () => ({
  default: () => state.wide,
  useMediaQuery: () => state.wide,
}));
vi.mock("@/features/ledger/buddy/knickknacks/luck", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/ledger/buddy/knickknacks/luck")>()),
  useLuck: () => state.luck,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "doc-1", userId: "uid-1", timezone: "UTC", knickKnacksKept: state.everKept },
  }),
}));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", () => ({
  useKnickKnackFinds: () => ({ data: state.finds, isLoading: state.isLoading }),
  markFindSeen: (...args: unknown[]) => state.markFindSeen(...args),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: state.friends }),
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  // Like the real hook: only the profiles asked for.
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(
      ids.includes("mina") ? [["mina", { id: "mina", displayName: "Mina", avatar: null }]] : [],
    ),
    isLoading: false,
  }),
}));
vi.mock("@/features/gifts/GiftModal", () => ({
  default: ({ item, toUserDocId }: { item: string; toUserDocId?: string }) => (
    <div className="mock-gift-modal">
      give {item} to {toUserDocId ?? "anyone"}
    </div>
  ),
}));

import { KnickKnackDrawer, KNICK_KNACK_HELP } from "../KnickKnackDrawer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ts = (ms: number) => ({ toMillis: () => ms });
const find = (id: string, item: string, seen: boolean, ledgerId = "l1") => ({
  id,
  item,
  ledgerId,
  foundAt: ts(Number(id.slice(1))),
  seenAt: seen ? ts(1) : null,
});

describe("KnickKnackDrawer", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.finds = [];
    state.isLoading = false;
    state.friends = [];
    state.luck = null;
    state.everKept = undefined;
    state.wide = true;
    localStorage.clear();
    state.markFindSeen.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll(".HelpTip__panel").forEach((el) => el.remove());
  });

  const render = (url = "/") =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <KnickKnackDrawer />
        </MemoryRouter>,
      ),
    );
  const alerts = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>(".KnickKnackDrawer__alert"));
  /** An alert's line, without its › and mark. */
  const text = (alert: Element) => alert.querySelector(".FreshNotice__text")?.textContent;
  const reveal = () => document.querySelector(".KnickKnackReveal");
  const revealButton = () => reveal()!.querySelector<HTMLButtonElement>(".Modal__footer button")!;

  it("starts open on phones, with how many are in it, and remembers it folded", () => {
    state.wide = false;
    state.finds = [find("f1", "acorn", true), find("f2", "pebble", true)];
    render();
    const toggle = container.querySelector<HTMLButtonElement>(".Disclosure__toggle")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toContain("knick-knack drawer");
    // How much of the catalog you've had, and the way to all of it, sit beside the toggle.
    const seeAll = container.querySelector(".Disclosure__aside .KnickKnackDrawer__seeAll")!;
    expect(seeAll.textContent).toMatch(/^2\/\d+see all$/);
    expect(seeAll.querySelector(".Icon")).not.toBeNull();
    expect(container.querySelector(".KnickKnackDrawer__items")).not.toBeNull();

    act(() => toggle.click());
    expect(container.querySelector(".KnickKnackDrawer__items")).toBeNull();
    expect(localStorage.getItem("ML__disclosures")).toContain('"home-knickknack-drawer":false');
  });

  /** The person folded the drawer on this device earlier. */
  const folded = () =>
    localStorage.setItem("ML__disclosures", JSON.stringify({ "home-knickknack-drawer": false }));

  it("keeps fresh news out of the fold on phones", () => {
    state.wide = false;
    state.finds = [find("f1", "acorn", false)];
    folded();
    render();
    expect(alerts()).toHaveLength(1);
    expect(container.querySelector(".KnickKnackDrawer__items")).toBeNull();
  });

  it("opens on phones when a link points at it", () => {
    state.wide = false;
    state.finds = [find("f1", "acorn", true)];
    folded();
    render("/#knickknacks");
    expect(container.querySelector(".KnickKnackDrawer__items")).not.toBeNull();
  });

  it("is there even when empty, with a note and a ? that says what it is in place", () => {
    render();
    expect(container.querySelector("#dashboard-drawer")!.textContent).toBe("knick-knack drawer");
    expect(container.querySelector(".KnickKnackDrawer__empty")).not.toBeNull();
    const help = container.querySelector<HTMLButtonElement>('[aria-label="About the drawer"]')!;
    expect(help).toHaveAttribute("aria-expanded", "false");
    act(() => help.click());
    expect(help).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(help.getAttribute("aria-controls")!)!.textContent).toBe(
      KNICK_KNACK_HELP,
    );
    act(() => help.click());
    expect(container.querySelector(".KnickKnackDrawer__help")).toBeNull();
  });

  it("shows your luck in words and on a five-step meter, once there is some", () => {
    render();
    expect(container.querySelector(".KnickKnackDrawer__luck")).toBeNull();
    state.luck = "pretty_lucky";
    render();
    const luck = container.querySelector(".KnickKnackDrawer__luck")!;
    expect(luck.querySelector("span:not([aria-hidden])")!.textContent).toBe("luck: pretty lucky");
    expect(luck.querySelector(".KnickKnackDrawer__meter")!.textContent).toBe("■■■■□");
  });

  it("holds back the empty note while loading", () => {
    state.isLoading = true;
    render();
    expect(container.querySelector(".KnickKnackDrawer__empty")).toBeNull();
  });

  it("shows each kept item once, with how many", () => {
    state.finds = [find("f1", "acorn", true), find("f2", "acorn", true), find("f3", "holly", true)];
    render();
    const items = Array.from(container.querySelectorAll(".KnickKnackDrawer__item"));
    expect(items.map((li) => li.querySelector("svg")!.getAttribute("aria-label"))).toEqual([
      "acorn",
      "holly",
    ]);
    expect(items[0].textContent).toContain("×2");
    expect(items[1].textContent).not.toContain("×");
    expect(container.querySelector(".KnickKnackDrawer__empty")).toBeNull();
  });

  it("shows one fresh alert for everything your buddy has to show, without revealing it", () => {
    state.finds = [find("f1", "tulip", false, "l9")];
    render();
    expect(alerts()).toHaveLength(1);
    expect(text(alerts()[0])).toBe("your budget buddy has something to show you");
    expect(alerts()[0].closest(".KnickKnackDrawer__alerts")).not.toBeNull();
    // A FreshNotice row: the bouncing "!" and a ›.
    expect(alerts()[0]).toHaveClass("FreshNotice");
    expect(alerts()[0].querySelector(".FreshNotice__mark")).not.toBeNull();
    expect(container.querySelector('svg[aria-label="tulip"]')).toBeNull();
  });

  it("reveals finds in a pop-up, marking each seen as it appears, one after another", () => {
    // From a deleted log, and from no log at all: neither matters to the drawer.
    state.finds = [
      find("f1", "heart_leaf", false, "personal-gone"),
      { ...find("f2", "friendship_bracelet", false), ledgerId: null },
    ];
    render();
    expect(text(alerts()[0])).toBe("your budget buddy has 2 things to show you");

    act(() => alerts()[0].click());
    expect(reveal()!.textContent).toContain("heart-shaped leaf");
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f1");
    expect(revealButton().textContent).toMatch(/next \(1 more\)/i);

    act(() => revealButton().click());
    expect(reveal()!.textContent).toContain("friendship bracelet");
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f2");
    expect(revealButton().textContent).toMatch(/keep it/i);

    act(() => revealButton().click());
    expect(reveal()).toBeNull();
  });

  it("shows a gift as an alert naming the friend, and unwraps it in the pop-up", () => {
    state.finds = [
      { ...find("f5", "holly", false), ledgerId: null, source: "gift", giftedBy: "mina" },
    ];
    render();
    expect(alerts().map(text)).toEqual(["Mina has sent you something!"]);
    expect(container.querySelector('svg[aria-label="holly"]')).toBeNull();
    expect(container.querySelector(".KnickKnackDrawer__empty")).toBeNull();

    act(() => alerts()[0].click());
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f5");
    expect(reveal()!.textContent).toContain("a gift from Mina");
    expect(reveal()!.textContent).toContain("Mina sent you a holly!");
  });

  describe("the gift pop-up", () => {
    const gift = (id: string, item: string, giftedBy = "mina") => ({
      ...find(id, item, false),
      ledgerId: null,
      source: "gift",
      giftedBy,
    });
    const teaser = () => document.querySelector(".GiftTeaser");
    const teaserButton = () => teaser()!.querySelector<HTMLButtonElement>(".Modal__footer button")!;

    it("opens by itself while a gift is wrapped, saying who from but not what", () => {
      state.finds = [gift("f5", "holly"), gift("f7", "acorn")];
      render();
      expect(teaser()!.textContent).toContain("2 gifts are waiting");
      expect(teaser()!.textContent).toContain("Mina has sent you 2 things!");
      expect(teaser()!.textContent).not.toContain("holly");
      // Nothing is unwrapped until they choose to.
      expect(state.markFindSeen).not.toHaveBeenCalled();
      // No "later": the × is the only way to leave it.
      expect(teaser()!.querySelectorAll(".Modal__footer button")).toHaveLength(1);
    });

    it("unwraps every wrapped gift in turn", () => {
      state.finds = [gift("f5", "holly"), gift("f7", "acorn")];
      render();
      act(() => teaserButton().click());
      expect(teaser()).toBeNull();
      expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f5");
      expect(reveal()!.textContent).toContain("Mina sent you a holly!");
      act(() => revealButton().click());
      expect(reveal()!.textContent).toContain("Mina sent you an acorn!");
    });

    it("stays closed for this visit once closed, and comes back on the next", () => {
      state.finds = [gift("f5", "holly")];
      render();
      act(() => teaser()!.querySelector<HTMLButtonElement>(".Modal__button--close")!.click());
      expect(teaser()).toBeNull();
      render();
      expect(teaser()).toBeNull();
      // The drawer's alert is still there.
      expect(alerts().map(text)).toEqual(["Mina has sent you something!"]);

      act(() => root.unmount());
      root = createRoot(container);
      render();
      expect(teaser()).not.toBeNull();
    });

    it("doesn't come back after a gift is opened from the drawer's alert", () => {
      state.finds = [gift("f5", "holly"), gift("f7", "acorn")];
      render();
      act(() => alerts()[0].click());
      expect(teaser()).toBeNull();
      act(() => revealButton().click());
      expect(teaser()).toBeNull();
    });

    it("waits for the finds, and opens for a gift that arrives during the visit", () => {
      state.isLoading = true;
      render();
      expect(teaser()).toBeNull();
      state.isLoading = false;
      render();
      expect(teaser()).toBeNull();
      state.finds = [gift("f5", "holly")];
      render();
      expect(teaser()!.textContent).toContain("Mina has sent you something!");
    });

    it("stays out of giving mode, even before the friends list is in", () => {
      state.finds = [gift("f5", "holly")];
      // Friends not loaded yet: the ?giftTo= link alone keeps it closed.
      state.friends = [];
      render("/?giftTo=mina#knickknacks");
      expect(teaser()).toBeNull();
      state.friends = ["mina"];
      render("/?giftTo=mina#knickknacks");
      expect(teaser()).toBeNull();
      expect(container.querySelector(".KnickKnackDrawer__givingTo")).not.toBeNull();
    });

    it("steps aside for a gift link, and with nothing wrapped", () => {
      state.finds = [gift("f5", "holly"), gift("f7", "acorn")];
      render("/?unwrap=f7#knickknacks");
      expect(teaser()).toBeNull();
      expect(reveal()).not.toBeNull();

      act(() => root.unmount());
      root = createRoot(container);
      state.finds = [{ ...find("f5", "holly", true), source: "gift", giftedBy: "mina" }];
      render();
      expect(teaser()).toBeNull();
    });
  });

  it("unwraps the gift a notification links to, then the others still wrapped", () => {
    const gift = (id: string, item: string) => ({
      ...find(id, item, false),
      ledgerId: null,
      source: "gift",
      giftedBy: "mina",
    });
    state.finds = [gift("f5", "holly"), gift("f7", "acorn")];
    render("/?unwrap=f7#knickknacks");
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f7");
    expect(reveal()!.textContent).toContain("Mina sent you an acorn!");

    act(() => revealButton().click());
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f5");
    expect(reveal()!.textContent).toContain("Mina sent you a holly!");
  });

  it("waits for the finds before unwrapping a linked gift", () => {
    state.isLoading = true;
    state.finds = [];
    render("/?unwrap=f5#knickknacks");
    expect(reveal()).toBeNull();

    state.isLoading = false;
    state.finds = [
      { ...find("f5", "holly", false), ledgerId: null, source: "gift", giftedBy: "mina" },
    ];
    render("/?unwrap=f5#knickknacks");
    expect(reveal()!.textContent).toContain("Mina sent you a holly!");
  });

  it("just shows the drawer when the linked gift is already open", () => {
    state.finds = [{ ...find("f5", "holly", true), source: "gift", giftedBy: "mina" }];
    render("/?unwrap=f5#knickknacks");
    expect(reveal()).toBeNull();
    expect(state.markFindSeen).not.toHaveBeenCalled();
  });

  it("keeps naming the friend once the unwrapped gift is marked seen", () => {
    const gift = {
      ...find("f5", "holly", false),
      ledgerId: null,
      source: "gift",
      giftedBy: "mina",
    };
    state.finds = [gift];
    render();
    act(() => alerts()[0].click());

    // The live query delivers seenAt: the gift leaves the unwrapped-gifts list.
    state.finds = [{ ...gift, seenAt: ts(2) }];
    render();
    expect(reveal()!.textContent).toContain("a gift from Mina");
    expect(reveal()!.textContent).not.toContain("deleted user");
  });

  const details = () => document.querySelector(".KnickKnackDetails");
  const item = (name: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>(".KnickKnackDrawer__item")).find(
      (b) => b.querySelector("svg")!.getAttribute("aria-label") === name,
    )!;
  const giveButton = () =>
    Array.from(details()!.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      /give one/i.test(b.textContent ?? ""),
    );

  it("opens a closer look at a kept item, with its rarity, the buddy's line and how many", () => {
    state.finds = [find("f1", "apple", true), find("f2", "apple", true)];
    render();
    act(() => item("apple").click());
    expect(details()!.querySelector(".KnickKnackDetails__rarity")!.textContent).toBe(
      "rarity: rare",
    );
    expect(details()!.textContent).toContain("There's a little worm living in it");
    expect(details()!.querySelector("h2")!.textContent).toBe("apple ×2");
    // No friend to give to: no way into gifting.
    expect(giveButton()).toBeUndefined();
  });

  it("starts gifting from the closer look once you have a friend, gifts included but not milestones", () => {
    state.finds = [
      find("f1", "acorn", true),
      { ...find("f2", "holly", true), source: "gift", giftedBy: "mina", ledgerId: null },
      { ...find("f3", "copper_coin", true), source: "milestone" },
    ];
    state.friends = ["mina"];
    render();

    act(() => item("copper coin").click());
    expect(giveButton()).toBeUndefined();
    expect(details()!.textContent).toContain("earned with an achievement, so it stays with you.");
    // A click away closes it.
    act(() => document.querySelector<HTMLElement>(".Modal__backdrop")!.click());
    expect(details()).toBeNull();

    act(() => item("holly").click());
    expect(giveButton()).toBeDefined();
    expect(details()!.textContent).not.toContain("stays with you");
    act(() => item("acorn").click());
    act(() => giveButton()!.click());
    expect(details()).toBeNull();
    expect(container.querySelector(".mock-gift-modal")!.textContent).toBe("give acorn to anyone");
  });

  it("from a profile's send-a-gift link, goes straight to giving what you pick", () => {
    state.friends = ["mina"];
    state.finds = [find("f1", "acorn", true), find("f2", "tulip", false)];
    render("/?giftTo=mina#knickknacks");
    expect(container.querySelector(".KnickKnackDrawer__givingTo")!.textContent).toContain(
      "pick something to give to Mina",
    );
    // The alerts wait while giving, and the banner says what to do instead of the hint.
    expect(alerts()).toHaveLength(0);
    expect(container.querySelector(".KnickKnackDrawer__hint")).toBeNull();
    act(() => item("acorn").click());
    expect(details()).toBeNull();
    expect(container.querySelector(".mock-gift-modal")!.textContent).toBe("give acorn to mina");
  });

  it("while giving, keeps achievement knick-knacks put, dotted, saying why", () => {
    state.friends = ["mina"];
    state.finds = [
      find("f1", "acorn", true),
      { ...find("f2", "copper_coin", true), source: "milestone" },
    ];
    render("/?giftTo=mina#knickknacks");
    expect(item("acorn")).not.toHaveAttribute("aria-disabled");
    const coin = item("copper coin");
    expect(coin).toHaveAttribute("aria-disabled", "true");
    expect(coin.title).toMatch(/stay with whoever earned them/);
    act(() => coin.click());
    expect(details()).toBeNull();
  });

  it("says what tapping does under the things, mentioning gifts once there's a friend", () => {
    state.finds = [find("f1", "acorn", true)];
    render();
    const hint = () => container.querySelector(".KnickKnackDrawer__hint")?.textContent;
    expect(hint()).toBe("tap a knick-knack to look closer");
    state.friends = ["mina"];
    render();
    expect(hint()).toBe("tap a knick-knack to look closer, or to give one to a friend");
  });

  it("ignores a giftTo that isn't a friend", () => {
    state.friends = ["mina"];
    state.finds = [find("f1", "acorn", true)];
    render("/?giftTo=stranger");
    expect(container.querySelector(".KnickKnackDrawer__givingTo")).toBeNull();
  });

  describe("the whole collection", () => {
    const link = () =>
      container.querySelector(".KnickKnackDrawer__seeAll")?.closest("button") ?? null;
    const sheet = () => document.querySelector(".KnickKnackCollection");
    const tileNamed = (name: string) =>
      Array.from(sheet()!.querySelectorAll<HTMLElement>(".KnickKnack")).find(
        (t) => t.querySelector(".KnickKnack__name")?.textContent === name,
      );

    it("is offered even with an empty drawer: everything still out there", () => {
      render();
      expect(link()!.textContent).toMatch(/^0\/\d+see all$/);
      expect(link()!.closest(".SectionLabel")).not.toBeNull();
      expect(link()!.getAttribute("aria-label")).toMatch(/^see all knick-knacks: 0 of \d+ found/);
      act(() => link()!.click());
      expect(sheet()!.querySelectorAll(".KnickKnack--mystery").length).toBeGreaterThan(0);
      expect(sheet()!.querySelectorAll("button.KnickKnack")).toHaveLength(0);
      expect(sheet()!.querySelector(".KnickKnackCollection__progress")!.textContent).toMatch(
        /^0 of \d+ found · \d+ still out there$/,
      );
    });

    it("shows what you have, what you gave away faded, and a ? for the rest", () => {
      state.finds = [find("f1", "acorn", true), find("f2", "acorn", true)];
      state.everKept = ["acorn", "holly"];
      render();
      expect(link()!.textContent).toMatch(/^2\//);
      act(() => link()!.click());
      expect(tileNamed("acorn")!.className).not.toContain("hadOnce");
      expect(tileNamed("acorn")!.textContent).toContain("×2");
      expect(tileNamed("holly")!.className).toContain("KnickKnack--hadOnce");
      expect(tileNamed("daisy")).toBeUndefined();
    });

    it("opens a closer look at something given away, without counts or giving", () => {
      state.friends = ["mina"];
      state.everKept = ["holly"];
      render();
      act(() => link()!.click());
      act(() => tileNamed("holly")!.click());
      const look = document.querySelector(".KnickKnackDetails")!;
      expect(look.textContent).toContain("none in your drawer now");
      expect(look.textContent).not.toContain("Give one");
    });

    it("steps aside while giving", () => {
      state.friends = ["mina"];
      state.finds = [find("f1", "acorn", true)];
      render("/?giftTo=mina#knickknacks");
      expect(link()).toBeNull();
    });
  });
});
