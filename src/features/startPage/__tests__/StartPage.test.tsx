import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { rememberLastPage } from "@/utils/lastPage";

vi.mock("@/config/firebase-config", () => ({ auth: { currentUser: { uid: "u1" } } }));

import { StartPageRedirect } from "../StartPage";

const Where = () => {
  const { pathname, search, hash } = useLocation();
  return <div id="where">{pathname + search + hash}</div>;
};

let container: HTMLDivElement;
let root: Root;

const open = (url: string) => {
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/" element={<StartPageRedirect />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  return container.querySelector("#where")?.textContent;
};

describe("StartPageRedirect", () => {
  beforeEach(() => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("opens the dashboard the first time", () => {
    expect(open("/")).toBe("/dashboard");
  });

  it("reopens the last log", () => {
    rememberLastPage("u1", "/g/trip");
    expect(open("/")).toBe("/g/trip");
  });

  it("sends older dashboard links, with a query or hash, to the dashboard", () => {
    rememberLastPage("u1", "/g/trip");
    expect(open("/?unwrap=f9#knickknacks")).toBe("/dashboard?unwrap=f9#knickknacks");
  });
});
