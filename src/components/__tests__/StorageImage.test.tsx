import { describe, it, expect, vi, beforeAll, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

const BUCKET = "test-bucket";
const lookups = vi.hoisted(() => ({
  result: "fresh" as "fresh" | "fail",
  calls: 0,
  token: "new",
}));
vi.mock("@/config/firebase-config", () => ({ storage: {}, auth: {} }));
// The app's auth listener: these tests switch accounts by hand (setAccount).
vi.mock("firebase/auth", () => ({ onAuthStateChanged: () => () => {} }));
vi.mock("firebase/storage", () => ({
  ref: (_storage: unknown, path: string) => ({ path }),
  getDownloadURL: async ({ path }: { path: string }) => {
    lookups.calls++;
    if (lookups.result === "fail") throw new Error("storage/unauthorized");
    return `https://fresh.example/${path}?token=${lookups.token}`;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let StorageImage: typeof import("../StorageImage").StorageImage;
let StorageLink: typeof import("../StorageImage").StorageLink;
let setAccount: typeof import("@/hooks/useStorageUrl").setAccount;
beforeAll(async () => {
  vi.stubEnv("VITE_FIREBASE_STORAGE_BUCKET", BUCKET);
  ({ StorageImage, StorageLink } = await import("../StorageImage"));
  ({ setAccount } = await import("@/hooks/useStorageUrl"));
});

let root: Root | undefined;
let el: HTMLElement = document.createElement("div");
const show = async (src: string) => {
  el = document.createElement("div");
  root = createRoot(el);
  await act(async () => root!.render(<StorageImage src={src} alt="" />));
  await act(async () => {});
  return el.querySelector("img")?.getAttribute("src") ?? null;
};
afterEach(() => act(() => root?.unmount()));

const saved = (file: string) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/inline%2Fg1%2F${file}?alt=media&token=old`;

describe("StorageImage", () => {
  it("shows the current link for a log image, not the saved token", async () => {
    lookups.result = "fresh";
    expect(await show(saved("a.jpg"))).toBe("https://fresh.example/inline/g1/a.jpg?token=new");
  });

  it("falls back to the saved link when the lookup fails", async () => {
    lookups.result = "fail";
    expect(await show(saved("b.jpg"))).toBe(saved("b.jpg"));
  });

  it("shows images from elsewhere as they are, without a lookup", async () => {
    const before = lookups.calls;
    expect(await show("https://example.com/cat.png")).toBe("https://example.com/cat.png");
    expect(lookups.calls).toBe(before);
  });

  it("gives a link to a log photo the current link too, leaving other links alone", async () => {
    lookups.result = "fresh";
    const el = document.createElement("div");
    root = createRoot(el);
    await act(async () =>
      root!.render(
        <>
          <StorageLink href={saved("c.jpg")}>receipt</StorageLink>
          <StorageLink href="https://example.com">elsewhere</StorageLink>
        </>,
      ),
    );
    await act(async () => {});
    const [photo, other] = Array.from(el.querySelectorAll("a"));
    expect(photo.getAttribute("href")).toBe("https://fresh.example/inline/g1/c.jpg?token=new");
    expect(other.getAttribute("href")).toBe("https://example.com");
  });

  it("doesn't keep a link looked up for someone who has since signed out", async () => {
    lookups.result = "fresh";
    lookups.token = "member";
    await act(async () => setAccount("member-uid"));
    expect(await show(saved("d.jpg"))).toContain("token=member");

    // Signed out, then the next person in this tab: Storage now refuses the lookup.
    lookups.result = "fail";
    await act(async () => setAccount("signed-out"));
    await act(async () => {});
    // Asked again as nobody: refused, so only the link the post itself saved shows.
    expect(el.querySelector("img")?.getAttribute("src")).toBe(saved("d.jpg"));
    lookups.token = "new";
  });
});
