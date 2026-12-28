import { describe, it, expect, vi } from "vite-plus/test";

// Someone from before goals, seeing the slides (the seen-flag write is stubbed).
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "u1", tutorials: {} } }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));

import { MemoryRouter } from "react-router-dom";
import GoalsIntro from "../GoalsIntro";
import { PHONE, useVisualHarness } from "@/test/visual";

describe("GoalsIntro (visual)", () => {
  const v = useVisualHarness();

  const ids = ["welcome", "set-one", "how-its-going", "circles", "your-call"];

  // One test per slide, as the split slides do, so no one test outruns its time limit.
  it.each(ids.map((id, i) => [i, id] as const))("slide %i: %s", async (i, id) => {
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter>
        <GoalsIntro isOpen from="home" onClose={() => {}} newYear />
      </MemoryRouter>,
    );
    await v.settled();
    for (let step = 0; step < i; step++) {
      [...document.querySelectorAll<HTMLButtonElement>(".Slides__foot button")]
        .find((b) => b.textContent?.trim().toLowerCase() === "next")!
        .click();
      await v.settled();
    }
    expect(document.querySelector(".Slides__dots")?.getAttribute("aria-label")).toBe(
      `slide ${i + 1} of ${ids.length}`,
    );
    await v.sizes(`goals intro · ${i + 1} ${id}`);
  });

  // From February 2027 the copy is plain again: its welcome and last slide, to see them fit.
  it.each([
    [0, "welcome"],
    [4, "your-call"],
  ] as const)("plain copy, slide %i: %s", async (i, id) => {
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter>
        <GoalsIntro isOpen from="home" onClose={() => {}} newYear={false} />
      </MemoryRouter>,
    );
    await v.settled();
    for (let step = 0; step < i; step++) {
      [...document.querySelectorAll<HTMLButtonElement>(".Slides__foot button")]
        .find((b) => b.textContent?.trim().toLowerCase() === "next")!
        .click();
      await v.settled();
    }
    await v.sizes(`goals intro plain · ${i + 1} ${id}`);
  });
});
