import { describe, it, expect } from "vite-plus/test";
import { memberDocIds, memberUidsUpdate } from "./logMemberUidsPlan";

const ref = (id: string) => ({ id, path: `users/${id}` });

describe("memberDocIds", () => {
  it("reads the doc ids of member references", () => {
    expect(memberDocIds([ref("a"), ref("b")])).toEqual(["a", "b"]);
  });

  it("skips anything that isn't a reference", () => {
    expect(memberDocIds([ref("a"), null, "b", { id: 3 }, { id: "" }])).toEqual(["a"]);
    expect(memberDocIds(undefined)).toEqual([]);
  });
});

describe("memberUidsUpdate", () => {
  it("writes the list when there is none yet", () => {
    expect(memberUidsUpdate(undefined, ["u1", "u2"])).toEqual(["u1", "u2"]);
  });

  it("writes nothing when the same uids are stored, in any order", () => {
    expect(memberUidsUpdate(["u2", "u1"], ["u1", "u2"])).toBeNull();
  });

  it("adds a joiner and drops someone who left", () => {
    expect(memberUidsUpdate(["u1"], ["u2", "u1"])).toEqual(["u2", "u1"]);
    expect(memberUidsUpdate(["u1", "u2"], ["u1"])).toEqual(["u1"]);
  });

  it("leaves out members whose user doc is gone, and duplicates", () => {
    expect(memberUidsUpdate(undefined, ["u1", null, "u1"])).toEqual(["u1"]);
  });

  it("writes an empty list once everyone has gone", () => {
    expect(memberUidsUpdate(["u1"], [null])).toEqual([]);
    expect(memberUidsUpdate([], [])).toBeNull();
  });
});
