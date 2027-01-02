import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("@/config/firebase-config", () => ({ storage: {} }));

import { fitWithin } from "../useImageUpload";

describe("fitWithin", () => {
  it("shrinks the longest side to the limit, keeping the shape", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it("never enlarges, and never rounds a side away", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(10000, 2, 1600)).toEqual({ width: 1600, height: 1 });
  });
});
