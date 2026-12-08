import { describe, expect, it } from "vite-plus/test";
import { growFrom, popTop } from "../commentPop";

describe("popTop", () => {
  it("stays where the comment was when its full height fits below", () => {
    expect(popTop(500, 200, 800)).toBe(500);
  });

  it("moves up just enough to fit above the bottom margin", () => {
    expect(popTop(600, 300, 800)).toBe(800 - 12 - 300);
  });

  it("never goes above the top margin when the comment is taller than the screen", () => {
    expect(popTop(600, 2000, 800)).toBe(12);
  });
});

describe("growFrom", () => {
  it("clips to the band the comment covered in the thread", () => {
    expect(growFrom(100, 150, 400)).toBe("inset(100px 0 150px 0)");
  });

  it("opens from the top when it didn't move", () => {
    expect(growFrom(0, 150, 400)).toBe("inset(0px 0 250px 0)");
  });
});
