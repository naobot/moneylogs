import { describe, expect, it } from "vite-plus/test";

import { limitConcurrency } from "../limitConcurrency";

const deferred = () => {
  let resolve!: (v: string) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("limitConcurrency", () => {
  it("runs at most max at once, the rest in order as others finish", async () => {
    const limit = limitConcurrency(2);
    const tasks = [deferred(), deferred(), deferred(), deferred()];
    const started: number[] = [];
    const results = tasks.map((t, i) =>
      limit(() => {
        started.push(i);
        return t.promise;
      }),
    );
    await tick();
    expect(started).toEqual([0, 1]);
    tasks[1].resolve("b");
    await tick();
    expect(started).toEqual([0, 1, 2]);
    // A failure frees its place too, and only its own call rejects.
    tasks[0].reject(new Error("nope"));
    await tick();
    expect(started).toEqual([0, 1, 2, 3]);
    tasks[2].resolve("c");
    tasks[3].resolve("d");
    await expect(results[0]).rejects.toThrow("nope");
    expect(await Promise.all(results.slice(1))).toEqual(["b", "c", "d"]);
  });
});
