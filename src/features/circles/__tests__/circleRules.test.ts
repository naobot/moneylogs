import { describe, expect, it } from "vite-plus/test";

import { CIRCLE_MOODS } from "../../../../functions/src/circlePlan";

const [rules] = Object.values(
  import.meta.glob<string>("/firestore.rules", { query: "?raw", import: "default", eager: true }),
);

describe("goal circle rules", () => {
  it("accept exactly CIRCLE_MOODS for a check-in", () => {
    const list = /d\.mood in \[([^\]]*)\]/.exec(rules)?.[1] ?? "";
    expect([...list.matchAll(/"([a-z]+)"/g)].map((m) => m[1])).toEqual([...CIRCLE_MOODS]);
  });
});
