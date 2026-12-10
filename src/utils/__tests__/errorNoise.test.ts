import { describe, it, expect } from "vite-plus/test";
import { classifyErrorMessage } from "@/utils/errorNoise";

describe("classifyErrorMessage", () => {
  it("drops browser-extension and ResizeObserver noise", () => {
    expect(classifyErrorMessage("Invalid call to runtime.sendMessage(). Tab not found.")).toEqual({
      type: "drop",
    });
    expect(classifyErrorMessage("ResizeObserver loop limit exceeded")).toEqual({ type: "drop" });
  });

  it("marks network fetch failures as benign", () => {
    expect(classifyErrorMessage("TypeError: Failed to fetch")).toEqual({
      type: "benign",
      kind: "network-fetch-failure",
    });
    expect(classifyErrorMessage("Load failed")).toEqual({
      type: "benign",
      kind: "network-fetch-failure",
    });
  });

  it("marks Chromium IndexedDB transaction aborts as benign", () => {
    expect(classifyErrorMessage("AbortError: Uncaught exception in event handler.")).toEqual({
      type: "benign",
      kind: "indexeddb-abort",
    });
  });

  it("marks stale lazy chunks as benign, ahead of network failures", () => {
    for (const message of [
      "'text/html' is not a valid JavaScript MIME type for module script 'https://moneylogs.app/assets/EmojiPickerPanel-D4JPQYLp.js'.",
      "Failed to fetch dynamically imported module: https://moneylogs.app/assets/admin-DW9L_HDK.js",
      "error loading dynamically imported module: https://moneylogs.app/assets/admin-DW9L_HDK.js",
      "Importing a module script failed.",
    ]) {
      expect(classifyErrorMessage(message)).toEqual({ type: "benign", kind: "stale-chunk" });
    }
  });

  it("marks Firebase Installations offline refusals as benign", () => {
    expect(
      classifyErrorMessage(
        "FirebaseError: Installations: Could not process request. Application offline. (installations/app-offline).",
      ),
    ).toEqual({ type: "benign", kind: "installations-offline" });
  });

  it("marks a callable that got no answer as benign, but not a function that threw", () => {
    expect(classifyErrorMessage("internal")).toEqual({
      type: "benign",
      kind: "callable-unreachable",
    });
    expect(classifyErrorMessage("INTERNAL")).toBeNull();
    expect(classifyErrorMessage("internal error while saving")).toBeNull();
  });

  it("leaves everything else as a real error", () => {
    expect(classifyErrorMessage("Cannot read properties of undefined")).toBeNull();
    expect(classifyErrorMessage("")).toBeNull();
  });
});
