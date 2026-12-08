import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

import type { Group as GroupType } from "@/types/user";

// The real social log screen (S4), with its data and its backend-bound parts mocked:
// Firebase never starts, and the windows that open from it stay closed.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const NOW = new Date("2026-11-26T19:00:00+09:00");
const DAY = 86_400_000;
const stamp = (date: Date) => ({
  toDate: () => date,
  seconds: Math.floor(date.getTime() / 1000),
  nanoseconds: 0,
});
const at = (iso: string) => stamp(new Date(iso));

const fixtures = vi.hoisted(() => ({
  posts: [] as Array<Record<string, unknown>>,
  users: [] as Array<Record<string, unknown>>,
  viewer: {} as Record<string, unknown>,
  editorTip: null as string | null,
  blocked: [] as string[],
}));

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: fixtures.viewer }),
}));
vi.mock("@/features/moderation/useBlocks", () => ({
  useBlocks: () => ({
    ids: new Set(fixtures.blocked),
    has: (id?: string | null) => !!id && fixtures.blocked.includes(id),
    isLoading: false,
  }),
}));
vi.mock("@/contexts/TutorialContext", () => ({
  useTutorial: () => ({
    activeEditorTip: fixtures.editorTip,
    dismissTip: () => {},
    completeTutorial: () => {},
    showNewEntryTip: false,
    dismissNewEntryTip: () => {},
    onNewEntryClicked: () => {},
  }),
}));
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({
    updateViewTrackingFn: async () => {},
    markCommentsAsViewedFn: async () => {},
    updatePinnedPost: { mutate: async () => {}, isLoading: false },
  }),
}));
vi.mock("@/hooks/useLogPostQuery", () => ({
  useLogPostQuery: () => ({
    deleteLogPost: { mutate: async () => {}, isLoading: false },
    addNewLogPost: { mutate: async () => {}, isLoading: false },
    editLogPost: { mutate: async () => {}, isLoading: false },
    addComment: { mutate: async () => {}, isLoading: false },
    toggleReactionFn: async () => {},
  }),
}));
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: () => ({ ledgers: [{ id: "l1", title: "personal" }] }),
}));
vi.mock("@/hooks/useImageUpload", () => ({
  ImageValidationError: class extends Error {},
  useImageUpload: () => ({ uploadInlineImage: async () => "", isUploading: false }),
}));
vi.mock("@/hooks/useToastContext", () => ({
  useToastContext: () => ({ showToast: () => {} }),
}));
vi.mock("@/hooks/useGetLogPosts", () => ({
  useGetLogPosts: () => ({
    posts: fixtures.posts,
    isLoading: false,
    isSuccess: true,
    isError: false,
    hasMore: false,
    isLoadingMore: false,
    loadMore: () => {},
  }),
}));
vi.mock("@/hooks/useGetGroupUsers", () => ({
  useGetGroupUsers: () => ({
    users: fixtures.users,
    isLoading: false,
    userIdToDocRefMap: new Map(),
    error: null,
  }),
}));
vi.mock("@/hooks/useGetLogPostComments", () => ({
  useGetComments: ({ logPostId }: { logPostId: string | null }) => ({
    data: logPostId === "p-mika" ? [...COMMENTS, ...extraComments] : [],
    isLoading: false,
    isSuccess: !!logPostId,
    refreshComments: async () => {},
  }),
}));
// The summary computes analytics through a callable; here it's a placeholder.
vi.mock("@/features/moneylog/components/LogsSummary/LogsSummary", () => ({
  default: () => <div className="LogsSummary">summary</div>,
}));
vi.mock("@/features/logActions/LogActionsModal", () => ({ default: () => null }));
vi.mock("@/features/invites/FriendPicker", () => ({ default: () => null }));

import { Group } from "../Group";
import LogPostEditor from "../LogPosts/LogPostEditor";
import { PHONE, useVisualHarness } from "@/test/visual";
import { setDisplayPrefs } from "@/utils/displayPrefs";

const MEDIUM = { width: 1024, height: 900 };

/** Wider than a phone: the amount field and its tools keep to a width, centred. */
const expectAmountsCentred = (form: HTMLElement) => {
  const fields = form.querySelector(".LogPostEditor__fields")!.getBoundingClientRect();
  const amounts = form.querySelector(".LogPostEditor__cell--amounts")!.getBoundingClientRect();
  expect(amounts.width).toBeLessThan(fields.width);
  expect(Math.abs(amounts.left - fields.left - (fields.right - amounts.right))).toBeLessThan(2);
};

/** The post form's amount tools: three named icons, at the right of the "amount" line. */
const expectToolsOnAmountLine = (form: HTMLElement) => {
  const line = form.querySelector(".LogPostEditor__amountHead")!;
  const label = line.querySelector(".LogPostEditor__amountLabel")!.getBoundingClientRect();
  const tools = line.querySelector(".LogPostEditor__amountActions")!;
  const buttons = [...tools.querySelectorAll("button")];
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
    "add up the amounts in this post",
    "add a currency",
    "pull from your financial logs",
  ]);
  const box = tools.getBoundingClientRect();
  expect(box.left).toBeGreaterThan(label.right);
  // At the right, level with the boxes' right edge.
  const amount = form.querySelector(".LogPostEditor__amountRow")!.getBoundingClientRect();
  expect(Math.abs(box.right - amount.right)).toBeLessThan(2);
  for (const b of buttons) expect(b.getBoundingClientRect().height).toBe(34);
  // Bigger icons than the form's other buttons (24px).
  expect(buttons[0].querySelector("img")!.getBoundingClientRect().width).toBe(30);
};
const WIDE = { width: 1440, height: 900 };
const TZ = "Asia/Tokyo";

const member = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  userId: `auth-${id}`,
  displayName: name,
  timezone: TZ,
  displayLocation: "osaka",
  avatar: null,
  ...extra,
});

const ME = member("nao", "nao", {
  // Ken has new posts since the viewer last looked.
  viewTracking: { g1: { ken: { lastViewedAt: at("2026-11-26T12:00:00+09:00") } } },
  commentSubscriptions: {},
  pinnedPosts: { g1: { pinnedPost: "p-nao-pinned" } },
});
const MEMBERS = [
  ME,
  member("mika", "mika", { displayLocation: "shinsekai" }),
  member("ken", "ken", {
    displayLocation: "dotonbori",
    lastUpdated: { g1: at("2026-11-26T15:12:00+09:00") },
  }),
  member("sora", "sora"),
];

const post = (
  id: string,
  author: string,
  when: string,
  amount: number,
  content: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  author: { id: author },
  groupId: "g1",
  content,
  amount,
  currency: "JPY",
  postDate: at(when),
  createdAt: at(when),
  timezone: TZ,
  commentCount: 0,
  ...extra,
});

// Long enough to need more room than the space above the comments panel.
const LONG_POST = [
  "Kushikatsu, split four ways.",
  ...Array.from(
    { length: 14 },
    (_, i) => `Skewer ${i + 1}: crisp, hot, dipped once and only once, as the sign insists.`,
  ),
].join("\n\n");

const POSTS = [
  post("p-mika", "mika", "2026-11-26T19:40:00+09:00", 4800, LONG_POST, {
    commentCount: 2,
    reactions: { mika: ["🔥"] },
  }),
  post(
    "p-ken-2",
    "ken",
    "2026-11-26T15:12:00+09:00",
    1200,
    "Takoyaki stand with the giant octopus sign.",
  ),
  post("p-ken-1", "ken", "2026-11-26T13:05:00+09:00", 2200, "Okonomiyaki for lunch."),
  post("p-nao", "nao", "2026-11-26T09:30:00+09:00", 700, "Coffee and a melon pan."),
  post("p-nao-2", "nao", "2026-11-25T20:10:00+09:00", 3800, "Train to Osaka, then a long dinner."),
  post("p-nao-pinned", "nao", "2026-11-24T10:00:00+09:00", 0, "**Plan:** street food every night."),
];

const COMMENTS = [
  {
    id: "c1",
    authorId: { id: "nao" },
    authorName: "nao",
    content: "the beef one was the best one",
    createdAt: at("2026-11-26T19:52:00+09:00"),
  },
  {
    id: "c2",
    authorId: { id: "mika" },
    authorName: "mika",
    content: "someone double dipped. it was ken.",
    createdAt: at("2026-11-26T20:05:00+09:00"),
  },
];

// Added to the thread by a test, after the two above.
let extraComments: typeof COMMENTS = [];

// Near the 400-character limit: more than a bubble in the phone panel holds.
const LONG_COMMENT = {
  id: "c3",
  authorId: { id: "ken" },
  authorName: "ken",
  content:
    "ok in my defence the sauce was right there and nobody said it was a one-dip " +
    "situation. also mika you had three of the gyoza when we agreed on two each, so " +
    "i think we're even. next time we order a second plate of the beef one and a " +
    "separate sauce for everyone, and i'll pay for the extra rice. deal? also who " +
    "took the last of the pickles because that was definitely not me this time.",
  createdAt: at("2026-11-26T20:11:00+09:00"),
};

// Running: day 3 of 6, ends sun 29 nov.
const RUNNING = {
  id: "g1",
  title: "trip to osaka",
  start: stamp(new Date(NOW.getTime() - 2 * DAY - 10 * 3_600_000)),
  end: stamp(new Date("2026-11-29T22:00:00+09:00")),
  startWallClock: "2026-11-24T09:00",
  endWallClock: "2026-11-29T22:00",
  members: MEMBERS.map((m) => ({ id: m.id })),
  max_participants: 6,
} as unknown as GroupType;

const ENDED = {
  ...RUNNING,
  startWallClock: "2026-11-17T09:00",
  endWallClock: "2026-11-23T22:00",
  start: stamp(new Date("2026-11-17T09:00:00+09:00")),
  end: stamp(new Date("2026-11-23T22:00:00+09:00")),
} as unknown as GroupType;

const screen = (group = RUNNING) => (
  <MemoryRouter initialEntries={["/g/g1"]}>
    <Group group={group} groupId="g1" />
  </MemoryRouter>
);

const type = (input: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const travellingEditor = () => (
  <div className="LogPosts">
    <LogPostEditor
      type="new"
      groupId="g1"
      isCreateNewEntrySet={() => {}}
      setCurrentlyEditingPostId={() => {}}
      timezone="Europe/Lisbon"
      timezonePlace="Vila Nova de Gaia"
    />
  </div>
);

const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

describe("social log screen (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    fixtures.viewer = ME;
    fixtures.users = MEMBERS;
    fixtures.posts = POSTS;
    fixtures.editorTip = null;
    fixtures.blocked = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("on a phone: title bar on digest | summary, where it is, members, new post, the days", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const c = v.container;

    // One unit: the toggle sits flush under the title bar; summary waits for the end.
    const bar = c.querySelector(".TitleBar")!.getBoundingClientRect();
    expect(c.querySelector(".Segmented")!.getBoundingClientRect().top).toBe(bar.bottom);
    const summary = c.querySelector<HTMLButtonElement>(".Segmented__option:last-child")!;
    expect(summary.getAttribute("aria-disabled")).toBe("true");

    expect(text(c.querySelector(".Group__status__when"))).toBe("day 3 of 6 · ends sun 29 nov");
    // No spending total in the heading.
    expect(c.querySelector(".Group__status")!.textContent).not.toContain("JPY");
    // Members: everyone first; ken's new posts: the bell on a fresh frame, no count.
    const strip = [...c.querySelectorAll(".LogsMenu--strip > button")];
    expect(strip.map((b) => text(b.querySelector(".LogsMenu__item__title")))).toEqual([
      "everyone",
      "nao",
      "mika",
      "ken",
      "sora",
    ]);
    const ken = strip[3];
    expect(ken.classList).toContain("LogsMenu__item--fresh");
    expect(text(ken.querySelector(".LogsMenu__item__badge"))).toBe("new posts");
    // Your own log by default: "[+] new post", today's date and where you are.
    expect(strip[1].getAttribute("aria-pressed")).toBe("true");
    expect(text(c.querySelector(".Group__new__bar strong"))).toBe("[+] new post");
    expect(text(c.querySelector(".Group__new__where"))).toBe("thu 26 nov · osaka");
    // Your pinned post leads with its pin pressed; then today's black bar, once.
    const posts = [...c.querySelectorAll(".Post")];
    expect(posts[0].querySelector(".Post__pin")!.getAttribute("aria-pressed")).toBe("true");
    expect(c.querySelectorAll(".SectionLabel--today")).toHaveLength(1);
    expect(text(c.querySelector(".SectionLabel--today .SectionLabel__name"))).toBe(
      "today · Thu 26 Nov",
    );
    expect(text(c.querySelector(".SectionLabel--today .SectionLabel__aside"))).toBe("700 JPY");
    // The card: who and when at the top, the amount at the bottom, 44px actions.
    const card = posts[1];
    expect(text(card.querySelector(".Post__when"))).toBe("09:30 · osaka");
    expect(text(card.querySelector(".Post__amount"))).toBe("700 JPY");
    for (const action of card.querySelectorAll(".Post__more, .Post__comments")) {
      expect(action.getBoundingClientRect().height).toBe(44);
    }
    await v.sizes("social log phone");
  });

  it("on a phone, a post in many currencies scrolls its own row, not the feed", async () => {
    // A day abroad: one post, six currencies, so its amount line and the day's total
    // are wider than the phone.
    const many = { JPY: 70000, USD: 1234.5, EUR: 987.65, GBP: 456.78, KRW: 1234567, CAD: 321.09 };
    const saved = POSTS[3];
    POSTS[3] = { ...saved, amounts: many } as (typeof POSTS)[number];
    try {
      await v.viewport(PHONE);
      v.render(screen());
      await v.settled();
      const c = v.container;
      const card = [...c.querySelectorAll<HTMLElement>(".Post")].find((p) =>
        p.textContent?.includes("melon pan"),
      )!;
      const amount = card.querySelector<HTMLElement>(".Post__amount")!;
      const dayTotal = c.querySelector<HTMLElement>(".SectionLabel--today .SectionLabel__aside")!;
      // Each long line scrolls sideways on its own...
      for (const row of [amount, dayTotal]) {
        expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
        expect(getComputedStyle(row).overflowX).toBe("auto");
      }
      // ...while the card's actions stay on screen and nothing else scrolls sideways.
      const comments = card.querySelector(".Post__comments")!.getBoundingClientRect();
      expect(comments.right).toBeLessThanOrEqual(PHONE.width);
      for (const el of c.querySelectorAll<HTMLElement>("*")) {
        if (el === amount || el === dayTotal) continue;
        const { overflowX } = getComputedStyle(el);
        if (overflowX === "auto" || overflowX === "scroll")
          expect(el.scrollWidth, el.className).toBeLessThanOrEqual(el.clientWidth);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(PHONE.width);
      await v.sizes("social log phone · many currencies");
    } finally {
      POSTS[3] = saved;
    }
  });

  it("on a phone, a post's image sits centred in its own paragraph, whatever the alignment", async () => {
    const saved = POSTS[3];
    POSTS[3] = {
      ...saved,
      content:
        "Coffee and a melon pan.\n\n![image](/src/test/fixtures/photo-120.svg)\n\nThen the market.",
    } as (typeof POSTS)[number];
    try {
      await v.viewport(PHONE);
      v.render(screen());
      await v.settled();
      const card = [...v.container.querySelectorAll<HTMLElement>(".Post")].find((p) =>
        p.textContent?.includes("melon pan"),
      )!;
      const markdown = card.querySelector<HTMLElement>(".Post__content .wmde-markdown")!;
      const img = markdown.querySelector("img")!;
      // Its own paragraph, between the text's two.
      expect(img.closest("p")!.textContent!.trim()).toBe("");
      expect(markdown.querySelectorAll("p")).toHaveLength(3);
      const centred = () => {
        const box = markdown.getBoundingClientRect();
        const pic = img.getBoundingClientRect();
        // A photo narrower than the post, so centred and not is a real difference.
        expect(pic.width).toBeLessThan(130);
        expect(Math.abs(pic.left - box.left - (box.right - pic.right))).toBeLessThan(2);
      };
      // Left-aligned text (the default), justified text: the image is centred either way.
      expect(getComputedStyle(markdown).textAlign).toMatch(/left|start/);
      centred();
      await v.snapshot("social log phone · post with an image");
      act(() => setDisplayPrefs({ entryAlign: "justify" }));
      await v.settled();
      expect(getComputedStyle(markdown).textAlign).toBe("justify");
      centred();
    } finally {
      act(() => setDisplayPrefs({ entryAlign: "left" }));
      POSTS[3] = saved;
    }
  });

  it("on a phone, the new post form: date and time as text up top, boxed amounts", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".Group__new__bar"));
    await v.settled();
    const c = v.container;
    const form = c.querySelector<HTMLElement>(".LogPostEditor")!;
    // No bare native inputs: every control sits in a design-system box, or is the date
    // or time drawn as text.
    for (const input of form.querySelectorAll("input:not([type=file]), select")) {
      if (input.closest(".w-md-editor")) continue;
      expect(input.closest(".Field__box, .PickerText"), input.outerHTML).not.toBeNull();
    }
    // A new post starts on this device's zone, shown beside the place icon.
    expect(text(form.querySelector(".LogPostEditor__zoneLabel"))).toMatch(/ · GMT/);
    // The date and time are text in the top row, no labels.
    const head = form.querySelector(".LogPostEditor__head")!;
    expect(head.querySelector("input[type=date]")).not.toBeNull();
    // The amounts' tools: icons named for screen readers, on the "amount" line.
    expectToolsOnAmountLine(form);
    expect(head.querySelector<HTMLInputElement>("input[type=time]")!.value).toMatch(/^\d\d:\d\d$/);
    expect(head.scrollWidth).toBeLessThanOrEqual(head.clientWidth);
    expect(form.querySelectorAll(".Amount")).toHaveLength(1);
    // Two currencies: a second amount row with its remove button.
    click(form.querySelector('[aria-label="add a currency"]'));
    expect(form.querySelectorAll(".Amount")).toHaveLength(2);
    expect(form.querySelector('[aria-label="remove USD"]')).not.toBeNull();
    await v.settled();
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    await v.sizes("social log phone · new post");
  });

  it("on a phone, a travelling post: its zone right of the title, on the place button", async () => {
    await v.viewport(PHONE);
    v.render(travellingEditor());
    await v.settled();
    const head = v.container.querySelector(".LogPostEditor__head")!;
    expect(text(head.querySelector(".LogPostEditor__zoneLabel"))).toMatch(/^Vila Nova de Gaia · /);
    // The zone is the place button's label, right up against its icon.
    const zoneButton = head.querySelector(".LogPostEditor__zoneButton")!;
    expect(zoneButton.lastElementChild?.classList.contains("Icon")).toBe(true);
    expect(zoneButton.getBoundingClientRect().right).toBeGreaterThan(
      head.getBoundingClientRect().right - 2 * 44 - 1,
    );
    // A long place name ellipsises; nothing pushes the buttons off the row.
    expect(head.scrollWidth).toBeLessThanOrEqual(head.clientWidth);
    await v.sizes("social log phone · travelling post");
  });

  it("on a phone, the place search: a one-line boxed field, its list under the line", async () => {
    await v.viewport(PHONE);
    v.render(travellingEditor());
    click(v.container.querySelector(".LogPostEditor__zoneButton"));
    await v.settled();
    const row = v.container.querySelector<HTMLElement>(".LogPostEditor__place")!;
    const input = row.querySelector<HTMLInputElement>(".PlacePicker input")!;
    expect(input.closest(".Field__box"), "the search sits in a design-system box").not.toBeNull();
    type(input, "kyo");
    await v.settled();
    // The city list loads on first use.
    await vi.waitFor(
      () => expect(row.querySelector(".PlacePicker__list")?.textContent).toContain("Kyoto"),
      { timeout: 10_000 },
    );
    await v.settled();
    const list = row.querySelector<HTMLElement>(".PlacePicker__list")!;
    // The list drops below the whole line, Done included, as wide as the form.
    const done = [...row.querySelectorAll("button")].find((b) => b.textContent === "Done")!;
    expect(list.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      done.getBoundingClientRect().bottom,
    );
    expect(list.getBoundingClientRect().width).toBeGreaterThanOrEqual(
      row.getBoundingClientRect().width - 1,
    );
    await v.sizes("social log phone · place search");
  });

  it("on a phone, the timezone tip points at the place icon", async () => {
    await v.viewport(PHONE);
    fixtures.editorTip = "timezone";
    v.render(travellingEditor());
    await v.settled();
    const bubble = document.querySelector<HTMLElement>(".TutorialTooltip")!;
    const arrowX = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    };
    const icon = v.container.querySelector(".LogPostEditor__zoneButton .Icon")!;
    // The arrow sits --tooltip-arrow-x into the bubble (its middle when unset).
    const offset = parseFloat(bubble.style.getPropertyValue("--tooltip-arrow-x"));
    const box = bubble.getBoundingClientRect();
    const arrow = box.left + (Number.isNaN(offset) ? box.width / 2 : offset);
    expect(Math.abs(arrow - arrowX(icon))).toBeLessThan(12);
    // A single shot: the bubble covers the buttons under it, as tips do.
    await v.snapshot("social log phone · timezone tip", { phoneRules: false });
  });

  it("wide: the new post form, its tools on the amount line, the amount field centred", async () => {
    await v.viewport(WIDE);
    v.render(screen());
    click(v.container.querySelector(".Group__new__bar"));
    await v.settled();
    const form = v.container.querySelector<HTMLElement>(".LogPostEditor")!;
    expectToolsOnAmountLine(form);
    expectAmountsCentred(form);
    await v.snapshot("social log wide · new post");
  });

  it("medium (an upright tablet): the tools on the amount line, the amount field centred", async () => {
    await v.viewport({ width: 768, height: 1024 });
    v.render(screen());
    click(v.container.querySelector(".Group__new__bar"));
    await v.settled();
    const form = v.container.querySelector<HTMLElement>(".LogPostEditor")!;
    expectToolsOnAmountLine(form);
    expectAmountsCentred(form);
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    await v.snapshot("social log medium · new post");
  });

  it("on a phone, a member with no posts: a small centred line", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const sora = [...v.container.querySelectorAll(".LogsMenu--strip > button")].find(
      (b) => text(b.querySelector(".LogsMenu__item__title")) === "sora",
    );
    click(sora!);
    await v.settled();
    const empty = v.container.querySelector<HTMLElement>(".LogPosts__empty")!;
    expect(text(empty)).toBe("No log entries yet");
    expect(getComputedStyle(empty).textAlign).toBe("center");
    expect(parseFloat(getComputedStyle(empty).fontSize)).toBeLessThan(
      parseFloat(getComputedStyle(empty.parentElement!).fontSize),
    );
    await v.snapshot("social log phone · no posts yet");
  });

  it("an upright tablet (820px): one column, the member strip, nothing off the edge", async () => {
    await v.viewport({ width: 820, height: 1180 });
    v.render(screen());
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".GroupSidebar")).toBeNull();
    expect(c.querySelector(".LogsMenu--strip")).not.toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(820);
    await v.snapshot("social log tablet");
  });

  it("on a phone, the greyed summary says when it opens, and stays on the digest", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    const summary = v.container.querySelector(".Segmented__option:last-child")!;
    click(summary);
    await v.settled();
    const tip = document.querySelector('[role="tooltip"]')!;
    expect(text(tip)).toBe(
      "The summary opens once the log has ended for everyone, in every timezone: Mon 30 Nov 2026 19:00.",
    );
    expect(summary.getAttribute("aria-describedby")).toBe(tip.querySelector("p")!.id);
    // Still the digest: the greyed option explains, it doesn't switch.
    expect(text(v.container.querySelector(".Segmented__option--selected"))).toBe("digest");
    expect(v.container.querySelector(".LogsSummary")).toBeNull();
    await v.snapshot("social log phone · summary not open yet");
  });

  it("on a phone, everyone's day: the stepper, today's bar, everyone's posts", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".LogsMenu__item--all"));
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".LogsMenu__item--all")!.getAttribute("aria-pressed")).toBe("true");
    expect(text(c.querySelector(".PeriodNav__label"))).toBe("Thu 26 Nov");
    expect(c.querySelector<HTMLButtonElement>('[aria-label="Next day"]')!.disabled).toBe(true);
    expect(text(c.querySelector(".SectionLabel--today .SectionLabel__aside"))).toBe("8,900 JPY");
    // Pinned posts belong to their author's own log, not the day.
    expect([...c.querySelectorAll(".Post__author")].map(text)).toEqual([
      "mika",
      "ken",
      "ken",
      "nao",
    ]);
    // Every post has a ⋯: yours to edit or delete, others' to report or block them.
    expect(c.querySelectorAll(".Post__more")).toHaveLength(4);
    expect(c.querySelectorAll('.Post__more[aria-label="post actions"]')).toHaveLength(4);
    await v.sizes("social log phone · everyone");
  });

  it("on a phone, someone you blocked: their posts fold to one dotted line", async () => {
    fixtures.blocked = ["ken"];
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".LogsMenu__item--all"));
    await v.settled();
    const c = v.container;
    // ken's two posts are folded; mika's and yours stay.
    expect([...c.querySelectorAll(".Post__author")].map(text)).toEqual(["mika", "nao"]);
    const hidden = [...c.querySelectorAll<HTMLElement>(".HiddenByBlock")];
    expect(hidden).toHaveLength(2);
    expect(text(hidden[0].querySelector("span"))).toBe("hidden: you blocked them");
    await v.sizes("social log phone · blocked person");
    // "show" brings just that one back.
    click(hidden[0].querySelector("button"));
    await v.settled();
    expect(c.querySelectorAll(".HiddenByBlock")).toHaveLength(1);
    expect([...c.querySelectorAll(".Post__author")].map(text)).toContain("ken");
  });

  it("on a phone, comments slide up: the post stays lit, the thread runs sideways to the latest", async () => {
    await v.viewport(PHONE);
    // The app's page (Layout's .Container) has a fixed height, so the feed's column scrolls.
    v.render(
      <div className="Container" style={{ height: PHONE.height - 40, padding: 0 }}>
        {screen()}
      </div>,
    );
    click(v.container.querySelector(".LogsMenu__item--all"));
    click(v.container.querySelector(".Post__comments"));
    await v.settled();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const sheet = document.querySelector(".CommentsSheet")!;
    // The header slides up out of view and the post scrolls to the top of the page.
    const page = v.container.querySelector<HTMLElement>(".Container")!;
    expect(page.classList).toContain("Container--lifted");
    // Where the page starts (inside the scene's padding): the post now sits there.
    const wrapper = page.parentElement!;
    const pageTop =
      wrapper.getBoundingClientRect().top + parseFloat(getComputedStyle(wrapper).paddingTop);
    expect(v.container.querySelector(".TitleBar")!.getBoundingClientRect().bottom).toBeLessThan(
      pageTop,
    );
    const open = v.container.querySelector<HTMLElement>(".Post--selected")!;
    const postTop = open.getBoundingClientRect().top;
    expect(Math.abs(postTop - pageTop)).toBeLessThan(2);
    // A long post fits above the panel and scrolls its text inside the card, its author
    // and amount still in view.
    // (In the app the post starts at the screen's top; here, below the scene's padding.)
    const sheetTop = sheet.getBoundingClientRect().top;
    const room = sheetTop - 8; // the space above the panel, less the gap between
    expect(open.getBoundingClientRect().height).toBeLessThanOrEqual(room + 0.5);
    const body = open.querySelector<HTMLElement>(".Post__body")!;
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    const amount = open.querySelector(".Post__amount")!.getBoundingClientRect();
    expect(amount.bottom - postTop).toBeLessThanOrEqual(room);
    // The panel is short: the comments get about the old strip's 180px.
    expect(sheet.getBoundingClientRect().height).toBeLessThanOrEqual(300);
    expect(text(sheet.querySelector(".CommentsSheet__title"))).toBe("comments · 2");
    expect(
      [...sheet.querySelectorAll(".LogPostComments__meta > span:first-child")].map(text),
    ).toEqual(["nao · 19:52", "mika · 20:05"]);
    // Someone else's comment has a ⋯ (report, block); your own doesn't.
    expect(
      [...sheet.querySelectorAll(".LogPostComments__meta")].map(
        (m) => !!m.querySelector(".LogPostComments__more"),
      ),
    ).toEqual([false, true]);
    // The post the comments are for is above the scrim; the rest of the feed is under it.
    const post = v.container.querySelector(".Post--selected")!.getBoundingClientRect();
    const hit = document.elementFromPoint(post.left + post.width / 2, post.top + 20);
    expect(hit?.closest(".Post--selected")).not.toBeNull();
    const other = v.container.querySelectorAll(".Post")[1].getBoundingClientRect();
    if (other.top < sheet.getBoundingClientRect().top - 10) {
      expect(document.elementFromPoint(other.left + 20, other.top + 10)!.className).toBe(
        "CommentsScrim",
      );
    }
    // Sideways, each comment as tall as the strip, opened on the latest.
    const thread = sheet.querySelector<HTMLElement>(".LogPostComments__thread")!;
    expect(getComputedStyle(thread).flexDirection).toBe("row");
    const items = [...thread.querySelectorAll<HTMLElement>(".LogPostComments__item")];
    for (const item of items) expect(item.offsetHeight).toBe(thread.clientHeight - 4);
    expect(thread.scrollLeft).toBe(thread.scrollWidth - thread.clientWidth);
    // The post's author answering inverts; the box stays at the bottom.
    expect(sheet.querySelectorAll(".LogPostComments__item--highlight")).toHaveLength(1);
    expect(sheet.querySelector("textarea")!.placeholder).toBe("add a comment");
    expect(text(sheet.querySelector(".LogPostComments__send"))).toBe("Send");
    await v.snapshot("social log phone · comments");
    // Only the post's own text scrolls meanwhile: the feed holds still, so it can't be
    // scrolled away to other entries.
    const feed = v.container.querySelector<HTMLElement>(".Group__main")!;
    expect(getComputedStyle(feed).overflowY).toBe("hidden");
    // Closed: the header comes back and the feed scrolls again.
    click(sheet.querySelector(".CommentsSheet__close"));
    expect(page.classList).not.toContain("Container--lifted");
    expect(getComputedStyle(feed).overflowY).toBe("auto");
  });

  it("on a phone, a long comment is cut off with a caret and pops open over a dimmed screen", async () => {
    extraComments = [LONG_COMMENT];
    try {
      await v.viewport(PHONE);
      v.render(
        <div className="Container" style={{ height: PHONE.height - 40, padding: 0 }}>
          {screen()}
        </div>,
      );
      click(v.container.querySelector(".LogsMenu__item--all"));
      click(v.container.querySelector(".Post__comments"));
      await v.settled();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const sheet = document.querySelector<HTMLElement>(".CommentsSheet")!;
      const items = [...sheet.querySelectorAll<HTMLElement>(".LogPostComments__item")];
      const [short, , long] = items;
      // The short comment fits: no caret. The long one is cut off with a caret at its foot,
      // and doesn't scroll in place.
      expect(short.classList).not.toContain("LogPostComments__item--clipped");
      expect(short.querySelector(".LogPostComments__expand")).toBeNull();
      expect(long.classList).toContain("LogPostComments__item--clipped");
      const longBody = long.querySelector<HTMLElement>(".LogPostComments__item__body")!;
      expect(getComputedStyle(longBody).overflowY).toBe("hidden");
      const longBubble = long.querySelector<HTMLElement>(".LogPostComments__bubble")!;
      const caret = long.querySelector<HTMLElement>(".LogPostComments__expand")!;
      expect(caret.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        longBubble.getBoundingClientRect().bottom,
      );
      // Every bubble keeps the panel's height (and its width).
      for (const item of items) expect(item.offsetHeight).toBe(items[0].offsetHeight);
      await v.snapshot("social log phone · long comment cut off");

      // Opened: its full text, taller than in the panel, on screen, over a scrim that dims
      // the post and the panel too.
      click(caret);
      await v.settled();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const popped = document.querySelector<HTMLElement>(
        ".CommentPop .LogPostComments__item--popped",
      )!;
      expect(popped).not.toBeNull();
      expect(long.classList).toContain("LogPostComments__item--behind");
      const body = popped.querySelector<HTMLElement>(".LogPostComments__item__body")!;
      expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight + 1);
      const box = popped.getBoundingClientRect();
      expect(box.height).toBeGreaterThan(long.offsetHeight);
      expect(box.width).toBe(long.getBoundingClientRect().width);
      expect(box.top).toBeGreaterThanOrEqual(12);
      expect(box.bottom).toBeLessThanOrEqual(PHONE.height - 12 + 0.5);
      const post = v.container.querySelector(".Post--selected")!.getBoundingClientRect();
      expect(document.elementFromPoint(post.left + 20, post.top + 10)!.className).toBe(
        "CommentPop__scrim",
      );
      // It grew upward, but the avatar and the bubble's tail stayed where they were.
      expect(box.top).toBeLessThan(long.getBoundingClientRect().top);
      const avatarTop = (item: Element) =>
        item.querySelector(".LogPostComments__speaker > *")!.getBoundingClientRect().top;
      expect(Math.abs(avatarTop(popped) - avatarTop(long))).toBeLessThan(1);
      const tailTop = (item: Element) => {
        const bubble = item.querySelector(".LogPostComments__bubble")!;
        return (
          bubble.getBoundingClientRect().top + parseFloat(getComputedStyle(bubble, "::before").top)
        );
      };
      expect(Math.abs(tailTop(popped) - tailTop(long))).toBeLessThan(1);
      // Focus went into it (opened from the caret without a pointer).
      expect(document.activeElement).toBe(popped.querySelector(".LogPostComments__expand"));
      await v.snapshot("social log phone · long comment popped open");

      // Tapping the dimmed part puts it back; the comments stay open.
      click(document.querySelector(".CommentPop__scrim"));
      expect(document.querySelector(".CommentPop")).toBeNull();
      expect(long.classList).not.toContain("LogPostComments__item--behind");
      // Escape closes only the popped comment, not the comments under it.
      act(() => longBubble.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
      expect(document.querySelector(".CommentPop")).not.toBeNull();
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(document.querySelector(".CommentPop")).toBeNull();
      expect(document.querySelector(".CommentsSheet")).not.toBeNull();
    } finally {
      extraComments = [];
    }
  });

  it("at medium width: sidebar, feed, and the comments column", async () => {
    await v.viewport(MEDIUM);
    v.render(screen());
    click(v.container.querySelector(".GroupSidebar__item"));
    click(v.container.querySelector(".Post__comments"));
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".Segmented")).toBeNull();
    expect(c.querySelector(".LogsMenu--list")).not.toBeNull();
    expect(text(c.querySelector(".LogsMenu--list .SectionLabel__name"))).toBe("members");
    expect(text(c.querySelector(".LogsMenu--list .SectionLabel__aside"))).toBe("4 of 6");
    // The thread sits in the right-hand column, no sheet, no heading.
    expect(document.querySelector(".CommentsSheet")).toBeNull();
    expect(c.querySelectorAll(".Group__aside .LogPostComments__item")).toHaveLength(2);
    expect(c.querySelector(".Post--selected")).not.toBeNull();
    await v.snapshot("social log medium");
  });

  it("wide: the views stack and members in the sidebar, the open post's thread beside it", async () => {
    await v.viewport(WIDE);
    // The app's layout gives the page a fixed height, so the feed's column scrolls.
    v.render(<div style={{ height: WIDE.height - 40 }}>{screen()}</div>);
    click(v.container.querySelector(".GroupSidebar__item"));
    click(v.container.querySelector(".Post__comments"));
    await v.settled();
    const c = v.container;
    // Invite keeps its word, styled like manage beside it (no frame of its own, PR #336
    // review); the views are a joined stack.
    const actions = [...c.querySelectorAll<HTMLElement>(".TitleBar__actions > button")];
    const invite = actions.find((b) => b.textContent?.includes("invite"))!;
    const manage = actions.find((b) => b.textContent?.includes("manage"))!;
    for (const prop of ["borderTopWidth", "backgroundColor", "height", "paddingLeft"] as const)
      expect(getComputedStyle(invite)[prop], prop).toBe(getComputedStyle(manage)[prop]);
    expect([...c.querySelectorAll(".GroupSidebar__item")].map(text)).toEqual(["digest", "summary"]);
    // Members: plain names; the one you're viewing is the whole row inverted.
    const rows = [...c.querySelectorAll<HTMLElement>(".LogsMenu__item--list")];
    for (const row of rows)
      expect(
        getComputedStyle(row.querySelector(".LogsMenu__item__title")!).textDecorationLine,
      ).toBe("none");
    // "everyone" leads the members, as on the phone strip, and is the digest's default.
    expect(text(rows[0].querySelector(".LogsMenu__item__title"))).toBe("everyone");
    expect(rows[0].getAttribute("aria-pressed")).toBe("true");
    const idle = {
      bg: getComputedStyle(rows[2]).backgroundColor,
      ink: getComputedStyle(rows[2]).color,
    };
    click(rows[1]);
    await v.settled();
    const active = c.querySelector<HTMLElement>('.LogsMenu__item--list[aria-pressed="true"]')!;
    expect(active).toBe(rows[1]);
    expect(getComputedStyle(active).backgroundColor).not.toBe(idle.bg);
    expect(getComputedStyle(active).color).not.toBe(idle.ink);
    // Still the digest: whose posts is chosen in the members list.
    expect(c.querySelector(".GroupSidebar__item--active")?.textContent).toBe("digest");
    await v.snapshot("social log wide · a member's log");
    click(rows[0]);
    click(c.querySelector(".Post__comments"));
    await v.settled();
    // The open post scrolls to the top of its column, lined up with its thread.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const postTop = c.querySelector(".Post--selected")!.getBoundingClientRect().top;
    const threadTop = c
      .querySelector(".Group__aside .LogPostComments__item")!
      .getBoundingClientRect().top;
    expect(Math.abs(postTop - threadTop)).toBeLessThan(2);
    await v.snapshot("social log wide");
    // Only the open post, its comments and the reply box are lit: the sidebar, the
    // header, the other posts and the comments column's own background are under the
    // scrim, and the feed holds still.
    const at = (el: Element, dy = 10) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + dy);
    };
    const open = c.querySelector(".Post--selected")!;
    expect(at(open, 20)?.closest(".Post--selected")).toBe(open);
    const aside = c.querySelector(".Group__aside")!;
    for (const lit of [".LogPostComments__speaker", ".LogPostComments__bubble", ".Field__box"])
      expect(at(aside.querySelector(lit)!)?.closest(lit), lit).not.toBeNull();
    const column = aside.getBoundingClientRect();
    expect(document.elementFromPoint(column.left + 20, column.bottom - 20)?.className).toBe(
      "CommentsScrim",
    );
    expect(at(c.querySelector(".GroupSidebar__item")!)?.className).toBe("CommentsScrim");
    expect(at(c.querySelector(".TitleBar")!)?.className).toBe("CommentsScrim");
    const feed = c.querySelector<HTMLElement>(".Group__main")!;
    expect(getComputedStyle(feed).overflowY).toBe("hidden");
    // A click in the dimmed part closes the comments and lets the feed scroll again.
    click(c.querySelector(".CommentsScrim"));
    await v.settled();
    expect(c.querySelector(".Post--selected")).toBeNull();
    expect(c.querySelector(".CommentsScrim")).toBeNull();
    expect(getComputedStyle(feed).overflowY).toBe("auto");
  });

  it("wide: Escape closes the comments", async () => {
    await v.viewport(WIDE);
    v.render(<div style={{ height: WIDE.height - 40 }}>{screen()}</div>);
    click(v.container.querySelector(".GroupSidebar__item"));
    click(v.container.querySelector(".Post__comments"));
    await v.settled();
    expect(v.container.querySelector(".CommentsScrim")).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(v.container.querySelector(".Post--selected")).toBeNull();
  });

  it("themes in night shift", async () => {
    await v.viewport(WIDE);
    v.night();
    v.render(screen());
    await v.snapshot("social log wide · night");
  });

  it("once ended: the summary first, digest back on the toggle", async () => {
    await v.viewport(PHONE);
    v.render(screen(ENDED));
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".Segmented__option--selected")!.textContent?.toLowerCase()).toBe(
      "summary",
    );
    expect(c.querySelector<HTMLButtonElement>(".Segmented__option")!.disabled).toBe(false);
    expect(text(c.querySelector(".Group__status__when"))).toBe("ended mon 23 nov");
    expect(c.querySelector(".Group__new")).toBeNull();
    await v.snapshot("social log phone · ended");

    // A post with no comments, on a log nobody can comment on any more: the panel keeps
    // some height instead of shrinking to its bar.
    click(c.querySelector(".Segmented__option"));
    const quiet = [...c.querySelectorAll(".Post")].find(
      (p) => p.querySelector(".Post__comments")!.textContent === "+",
    )!;
    click(quiet.querySelector(".Post__comments"));
    await v.settled();
    const sheet = document.querySelector(".CommentsSheet")!;
    expect(sheet.querySelector(".LogPostComments__compose")).toBeNull();
    expect(sheet.getBoundingClientRect().height).toBeGreaterThanOrEqual(160);
  });
});
