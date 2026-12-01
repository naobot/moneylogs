import { beforeEach, describe, expect, it } from "vite-plus/test";
import {
  forgetLastPage,
  lastPageKey,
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

  it("keeps each account's page when accounts take turns on the device", () => {
    rememberLastPage("alice", "/g/trip");
    rememberLastPage("bob", "/dashboard");
    expect(startPage("alice")).toBe("/g/trip");
    expect(startPage("bob")).toBe("/dashboard");
  });

  it("ignores a malformed stored value", () => {
    localStorage.setItem(lastPageKey("u1"), "https://evil.com");
    expect(startPage("u1")).toBe("/dashboard");
  });

  it("forgets a log that turned out missing, but not another one or another account's", () => {
    rememberLastPage("u1", "/l/gone");
    rememberLastPage("u2", "/l/gone");
    forgetLastPage("u1", "/l/other");
    expect(startPage("u1")).toBe("/l/gone");
    forgetLastPage("u1", "/l/gone/stats");
    expect(startPage("u1")).toBe("/dashboard");
    expect(startPage("u2")).toBe("/l/gone");
  });
});
