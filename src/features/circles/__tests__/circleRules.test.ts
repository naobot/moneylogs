import { describe, expect, it } from "vite-plus/test";

import {
  CIRCLE_MOODS,
  CIRCLE_PHOTO_PATH,
  MAX_CIRCLE_PHOTO_BYTES,
} from "../../../../functions/src/circlePlan";

const [rules] = Object.values(
  import.meta.glob<string>("/firestore.rules", { query: "?raw", import: "default", eager: true }),
);
const [storageRules] = Object.values(
  import.meta.glob<string>("/storage.rules", { query: "?raw", import: "default", eager: true }),
);

describe("goal circle rules", () => {
  it("accept exactly CIRCLE_MOODS for a check-in", () => {
    const list = /d\.mood in \[([^\]]*)\]/.exec(rules)?.[1] ?? "";
    expect([...list.matchAll(/"([a-z]+)"/g)].map((m) => m[1])).toEqual([...CIRCLE_MOODS]);
  });

  it("name talk photos as CIRCLE_PHOTO_PATH does, in both rule files", () => {
    // The file name part of the path, in the rules' own spelling of "\.".
    const file = /\/(\[[^\]]+\]\+)\\\.jpg\$$/.exec(CIRCLE_PHOTO_PATH.source)?.[1];
    expect(file).toBe("[A-Za-z0-9_-]+");
    expect(rules).toContain(`'/${file}[.]jpg'`);
    expect(storageRules).toContain(`'${file}[.]jpg'`);
    expect(storageRules).toContain(`size < ${MAX_CIRCLE_PHOTO_BYTES / 1024 / 1024} * 1024 * 1024`);
  });
});
