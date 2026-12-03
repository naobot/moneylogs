import { describe, expect, it } from "vite-plus/test";
import { withoutBlockedActors } from "../blockFilter";

describe("withoutBlockedActors", () => {
  const blocked = new Set(["mallory"]);
  const isBlocked = (id: string | null | undefined) => !!id && blocked.has(id);

  it("drops what a blocked person did and keeps the rest", () => {
    const items = [
      { id: "1", actorId: "mallory" },
      { id: "2", actorId: "bob" },
      { id: "3" },
      { id: "4", actorId: null },
    ];
    expect(withoutBlockedActors(items, isBlocked).map((i) => i.id)).toEqual(["2", "3", "4"]);
  });

  it("keeps everything when nobody is blocked", () => {
    const items = [{ actorId: "mallory" }];
    expect(withoutBlockedActors(items, () => false)).toEqual(items);
  });
});
