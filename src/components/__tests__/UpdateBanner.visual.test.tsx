import { describe, it, expect } from "vite-plus/test";
import UpdateBanner from "@/components/UpdateBanner";
import { useVisualHarness } from "@/test/visual";

describe("UpdateBanner (visual)", () => {
  const v = useVisualHarness();

  it("renders the update prompt", async () => {
    v.render(<UpdateBanner onRefresh={() => {}} onDismiss={() => {}} />);

    expect(v.container.querySelector("[role=status]")).not.toBeNull();
    await v.sizes("update banner");
  });

  it("puts it under the nav across the content on wide screens", async () => {
    await v.viewport({ width: 1440, height: 900 });
    v.render(<UpdateBanner onRefresh={() => {}} onDismiss={() => {}} />);
    await v.snapshot("update banner · wide");
  });
});
