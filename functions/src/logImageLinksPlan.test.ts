import { describe, it, expect } from "vite-plus/test";
import { downloadTokensOf, rewriteLinks, rewritePost } from "./logImageLinksPlan";

const inline = (token: string) =>
  `https://firebasestorage.googleapis.com/v0/b/b/o/inline%2Fg1%2F1.jpg?alt=media&token=${token}`;
const PUBLIC = "https://storage.googleapis.com/b/images/g1/p1/x.webp";
const NEW_IMAGE =
  "https://firebasestorage.googleapis.com/v0/b/b/o/images%2Fg1%2Fp1%2Fx.webp?alt=media&token=new-2";
const replacements = new Map([
  ["old-1", "new-1"],
  [PUBLIC, NEW_IMAGE],
]);

describe("downloadTokensOf", () => {
  it("reads one or several tokens", () => {
    expect(downloadTokensOf({ firebaseStorageDownloadTokens: "a" })).toEqual(["a"]);
    expect(downloadTokensOf({ firebaseStorageDownloadTokens: "a, b" })).toEqual(["a", "b"]);
    expect(downloadTokensOf(undefined)).toEqual([]);
  });
});

describe("rewriteLinks", () => {
  it("swaps every old token in a post's markdown", () => {
    const md = `![a](${inline("old-1")}) and again ![b](${inline("old-1")})`;
    expect(rewriteLinks(md, replacements)).toBe(
      `![a](${inline("new-1")}) and again ![b](${inline("new-1")})`,
    );
  });
});

describe("rewritePost", () => {
  it("updates the content and the processed images that changed", () => {
    expect(
      rewritePost({ content: `![a](${inline("old-1")})`, images: [PUBLIC, "other"] }, replacements),
    ).toEqual({ content: `![a](${inline("new-1")})`, images: [NEW_IMAGE, "other"] });
  });

  it("leaves a post without these links alone", () => {
    expect(rewritePost({ content: "no images", images: ["other"] }, replacements)).toBeNull();
  });
});
