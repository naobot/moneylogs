import { describe, expect, it } from "vite-plus/test";
import { sentryEnv } from "../sentryEnv";

describe("sentryEnv", () => {
  it("reports production builds as production", () => {
    expect(sentryEnv("production")).toEqual({ environment: "production", enabled: true });
  });

  it("reports PR previews under their own environment", () => {
    expect(sentryEnv("preview")).toEqual({ environment: "preview", enabled: true });
  });

  it("stays off against the emulators", () => {
    expect(sentryEnv("development")).toEqual({ environment: "development", enabled: false });
  });

  it("labels an unset environment instead of calling it production", () => {
    expect(sentryEnv(undefined)).toEqual({ environment: "unknown", enabled: true });
    expect(sentryEnv("")).toEqual({ environment: "unknown", enabled: true });
  });
});
