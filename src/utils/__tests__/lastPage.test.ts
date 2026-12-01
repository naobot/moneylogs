import { beforeEach, describe, expect, it } from "vite-plus/test";
import {
  LAST_PAGE_KEY,
  forgetLastPage,
  rememberLastPage,
  reopenablePath,
  startPage,
} from "../lastPage";

describe("reopenablePath", () => {
  it("keeps the dashboard and log pages", () => {
    expect(reopenablePath("/dashboard")).toBe("/dashboard");
    expect(reopenablePath("/g/abc")).toBe("/g/abc");
    expect(reopenablePath("/l/abc/")).toBe("/l/abc");
  });

  it("reopens a financial log's stats as the log", () => {
    expect(reopenablePath("/l/abc/stats")).toBe("/l/abc");
  });

  it("skips everything else", () => {
    for (const path of ["/", "/me", "/login", "/g/abc/invite", "/l/abc/invite", "/g/abc/stats"])
      expect(reopenablePath(path)).toBeNull();
  });
});

describe("start page", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to the dashboard", () => {
    expect(startPage("u1")).toBe("/dashboard");
    expect(startPage(undefined)).toBe("/dashboard");
  });

  it("reopens the last log or dashboard visited", () => {
    rememberLastPage("u1", "/l/abc/stats");
    expect(startPage("u1")).toBe("/l/abc");
    rememberLastPage("u1", "/me");
    expect(startPage("u1")).toBe("/l/abc");
    rememberLastPage("u1", "/dashboard");
    expect(startPage("u1")).toBe("/dashboard");
  });

  it("doesn't carry over to another account on the device", () => {
    rememberLastPage("u1", "/g/trip");
    expect(startPage("u2")).toBe("/dashboard");
  });

  it("ignores a malformed stored value", () => {
    localStorage.setItem(LAST_PAGE_KEY, JSON.stringify({ uid: "u1", path: "https://evil.com" }));
    expect(startPage("u1")).toBe("/dashboard");
    localStorage.setItem(LAST_PAGE_KEY, "not json");
    expect(startPage("u1")).toBe("/dashboard");
  });

  it("forgets a log that turned out missing, but not another one", () => {
    rememberLastPage("u1", "/l/gone");
    forgetLastPage("/l/other");
    expect(startPage("u1")).toBe("/l/gone");
    forgetLastPage("/l/gone/stats");
    expect(startPage("u1")).toBe("/dashboard");
  });
});
