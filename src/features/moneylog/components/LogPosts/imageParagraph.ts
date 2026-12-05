import type { TextAreaTextApi } from "@uiw/react-md-editor";

/** How to put an uploaded image into the post: see imageParagraph. */
export interface ImageInsert {
  /** Replaces the selection and, after it, the first `swallow` characters. */
  text: string;
  swallow: number;
  /** Where the cursor goes, counted from the start of `text`. */
  caret: number;
}

/**
 * An uploaded image's markdown, in a paragraph of its own: a blank line between it and
 * any text before it (line breaks already there count towards that line, so none pile
 * up; at the start of the post nothing goes before it). The blank lines straight after
 * the selection are replaced too, so the cursor can be left on an empty line of its
 * own, a blank line below the image and, when text follows, a blank line above that
 * text: whatever's typed next is a new paragraph, never joined to the image's.
 */
export const imageParagraph = (markdown: string, before: string, after: string): ImageInsert => {
  const breaksBefore = before.match(/\n*$/)![0].length;
  const lead = before === "" ? "" : "\n".repeat(Math.max(0, 2 - breaksBefore));
  // Whole blank lines only (spaces and tabs before a line break), so the indent of the
  // text that follows is kept.
  const blank = after.match(/^(?:[ \t]*\n)*/)![0];
  const rest = after.slice(blank.length);
  const head = `${lead}${markdown}\n\n`;
  return {
    text: rest === "" ? head : `${head}\n\n`,
    swallow: rest === "" ? after.length : blank.length,
    caret: head.length,
  };
};

/**
 * Puts an uploaded image into the editor as its own paragraph (see imageParagraph). The
 * text is read now, not when the upload began: typing may have gone on meanwhile.
 */
export const insertImageParagraph = (api: TextAreaTextApi, markdown: string) => {
  const { value, selectionStart, selectionEnd } = api.textArea;
  const { text, swallow, caret } = imageParagraph(
    markdown,
    value.slice(0, selectionStart),
    value.slice(selectionEnd),
  );
  api.setSelectionRange({ start: selectionStart, end: selectionEnd + swallow });
  api.replaceSelection(text);
  const at = selectionStart + caret;
  api.setSelectionRange({ start: at, end: at });
};
