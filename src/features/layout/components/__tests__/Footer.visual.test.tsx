import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { PHONE, useVisualHarness } from "@/test/visual";

import Footer from "../Footer";
import { FOOTER_IDLE_MS, SETTLE_MS } from "../../useIdleHidden";
import "@/App.scss";

// A page that scrolls its own body over the footer, as Layout lays them out.
const Page = () => (
  <MemoryRouter>
    <div className="Container" style={{ height: 400 }}>
      <div className="Content">
        <div className="Content__body" data-testid="body">
          <div style={{ height: 1200 }}>a long page</div>
        </div>
      </div>
      <Footer />
    </div>
  </MemoryRouter>
);

describe("Footer (visual)", () => {
  const v = useVisualHarness();

  it("folds away when idle, its room going to the page, and comes back on scroll", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await v.viewport(PHONE);
    v.render(<Page />);
    const shell = v.container.querySelector<HTMLElement>(".FooterShell")!;
    const body = v.container.querySelector<HTMLElement>("[data-testid=body]")!;
    await v.sizes("footer");
    await v.settled();
    const open = shell.getBoundingClientRect().height;
    const bodyOpen = body.getBoundingClientRect().height;
    expect(open).toBeGreaterThan(20);

    act(() => vi.advanceTimersByTime(FOOTER_IDLE_MS));
    act(() => vi.advanceTimersByTime(SETTLE_MS));
    vi.useRealTimers();
    await v.settled();
    await new Promise((r) => setTimeout(r, 400));
    expect(shell.getBoundingClientRect().height).toBe(0);
    expect(getComputedStyle(shell).visibility).toBe("hidden");
    expect(body.getBoundingClientRect().height).toBeCloseTo(bodyOpen + open, 0);
    await v.snapshot("footer folded");

    act(() => {
      body.scrollTop = 200;
      body.dispatchEvent(new Event("scroll"));
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(shell.getBoundingClientRect().height).toBeCloseTo(open, 0);
    expect(getComputedStyle(shell).visibility).toBe("visible");
  });
});
