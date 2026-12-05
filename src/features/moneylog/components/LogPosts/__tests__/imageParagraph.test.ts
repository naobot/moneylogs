import { describe, expect, it } from "vite-plus/test";
import { imageParagraph } from "../imageParagraph";

const img = "![image](u)";
const insert = (before: string, after: string) =>
  before + imageParagraph(img, before, after) + after;

describe("imageParagraph", () => {
  it("leaves a fresh paragraph after the image in an empty post", () => {
    expect(insert("", "")).toBe(`${img}\n\n`);
  });

  it("puts a blank line between the image and text on the same line", () => {
    expect(insert("lunch ", " was good")).toBe(`lunch \n\n${img}\n\n was good`);
  });

  it("adds only the breaks still missing", () => {
    expect(insert("lunch\n", "\nmore")).toBe(`lunch\n\n${img}\n\nmore`);
    expect(insert("lunch\n\n", "\n\nmore")).toBe(`lunch\n\n${img}\n\nmore`);
  });

  it("adds nothing before the image at the start of the post", () => {
    expect(insert("", "after")).toBe(`${img}\n\nafter`);
  });

  it("leaves a fresh paragraph after the image at the end of the post", () => {
    expect(insert("before", "")).toBe(`before\n\n${img}\n\n`);
  });
});
