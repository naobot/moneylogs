import { describe, it, expect } from "vite-plus/test";

import { currentSectionIndex, sectionLabel } from "../manageSections";

describe("currentSectionIndex", () => {
  const tops = [0, 200, 420, 700];

  it("is the first section at the top", () => {
    expect(currentSectionIndex(tops, 0, false)).toBe(0);
  });

  it("is the last section that has reached the line near the top", () => {
    expect(currentSectionIndex(tops, 180, false)).toBe(1);
    expect(currentSectionIndex(tops, 430, false)).toBe(2);
  });

  it("is the last section once the column can't scroll further", () => {
    expect(currentSectionIndex(tops, 500, true)).toBe(3);
  });

  it("stays on the first when everything fits without scrolling", () => {
    expect(currentSectionIndex(tops, 0, true)).toBe(0);
  });

  it("is -1 with no sections", () => {
    expect(currentSectionIndex([], 0, false)).toBe(-1);
  });
});

describe("sectionLabel", () => {
  it("leaves out the danger label's hidden !", () => {
    const h4 = document.createElement("h4");
    h4.innerHTML = '<span aria-hidden="true">! </span>leave or delete';
    expect(sectionLabel(h4)).toBe("leave or delete");
  });

  it("is empty without a label", () => {
    expect(sectionLabel(null)).toBe("");
  });
});
