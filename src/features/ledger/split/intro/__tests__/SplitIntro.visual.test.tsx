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

  it("shows each slide's picture", async () => {
    await v.viewport(PHONE);
    v.render(<SplitIntro isOpen from="home" onClose={() => {}} />);
    await v.settled();
    const ids = [
      "welcome",
      "turn-on",
      "log-what-you-paid",
      "balances",
      "settle-up",
      "people",
      "spending",
    ];
    for (const [i, id] of ids.entries()) {
      expect(document.querySelector(".Slides__dots")?.getAttribute("aria-label")).toBe(
        `slide ${i + 1} of ${ids.length}`,
      );
      await v.sizes(`split intro · ${i + 1} ${id}`);
      if (i < ids.length - 1) {
        [...document.querySelectorAll<HTMLButtonElement>(".Slides__foot button")]
          .find((b) => b.textContent?.trim().toLowerCase() === "next")!
          .click();
        await v.settled();
      }
    }
  });
});
