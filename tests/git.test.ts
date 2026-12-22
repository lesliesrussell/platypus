import { afterEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkingTree } from "../src/main/git";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

function git(cwd: string, ...args: string[]) {
  const command = Bun.spawnSync(["git", ...args], { cwd });
  if (command.exitCode) throw new Error(command.stderr.toString());
  return command.stdout.toString().trim();
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "platypus-test-"));
  directories.push(root);
  git(root, "init", "-b", "main");
  git(root, "config", "user.name", "Platypus Test");
  git(root, "config", "user.email", "platypus@example.invalid");
  git(root, "config", "commit.gpgsign", "false");
  return { root, tree: await WorkingTree.open(root) };
}

test("reviews and commits only selected files in a fresh repository", async () => {
  const { root, tree } = await fixture();
  const file = "a file [draft].txt";
  await Bun.write(join(root, file), "first line\n");
  await Bun.write(join(root, "untracked.txt"), "keep outside the commit\n");
  expect(await tree.status()).toMatchObject({ branch: "main", head: null });
  expect(await tree.diff(file, false)).toContain("+first line");
  expect((await tree.stage(file, false)).changes).toContainEqual({ path: file, code: "A", staged: true, original: undefined });
  expect((await tree.stage(file, true)).head).toBeNull();
  await tree.stage(file, false);
  await Bun.write(join(root, file), "first line\nsecond line\n");
  expect(await tree.diff(file, false)).toContain("+second line");
  expect(await tree.diff(file, true)).not.toContain("second line");
  const committed = await tree.commit("First revision");
  expect(git(root, "ls-tree", "--name-only", "HEAD")).toBe(file);
  expect(git(root, "show", "HEAD:" + file)).toBe("first line");
  expect(committed.changes).toHaveLength(2);
  const history = await tree.history(committed.head!, 0);
  expect(history.commits[0]).toMatchObject({ subject: "First revision", parents: [] });
  expect(await tree.inspect(history.commits[0].id)).toContain("+first line");
});

test("opens a linked worktree on a detached HEAD and handles a staged rename", async () => {
  const { root, tree } = await fixture();
  await Bun.write(join(root, "before"), "content\n");
  await tree.stage("before", false);
  await tree.commit("Initial");
  const path = join(root, "linked checkout");
  git(root, "worktree", "add", "--detach", path);
  git(path, "mv", "before", "after");
  const linked = await WorkingTree.open(path);
  const status = await linked.status();
  expect(status.branch).toMatch(/^Detached at /);
  expect(status.changes).toContainEqual({ path: "after", original: "before", code: "R", staged: true });
  expect(await linked.diff("after", true)).toContain("rename from before");
  expect((await linked.stage("after", true)).changes.every(change => !change.staged)).toBe(true);
});

test("paginates topological history with merge parents", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Root");
  git(root, "checkout", "-b", "topic");
  git(root, "commit", "--allow-empty", "-m", "Topic");
  git(root, "checkout", "main");
  for (let index = 0; index < 49; index++) git(root, "commit", "--allow-empty", "-m", `Main ${index}`);
  git(root, "merge", "--no-ff", "topic", "-m", "Merge topic");
  const { head } = await tree.status();
  const first = await tree.history(head!, 0);
  const second = await tree.history(head!, 50);
  expect(first.more).toBe(true);
  expect(second.more).toBe(false);
  expect(first.commits[0].parents).toHaveLength(2);
  const commits = [...first.commits, ...second.commits];
  expect(new Set(commits.map(commit => commit.id)).size).toBe(52);
  expect(commits.at(-1)?.subject).toBe("Root");
});

test("switches local branches and only opens registered worktrees", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Initial");
  git(root, "branch", "feature/review");
  git(root, "tag", "feature/review");
  git(root, "branch", "linked");
  const linkedPath = join(await realpath(root), "linked worktree");
  git(root, "worktree", "add", linkedPath, "linked");

  const refs = await tree.references();
  expect(refs.branches).toEqual(["feature/review", "linked", "main"]);
  expect(refs.worktrees).toContainEqual({ path: linkedPath, branch: "linked", current: false, primary: false });
  expect((await tree.switchBranch("feature/review")).branch).toBe("feature/review");
  await expect(tree.switchBranch("linked")).rejects.toThrow();
  expect((await tree.status()).branch).toBe("feature/review");
  await expect(tree.openWorktree(join(root, "unknown"))).rejects.toThrow("unavailable");
  const linked = await tree.openWorktree(linkedPath);
  expect((await linked.status()).branch).toBe("linked");
  expect((await linked.references()).worktrees).toContainEqual({ path: linkedPath, branch: "linked", current: true, primary: false });
});

test("keeps local edits when Git rejects a branch switch", async () => {
  const { root, tree } = await fixture();
  const file = join(root, "notes.txt");
  await Bun.write(file, "main\n");
  git(root, "add", "notes.txt");
  git(root, "commit", "-m", "Initial");
  git(root, "switch", "-c", "topic");
  await Bun.write(file, "topic\n");
  git(root, "commit", "-am", "Update on topic");
  git(root, "switch", "main");
  await Bun.write(file, "uncommitted changes\n");

  await expect(tree.switchBranch("topic")).rejects.toThrow(/overwritten/);
  expect((await tree.status()).branch).toBe("main");
  expect(await Bun.file(file).text()).toBe("uncommitted changes\n");
});

test("creates a linked checkout and retains its branch after clean removal", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Initial");
  const linked = await tree.createWorktree(root, "review checkout", "feature/worktree");
  expect((await linked.status()).branch).toBe("feature/worktree");
  expect((await tree.references()).worktrees).toHaveLength(2);
  await expect(tree.createWorktree(root, "review checkout", "another")).rejects.toThrow("already exists");
  await expect(tree.createWorktree(root, "../outside", "outside")).rejects.toThrow("single folder name");
  await expect(linked.removeWorktree(tree.info.path)).rejects.toThrow("inactive linked worktree");

  await Bun.write(join(linked.info.path, "local.txt"), "untracked\n");
  await expect(tree.removeWorktree(linked.info.path)).rejects.toThrow(/modified or untracked/);
  expect(await Bun.file(join(linked.info.path, "local.txt")).text()).toBe("untracked\n");
  await rm(join(linked.info.path, "local.txt"));

  const refs = await tree.removeWorktree(linked.info.path);
  expect(refs.worktrees).toHaveLength(1);
  expect(refs.branches).toContain("feature/worktree");
  expect(await Bun.file(join(linked.info.path, ".git")).exists()).toBe(false);
});

test("stages and unstages one hunk and rejects a stale diff", async () => {
  const { root, tree } = await fixture();
  const base = Array.from({ length: 30 }, (_, i) => `line ${i + 1}\n`).join("");
  const file = "notes [draft].txt";
  await Bun.write(join(root, file), base);
  git(root, "add", "--", file);
  git(root, "commit", "-m", "Base");
  const changed = base.replace("line 3\n", "first edit\n").replace("line 25\n", "second edit\n");
  await Bun.write(join(root, file), changed);

  const initial = await tree.preview(file, false);
  expect(initial.hunkCount).toBe(2);
  await Bun.write(join(root, file), changed.replace("second edit", "updated second edit"));
  await expect(tree.stageHunk(file, false, initial.version!, 0)).rejects.toThrow("diff changed");
  expect(git(root, "diff", "--cached")).toBe("");
  const updated = await tree.preview(file, false);
  await tree.stageHunk(file, false, updated.version!, 0);
  expect(git(root, "show", ":" + file)).toBe(base.replace("line 3\n", "first edit\n").trim());
  const staged = await tree.preview(file, true);
  expect(staged.hunkCount).toBe(1);
  await tree.stageHunk(file, true, staged.version!, 0);
  expect(git(root, "diff", "--cached")).toBe("");
  expect(await Bun.file(join(root, file)).text()).toContain("updated second edit");
});

test("publishes, fetches, fast-forward pulls, and pushes to the tracked branch", async () => {
  const { root, tree } = await fixture();
  const remote = await mkdtemp(join(tmpdir(), "platypus-remote-"));
  directories.push(remote);
  git(remote, "init", "--bare", "-b", "main");
  await tree.addRemote("origin", remote);
  git(root, "commit", "--allow-empty", "-m", "Initial");
  const published = await tree.sync("publish", "main", "origin");
  expect(published.upstream).toBe("origin/main");
  expect(published.ahead).toBe(0);

  const other = await fixture();
  git(other.root, "remote", "add", "origin", remote);
  git(other.root, "pull", "origin", "main");
  git(other.root, "commit", "--allow-empty", "-m", "Remote update");
  git(other.root, "push", "origin", "main");
  const fetched = await tree.sync("fetch", "main", "origin");
  expect(fetched.behind).toBe(1);
  expect(fetched.head).toBe(published.head);
  const pulled = await tree.sync("pull", "main");
  expect(pulled.behind).toBe(0);
  expect(pulled.head).toBe(git(other.root, "rev-parse", "HEAD"));

  git(root, "commit", "--allow-empty", "-m", "Local update");
  git(other.root, "commit", "--allow-empty", "-m", "Divergent remote update");
  git(other.root, "push", "origin", "main");
  const localHead = git(root, "rev-parse", "HEAD");
  await expect(tree.sync("pull", "main")).rejects.toThrow(/fast-forward/);
  await expect(tree.sync("push", "main")).rejects.toThrow(/rejected/);
  expect(git(root, "rev-parse", "HEAD")).toBe(localHead);
  const merged = await tree.sync("merge-upstream", "main");
  expect((await tree.history(merged.head!, 0)).commits[0].parents).toHaveLength(2);
  expect((await tree.sync("push", "main")).ahead).toBe(0);
  expect(git(remote, "rev-parse", "main")).toBe(git(root, "rev-parse", "HEAD"));
});

test("stages selected lines within a hunk and reverses selected staged lines", async () => {
  const { root, tree } = await fixture();
  const original = "top\nold one\nold two\nbottom\n";
  const changed = "top\nnew one\nnew two\nbottom\n";
  await Bun.write(join(root, "lines.txt"), original);
  git(root, "add", "lines.txt");
  git(root, "commit", "-m", "Initial");
  await Bun.write(join(root, "lines.txt"), changed);

  let preview = await tree.preview("lines.txt", false);
  let body = preview.text.split(/\n@@[^\n]*\n/)[1].split("\n");
  await tree.stageHunk("lines.txt", false, preview.version!, 0, [body.indexOf("-old two"), body.indexOf("+new one")]);
  expect(git(root, "show", ":lines.txt")).toBe("top\nold one\nnew one\nbottom");
  preview = await tree.preview("lines.txt", true);
  body = preview.text.split(/\n@@[^\n]*\n/)[1].split("\n");
  await tree.stageHunk("lines.txt", true, preview.version!, 0, [body.indexOf("+new one")]);
  expect(git(root, "show", ":lines.txt")).toBe("top\nold one\nbottom");
  expect(await Bun.file(join(root, "lines.txt")).text()).toBe(changed);
});

test("creates a branch and completes a conflicted merge using the selected side", async () => {
  const { root, tree } = await fixture();
  const file = join(root, "conflict.txt");
  await Bun.write(file, "base\n");
  git(root, "add", "conflict.txt");
  git(root, "commit", "-m", "Base");
  expect((await tree.createBranch("topic")).branch).toBe("topic");
  await Bun.write(file, "from topic\n");
  git(root, "commit", "-am", "Topic change");
  await tree.switchBranch("main");
  await Bun.write(file, "from main\n");
  git(root, "commit", "-am", "Main change");

  const merge = await tree.mergeBranch("topic");
  expect(merge.merging).toBe(true);
  expect(merge.changes).toContainEqual({ path: "conflict.txt", code: "U", staged: false, conflict: true });
  await expect(tree.commit("Unresolved")).rejects.toThrow("Resolve all conflicts");
  const resolved = await tree.resolve("conflict.txt", "ours");
  expect(resolved.changes).toHaveLength(0);
  expect(await Bun.file(file).text()).toBe("from main\n");
  const committed = await tree.commit("Merge topic with main version");
  expect(committed.merging).toBe(false);
  expect((await tree.history(committed.head!, 0)).commits[0].parents).toHaveLength(2);
});

test("stashes staged, unstaged, and untracked work and reapplies it without dropping the stash", async () => {
  const { root, tree } = await fixture();
  const file = join(root, "tracked.txt");
  await Bun.write(file, "base\n");
  git(root, "add", "tracked.txt");
  git(root, "commit", "-m", "Initial");
  await Bun.write(file, "staged\n");
  await tree.stage("tracked.txt", false);
  await Bun.write(file, "unstaged\n");
  await Bun.write(join(root, "draft.txt"), "untracked\n");
  expect((await tree.saveStash("Draft changes", true)).changes).toHaveLength(0);
  const [stash] = await tree.stashes();
  expect(stash.subject).toContain("Draft changes");
  expect((await tree.applyStash(stash.id)).changes).toHaveLength(3);
  expect(git(root, "show", ":tracked.txt")).toBe("staged");
  expect(await Bun.file(file).text()).toBe("unstaged\n");
  expect(await Bun.file(join(root, "draft.txt")).text()).toBe("untracked\n");
  expect(await tree.stashes()).toEqual([stash]);
  await expect(tree.applyStash(stash.id)).rejects.toThrow("clean working tree");
});

test("aborts a conflicted merge and restores the original checkout", async () => {
  const { root, tree } = await fixture();
  const file = join(root, "merge.txt");
  await Bun.write(file, "base\n");
  git(root, "add", "merge.txt");
  git(root, "commit", "-m", "Initial");
  await tree.createBranch("incoming");
  await Bun.write(file, "incoming\n");
  git(root, "commit", "-am", "Incoming change");
  await tree.switchBranch("main");
  await Bun.write(file, "current\n");
  git(root, "commit", "-am", "Current change");
  const before = await tree.status();
  expect((await tree.mergeBranch("incoming")).merging).toBe(true);
  expect(await tree.abortMerge()).toEqual(before);
  expect(await Bun.file(file).text()).toBe("current\n");
});

test("clones a repository into a new folder with origin tracking", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Initial");
  const parent = await mkdtemp(join(tmpdir(), "platypus-clone-"));
  directories.push(parent);
  const cloned = await WorkingTree.clone(parent, "cloned repository", root);
  expect((await cloned.status()).head).toBe((await tree.status()).head);
  expect((await cloned.status()).upstream).toBe("origin/main");
  expect((await cloned.references()).remotes).toEqual(["origin"]);
  await expect(WorkingTree.clone(parent, "cloned repository", root)).rejects.toThrow("already exists");
});

test("edits a text conflict, rejects stale content, and stages the saved resolution", async () => {
  const { root, tree } = await fixture();
  const path = "merge [draft].txt";
  const file = join(root, path);
  await Bun.write(file, "base\n");
  git(root, "add", "--", path);
  git(root, "commit", "-m", "Initial");
  await tree.createBranch("incoming");
  await Bun.write(file, "incoming\n");
  git(root, "commit", "-am", "Incoming change");
  await tree.switchBranch("main");
  await Bun.write(file, "current\n");
  git(root, "commit", "-am", "Current change");
  await tree.mergeBranch("incoming");
  const original = (await tree.conflictText(path))!;
  expect(original.text).toContain("<<<<<<<");
  await Bun.write(file, original.text.replaceAll("\n", "\r\n") + "External edit\r\n");
  await expect(tree.saveResolution(path, "Old editor\n", original.version)).rejects.toThrow("changed");
  const reloaded = (await tree.conflictText(path))!;
  expect(reloaded.text).toContain("External edit\n");
  const resolved = await tree.saveResolution(path, "Combined result\nSecond line\n", reloaded.version);
  expect(await Bun.file(file).text()).toBe("Combined result\r\nSecond line\r\n");
  expect(resolved.changes).toContainEqual({ path, code: "M", staged: true, original: undefined });
  expect(await tree.conflictText(path)).toBeNull();
});

test("searches across local branch tips literally and preserves the history anchor", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Root");
  await tree.createBranch("topic");
  git(root, "commit", "--allow-empty", "-m", "Track [Expense] records");
  await tree.switchBranch("main");
  const head = (await tree.status()).head!;
  expect((await tree.history(head, 0, { query: "[expense]" })).commits).toHaveLength(0);
  const across = await tree.history(head, 0, { query: "[expense]", allBranches: true });
  expect(across.commits.map(commit => commit.subject)).toEqual(["Track [Expense] records"]);
  expect(across.commits[0].refs).toContain("topic");
  git(root, "branch", "secondary");
  git(root, "switch", "secondary");
  git(root, "commit", "--allow-empty", "-m", "Another [Expense]");
  const fixed = await tree.history(head, 0, { query: "[expense]", allBranches: true, anchor: across.anchor });
  expect(fixed.commits.map(commit => commit.id)).toEqual(across.commits.map(commit => commit.id));
  expect((await tree.history(head, 0, { query: "[expense]", allBranches: true })).commits).toHaveLength(2);
});

test("stages and unstages a batch of literal snapshot paths without picking up new files", async () => {
  const { root, tree } = await fixture();
  for (const file of ["first [draft].txt", "second\nline.txt", "third.txt"]) {
    await Bun.write(join(root, file), file);
  }
  const paths = ["first [draft].txt", "second\nline.txt"];
  expect((await tree.stageFiles(paths, false)).changes.filter(change => change.staged).map(change => change.path)).toEqual(paths);
  const unstaged = await tree.stageFiles(paths, true);
  expect(unstaged.changes).toHaveLength(3);
  expect(unstaged.changes.every(change => !change.staged)).toBe(true);
  expect(git(root, "diff", "--cached")).toBe("");
});

test("cherry-picks an inspected commit and reverts it by creating another commit", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Initial");
  const base = (await tree.status()).head!;
  await tree.createBranch("feature");
  await Bun.write(join(root, "feature.txt"), "Feature\n");
  git(root, "add", "feature.txt");
  git(root, "commit", "-m", "Add feature");
  const feature = (await tree.status()).head!;
  await tree.switchBranch("main");
  await expect(tree.applyCommit("cherry-pick", feature, "feature")).rejects.toThrow("displayed branch");
  const picked = await tree.applyCommit("cherry-pick", feature, "main");
  expect((await tree.history(picked.head!, 0)).commits[0]).toMatchObject({ subject: "Add feature", parents: [base] });
  const reverted = await tree.applyCommit("revert", picked.head!, "main");
  expect((await tree.history(reverted.head!, 0)).commits[0]).toMatchObject({ subject: 'Revert "Add feature"', parents: [picked.head!] });
  expect(await Bun.file(join(root, "feature.txt")).exists()).toBe(false);
});

test("continues and aborts a conflicted cherry-pick using Git's state", async () => {
  const { root, tree } = await fixture();
  const path = "notes.txt";
  const file = join(root, path);
  await Bun.write(file, "base\n");
  git(root, "add", path);
  git(root, "commit", "-m", "Base");
  await tree.createBranch("feature");
  await Bun.write(file, "incoming\n");
  git(root, "commit", "-am", "Incoming");
  const feature = (await tree.status()).head!;
  await tree.switchBranch("main");
  await Bun.write(file, "current\n");
  git(root, "commit", "-am", "Current");
  const before = await tree.status();
  expect((await tree.applyCommit("cherry-pick", feature, "main")).operation).toBe("cherry-pick");
  await expect(tree.finishOperation("cherry-pick", "continue")).rejects.toThrow("Resolve all conflicts");
  expect(await tree.finishOperation("cherry-pick", "abort")).toEqual(before);
  await tree.applyCommit("cherry-pick", feature, "main");
  await tree.resolve(path, "theirs");
  const finished = await tree.finishOperation("cherry-pick", "continue");
  expect(finished.operation).toBeNull();
  expect(await Bun.file(file).text()).toBe("incoming\n");
});

test("compares a branch from the common ancestor and keeps the resulting diff pinned", async () => {
  const { root, tree } = await fixture();
  await Bun.write(join(root, "old [notes].txt"), "original contents\n");
  git(root, "add", "--", "old [notes].txt");
  git(root, "commit", "-m", "Initial");
  const initial = (await tree.status()).head!;
  await tree.createBranch("upstream");
  await Bun.write(join(root, "upstream.txt"), "only on upstream\n");
  git(root, "add", "upstream.txt");
  git(root, "commit", "-m", "Upstream change");
  await tree.switchBranch("main");
  git(root, "mv", "old [notes].txt", "new notes.txt");
  git(root, "commit", "-m", "Rename on main");

  const result = await tree.compare("refs/heads/upstream");
  expect(result).toMatchObject({ base: initial, ahead: 1, behind: 1 });
  expect(result.files).toEqual([{ code: "R", path: "new notes.txt", original: "old [notes].txt", staged: false }]);
  await Bun.write(join(root, "new notes.txt"), "current working tree edit\n");
  const pinned = await tree.comparisonDiff(result.base, result.head, result.files[0]);
  expect(pinned).toContain("rename from old [notes].txt");
  expect(pinned).not.toContain("current working tree edit");
  await expect(tree.compare("refs/heads/unknown")).rejects.toThrow("available reference");
});

test("renames a branch, protects an unmerged branch from deletion, and tags a commit", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Initial");
  await tree.createBranch("topic");
  await Bun.write(join(root, "topic.txt"), "topic\n");
  git(root, "add", "topic.txt");
  git(root, "commit", "-m", "Topic change");
  const renamed = await tree.renameBranch("topic", "review");
  expect(renamed.branch).toBe("review");
  await tree.createTag(renamed.head!, "v0.1.0-test", "Test release");
  expect(git(root, "cat-file", "-t", "v0.1.0-test")).toBe("tag");
  expect((await tree.comparisonRefs()).map(entry => entry.ref)).toContain("refs/tags/v0.1.0-test");
  await expect(tree.createTag(renamed.head!, "v0.1.0-test", "")).rejects.toThrow(/already exists/);
  await tree.switchBranch("main");
  await expect(tree.deleteBranch("review")).rejects.toThrow(/not fully merged/);
  await tree.mergeBranch("review");
  expect((await tree.deleteBranch("review")).branches).toEqual(["main"]);
  expect(git(root, "rev-parse", "v0.1.0-test^{commit}")).toBe(renamed.head!);
});

test("rebases onto a comparison reference and supports conflict abort and continue", async () => {
  const { root, tree } = await fixture();
  const path = "rebase.txt";
  const file = join(root, path);
  await Bun.write(file, "base\n");
  git(root, "add", path);
  git(root, "commit", "-m", "Base");
  await tree.createBranch("upstream");
  await Bun.write(file, "upstream\n");
  git(root, "commit", "-am", "Upstream");
  const upstream = (await tree.status()).head!;
  await tree.switchBranch("main");
  await Bun.write(file, "local\n");
  git(root, "commit", "-am", "Local");
  const before = await tree.status();

  const comparison = await tree.compare("refs/heads/upstream");
  await expect(tree.rebase("refs/heads/upstream", "main", { ...comparison, head: upstream })).rejects.toThrow("branch moved");
  const conflict = await tree.rebase("refs/heads/upstream", "main", comparison);
  expect(conflict.operation).toBe("rebase");
  expect(conflict.changes.some(change => change.conflict)).toBe(true);
  expect(await tree.finishOperation("rebase", "abort")).toEqual(before);
  await tree.rebase("refs/heads/upstream", "main", comparison);
  await tree.resolve(path, "theirs");
  const done = await tree.finishOperation("rebase", "continue");
  expect(done).toMatchObject({ branch: "main", operation: null, changes: [] });
  expect(await Bun.file(file).text()).toBe("local\n");
  expect((await tree.history(done.head!, 0)).commits[0].parents).toEqual([upstream]);
  expect(done.head).not.toBe(before.head);
});

test("skips an empty cherry-pick while preserving the existing commit", async () => {
  const { root, tree } = await fixture();
  await Bun.write(join(root, "empty.txt"), "base\n");
  git(root, "add", "empty.txt");
  git(root, "commit", "-m", "Base");
  await tree.createBranch("topic");
  await Bun.write(join(root, "empty.txt"), "same edit\n");
  git(root, "commit", "-am", "Incoming edit");
  const incoming = (await tree.status()).head!;
  await tree.switchBranch("main");
  await Bun.write(join(root, "empty.txt"), "same edit\n");
  git(root, "commit", "-am", "Existing edit");
  const before = await tree.status();
  await expect(tree.applyCommit("cherry-pick", incoming, "main")).rejects.toThrow(/empty/);
  expect((await tree.status()).operation).toBe("cherry-pick");
  expect(await tree.finishOperation("cherry-pick", "skip")).toEqual(before);
});

test("previews conflicts between committed tips without changing the checkout or index", async () => {
  const { root, tree } = await fixture();
  const path = "file [notes].txt";
  await Bun.write(join(root, path), "base\n");
  git(root, "add", "--", path);
  git(root, "commit", "-m", "Base");
  const base = (await tree.status()).head!;
  await tree.createBranch("incoming");
  await Bun.write(join(root, path), "incoming\n");
  git(root, "commit", "-am", "Incoming");
  const incoming = (await tree.status()).head!;
  await tree.switchBranch("main");
  await Bun.write(join(root, path), "current\n");
  git(root, "commit", "-am", "Current");
  await Bun.write(join(root, path), "local draft\n");
  const before = await tree.status();
  expect(await tree.mergePreview(before.head!, incoming)).toEqual({ conflicted: true, paths: [path] });
  expect(await tree.mergePreview(before.head!, base)).toEqual({ conflicted: false, paths: [] });
  git(root, "branch", "--set-upstream-to=incoming", "main");
  expect(await tree.upstreamPreview(before.head!)).toEqual({ conflicted: true, paths: [path] });
  expect((await tree.status()).changes).toEqual(before.changes);
  expect(await Bun.file(join(root, path)).text()).toBe("local draft\n");
});

test("browses a pinned file revision with rename history and blame", async () => {
  const { root, tree } = await fixture();
  await Bun.write(join(root, "original.txt"), "first line\n");
  git(root, "add", "original.txt");
  git(root, "commit", "-m", "Write original");
  git(root, "mv", "original.txt", "new [name].txt");
  git(root, "commit", "-m", "Rename notes");
  const head = (await tree.status()).head!;
  await Bun.write(join(root, "new [name].txt"), "draft change\n");
  expect(await tree.findFiles(head, "[NAME]")).toEqual(["new [name].txt"]);
  const history = await tree.fileView(head, "new [name].txt", "history");
  expect(history).toContain("Rename notes");
  expect(history).toContain("Write original");
  const blame = await tree.fileView(head, "new [name].txt", "blame");
  expect(blame).toContain("first line");
  expect(blame).not.toContain("draft change");
});

test("reorders and squashes a validated interactive rebase plan", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Base");
  for (const name of ["one", "two", "three"]) {
    await Bun.write(join(root, name), name);
    git(root, "add", name);
    git(root, "commit", "-m", name);
  }
  const plan = await tree.rewritePlan(3);
  const [one, two, three] = plan.steps;
  await expect(tree.rewrite({ ...plan, steps: [one, one, three] })).rejects.toThrow("invalid");
  const rewritten = await tree.rewrite({
    ...plan, steps: [{ ...three, action: "reword", message: "New 'three'\n\nLiteral $HOME" },
      one, { ...two, action: "squash" }],
  });
  expect(rewritten.operation).toBeNull();
  expect((await tree.history(rewritten.head!, 0)).commits.map(commit => commit.subject)).toEqual(["one", "New 'three'", "Base"]);
  expect(git(root, "log", "-2", "--format=%B")).toContain("Literal $HOME");
  expect(git(root, "log", "-1", "--format=%B")).toContain("two");
  expect(git(root, "ls-tree", "--name-only", "HEAD")).toBe("one\nthree\ntwo");
});

test("starts a Gitflow feature from the selected base and merges it into its target", async () => {
  const { root, tree } = await fixture();
  git(root, "commit", "--allow-empty", "-m", "Base");
  git(root, "branch", "develop");
  git(root, "commit", "--allow-empty", "-m", "Main only");
  const started = await tree.startFlowBranch("feature", "review", "develop");
  expect(started.branch).toBe("feature/review");
  expect(started.head).toBe(git(root, "rev-parse", "develop"));
  await Bun.write(join(root, "review.txt"), "feature content\n");
  await tree.stage("review.txt", false);
  await tree.commit("Feature commit");
  const end = await tree.mergeFlowBranch("feature/review", "develop");
  expect(end.branch).toBe("develop");
  expect((await tree.history(end.head!, 0)).commits[0].parents).toHaveLength(2);
  expect((await tree.references()).branches).toContain("feature/review");
});

const lfsInstalled = Boolean(Bun.which("git-lfs", { PATH: process.env.PATH + ":/opt/homebrew/bin:/usr/local/bin" }));
test.skipIf(!lfsInstalled)("tracks and transfers real LFS objects through a disposable local remote", async () => {
  const { root, tree } = await fixture();
  const remote = await mkdtemp(join(tmpdir(), "platypus-lfs-remote-"));
  const destination = await mkdtemp(join(tmpdir(), "platypus-lfs-clone-"));
  directories.push(remote, destination);
  git(remote, "init", "--bare", "-b", "main");
  await tree.lfs("install");
  await tree.lfs("track", "*.asset");
  const payload = "test LFS contents\n";
  await Bun.write(join(root, "sample.asset"), payload);
  await tree.stageFiles([".gitattributes", "sample.asset"], false);
  await tree.commit("Add LFS object");
  expect(git(root, "show", "HEAD:sample.asset")).toContain("version https://git-lfs.github.com/spec/v1");
  expect(await tree.lfs("status")).toContain("On branch main");
  await tree.addRemote("origin", remote);
  await tree.sync("publish", "main", "origin");

  const cloned = await WorkingTree.clone(destination, "checkout", remote);
  await cloned.lfs("install");
  await cloned.lfs("pull");
  expect(await Bun.file(join(cloned.info.path, "sample.asset")).text()).toBe(payload);
  await tree.lfs("untrack", "*.asset");
  expect(await Bun.file(join(root, ".gitattributes")).text()).not.toContain("*.asset");
});

test("rewrites the root and rewords a merge while retaining both parents", async () => {
  const { root, tree } = await fixture();
  await Bun.write(join(root, "root.txt"), "root\n");
  git(root, "add", "root.txt");
  git(root, "commit", "-m", "Root");
  const oldRoot = git(root, "rev-parse", "HEAD");
  git(root, "switch", "-c", "side");
  await Bun.write(join(root, "side.txt"), "side\n");
  git(root, "add", "side.txt");
  git(root, "commit", "-m", "Side");
  git(root, "switch", "main");
  await Bun.write(join(root, "main.txt"), "main\n");
  git(root, "add", "main.txt");
  git(root, "commit", "-m", "Main");
  git(root, "merge", "--no-ff", "--no-edit", "side");
  const files = git(root, "ls-tree", "HEAD");
  const plan = await tree.rewritePlan(3);
  expect(plan.base).toBeNull();
  expect(plan.steps.map(step => step.merge)).toEqual([false, false, true]);
  await tree.rewrite({ ...plan, steps: plan.steps.map(step => step.id === oldRoot || step.merge
    ? { ...step, action: "reword", message: step.merge ? "New merge" : "New root" } : step) });
  expect(git(root, "log", "--first-parent", "--format=%s")).toBe("New merge\nMain\nNew root");
  expect(git(root, "show", "-s", "--format=%P", "HEAD").split(" ")).toHaveLength(2);
  expect(git(root, "ls-tree", "HEAD")).toBe(files);
});

test("monitors unresolved files in a linked worktree and upstream predictions for local branches", async () => {
  const { root, tree } = await fixture();
  const file = "conflict.txt";
  await Bun.write(join(root, file), "base\n");
  git(root, "add", file);
  git(root, "commit", "-m", "Base");
  git(root, "switch", "-c", "incoming");
  await Bun.write(join(root, file), "incoming\n");
  git(root, "commit", "-am", "Incoming");
  git(root, "switch", "main");
  const linked = await tree.createWorktree(root, "linked", "topic");
  git(root, "branch", "--set-upstream-to=incoming", "topic");
  await Bun.write(join(linked.info.path, file), "topic\n");
  git(linked.info.path, "commit", "-am", "Topic");
  await linked.mergeBranch("incoming");
  const result = await tree.conflictMonitor();
  expect(result.unavailable).toBe(0);
  expect(result.alerts).toContainEqual({ branch: "topic", worktree: linked.info.path, paths: [file] });
  expect(result.alerts).toContainEqual({ branch: "topic", upstream: "incoming", paths: [file] });
  await linked.abortMerge();
  await linked.mergeBranch("incoming");
  await linked.resolve(file, "ours");
  await linked.commit("Merge incoming");
  expect((await tree.conflictMonitor()).alerts).toEqual([]);
});

test("resumes a release finish after resolving conflicts and tags the primary merge", async () => {
  const { root, tree } = await fixture();
  const file = join(root, "version.txt");
  await Bun.write(file, "base\n");
  git(root, "add", "version.txt");
  git(root, "commit", "-m", "Base");
  await tree.createBranch("develop");
  await Bun.write(file, "development\n");
  git(root, "commit", "-am", "Develop version");
  await tree.startFlowBranch("release", "1.0", "main");
  await Bun.write(file, "release\n");
  git(root, "commit", "-am", "Release version");
  const plan = await tree.startFlowFinish({ primary: "main", secondary: "develop", tag: "v1.0" });
  expect(plan.targets.map(target => target.branch)).toEqual(["main", "develop"]);
  const first = await tree.advanceFlowFinish();
  expect(first.plan?.targets[0].merged).toBe(first.snapshot.head!);
  expect((await tree.advanceFlowFinish()).snapshot.merging).toBe(true);
  const reopened = await WorkingTree.open(root);
  expect(await reopened.flowFinish()).toEqual(first.plan);
  await reopened.resolve("version.txt", "theirs");
  await reopened.commit("Merge release into develop");
  expect((await reopened.advanceFlowFinish()).plan?.targets.every(target => target.merged)).toBe(true);
  expect((await reopened.advanceFlowFinish()).plan).toBeNull();
  expect(git(root, "rev-parse", "v1.0^{commit}")).toBe(first.snapshot.head!);
  expect(git(root, "cat-file", "-t", "v1.0")).toBe("tag");
});
