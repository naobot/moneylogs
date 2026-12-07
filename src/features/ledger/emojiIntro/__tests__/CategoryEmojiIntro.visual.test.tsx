import { describe, it, expect, vi } from "vite-plus/test";

// Someone from before category emoji, seeing the announcement (the seen-flag write is stubbed).
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "u1", tutorials: {} } }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));

import CategoryEmojiIntro from "../CategoryEmojiIntro";
import { PHONE, useVisualHarness } from "@/test/visual";

describe("CategoryEmojiIntro (visual)", () => {
  const v = useVisualHarness();

  it("shows a log's rows with emoji, then close and Pick emojis", async () => {
    await v.viewport(PHONE);
    v.render(<CategoryEmojiIntro ready onPick={() => {}} />);
    await v.settled();
    const modal = document.querySelector<HTMLElement>(".CategoryEmojiIntro")!;
    expect(modal.querySelectorAll(".CategoryEmojiIntro__row")).toHaveLength(3);
    const buttons = [...modal.querySelectorAll(".Modal__footer button")].map((b) =>
      b.textContent?.trim().toLowerCase(),
    );
    expect(buttons.slice(-2)).toEqual(["close", "pick emojis"]);
    // The × is there too (every modal has one).
    expect(modal.querySelector('[aria-label="Close"]')).not.toBeNull();
    await v.sizes("category emoji intro");
  });
});
