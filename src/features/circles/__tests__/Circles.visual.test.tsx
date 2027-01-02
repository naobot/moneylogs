import { describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Timestamp } from "firebase/firestore";

import type { Circle, CircleInvite, CircleMember, CircleMessage } from "@/types/circle";
import type { Goal } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import type { Profile } from "@/hooks/useProfiles";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
// Talk photos: Storage hands back a picture drawn here (a soup bowl on a table, a plant).
const SOUP = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#c9b79c"/><ellipse cx="200" cy="170" rx="130" ry="70" fill="#f5f3f0"/><ellipse cx="200" cy="160" rx="105" ry="48" fill="#d98c4a"/><circle cx="170" cy="150" r="10" fill="#7a9a5a"/><circle cx="225" cy="165" r="8" fill="#7a9a5a"/></svg>',
)}`;
const PLANTS = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="#dfe6da"/><rect x="100" y="250" width="100" height="110" fill="#b27e6c"/><ellipse cx="150" cy="200" rx="60" ry="90" fill="#5b8a4a"/></svg>',
)}`;
const fetchedPhotos: string[] = [];
vi.mock("firebase/storage", () => ({
  ref: (_: unknown, path: string) => ({ path }),
  getBlob: ({ path }: { path: string }) => {
    fetchedPhotos.push(path);
    return fetch(path.includes("plants") ? PLANTS : SOUP).then((r) => r.blob());
  },
  deleteObject: () => Promise.resolve(),
  uploadBytes: () => Promise.resolve({}),
}));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: [], isLoading: false }),
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "alice", userId: "u-alice", timezone: "UTC" } }),
}));

import Modal from "@/components/Modal";
import { CirclePageView } from "@/features/circles/CirclePage";
import { CircleSheets } from "@/features/circles/CircleSheets";
import { CircleWizard } from "@/features/circles/CircleWizard";
import { CircleInviteView } from "@/features/circles/CircleRoute";
import { CircleInviteRow, CircleListRowView } from "@/features/circles/CirclesSection";
import { PHONE, useVisualHarness } from "@/test/visual";

const TODAY = "2027-01-10";
const jan = { kind: "month" as const, start: "2027-01-01", end: "2027-01-31" };
const at = (iso: string) => ({ toMillis: () => Date.parse(iso) }) as unknown as Timestamp;

const circle = {
  id: "c1",
  title: "january, gently",
  period: jan,
  rhythm: "weekly",
  weekday: 7,
  memberUids: ["u-alice", "u-mika", "u-sam", "u-kai"],
  members: ["alice", "mika", "sam", "kai"],
  createdBy: "alice",
  createdAt: at("2026-12-20T00:00:00Z"),
} as unknown as Circle;

const member = (userDocId: string, label: string, share: number | null): CircleMember =>
  ({
    id: userDocId,
    userDocId,
    uid: `u-${userDocId}`,
    label,
    goalId: "g",
    share,
    joinedAt: at("2026-12-20T00:00:00Z"),
  }) as CircleMember;

const members = [
  member("alice", "less eating out", 29),
  member("mika", "no taxis in january", 47),
  member("sam", "groceries, mostly", 104),
  member("kai", "under last december", null),
];

const msg = (id: string, over: Partial<CircleMessage>): CircleMessage => ({
  id,
  kind: "text",
  authorUid: "u-alice",
  authorDocId: "alice",
  reactions: {},
  createdAt: at("2027-01-10T09:12:00Z"),
  ...over,
});

const messages: CircleMessage[] = [
  msg("m1", {
    kind: "checkIn",
    mood: "great",
    text: "first week done, no takeaway",
    createdAt: at("2027-01-03T20:00:00Z"),
  }),
  msg("m2", {
    authorUid: "u-sam",
    authorDocId: "sam",
    text: "groceries are harder than I thought. new year shop got me",
  }),
  msg("m3", {
    kind: "cheer",
    authorUid: "u-kai",
    authorDocId: "kai",
    cheer: "one_day",
    to: "sam",
    createdAt: at("2027-01-10T09:30:00Z"),
  }),
  msg("m4", {
    kind: "checkIn",
    authorUid: "u-mika",
    authorDocId: "mika",
    mood: "good",
    text: "walked home twice in the snow",
    reactions: { "u-alice": "♡", "u-sam": "♡", "u-kai": "☆" },
    createdAt: at("2027-01-10T10:05:00Z"),
  }),
  msg("m5", {
    kind: "checkIn",
    authorUid: "u-sam",
    authorDocId: "sam",
    mood: "wobbly",
    createdAt: at("2027-01-10T10:20:00Z"),
  }),
  msg("m6", { text: "same, the first week is the hardest", createdAt: at("2027-01-10T11:00:00Z") }),
];

/** A longer talk: enough to scroll its box, with runs of one person and reactions. */
const longTalk: CircleMessage[] = [
  ...messages,
  // A run: Alice again within minutes, so no second "you · 11:01".
  msg("m7", {
    text: "but it gets easier",
    reactions: { "u-mika": "(っ)" },
    createdAt: at("2027-01-10T11:01:00Z"),
  }),
  msg("m8", {
    authorUid: "u-kai",
    authorDocId: "kai",
    text: "cooked four nights this week, felt good",
    reactions: { "u-alice": "☆", "u-mika": "✓", "u-sam": "☆" },
    createdAt: at("2027-01-10T12:10:00Z"),
  }),
  msg("m9", {
    authorUid: "u-kai",
    authorDocId: "kai",
    text: "leftovers for lunch too",
    createdAt: at("2027-01-10T12:11:00Z"),
  }),
  msg("m10", {
    authorUid: "u-mika",
    authorDocId: "mika",
    text: "nice, that's the trick",
    reactions: { "u-kai": "♡" },
    createdAt: at("2027-01-10T12:30:00Z"),
  }),
];

const profile = (id: string, displayName: string): Profile => ({
  id,
  displayName,
  displayLocation: null,
  timezone: "UTC",
  avatar: null,
});
const profiles = {
  profiles: new Map(
    [
      profile("alice", "Alice"),
      profile("mika", "Mika"),
      profile("sam", "Sam"),
      profile("kai", "Kai"),
    ].map((p) => [p.id, p]),
  ),
  isLoading: false,
};

const noop = () => {};

/** A goal circle (mockups: CirclePage, CircleJoin, GoalsCircles). */
describe("circles (visual)", () => {
  const v = useVisualHarness();

  it("the circle page: how's it going, who's in it, and the talk", async () => {
    v.render(
      <MemoryRouter>
        <div style={{ maxWidth: 560 }}>
          <CirclePageView
            circle={circle}
            members={members}
            messages={longTalk}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            // A Sunday: the weekly check-in is asked.
            today="2027-01-10"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={noop}
            myGoal={{ sentence: "Eating out under 30,000 JPY", to: "/goals?goal=g" }}
          />
        </div>
      </MemoryRouter>,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("how's the week going?");
    expect(text).toContain("(•~•)");
    expect(text).toContain("ahead of pace · good, today");
    expect(text).toContain("over · wobbly, today");
    expect(text).toContain("no limit yet · no word yet");
    expect(text).toContain("your goal Eating out under 30,000 JPY");
    expect(text).toContain("Kai cheered Sam: one day at a time");
    // Reactions are bare pixel icons, one per person (no counts), named for screen
    // readers; yours first among the same, pressed.
    const reactions = [...v.container.querySelectorAll(".CircleMessage__reaction")];
    expect(reactions.map((r) => r.getAttribute("aria-label"))).toEqual([
      "your heart: take it back",
      "heart from Sam",
      "star from Kai",
      "high five from Mika",
      "your star: take it back",
      "star from Sam",
      "check from Mika",
      "heart from Kai",
    ]);
    expect(reactions.every((r) => !/\d/.test(r.textContent ?? ""))).toBe(true);
    expect(reactions.every((r) => r.querySelector(".Icon img"))).toBe(true);
    // Runs: one "who · time" for Alice's two lines, and for Kai's.
    const whos = [...v.container.querySelectorAll(".CircleMessage__who")].map((w) => w.textContent);
    expect(whos).toEqual(["Sam · 09:12", "you · 11:00", "Kai · 12:10", "Mika · 12:30"]);
    // The talk scrolls in its own box, opened at the newest message.
    await v.settled();
    const box = v.container.querySelector<HTMLElement>(".CircleTalk__scroll")!;
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    expect(box.scrollHeight - box.scrollTop - box.clientHeight).toBeLessThanOrEqual(1);
    // Others' rows cheer them on; your own doesn't, and the composer has no ♡ any more.
    const cheers = [...v.container.querySelectorAll(".CircleMember__row--cheer")];
    expect(cheers.map((b) => b.getAttribute("aria-label")?.split(":")[0])).toEqual([
      "cheer Mika on",
      "cheer Sam on",
      "cheer Kai on",
    ]);
    expect(v.container.querySelector(".CircleComposer")?.textContent).not.toContain("♡");
    // Never an amount or a currency, but in your own goal's line, which only you see.
    const yours = v.container.querySelector(".CircleMember__goal")?.textContent ?? "";
    expect(text.replace(yours, "")).not.toMatch(/JPY|¥|\$/);
    await v.sizes("circles · circle page");
  });

  it("photos in the talk: alone or with a caption, yours at the right", async () => {
    const photo = (name: string, width: number, height: number) => ({
      path: `circles/c1/u-x/${name}.jpg`,
      width,
      height,
    });
    v.render(
      <MemoryRouter>
        <div style={{ maxWidth: 560 }}>
          <CirclePageView
            circle={circle}
            members={members}
            messages={[
              msg("p1", {
                authorUid: "u-mika",
                authorDocId: "mika",
                text: "soup night, four portions for 600 yen",
                image: photo("soup", 1600, 1200),
                reactions: { "u-alice": "♡", "u-kai": "♡" },
                createdAt: at("2027-01-10T18:00:00Z"),
              }),
              msg("p2", {
                authorUid: "u-mika",
                authorDocId: "mika",
                text: "leftovers tomorrow",
                createdAt: at("2027-01-10T18:01:00Z"),
              }),
              msg("p3", {
                image: photo("plants", 900, 1200),
                createdAt: at("2027-01-10T18:20:00Z"),
              }),
            ]}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            today="2027-01-10"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={noop}
          />
        </div>
      </MemoryRouter>,
    );
    await v.settled();
    await vi.waitFor(() =>
      expect(v.container.querySelectorAll(".CircleMessage__photo img")).toHaveLength(2),
    );
    await Promise.all(
      [...v.container.querySelectorAll("img")].map((img) => img.decode().catch(() => {})),
    );
    const photos = [...v.container.querySelectorAll<HTMLElement>(".CircleMessage__photo")];
    // Held at its own shape: 4:3 and 3:4.
    const [soup, plants] = photos.map((p) => p.getBoundingClientRect());
    expect(soup.width / soup.height).toBeCloseTo(4 / 3, 1);
    expect(plants.width / plants.height).toBeCloseTo(3 / 4, 1);
    expect(photos.map((p) => p.getAttribute("aria-label"))).toEqual([
      "Mika's photo, full size",
      "your photo, full size",
    ]);
    // A photo always says who sent it (that's where you tap to react); the words after
    // it run on under it.
    const whos = [...v.container.querySelectorAll(".CircleMessage__who")].map((w) => w.textContent);
    expect(whos).toEqual(["Mika · 18:00", "you · 18:20"]);
    expect(v.container.querySelector(".CircleComposer__pick")?.getAttribute("aria-label")).toBe(
      "add a photo",
    );
    await v.sizes("circles · photos in the talk");
  });

  it("a long talk fetches only the photos near what's on screen", async () => {
    fetchedPhotos.length = 0;
    // Thirty photos, a minute apart, oldest first: the talk opens at the newest.
    const many = Array.from({ length: 30 }, (_, i) =>
      msg(`q${i}`, {
        authorUid: "u-mika",
        authorDocId: "mika",
        image: { path: `circles/c1/u-mika/far-${i}.jpg`, width: 1600, height: 1200 },
        createdAt: at(
          `2027-01-10T${String(8 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00Z`,
        ),
      }),
    );
    v.render(
      <MemoryRouter>
        <div style={{ maxWidth: 560 }}>
          <CirclePageView
            circle={circle}
            members={members}
            messages={many}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            today="2027-01-10"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={noop}
          />
        </div>
      </MemoryRouter>,
    );
    await v.settled();
    await vi.waitFor(() => expect(fetchedPhotos.length).toBeGreaterThan(0));
    await v.settled();
    const fetched = new Set(fetchedPhotos);
    // The newest are fetched; the oldest, far above the box's view, aren't.
    expect(fetched.has("circles/c1/u-mika/far-29.jpg")).toBe(true);
    expect(fetched.has("circles/c1/u-mika/far-0.jpg")).toBe(false);
    expect(fetched.size).toBeLessThan(15);
  });

  it("a message's sheet: the pixel reactions, yours inverted", async () => {
    v.render(
      <CircleSheets
        sheet={{ kind: "message", message: longTalk[7] }}
        circle={circle}
        me={{ uid: "u-alice", userDocId: "alice" }}
        myLabel="less eating out"
        muted={false}
        running
        nameOf={(id) => profiles.profiles.get(id)?.displayName ?? "…"}
        onClose={noop}
        onOpen={noop}
        onReact={noop}
        onDelete={noop}
        onCheer={noop}
        onInvite={noop}
        onLabel={noop}
        onRename={noop}
        onLeave={noop}
        onMute={noop}
      />,
    );
    const body = document.getElementById("modal-root")!;
    const quick = [...body.querySelectorAll(".CircleSheet__reaction")];
    expect(quick.map((b) => b.getAttribute("aria-label"))).toEqual([
      "heart",
      "star",
      "high five",
      "check",
    ]);
    expect(quick.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "false",
      "true",
      "false",
      "false",
    ]);
    await v.sizes("circles · message sheet");
  });

  it("on a phone: the page scrolls inside the bounded .Content, the composer pinned", async () => {
    // .Content is bounded and clips (overflow hidden): a page that doesn't scroll itself
    // loses everything below the fold, the members and the talk.
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter>
        {/* The harness lays pages out in a flex column: hold .Content to a phone's height. */}
        <div className="Content" style={{ height: 500, flex: "none" }}>
          <CirclePageView
            circle={circle}
            members={members}
            messages={messages}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            today="2027-01-10"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={noop}
          />
        </div>
      </MemoryRouter>,
    );
    await v.settled();
    const page = v.container.querySelector<HTMLElement>(".CirclePage")!;
    expect(page.clientHeight).toBeLessThanOrEqual(500);
    expect(page.scrollHeight).toBeGreaterThan(page.clientHeight);
    expect(getComputedStyle(page).overflowY).toBe("auto");
    page.scrollTop = page.scrollHeight;
    await v.settled();
    expect(page.scrollTop).toBeGreaterThan(0);
    // Scrolled to the end, the composer still sits at the pane's bottom.
    const composer = v.container.querySelector<HTMLElement>(".CircleComposer")!;
    const pane = page.getBoundingClientRect();
    expect(Math.round(composer.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
      Math.round(pane.bottom),
    );
    await v.snapshot("circles phone · page scrolled to the talk");
  });

  it("a blocked member's message, and a talk cleared after the end", async () => {
    v.render(
      <MemoryRouter>
        <div style={{ maxWidth: 560 }}>
          <CirclePageView
            circle={circle}
            members={members}
            messages={messages.slice(1, 3)}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            today="2027-01-12"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={noop}
            isBlocked={(id) => id === "sam"}
          />
          <CirclePageView
            circle={{
              ...circle,
              period: { kind: "month", start: "2026-11-01", end: "2026-11-30" },
              talkClearedAt: at("2027-01-01T04:00:00Z"),
            }}
            members={members.map((m, i) => ({ ...m, outcome: i === 2 ? "missed" : "met" }))}
            messages={[]}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            today="2027-01-12"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={noop}
          />
        </div>
      </MemoryRouter>,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("hidden: you blocked them");
    expect(text).not.toContain("groceries are harder");
    expect(text).toContain("Kai cheered Sam");
    expect(text).toContain("The talk was cleared a month after the circle ended.");
    await v.sizes("circles · blocked and cleared");
  });

  it("a circle that hasn't started: when, who's ready, talk but no cheers", async () => {
    const cheer = vi.fn();
    v.render(
      <MemoryRouter>
        <div style={{ maxWidth: 560 }}>
          <CirclePageView
            circle={circle}
            members={members.map((m) => ({ ...m, share: 0 }))}
            messages={[]}
            profiles={profiles}
            me={{ uid: "u-alice", userDocId: "alice" }}
            today="2026-12-28"
            timezone="UTC"
            onSay={noop}
            onReact={noop}
            onOpenMessage={noop}
            onOpenMenu={noop}
            onCheer={cheer}
          />
        </div>
      </MemoryRouter>,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("starts in 4 days · fri 1 jan");
    expect(text).toContain("Check-ins and cheers start on day one.");
    expect(text).toContain("Say hello while you wait.");
    expect(text).not.toContain("how's the week going?");
    expect(v.container.querySelectorAll(".CircleMember__row--cheer")).toHaveLength(0);
    expect(v.container.querySelectorAll(".GoalRow__track")).toHaveLength(0);
    expect(v.container.querySelectorAll(".CircleMember .GoalRow__detail")[1]?.textContent).toBe(
      "ready",
    );
    expect(v.container.querySelector(".CircleComposer input")).not.toBeNull();
    await v.sizes("circles · not started");
  });

  it("an invite, before joining", async () => {
    v.render(
      <MemoryRouter>
        <div style={{ maxWidth: 560 }}>
          <CircleInviteView
            preview={{
              title: "january, gently",
              period: jan,
              rhythm: "weekly",
              weekday: 7,
              invitedBy: "alice",
              invitedByName: "Alice",
              members: [
                { userDocId: "alice", name: "Alice", label: "less eating out" },
                { userDocId: "mika", name: "Mika", label: "no taxis in january" },
              ],
              joinError: null,
            }}
            today="2026-12-28"
            onJoin={noop}
            onDecline={noop}
          />
        </div>
      </MemoryRouter>,
    );
    expect(v.container.textContent).toContain("Alice asked you into a goal circle.");
    await v.sizes("circles · invite");
  });

  it("circle rows on /goals and home: an invite, running, ended", async () => {
    const invite = {
      circleId: "c2",
      title: "no-spend february",
      invitedByName: "Mika",
    } as CircleInvite;
    v.render(
      <MemoryRouter>
        <div className="Window GoalsPage" style={{ maxWidth: 560 }}>
          <ul className="CircleList">
            <CircleInviteRow invite={invite} />
            <CircleListRowView circle={circle} today={TODAY} mine={members[0]} />
            <CircleListRowView
              circle={{ ...circle, id: "c3", title: "saving for the trip" }}
              today={TODAY}
              mine={members[2]}
            />
            <CircleListRowView
              circle={{
                ...circle,
                id: "c5",
                title: "no-spend february",
                period: { kind: "month", start: "2027-02-01", end: "2027-02-28" },
              }}
              today={TODAY}
              mine={{ ...members[1], share: 0 }}
            />
          </ul>
          <ul className="CircleList CircleList--ended">
            <CircleListRowView
              circle={{
                ...circle,
                id: "c4",
                title: "december, quietly",
                period: { kind: "month", start: "2026-12-01", end: "2026-12-31" },
              }}
              today={TODAY}
              mine={{ ...members[0], share: 86, outcome: "met" }}
            />
          </ul>
        </div>
      </MemoryRouter>,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("Mika asked you into no-spend february");
    expect(text).toContain("4 in it · on track");
    expect(text).toContain("✓ met");
    expect(text).toContain("starts in 22 days");
    await v.sizes("circles · rows");
  });

  it("joining: one of your goals with the circle's days, or a new one", async () => {
    const ledger = {
      id: "l1",
      title: "personal",
      defaultCurrency: "JPY",
      memberUids: ["u-alice"],
      categories: [{ id: "food", name: "Eating out", order: 0 }],
    } as unknown as Ledger;
    const g = (id: string, over: Partial<Goal>) =>
      ({
        id,
        ledgerId: "l1",
        scope: { kind: "total" },
        currency: "JPY",
        period: jan,
        target: { kind: "amount", amount: 120000 },
        ...over,
      }) as Goal;
    v.render(
      <Modal isOpen onClose={noop} className="GoalSheet">
        <Modal.Header title="join circle · step 1 of 3" />
        <Modal.Body>
          <CircleWizard
            ledgers={[ledger]}
            today="2026-12-28"
            me={{ name: "Alice" }}
            join={{ title: "january, gently", period: jan, rhythm: "weekly", weekday: 7 }}
            goals={[
              g("g1", { circleIds: ["c9"] }),
              g("g2", { scope: { kind: "categories", categoryIds: ["food"] } }),
            ]}
            circleTitle={(id) => (id === "c9" ? "flatmates" : undefined)}
            onCancel={noop}
            onSave={noop}
          />
        </Modal.Body>
      </Modal>,
    );
    const body = document.getElementById("modal-root")!;
    act(() => body.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0].click());
    expect(body.textContent).toContain("Which goal?");
    expect(body.textContent).toContain("also in flatmates");
    expect(body.textContent).toContain("a new goal…");
    await v.sizes("circles · join · which goal");
  });

  it("the new-circle wizard: a weekly rhythm", async () => {
    v.render(
      <Modal isOpen onClose={noop} className="GoalSheet">
        <Modal.Header title="new circle · step 2 of 6" />
        <Modal.Body>
          <CircleWizard
            ledgers={[]}
            today="2026-12-28"
            me={{ name: "Alice" }}
            onCancel={noop}
            onSave={noop}
          />
        </Modal.Body>
      </Modal>,
    );
    const body = document.getElementById("modal-root")!;
    const button = (text: string) =>
      [...body.querySelectorAll("button")].find((b) =>
        b.textContent
          ?.replace(/\(•\)|\( \)/, "")
          .trim()
          .toLowerCase()
          .startsWith(text),
      )!;
    const name = body.querySelector<HTMLInputElement>("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        name,
        "january, gently",
      );
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => button("next month").click());
    act(() => body.querySelector<HTMLButtonElement>(".Wizard__actions .Button--primary")!.click());
    act(() => button("once a week").click());
    act(() => button("sun").click());
    expect(body.textContent).toContain("How often to check in?");
    await v.sizes("circles · new circle wizard");
  });
});
