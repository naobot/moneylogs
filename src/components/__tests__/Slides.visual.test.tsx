import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";

// The real sublog intro, with a signed-in user who has already seen it (nothing to save).
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "u1", tutorials: { sublogIntro: true } } }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));

import SublogIntro from "@/features/ledger/sublogs/SublogIntro";
import { PHONE, useVisualHarness } from "@/test/visual";

const footerButtons = () =>
  Array.from(document.querySelectorAll<HTMLButtonElement>(".Slides__foot button")).map((b) =>
    b.textContent?.trim().toLowerCase(),
  );
const click = (text: string) =>
  act(() =>
    Array.from(document.querySelectorAll<HTMLButtonElement>(".Slides__foot button"))
      .find((b) => b.textContent?.trim().toLowerCase() === text)!
      .click(),
  );

describe("Slides (visual)", () => {
  const v = useVisualHarness();

  it("opens on the first slide: skip and next, no back", async () => {
    v.render(<SublogIntro isOpen from="help" onClose={() => {}} onStart={() => {}} />);

    expect(footerButtons()).toEqual(["skip", "next"]);
    // The example is a plain 1px card on white, not the 4px fresh edge.
    const example = getComputedStyle(document.querySelector(".Slides__example")!);
    expect(example.borderLeftWidth).toBe("1px");
    await v.sizes("first slide");
  });

  it("adds back after the first slide", async () => {
    v.render(<SublogIntro isOpen from="help" onClose={() => {}} onStart={() => {}} />);
    click("next");

    expect(footerButtons()).toEqual(["skip", "back", "next"]);
    await v.sizes("middle slide");
  });

  it("swaps next for the action on the last slide", async () => {
    v.render(<SublogIntro isOpen from="help" onClose={() => {}} onStart={() => {}} />);
    for (let i = 0; i < 6; i++) click("next");

    expect(footerButtons()).toEqual(["later", "back", "start a sublog"]);
    await v.sizes("last slide with action");
  });

  it("is a tall sheet on phones, the same height on every slide", async () => {
    await v.viewport(PHONE);
    v.render(<SublogIntro isOpen from="help" onClose={() => {}} />);
    await v.settled();
    const sheet = () => document.querySelector<HTMLElement>(".Modal__content.Slides")!;
    const first = sheet().getBoundingClientRect();
    expect(first.width).toBe(PHONE.width);
    expect(Math.round(first.bottom)).toBe(PHONE.height);
    expect(first.height).toBe(Math.min(640, Math.floor(PHONE.height * 0.9)));

    for (let i = 0; i < 6; i++) click("next");
    await v.settled();
    expect(sheet().getBoundingClientRect().height).toBe(first.height);
    // No action here: the last slide ends with done.
    expect(footerButtons()).toEqual(["back", "done"]);
    await v.snapshot("last slide without action");
  });

  it("is a centred box on wide screens", async () => {
    await v.viewport({ width: 1440, height: 900 });
    v.render(<SublogIntro isOpen from="home" onClose={() => {}} onStart={() => {}} />);
    await v.settled();
    expect(document.querySelector<HTMLElement>(".Slides")!.getBoundingClientRect().width).toBe(450);
    await v.snapshot("wide");
  });

  it("themes in night shift", async () => {
    v.night();
    v.render(<SublogIntro isOpen from="help" onClose={() => {}} onStart={() => {}} />);
    click("next");
    await v.snapshot("night");
  });
});
