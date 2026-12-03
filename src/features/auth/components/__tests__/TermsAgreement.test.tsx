import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole } from "@testing-library/dom";
import { MemoryRouter } from "react-router-dom";

import TermsAgreement from "../TermsAgreement";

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

const show = (node: ReactNode) => act(() => root.render(node));

describe("TermsAgreement", () => {
  it("links the terms and privacy pages inside a router", () => {
    show(
      <MemoryRouter>
        <TermsAgreement />
      </MemoryRouter>,
    );
    expect(getByRole(container, "link", { name: "terms of use" }).getAttribute("href")).toBe(
      "/terms",
    );
    expect(getByRole(container, "link", { name: "privacy policy" }).getAttribute("href")).toBe(
      "/privacy",
    );
  });

  // The guest-save prompt (ConfirmEmailProvider) renders above the router.
  it("renders plain links without a router", () => {
    show(<TermsAgreement action="saving your account" />);
    expect(getByRole(container, "link", { name: "terms of use" }).getAttribute("href")).toBe(
      "/terms",
    );
    expect(container.textContent).toContain("By saving your account");
  });
});
