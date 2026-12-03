import { describe, it, expect, vi } from "vite-plus/test";
import { FirebaseError } from "firebase/app";

vi.mock("@/config/firebase-config", () => ({ auth: {}, db: {} }));

import { isPermissionDenied } from "../useGetGroup";

describe("isPermissionDenied", () => {
  it("tells a log the reader may not see apart from one that's missing", () => {
    expect(isPermissionDenied(new FirebaseError("permission-denied", "no"))).toBe(true);
    expect(isPermissionDenied(new FirebaseError("unavailable", "offline"))).toBe(false);
    expect(isPermissionDenied(new Error("Group does not exist"))).toBe(false);
  });
});
