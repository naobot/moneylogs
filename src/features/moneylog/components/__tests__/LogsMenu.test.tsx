import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const state = vi.hoisted(() => ({
  unreadPostsFor: new Set<string>(),
  unreadCommentsOn: new Set<string>(),
  dragEnabled: true,
}));

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "me", viewTracking: {} } }),
}));
vi.mock("@/utils/unread", () => ({
  memberHasUnreadPosts: ({ member }: { member: { id: string } }) =>
    state.unreadPostsFor.has(member.id),
  postHasUnreadComments: (post: { id: string }) => state.unreadCommentsOn.has(post.id),
  unreadPostCount: ({ member }: { member: { id: string } }) =>
    state.unreadPostsFor.has(member.id) ? 2 : 0,
}));
vi.mock("@/hooks/useDragReorderEnabled", () => ({ default: () => state.dragEnabled }));
vi.mock("@/platform", () => ({ storage: { getJSON: () => null, setJSON: () => {} } }));
vi.mock("@/components/Avatar", () => ({
  default: ({ name }: { name?: string }) => <span className="mock-avatar">{name}</span>,
}));

import LogsMenu from "../LogsMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = [
  { id: "me", displayName: "Me" },
  { id: "mina", displayName: "Mina" },
  { id: "sam", displayName: "Sam" },
] as never[];
const posts = [
  { id: "p-me", author: { id: "me" } },
  { id: "p-mina", author: { id: "mina" } },
  { id: "p-sam", author: { id: "sam" } },
] as never[];

describe("LogsMenu member rows", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.unreadPostsFor = new Set();
    state.unreadCommentsOn = new Set();
    state.dragEnabled = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (layout: "strip" | "list" = "list") =>
    act(() =>
      root.render(
        <LogsMenu
          layout={layout}
          displaySummary={false}
          displayAll
          logMembers={members}
          logPosts={posts}
          onChangeUser={() => {}}
          groupId="g1"
          maxMembers={6}
        />,
      ),
    );
  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLElement>(".LogsMenu__item")).find((el) =>
      el.querySelector(".mock-avatar")?.textContent?.includes(name),
    )!;
  const badge = (name: string) => row(name).querySelector(".LogsMenu__item__badge");

  it("tags new posts with the bell and a count, new comments with a bubble, and frames both", () => {
    state.unreadPostsFor = new Set(["mina"]);
    state.unreadCommentsOn = new Set(["p-sam"]);
    render();

    // The tag sits with the name; the count is shown, the words are for screen readers.
    expect(row("Mina").querySelector(".LogsMenu__item__name .LogsMenu__item__badge")).not.toBe(
      null,
    );
    expect(badge("Mina")!.textContent).toBe("22 new posts");
    expect(row("Mina").classList).toContain("LogsMenu__item--fresh");

    expect(badge("Sam")!.textContent).toBe("new comments");
    expect(row("Sam").classList).toContain("LogsMenu__item--fresh");

    // No loose icons left in the row itself.
    expect(row("Mina").querySelectorAll(":scope > .Icon")).toHaveLength(0);
  });

  it("lists members under a label with how many of the places are taken, you marked", () => {
    render();
    expect(container.querySelector(".SectionLabel")!.textContent).toBe("members3 of 6");
    expect(row("Me").textContent).toContain("you");
  });

  it("on phones: everyone first, then each member, as pressable avatar buttons", () => {
    render("strip");
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.map((b) => b.textContent)).toEqual([
      "alleveryone",
      "MeMe",
      "MinaMina",
      "SamSam",
    ]);
    expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    // No drag grip on the strip, and no "you": the strip is short on room.
    expect(container.querySelector(".LogsMenu__item__dragHandle")).toBeNull();
    expect(container.textContent).not.toContain("you");
  });

  it("shows one chip when a member has both new posts and new comments", () => {
    state.unreadPostsFor = new Set(["mina"]);
    state.unreadCommentsOn = new Set(["p-mina"]);
    render();
    expect(row("Mina").querySelectorAll(".LogsMenu__item__badge")).toHaveLength(1);
    expect(badge("Mina")!.textContent).toBe("22 new posts");
  });

  it("leaves quiet rows plain", () => {
    render();
    expect(badge("Mina")).toBeNull();
    expect(row("Mina").classList).not.toContain("LogsMenu__item--fresh");
  });

  it("only renders the drag grip when reordering is possible", () => {
    render();
    expect(row("Mina").querySelector(".LogsMenu__item__dragHandle")).not.toBeNull();

    state.dragEnabled = false;
    render();
    expect(row("Mina").querySelector(".LogsMenu__item__dragHandle")).toBeNull();
  });
});
