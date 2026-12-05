/**
 * An uploaded image's markdown, padded so it lands in a paragraph of its own: a blank
 * line between it and any text before or after the selection it replaces. Existing line
 * breaks count towards that blank line, so none pile up. Nothing goes before it at the
 * start of the post, but the blank line after it is always there: the cursor lands
 * after it, so what's typed next starts a new paragraph.
 */
export const imageParagraph = (markdown: string, before: string, after: string): string => {
  const breaksBefore = before.match(/\n*$/)![0].length;
  const breaksAfter = after.match(/^\n*/)![0].length;
  const lead = before === "" ? "" : "\n".repeat(Math.max(0, 2 - breaksBefore));
  const trail = "\n".repeat(Math.max(0, 2 - breaksAfter));
  return `${lead}${markdown}${trail}`;
};
