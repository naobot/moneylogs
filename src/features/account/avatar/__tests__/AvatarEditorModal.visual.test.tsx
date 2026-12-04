import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";
import { useVisualHarness } from "@/test/visual";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc1", userId: "a1", displayName: "Nao" } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));

import { AvatarEditorModal } from "../AvatarEditorModal";

// Draw your avatar: pen | eraser as a worded Switch above the presets and the canvas.
describe("AvatarEditorModal (visual)", () => {
  const v = useVisualHarness();

  it("renders the pen and the eraser on a phone", async () => {
    await page.viewport(390, 844);
    v.render(<AvatarEditorModal isOpen onClose={() => {}} />);
    await v.settled();

    const tool = document.querySelector<HTMLButtonElement>(".AvatarEditor__tool [role=switch]")!;
    expect(tool).toHaveAttribute("aria-checked", "false");
    await v.sizes("avatar editor, pen");

    act(() => tool.click());
    expect(tool).toHaveAttribute("aria-checked", "true");
    expect(document.querySelector(".AvatarEditor__canvas--eraser")).not.toBeNull();
    await v.sizes("avatar editor, eraser");
  });
});
