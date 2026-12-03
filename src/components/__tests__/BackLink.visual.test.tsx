import { describe, it, expect } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import BackLink from "@/components/BackLink";
import { useVisualHarness } from "@/test/visual";

/** The top of the terms / privacy pages: back link above the title. */
const PageTop = () => (
  <MemoryRouter>
    <div className="AboutPage PrivacyPage">
      <BackLink />
      <h2>terms of use</h2>
    </div>
  </MemoryRouter>
);

describe("BackLink (visual)", () => {
  const v = useVisualHarness();

  it("sits above the title with a full tap height", async () => {
    v.render(<PageTop />);
    const link = document.querySelector(".BackLink")!;
    expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(36);
    await v.sizes("back link");
  });
});
