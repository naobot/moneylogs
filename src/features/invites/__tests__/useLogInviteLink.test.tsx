import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

// The server's current code; `reset` makes a new one, as getLogInviteCode does.
const server = vi.hoisted(() => ({
  code: "aaaaaaaaaa",
  calls: 0,
  next: "bbbbbbbbbb",
  /** While set, answers wait for it: a slow network. */
  hold: null as Promise<void> | null,
}));
vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("@/utils/reportError", () => ({ reportError: () => {} }));
vi.mock("@/utils/analytics", () => ({ track: () => {} }));
vi.mock("@/utils/shareUrl", () => ({ shareUrl: (path: string) => `https://x${path}` }));
vi.mock("firebase/functions", () => ({
  httpsCallable: () => async (args: { reset?: boolean }) => {
    server.calls++;
    if (server.hold) await server.hold;
    if (args.reset) server.code = server.next;
    return { data: { code: server.code } };
  },
}));

import { useLogInviteLink } from "../logInviteLinks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Link = ReturnType<typeof useLogInviteLink>;
const seen: Record<string, Link> = {};
const Probe = ({ name, enabled }: { name: string; enabled: boolean }) => {
  seen[name] = useLogInviteLink("g1", enabled);
  return null;
};

let root: Root;
const render = async (sheetOpen: boolean, manageOpen: boolean) => {
  await act(async () => {
    root.render(
      <>
        <Probe name="sheet" enabled={sheetOpen} />
        <Probe name="manage" enabled={manageOpen} />
      </>,
    );
  });
};

beforeEach(() => {
  server.code = "aaaaaaaaaa";
  server.calls = 0;
  server.hold = null;
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(() => root.unmount()));

describe("useLogInviteLink", () => {
  it("shows a reset from Manage in the invite sheet straight away", async () => {
    await render(true, true);
    expect(seen.sheet.url).toBe("https://x/g/g1/join/aaaaaaaaaa");
    await act(async () => {
      await seen.manage.reset();
    });
    expect(seen.manage.url).toBe("https://x/g/g1/join/bbbbbbbbbb");
    expect(seen.sheet.url).toBe("https://x/g/g1/join/bbbbbbbbbb");
  });

  it("asks again on each opening, showing no link until the answer", async () => {
    await render(true, false);
    expect(seen.sheet.url).toContain("aaaaaaaaaa");
    await render(false, false);
    expect(seen.sheet.url).toBeUndefined();

    // Reset elsewhere (another device) while the sheet was closed.
    server.code = "cccccccccc";
    let answer = () => {};
    server.hold = new Promise((resolve) => (answer = resolve));
    await render(true, false);
    // The old link isn't shown while the server is asked again.
    expect(seen.sheet.url).toBeUndefined();
    await act(async () => answer());
    expect(seen.sheet.url).toBe("https://x/g/g1/join/cccccccccc");
  });
});
