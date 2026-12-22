import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecentRepositories } from "../src/main/recents";

test("persists recently used repositories in order and forgets entries without touching them", async () => {
  const directory = await mkdtemp(join(tmpdir(), "platypus-recents-"));
  try {
    const store = new RecentRepositories(directory);
    expect(await store.list()).toEqual([]);
    await Promise.all([store.remember("/repos/first"), store.remember("/repos/second"), store.remember("/repos/first")]);
    const reopened = new RecentRepositories(directory);
    expect(await reopened.list()).toEqual([
      { path: "/repos/first", name: "first" },
      { path: "/repos/second", name: "second" },
    ]);
    await reopened.forget("/repos/first");
    expect(await store.list()).toEqual([{ path: "/repos/second", name: "second" }]);
    await writeFile(join(directory, "recent-repositories.json"), "{");
    expect(await reopened.list()).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
