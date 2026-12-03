import { describe, it, expect } from "vite-plus/test";
import { storageImagePath } from "../storageImages";

const BUCKET = "moneylogs-89ebf.firebasestorage.app";

describe("storageImagePath", () => {
  it("reads the path out of a download link, whatever its token", () => {
    expect(
      storageImagePath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/inline%2Fg1%2F17.jpg?alt=media&token=old`,
        BUCKET,
      ),
    ).toBe("inline/g1/17.jpg");
  });

  it("reads the emulator's links too", () => {
    expect(
      storageImagePath(
        `http://localhost:9199/v0/b/${BUCKET}/o/images%2Fg1%2Fp1%2Fx.webp?alt=media`,
        BUCKET,
      ),
    ).toBe("images/g1/p1/x.webp");
  });

  it("reads an older public image link", () => {
    expect(
      storageImagePath(`https://storage.googleapis.com/${BUCKET}/images/g1/p1/x.webp`, BUCKET),
    ).toBe("images/g1/p1/x.webp");
  });

  it("leaves links elsewhere, and other paths in the bucket, alone", () => {
    expect(storageImagePath("https://example.com/cat.png", BUCKET)).toBeNull();
    expect(
      storageImagePath(
        `https://firebasestorage.googleapis.com/v0/b/other/o/inline%2Fg1%2Fx`,
        BUCKET,
      ),
    ).toBeNull();
    expect(
      storageImagePath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/uploads%2Fg1%2Fp%2Fx`,
        BUCKET,
      ),
    ).toBeNull();
    expect(storageImagePath("not a url", BUCKET)).toBeNull();
    expect(
      storageImagePath(`https://storage.googleapis.com/${BUCKET}/images/g1/p1/x.webp`, undefined),
    ).toBeNull();
  });

  it("treats a link with a bad percent escape as no image path, without throwing", () => {
    expect(
      storageImagePath(
        `https://storage.googleapis.com/${BUCKET}/images/g1/p1/receipt%FF.webp`,
        BUCKET,
      ),
    ).toBeNull();
    expect(
      storageImagePath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/inline%2Fg1%2F%FF.jpg`,
        BUCKET,
      ),
    ).toBeNull();
  });
});
