import { lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { conflictVersion, readConflictFile, writeConflictFile } from "./conflict";
import { rewriteEditor } from "./rewrite-editor";
import type { Change, CommitAction, Comparison, ComparisonRef, ConflictAlert, ConflictMonitor, DiffPreview, FlowFinishPlan, FlowFinishRequest, FlowFinishResult, History, HistoryFilter, Operation, OperationControl, References, RemoteAction, Repository, RewritePlan, SequencedOperation, Snapshot, Stash, Worktree } from "../shared";

const pageSize = 50;
const patchLimit = 512 * 1024;
const gitPath = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].filter(Boolean).join(":");
const git = Bun.which("git", { PATH: gitPath });

async function run(cwd: string, args: string[], allowed = [0], limit = Infinity, input?: string) {
  return (await runResult(cwd, args, allowed, limit, input)).stdout;
}

async function runResult(cwd: string, args: string[], allowed: number[], limit = Infinity, input?: string, env?: Record<string, string>) {
  if (!git) throw new Error("Git is required. Install the Xcode Command Line Tools to continue.");
  const child = Bun.spawn([git, "--no-pager", ...args], {
    cwd, stdout: "pipe", stderr: "pipe", stdin: input === undefined ? "ignore" : new Blob([input]),
    env: { ...process.env, PATH: gitPath, GIT_TERMINAL_PROMPT: "0", ...env },
  });
  const output = async () => {
    const decoder = new TextDecoder();
    let remaining = limit;
    let result = "";
    for await (const chunk of child.stdout) {
      if (remaining > 0) result += decoder.decode(chunk.subarray(0, remaining), { stream: true });
      remaining -= chunk.length;
    }
    return result + decoder.decode() + (remaining < 0 ? "\n\n[Diff truncated]" : "");
  };
  const [stdout, stderr, code] = await Promise.all([output(), new Response(child.stderr).text(), child.exited]);
  if (!allowed.includes(code)) throw new Error(stderr.trim() || stdout.trim() || `Git exited with status ${code}.`);
  return { stdout, code };
}

const patchOptions = ["--no-ext-diff", "--no-textconv", "--no-color"];
const hunkOptions = ["--full-index", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/", "--no-relative",
  "--no-indent-heuristic", "--diff-algorithm=myers", "--unified=3", "--inter-hunk-context=0",
  "--output-indicator-new=+", "--output-indicator-old=-", "--output-indicator-context= "];
const validId = (id: string) => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id);
const validNewBranch = (branch: string) => Boolean(branch) && !branch.startsWith("-") && !branch.startsWith("@{") && !branch.includes("\0");

async function newCheckoutPath(parent: string, folder: string) {
  if (!folder || folder === "." || folder === ".." || /[\\/\x00-\x1f]/.test(folder)) {
    throw new Error("Enter a single folder name.");
  }
  const path = join(parent, folder);
  const existing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (existing) throw new Error("A file or folder already exists at that path.");
  return path;
}

function parseHunks(text: string) {
  if (text.includes("\ufffd") || text.endsWith("[Diff truncated]") || !text.endsWith("\n")) return null;
  const [header, ...parts] = text.split(/(?=^@@ )/m);
  if (!parts.length || !/^index [a-f0-9]+\.\.[a-f0-9]+ 100(?:644|755)$/m.test(header)) return null;
  const markers = header.match(/^(?:diff --git |--- |\+\+\+ ).*\n/gm);
  if (markers?.length !== 3) return null;
  return { header: markers.join(""), parts };
}

function selectLines(hunk: string, staged: boolean, selection: number[]) {
  const [header, ...lines] = hunk.slice(0, -1).split("\n");
  const ranges = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(header);
  if (!ranges || lines.some(line => line.startsWith("\\"))) throw new Error("Stage this hunk as a unit.");
  const chosen = new Set(selection);
  if (!chosen.size || [...chosen].some(index => !Number.isSafeInteger(index) || !/^[+-]/.test(lines[index] ?? ""))) {
    throw new Error("Select changed lines from this hunk.");
  }
  let oldCount = 0;
  let newCount = 0;
  const body: string[] = [];
  for (const [index, line] of lines.entries()) {
    let marker = line[0];
    if (staged && marker !== " ") marker = marker === "+" ? "-" : "+";
    if (!chosen.has(index)) {
      if (marker === "+") continue;
      marker = " ";
    }
    if (marker !== "+") oldCount++;
    if (marker !== "-") newCount++;
    body.push(marker + line.slice(1));
  }
  // Every generated patch targets the index and starts at the source range.
  // A zero-length range refers to the position just before the first line.
  const oldStart = Number(ranges[staged ? 2 : 1]);
  const newStart = oldStart + (oldCount === 0 ? 1 : newCount === 0 ? -1 : 0);
  return `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n${body.join("\n")}\n`;
}

export class WorkingTree {
  readonly info: Repository;
  private writes: Promise<unknown> = Promise.resolve();
  private previewCache = new Map<string, { conflicted: boolean; paths: string[] }>();

  private constructor(private readonly root: string) {
    this.info = { id: crypto.randomUUID(), name: basename(root), path: root };
  }

  static async open(directory: string) {
    const root = await run(directory, ["rev-parse", "--show-toplevel"]);
    return new WorkingTree(root.replace(/\n$/, ""));
  }

  static async clone(parent: string, folder: string, source: string) {
    if (!source.trim()) throw new Error("Enter a repository URL or an absolute path.");
    const path = await newCheckoutPath(parent, folder);
    await run(parent, ["clone", "--", source.trim(), path]);
    return WorkingTree.open(path);
  }

  async status(): Promise<Snapshot> {
    const [output, operation] = await Promise.all([
      run(this.root, ["status", "--porcelain=v2", "-z", "--branch", "--ahead-behind", "--untracked-files=all"]),
      this.operation(),
    ]);
    const records = output.split("\0");
    const changes: Change[] = [];
    let branch = "";
    let head = null;
    let upstream = null;
    let ahead = 0;
    let behind = 0;
    for (let index = 0; index < records.length; index++) {
      const record = records[index];
      if (record.startsWith("# branch.oid ")) {
        const oid = record.slice(13);
        head = validId(oid) ? oid : null;
      } else if (record.startsWith("# branch.head ")) {
        branch = record.slice(14);
      } else if (record.startsWith("# branch.upstream ")) {
        upstream = record.slice(18);
      } else if (record.startsWith("# branch.ab ")) {
        [ahead, behind] = record.slice(12).split(" ").map(value => Number(value.slice(1)));
      } else if (record.startsWith("? ")) {
        changes.push({ path: record.slice(2), code: "?", staged: false });
      } else if (/^[12u] /.test(record)) {
        const kind = record[0];
        const fields = kind === "1" ? 8 : kind === "2" ? 9 : 10;
        const parsed = record.match(new RegExp(`^(?:[^ ]+ ){${fields}}([\\s\\S]*)$`));
        if (!parsed) throw new Error("Unable to read Git status.");
        const path = parsed[1];
        const original = kind === "2" ? records[++index] : undefined;
        const [staged, unstaged] = record.slice(2, 4);
        if (kind === "u") {
          changes.push({ path, code: "U", staged: false, conflict: true });
          continue;
        }
        if (staged !== ".") changes.push({ path, original, code: staged, staged: true });
        if (unstaged !== ".") changes.push({ path, code: unstaged, staged: false });
      }
    }
    const detached = branch === "(detached)";
    return { branch: detached ? `Detached at ${head?.slice(0, 8)}` : branch, head, changes, detached, upstream, ahead, behind,
      merging: operation === "merge", operation };
  }

  private async operation(): Promise<Operation | null> {
    const markers: [Operation, string][] = [
      ["rebase", "rebase-merge/head-name"], ["rebase", "rebase-apply/rebasing"],
      ["merge", "MERGE_HEAD"], ["cherry-pick", "CHERRY_PICK_HEAD"], ["revert", "REVERT_HEAD"],
    ];
    const present = await Promise.all(markers.map(async ([, marker]) => {
      const path = (await run(this.root, ["rev-parse", "--git-path", marker])).replace(/\n$/, "");
      try {
        return (await lstat(resolve(this.root, path))).isFile();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    }));
    return markers[present.indexOf(true)]?.[0] ?? null;
  }

  async references(): Promise<References> {
    const [branches, worktrees, remotes] = await Promise.all([
      run(this.root, ["for-each-ref", "--format=%(refname:strip=2)", "refs/heads"]),
      run(this.root, ["worktree", "list", "--porcelain", "-z"]),
      run(this.root, ["remote"]),
    ]);
    const entries: Worktree[] = [];
    let entry: Worktree | undefined;
    let primary = true;
    for (const record of worktrees.split("\0")) {
      if (record.startsWith("worktree ")) {
        const path = record.slice(9);
        entry = { path, branch: null, current: path === this.root, primary };
        primary = false;
        entries.push(entry);
      } else if (entry && record.startsWith("branch refs/heads/")) {
        entry.branch = record.slice(18);
      } else if (record === "bare" || record.startsWith("prunable")) {
        entries.pop();
        entry = undefined;
      }
    }
    return { branches: branches.split("\n").filter(Boolean), worktrees: entries, remotes: remotes.split("\n").filter(Boolean) };
  }

  sync(action: RemoteAction, branch: string, remote?: string) {
    return this.write(async () => {
      if (action === "fetch") {
        await run(this.root, ["fetch", "--", await this.checkRemote(remote)]);
        return this.status();
      }
      const status = await this.status();
      if (!status.head || status.detached || status.branch !== branch) {
        throw new Error("Refresh the repository and select a branch with commits.");
      }
      const source = `refs/heads/${branch}`;
      if (action === "publish") {
        if (status.upstream) throw new Error("This branch already has an upstream.");
        await this.push(await this.checkRemote(remote), source, source, true);
      } else {
        const tracking = await run(this.root, ["for-each-ref", "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)", source]);
        const exact = tracking.split("\n").map(line => line.split("\0")).find(([ref]) => ref === source);
        const [, upstreamRemote, target] = exact ?? [];
        if (!upstreamRemote || !target?.startsWith("refs/heads/")) {
          throw new Error("Configure a remote branch as the upstream first.");
        }
        await this.checkRemote(upstreamRemote);
        if (action === "pull") {
          await run(this.root, ["pull", "--ff-only", "--no-rebase", "--no-autostash", "--", upstreamRemote, target]);
        } else if (action === "merge-upstream") {
          this.requireCleanMerge(status);
          return this.merge(["pull", "--ff", "--no-rebase", "--no-autostash", "--no-edit", "--", upstreamRemote, target]);
        } else if (action === "push") {
          await this.push(upstreamRemote, source, target, false);
        } else {
          throw new Error("Unknown remote operation.");
        }
      }
      return this.status();
    });
  }

  addRemote(name: string, url: string) {
    return this.write(async () => {
      if (!name.trim() || !url.trim()) throw new Error("Enter a remote name and URL.");
      await run(this.root, ["remote", "add", "--", name.trim(), url.trim()]);
    });
  }

  private async checkRemote(remote?: string): Promise<string> {
    const remotes = (await run(this.root, ["remote"])).split("\n").filter(Boolean);
    if (!remote || !remotes.includes(remote)) throw new Error("Select a configured remote.");
    return remote;
  }

  private push(remote: string, source: string, target: string, publish: boolean) {
    return run(this.root, ["-c", `remote.${remote}.mirror=false`, "push", "--no-follow-tags",
      ...(publish ? ["--set-upstream"] : []), "--", remote, `${source}:${target}`]);
  }

  async openWorktree(path: string) {
    const { worktrees } = await this.references();
    if (!worktrees.some(tree => tree.path === path)) throw new Error("This worktree is unavailable.");
    return WorkingTree.open(path);
  }

  async createWorktree(parent: string, folder: string, branch: string) {
    if (!validNewBranch(branch)) throw new Error("Enter a valid new branch name.");
    return this.write(async () => {
      const path = await newCheckoutPath(parent, folder);
      await run(this.root, ["worktree", "add", "-b", branch, "--", path, "HEAD"]);
      return WorkingTree.open(path);
    });
  }

  removeWorktree(path: string) {
    return this.write(async () => {
      const { worktrees } = await this.references();
      if (!worktrees.some(tree => tree.path === path && !tree.current && !tree.primary)) {
        throw new Error("Select an inactive linked worktree.");
      }
      await run(this.root, ["worktree", "remove", "--", path]);
      return this.references();
    });
  }

  switchBranch(branch: string) {
    return this.write(async () => {
      await this.checkLocalBranch(branch);
      await run(this.root, ["switch", "--no-guess", "--", branch]);
      return this.status();
    });
  }

  private async checkLocalBranch(branch: string) {
    const branches = await run(this.root, ["for-each-ref", "--format=%(refname:strip=2)", "refs/heads"]);
    if (!branch || !branches.split("\n").includes(branch)) throw new Error("This local branch is unavailable.");
  }

  createBranch(branch: string) {
    return this.write(async () => {
      if (!validNewBranch(branch)) throw new Error("Enter a valid new branch name.");
      await run(this.root, ["switch", "--no-guess", "-c", branch]);
      return this.status();
    });
  }

  startFlowBranch(kind: "feature" | "release" | "hotfix", name: string, base: string) {
    return this.write(async () => {
      if (!["feature", "release", "hotfix"].includes(kind) || !validNewBranch(name)) {
        throw new Error("Enter a name for the workflow branch.");
      }
      await this.checkLocalBranch(base);
      await run(this.root, ["switch", "--no-guess", "-c", `${kind}/${name}`, `refs/heads/${base}`]);
      return this.status();
    });
  }

  mergeFlowBranch(branch: string, target: string) {
    return this.write(async () => {
      const snapshot = await this.status();
      this.requireCleanMerge(snapshot);
      if (snapshot.branch !== branch || !/^(feature|release|hotfix)\/.+/.test(branch) || branch === target) {
        throw new Error("Select a target for the current Gitflow branch.");
      }
      await this.checkLocalBranch(target);
      await run(this.root, ["switch", "--no-guess", "--", target]);
      return this.merge(["merge", "--no-ff", "--no-edit", "--no-autostash", "--", `refs/heads/${branch}`]);
    });
  }

  private async flowFinishPath() {
    return resolve(this.root, (await run(this.root, ["rev-parse", "--git-path", "platypus-flow-finish.json"])).replace(/\n$/, ""));
  }

  async flowFinish(): Promise<FlowFinishPlan | null> {
    const file = Bun.file(await this.flowFinishPath());
    return await file.exists() ? file.json() : null;
  }

  private async saveFlowFinish(plan: FlowFinishPlan | null) {
    const path = await this.flowFinishPath();
    if (!plan) {
      await rm(path, { force: true });
      return;
    }
    const temporary = path + "." + crypto.randomUUID();
    try {
      await Bun.write(temporary, JSON.stringify(plan));
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private async branchTip(branch: string) {
    return (await run(this.root, ["rev-parse", "--verify", "--end-of-options", `refs/heads/${branch}^{commit}`])).trim();
  }

  startFlowFinish({ primary, secondary, tag }: FlowFinishRequest) {
    return this.write(async () => {
      if (await this.flowFinish()) throw new Error("Finish or clear the saved Gitflow plan first.");
      const snapshot = await this.status();
      this.requireCleanMerge(snapshot);
      const kind = /^(feature|release|hotfix)\/.+/.exec(snapshot.branch)?.[1];
      if (!kind) throw new Error("Switch to a feature, release, or hotfix branch.");
      tag = tag?.trim();
      if (kind === "feature" ? Boolean(secondary || tag) : !secondary || !tag) {
        throw new Error(kind === "feature" ? "Choose one target for a feature branch." : "Choose two targets and a release tag.");
      }
      const names = secondary ? [primary, secondary] : [primary];
      if (new Set(names).size !== names.length || names.includes(snapshot.branch)) throw new Error("Choose distinct target branches.");
      const { branches, worktrees } = await this.references();
      for (const name of names) {
        if (!branches.includes(name)) throw new Error("Choose an existing local target.");
        if (worktrees.some(tree => !tree.current && tree.branch === name)) {
          throw new Error(`${name} is checked out in another worktree.`);
        }
      }
      if (tag) {
        if (!validNewBranch(tag)) throw new Error("Enter a valid release tag.");
        await run(this.root, ["check-ref-format", `refs/tags/${tag}`]);
        const existing = await runResult(this.root, ["show-ref", "--verify", "--quiet", `refs/tags/${tag}`], [0, 1]);
        if (existing.code === 0) throw new Error("That release tag already exists.");
      }
      const targets = await Promise.all(names.map(async branch => ({ branch, original: await this.branchTip(branch) })));
      const plan: FlowFinishPlan = { source: snapshot.branch, sourceId: snapshot.head!, targets, tag };
      await this.saveFlowFinish(plan);
      return plan;
    });
  }

  advanceFlowFinish(): Promise<FlowFinishResult> {
    return this.write(async () => {
      const plan = await this.flowFinish();
      if (!plan) throw new Error("There is no saved Gitflow plan.");
      let snapshot = await this.status();
      this.requireCleanMerge(snapshot);
      if (!validId(plan.sourceId) || await this.branchTip(plan.source) !== plan.sourceId) {
        throw new Error("The source branch moved. Clear the plan and review the targets before starting again.");
      }
      const target = plan.targets.find(step => !step.merged);
      if (target) {
        const tip = await this.branchTip(target.branch);
        if (tip !== target.original) {
          // Accept a merge completed through the conflict editor or before a restart.
          const parents = (await run(this.root, ["show", "-s", "--format=%P", tip])).trim().split(" ");
          if (parents.length !== 2 || parents[0] !== target.original || parents[1] !== plan.sourceId ||
              snapshot.branch !== target.branch) {
            throw new Error(`${target.branch} moved since the plan was saved. Review it before starting a new plan.`);
          }
        } else {
          await run(this.root, ["switch", "--no-guess", "--", target.branch]);
          if (await this.branchTip(target.branch) !== target.original) {
            throw new Error(`${target.branch} moved before the merge. Review the saved plan.`);
          }
          snapshot = await this.merge(["merge", "--no-ff", "--no-edit", "--no-autostash", "--", plan.sourceId]);
          if (snapshot.merging) return { plan, snapshot };
        }
        target.merged = await this.branchTip(target.branch);
        if (plan.tag || plan.targets.some(step => !step.merged)) {
          await this.saveFlowFinish(plan);
          return { plan, snapshot };
        }
      } else if (plan.tag) {
        const commit = plan.targets[0]?.merged;
        if (!commit || !validId(commit) || !validNewBranch(plan.tag)) throw new Error("The saved Gitflow tag step is invalid.");
        const ref = `refs/tags/${plan.tag}`;
        const existing = await runResult(this.root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], [0, 1]);
        if (existing.code === 1) {
          await run(this.root, ["tag", "--annotate", "--message", plan.tag, "--", plan.tag, commit]);
        } else if (existing.stdout.trim() !== commit) {
          throw new Error("That release tag now points to another commit.");
        }
      }
      await this.saveFlowFinish(null);
      return { plan: null, snapshot };
    });
  }

  cancelFlowFinish() {
    return this.write(() => this.saveFlowFinish(null));
  }

  lfs(action: "status" | "install" | "track" | "untrack" | "pull", pattern?: string) {
    return this.write(async () => {
      if (!Bun.which("git-lfs", { PATH: gitPath })) throw new Error("Git LFS is required. Install it with brew install git-lfs.");
      if (action === "status") return run(this.root, ["lfs", "status"], [0], patchLimit);
      if (action === "install") return run(this.root, ["lfs", "install", "--local"], [0], patchLimit);
      if (action === "pull") return run(this.root, ["lfs", "pull"], [0], patchLimit);
      if (!["track", "untrack"].includes(action) || !pattern?.trim() || /[\x00\r\n]/.test(pattern)) {
        throw new Error("Enter a Git LFS file pattern.");
      }
      return run(this.root, ["lfs", action, "--", pattern], [0], patchLimit);
    });
  }

  renameBranch(branch: string, name: string) {
    return this.write(async () => {
      if (!validNewBranch(name)) throw new Error("Enter a valid new branch name.");
      await this.checkLocalBranch(branch);
      await run(this.root, ["branch", "--move", "--", branch, name]);
      return this.status();
    });
  }

  deleteBranch(branch: string) {
    return this.write(async () => {
      await this.checkLocalBranch(branch);
      await run(this.root, ["branch", "--delete", "--", branch]);
      return this.references();
    });
  }

  createTag(commit: string, tag: string, message: string) {
    return this.write(async () => {
      if (!validId(commit) || !validNewBranch(tag)) throw new Error("Enter a valid tag name for this commit.");
      await run(this.root, ["tag", ...(message.trim() ? ["--annotate", "--message", message] : []), "--", tag, commit]);
    });
  }

  async comparisonRefs(): Promise<ComparisonRef[]> {
    const refs = await run(this.root, ["for-each-ref", "--format=%(refname)%00%(symref)", "refs/heads", "refs/remotes", "refs/tags"]);
    return refs.trimEnd().split("\n").flatMap(line => {
      const [ref, symbolic] = line.split("\0");
      if (!ref || symbolic) return [];
      const [, kind, ...name] = ref.split("/");
      const label = kind === "tags" ? "Tag · " : kind === "remotes" ? "Remote · " : "";
      return [{ ref, label: label + name.join("/") }];
    });
  }

  private async comparisonTarget(ref: string) {
    if (!(await this.comparisonRefs()).some(entry => entry.ref === ref)) throw new Error("Select an available reference.");
    return (await run(this.root, ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"])).trim();
  }

  async compare(ref: string): Promise<Comparison> {
    const [target, head] = await Promise.all([
      this.comparisonTarget(ref),
      run(this.root, ["rev-parse", "--verify", "HEAD^{commit}"]).then(result => result.trim()),
    ]);
    const counts = await run(this.root, ["rev-list", "--left-right", "--count", `${target}...${head}`]);
    const [behind, ahead] = counts.trim().split(/\s+/).map(Number);
    const base = (await run(this.root, ["merge-base", target, head], [0, 1])).trim();
    if (!validId(base)) throw new Error("The histories have no common ancestor.");
    const names = (await run(this.root, ["diff", "--name-status", "-z", "--find-renames", base, head, "--"])).split("\0");
    const files: Change[] = [];
    for (let index = 0; index < names.length - 1;) {
      const [code] = names[index++];
      const first = names[index++];
      const original = code === "R" || code === "C" ? first : undefined;
      files.push({ code, path: original ? names[index++] : first, original, staged: false });
    }
    return { base, head, target, files, ahead, behind };
  }

  comparisonDiff(base: string, head: string, file: Change) {
    if (!validId(base) || !validId(head) || !file.path) throw new Error("Choose a file from the comparison.");
    return run(this.root, ["--literal-pathspecs", "diff", ...patchOptions, "--find-renames", base, head, "--",
      ...(file.original ? [file.original, file.path] : [file.path])], [0], patchLimit);
  }

  async mergePreview(head: string, target: string) {
    if (!validId(head) || !validId(target)) throw new Error("Compare two commits first.");
    const { stdout, code } = await runResult(this.root, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", head, target], [0, 1]);
    const [tree, ...paths] = stdout.split("\0");
    if (!validId(tree)) throw new Error("Git did not produce a merge preview.");
    return { conflicted: code === 1, paths: [...new Set(paths.filter(Boolean))] };
  }

  async upstreamPreview(head: string) {
    const target = (await run(this.root, ["rev-parse", "--verify", "@{upstream}^{commit}"])).trim();
    return this.mergePreview(head, target);
  }

  async conflictMonitor(): Promise<ConflictMonitor> {
    const [refs, { worktrees }] = await Promise.all([
      run(this.root, ["for-each-ref", "--format=%(refname)%09%(objectname)%09%(upstream)", "refs/heads", "refs/remotes"]),
      this.references(),
    ]);
    const entries = refs.split("\n").filter(Boolean).map(line => line.split("\t"));
    const tips = new Map(entries.map(([ref, id]) => [ref, id]));
    const actual = worktrees.map(tree => async (): Promise<ConflictAlert | null> => {
      const paths = (await run(tree.path, ["ls-files", "--unmerged", "-z"])).split("\0").filter(Boolean);
      return paths.length ? { branch: tree.branch ?? "Detached HEAD", worktree: tree.path,
        paths: [...new Set(paths.map(path => path.slice(path.indexOf("\t") + 1)))] } : null;
    });
    const predicted = entries.filter(([ref, id, upstream]) =>
      ref.startsWith("refs/heads/") && tips.has(upstream) && tips.get(upstream) !== id)
      .map(([ref, id, upstream]) => async (): Promise<ConflictAlert | null> => {
        const target = tips.get(upstream)!;
        const key = id + ":" + target;
        let preview = this.previewCache.get(key);
        if (!preview) {
          const { code } = await runResult(this.root, ["merge-base", "--is-ancestor", id, target], [0, 1]);
          preview = code === 0 ? { conflicted: false, paths: [] } : await this.mergePreview(id, target);
          if (this.previewCache.size >= 128) this.previewCache.delete(this.previewCache.keys().next().value!);
          this.previewCache.set(key, preview);
        }
        return preview.conflicted ? { branch: ref.slice(11), upstream: upstream.replace(/^refs\/(heads|remotes)\//, ""),
          paths: preview.paths } : null;
      });
    const tasks = [...actual, ...predicted];
    const alerts: ConflictAlert[] = [];
    let unavailable = 0;
    for (let offset = 0; offset < tasks.length; offset += 4) {
      for (const result of await Promise.allSettled(tasks.slice(offset, offset + 4).map(task => task()))) {
        if (result.status === "rejected") unavailable++;
        else if (result.value) alerts.push(result.value);
      }
    }
    return { alerts, unavailable };
  }

  async findFiles(head: string, query: string) {
    if (!validId(head)) throw new Error("Select a commit first.");
    const files = await run(this.root, ["ls-tree", "-r", "--name-only", "-z", head]);
    const term = query.toLowerCase();
    return files.split("\0").filter(path => path && path.toLowerCase().includes(term)).slice(0, 200);
  }

  fileView(head: string, path: string, mode: "history" | "blame") {
    if (!validId(head) || !path || path.includes("\0")) throw new Error("Select a file at a commit.");
    const args = mode === "history"
      ? ["log", "--follow", "--max-count=200", "--no-show-signature", "--format=%h  %as  %an%n    %s%n", head]
      : ["blame", "--date=short", head];
    return run(this.root, ["--literal-pathspecs", ...args, "--", path], [0], patchLimit);
  }

  mergeBranch(branch: string) {
    return this.write(async () => {
      this.requireCleanMerge(await this.status());
      await this.checkLocalBranch(branch);
      return this.merge(["merge", "--no-edit", "--no-autostash", "--", `refs/heads/${branch}`]);
    });
  }

  rebase(ref: string, branch: string, expected: Pick<Comparison, "head" | "target">) {
    return this.write(async () => {
      const snapshot = await this.status();
      this.requireCleanMerge(snapshot);
      if (snapshot.branch !== branch) throw new Error("Refresh and select the displayed branch before rebasing.");
      const target = await this.comparisonTarget(ref);
      if (snapshot.head !== expected.head || target !== expected.target) {
        throw new Error("A branch moved after the comparison. Compare again before rebasing.");
      }
      if (!(await run(this.root, ["merge-base", target, snapshot.head!], [0, 1])).trim()) {
        throw new Error("The histories have no common ancestor.");
      }
      return this.runOperation(["-c", "core.editor=true", "rebase", "--no-autostash", "--no-update-refs",
        "--no-autosquash", "--rebase-merges", "--no-fork-point", target], "rebase");
    });
  }

  async rewritePlan(count: number): Promise<RewritePlan> {
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Choose between 1 and 100 commits.");
    const snapshot = await this.status();
    this.requireCleanMerge(snapshot);
    const log = await run(this.root, ["log", "--first-parent", "--no-show-signature", "-z", "--format=%H%x00%P%x00%s",
      `--max-count=${count + 1}`, snapshot.head!]);
    const fields = log.split("\0");
    if (fields.length < count * 3 + 1) throw new Error("Choose fewer commits.");
    const steps: RewritePlan["steps"] = [];
    for (let index = 0; index < count * 3; index += 3) {
      const [id, parents, subject] = fields.slice(index, index + 3);
      steps.unshift({ id, subject, merge: parents.includes(" "), action: "pick" });
    }
    return { branch: snapshot.branch, head: snapshot.head!, base: fields[count * 3] || null, steps };
  }

  rewrite(plan: RewritePlan) {
    return this.write(async () => {
      const original = await this.rewritePlan(plan.steps.length);
      const remaining = new Set(original.steps.map(step => step.id));
      if (plan.branch !== original.branch || plan.head !== original.head || plan.base !== original.base ||
          !["pick", "reword"].includes(plan.steps[0]?.action) ||
          plan.steps.some(step => !["pick", "reword", "squash", "fixup"].includes(step.action) || !remaining.delete(step.id))) {
        throw new Error("The rebase plan is invalid or the branch moved. Reload the commits.");
      }
      const directory = await mkdtemp(join(tmpdir(), "platypus-rebase-"));
      try {
        const todo = join(directory, "plan.json");
        const editor = join(directory, "editor.js");
        await Bun.write(todo, JSON.stringify(plan.steps.map(step => {
          if (step.action !== "reword") return { id: step.id, action: step.action };
          if (!step.message?.trim() || step.message.includes("\0") || Buffer.byteLength(step.message) > 8192) {
            throw new Error("Enter a new commit message of at most 8 KiB.");
          }
          // Encode the message so neither shell metacharacters nor newlines can change the todo.
          return { id: step.id, action: step.action, message: Buffer.from(step.message).toString("base64") };
        })));
        await Bun.write(editor, rewriteEditor);
        return await this.runOperation(["-c", "core.editor=true", "-c", `core.abbrev=${original.head.length}`,
          "-c", "rebase.abbreviateCommands=false", "rebase", "--interactive",
          "--no-autostash", "--no-update-refs", "--no-autosquash", "--rebase-merges", "--keep-empty",
          ...(original.base ? [original.base] : ["--root"])], "rebase", {
          PLATYPUS_REWRITE_PLAN: todo, PLATYPUS_REWRITE_EDITOR: editor, PLATYPUS_BUN: process.execPath,
          GIT_SEQUENCE_EDITOR: "sh -c 'exec \"$PLATYPUS_BUN\" \"$PLATYPUS_REWRITE_EDITOR\" \"$1\"' platypus",
        });
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
  }

  private requireCleanMerge(snapshot: Snapshot) {
    if (snapshot.detached || !snapshot.head || snapshot.operation || snapshot.changes.length) {
      throw new Error("Switch to a local branch with a clean working tree before merging.");
    }
  }

  private async merge(args: string[]) {
    return this.runOperation(args, "merge");
  }

  private async runOperation(args: string[], expected: Operation, env?: Record<string, string>) {
    try {
      await runResult(this.root, args, [0], Infinity, undefined, env);
    } catch (error) {
      const after = await this.status();
      if (after.operation === expected && after.changes.some(change => change.conflict)) return after;
      throw error;
    }
    return this.status();
  }

  applyCommit(action: CommitAction, commit: string, branch: string, parent?: number) {
    return this.write(async () => {
      if (action !== "cherry-pick" && action !== "revert") throw new Error("Unknown commit action.");
      if (!validId(commit)) throw new Error("Invalid commit.");
      const status = await this.status();
      if (status.branch !== branch || status.detached || !status.head || status.operation || status.changes.length) {
        throw new Error("Use the displayed branch with a clean working tree before applying a commit.");
      }
      const ancestry = await run(this.root, ["rev-list", "--parents", "--max-count=1", commit, "--"]);
      const parentCount = ancestry.trim().split(" ").length - 1;
      if (parentCount > 1 && (!Number.isSafeInteger(parent) || parent! < 1 || parent! > parentCount)) {
        throw new Error("Choose the mainline parent of the merge commit.");
      }
      const mainline = parentCount > 1 ? ["--mainline", String(parent)] : [];
      return this.runOperation(["-c", "core.editor=true", action,
        ...(action === "revert" ? ["--no-edit"] : []), ...mainline, commit], action);
    });
  }

  finishOperation(action: SequencedOperation, control: OperationControl) {
    return this.write(async () => {
      if (action !== "cherry-pick" && action !== "revert" && action !== "rebase") throw new Error("Unknown Git operation.");
      if (control !== "continue" && control !== "abort" && control !== "skip") throw new Error("Unknown operation control.");
      const status = await this.status();
      if (status.operation !== action) throw new Error("This operation is no longer in progress.");
      if (control === "continue" && status.changes.some(change => change.conflict)) throw new Error("Resolve all conflicts before continuing.");
      const args = ["-c", "core.editor=true", action, "--" + control];
      if (control === "abort") {
        await run(this.root, args);
        return this.status();
      }
      return this.runOperation(args, action);
    });
  }

  abortMerge() {
    return this.write(async () => {
      if (!(await this.status()).merging) throw new Error("There is no merge in progress.");
      await run(this.root, ["merge", "--abort"]);
      return this.status();
    });
  }

  async stashes(): Promise<Stash[]> {
    const records = (await run(this.root, ["stash", "list", "-z", "--format=%H%x00%gd%x00%gs"])).split("\0");
    const stashes: Stash[] = [];
    for (let index = 0; index + 2 < records.length; index += 3) {
      const [id, label, subject] = records.slice(index, index + 3);
      if (validId(id)) stashes.push({ id, label, subject });
    }
    return stashes;
  }

  saveStash(message: string, untracked: boolean) {
    return this.write(async () => {
      const snapshot = await this.status();
      if (!snapshot.head || snapshot.operation || snapshot.changes.some(change => change.conflict)) {
        throw new Error("Finish the current operation and make an initial commit before stashing.");
      }
      if (!snapshot.changes.some(change => untracked || change.code !== "?")) {
        throw new Error("There are no changes to stash with these options.");
      }
      await run(this.root, ["stash", "push", ...(untracked ? ["--include-untracked"] : []),
        ...(message.trim() ? ["--message", message.trim()] : [])]);
      return this.status();
    });
  }

  applyStash(stash: string) {
    return this.write(async () => {
      const snapshot = await this.status();
      if (snapshot.operation || snapshot.changes.length) throw new Error("Use a clean working tree to restore a stash.");
      if (!(await this.stashes()).some(item => item.id === stash)) throw new Error("This stash is unavailable.");
      await run(this.root, ["stash", "apply", "--index", stash]);
      return this.status();
    });
  }

  resolve(path: string, choice: "mark" | "ours" | "theirs") {
    return this.write(async () => {
      const snapshot = await this.status();
      if (!snapshot.changes.some(change => change.path === path && change.conflict)) {
        throw new Error("The file is no longer unmerged.");
      }
      if (choice === "ours" || choice === "theirs") {
        if (!snapshot.operation) throw new Error("Use the file editor to resolve this conflict.");
        await run(this.root, ["--literal-pathspecs", "checkout", `--${choice}`, "--", path]);
      } else if (choice !== "mark") {
        throw new Error("Unknown conflict resolution.");
      }
      await run(this.root, ["--literal-pathspecs", "add", "--", path]);
      return this.status();
    });
  }

  private async editableConflict(path: string) {
    const signature = await run(this.root, ["--literal-pathspecs", "ls-files", "--unmerged", "-z", "--", path]);
    if (!signature) return null;
    const file = await readConflictFile(this.root, path);
    if (!file) return null;
    return { file, version: conflictVersion(signature, file) };
  }

  async conflictText(path: string) {
    const conflict = await this.editableConflict(path);
    return conflict ? { text: conflict.file.text, version: conflict.version } : null;
  }

  saveResolution(path: string, text: string, version: string) {
    return this.write(async () => {
      const conflict = await this.editableConflict(path);
      if (!conflict || conflict.version !== version) throw new Error("The conflict file changed. Reopen the editor to load its current contents.");
      await writeConflictFile(conflict.file, text, async () => {
        const latest = await this.editableConflict(path);
        if (latest?.version !== version) throw new Error("The conflict file changed while saving.");
      });
      await run(this.root, ["--literal-pathspecs", "add", "--", path]);
      return this.status();
    });
  }

  async diff(path: string, staged: boolean) {
    return (await this.preview(path, staged)).text;
  }

  async preview(path: string, staged: boolean): Promise<DiffPreview> {
    const { changes } = await this.status();
    const change = changes.find(item => item.path === path && item.staged === staged);
    if (!change) return { text: "", hunkCount: 0, version: null };
    if (change.code === "?") {
      const text = await run(this.root, ["--literal-pathspecs", "diff", "--no-index", ...patchOptions, "--", "/dev/null", path], [0, 1], patchLimit);
      return { text, hunkCount: 0, version: null };
    }
    const text = await run(this.root, ["--literal-pathspecs", "-c", "diff.suppressBlankEmpty=false", "diff", ...patchOptions, ...(change.code === "M" ? hunkOptions : []),
      ...(staged ? ["--cached"] : []), "--",
      ...this.paths(change)], [0], patchLimit);
    const hunks = change.code === "M" ? parseHunks(text) : null;
    const hunkCount = hunks?.parts.length ?? 0;
    const version = hunkCount ? new Bun.CryptoHasher("sha256").update(text).digest("hex") : null;
    return { text, hunkCount, version };
  }

  stageHunk(path: string, staged: boolean, version: string, index: number, lines?: number[]) {
    return this.write(async () => {
      const preview = await this.preview(path, staged);
      if (!preview.version || preview.version !== version) throw new Error("The diff changed. Refresh it before applying a hunk.");
      const diff = parseHunks(preview.text);
      const hunk = Number.isSafeInteger(index) ? diff?.parts[index] : undefined;
      if (!diff || !hunk) throw new Error("This hunk is unavailable.");
      const options = lines ? ["--unidiff-zero"] : staged ? ["--reverse"] : [];
      const selected = lines ? selectLines(hunk, staged, lines) : hunk;
      await run(this.root, ["apply", "--cached", "--whitespace=nowarn", ...options, "-"],
        [0], Infinity, diff.header + selected);
      return this.status();
    });
  }

  private paths(change: Change) {
    return change.original && change.code === "R" ? [change.original, change.path] : [change.path];
  }

  private write<T>(action: () => Promise<T>) {
    const next = this.writes.then(action);
    this.writes = next.catch(() => {});
    return next;
  }

  stage(path: string, staged: boolean) {
    return this.stageFiles([path], staged);
  }

  stageFiles(paths: string[], staged: boolean) {
    return this.write(async () => {
      const snapshot = await this.status();
      const { head, changes } = snapshot;
      const requested = new Set(paths);
      const selected = changes.filter(item => item.staged === staged && requested.has(item.path));
      if (!selected.length) return snapshot;
      if (selected.some(change => change.conflict)) throw new Error("Resolve conflicts before staging these files.");
      const pathspecs = [...new Set(selected.flatMap(change => this.paths(change)))];
      const args = !staged ? ["add"] : head ? ["restore", "--staged"] : ["rm", "--cached", "-f"];
      await run(this.root, ["--literal-pathspecs", ...args, "--pathspec-from-file=-", "--pathspec-file-nul"],
        [0], Infinity, pathspecs.join("\0") + "\0");
      return this.status();
    });
  }

  commit(message: string) {
    return this.write(async () => {
      if (!message.trim()) throw new Error("Enter a commit message.");
      const snapshot = await this.status();
      if (snapshot.changes.some(change => change.conflict)) throw new Error("Resolve all conflicts before committing.");
      if (snapshot.operation && !snapshot.merging) throw new Error("Finish the current Git operation before committing.");
      if (!snapshot.merging && !snapshot.changes.some(change => change.staged)) throw new Error("Stage a file to commit.");
      await run(this.root, ["-c", "core.editor=false", "commit", "-m", message]);
      return this.status();
    });
  }

  async history(head: string | null, offset: number, filter: HistoryFilter = {}): Promise<History> {
    if ((head !== null && !validId(head)) || !Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid history position.");
    if (filter.query?.includes("\0")) throw new Error("Enter a valid search query.");
    let anchor = filter.anchor ?? (head ? [head] : []);
    if (filter.allBranches && !filter.anchor) {
      const tips = await run(this.root, ["for-each-ref", "--format=%(objectname)", "refs/heads"]);
      anchor = [...new Set([...anchor, ...tips.split("\n").filter(Boolean)])];
    }
    if (!anchor.length) return { commits: [], more: false, anchor };
    if (!anchor.every(validId)) throw new Error("Invalid history references.");
    const grep = filter.query ? ["--fixed-strings", "--regexp-ignore-case", `--grep=${filter.query}`] : [];
    const log = await run(this.root, ["log", "--topo-order", "--no-show-signature", "-z",
      "--format=%H%x00%P%x00%an%x00%aI%x00%s%x00%D", `--skip=${offset}`, `--max-count=${pageSize + 1}`,
      ...grep, "--stdin"], [0], Infinity, anchor.join("\n") + "\n");
    const fields = log.split("\0");
    const commits = [];
    for (let index = 0; index + 5 < fields.length; index += 6) {
      const [id, parents, author, date, subject, refs] = fields.slice(index, index + 6);
      commits.push({ id, parents: parents ? parents.split(" ") : [], author, date, subject, refs });
    }
    return { commits: commits.slice(0, pageSize), more: commits.length > pageSize, anchor };
  }

  inspect(commit: string) {
    if (!validId(commit)) throw new Error("Invalid commit.");
    return run(this.root, ["show", "--no-show-signature", "--format=fuller", "--diff-merges=first-parent",
      ...patchOptions, commit, "--"], [0], patchLimit);
  }
}
