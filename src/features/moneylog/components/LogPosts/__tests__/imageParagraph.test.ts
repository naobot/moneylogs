import { describe, expect, it } from "vite-plus/test";
import { TextAreaTextApi } from "@uiw/react-md-editor";
import { imageParagraph, insertImageParagraph } from "../imageParagraph";

const img = "![image](u)";
/** The post after inserting, with the cursor marked as "|". */
const insert = (before: string, after: string) => {
  const { text, swallow, caret } = imageParagraph(img, before, after);
  return before + text.slice(0, caret) + "|" + text.slice(caret) + after.slice(swallow);
};
/** The post after inserting, then typing "x": what's typed must be its own paragraph. */
const typed = (before: string, after: string) => insert(before, after).replace("|", "x");

describe("imageParagraph", () => {
  it("in an empty post: the image, then a fresh paragraph", () => {
    expect(insert("", "")).toBe(`${img}\n\n|`);
  });

  it("splits a line it lands in, the cursor on its own line between", () => {
    expect(insert("lunch ", " was good")).toBe(`lunch \n\n${img}\n\n|\n\n was good`);
  });

  it("adds only the breaks still missing before it", () => {
    expect(insert("lunch\n", "more")).toBe(`lunch\n\n${img}\n\n|\n\nmore`);
    expect(insert("lunch\n\n", "more")).toBe(`lunch\n\n${img}\n\n|\n\nmore`);
  });

  it("adds nothing before the image at the start of the post", () => {
    expect(insert("", "after")).toBe(`${img}\n\n|\n\nafter`);
  });

  it("leaves a fresh paragraph after the image at the end of the post", () => {
    expect(insert("before", "")).toBe(`before\n\n${img}\n\n|`);
    expect(insert("before", "\n\n")).toBe(`before\n\n${img}\n\n|`);
  });

  it("never joins what's typed next to the image, whatever breaks follow it", () => {
    for (const after of ["more", "\nmore", "\n\nmore", "\n\n\nmore", " \n\t\nmore", "\n", ""]) {
      const post = typed("", after);
      expect(post.split(/\n[ \t]*\n/), JSON.stringify(after)).toContain("x");
    }
  });

  it("keeps the indent of the text that follows", () => {
    expect(insert("", "\n    code")).toBe(`${img}\n\n|\n\n    code`);
  });
});

describe("insertImageParagraph", () => {
  it("rewrites the editor's text and leaves the cursor where the next paragraph goes", () => {
    const textArea = document.createElement("textarea");
    document.body.append(textArea);
    textArea.value = "lunch\nmore";
    textArea.setSelectionRange(6, 6); // the start of "more"
    insertImageParagraph(new TextAreaTextApi(textArea), img);
    const { value, selectionStart, selectionEnd } = textArea;
    expect(value).toBe(`lunch\n\n${img}\n\n\n\nmore`);
    expect(selectionStart).toBe(selectionEnd);
    expect(value.slice(0, selectionStart)).toBe(`lunch\n\n${img}\n\n`);
    textArea.remove();
  });
});
