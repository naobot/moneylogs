import { describe, it, expect, vi } from "vite-plus/test";

// Someone from before split costs, seeing the slides (the seen-flag write is stubbed).
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "u1", tutorials: {} } }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));

import SplitIntro from "../SplitIntro";
import { PHONE, useVisualHarness } from "@/test/visual";

describe("SplitIntro (visual)", () => {
  const v = useVisualHarness();

  const ids = [
    "welcome",
    "turn-on",
    "log-what-you-paid",
    "balances",
    "settle-up",
    "people",
    "spending",
  ];

  // One test per slide: all seven at every size in one test outran its time limit when
  // the whole suite ran at once.
  it.each(ids.map((id, i) => [i, id] as const))("slide %i: %s", async (i, id) => {
    await v.viewport(PHONE);
    v.render(<SplitIntro isOpen from="home" onClose={() => {}} />);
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
    await v.sizes(`split intro · ${i + 1} ${id}`);
  });
});
