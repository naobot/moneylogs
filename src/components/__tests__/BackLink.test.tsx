import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import BackLink from "@/components/BackLink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const routes = [
  { path: "/", element: <p>start</p> },
  { path: "/about", element: <p>about</p> },
  { path: "/terms", element: <BackLink /> },
];

const renderAt = (entries: string[]) => {
  const router = createMemoryRouter(routes, { initialEntries: entries });
  act(() => root.render(<RouterProvider router={router} />));
  return router;
};

const click = () =>
  act(() => {
    container.querySelector<HTMLAnchorElement>(".BackLink")!.click();
  });

describe("BackLink", () => {
  it("goes back to the page you came from", async () => {
    const router = renderAt(["/about"]);
    await act(() => router.navigate("/terms"));
    expect(container.textContent).toBe("‹ back");
    click();
    await act(async () => {});
    expect(router.state.location.pathname).toBe("/about");
  });

  it("goes to / when the page was opened directly", async () => {
    const router = renderAt(["/terms"]);
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/");
    click();
    await act(async () => {});
    expect(router.state.location.pathname).toBe("/");
  });
});
