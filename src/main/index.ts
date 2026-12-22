import { ApplicationMenu, BrowserView, BrowserWindow, Utils } from "electrobun/main";
import type { AppRPC } from "../shared";
import { WorkingTree } from "./git";
import { RecentRepositories } from "./recents";

let current: WorkingTree | undefined;
const recents = new RecentRepositories(Utils.paths.userData);

async function activate(tree: WorkingTree) {
  await tree.status();
  current = tree;
  await recents.remember(tree.info.path).catch(error => console.warn("Could not save recent repositories.", error.code));
  return tree.info;
}

async function chooseDirectory() {
  const [directory] = await Utils.openFileDialog({
    canChooseFiles: false, canChooseDirectory: true, allowsMultipleSelection: false,
  });
  return directory;
}

function repository(id: string) {
  if (!current || current.info.id !== id) throw new Error("Open the repository again.");
  return current;
}

const rpc = BrowserView.defineRPC<AppRPC>({
  handlers: {
    requests: {
      open: async () => {
        const directory = await chooseDirectory();
        if (!directory) return null;
        return activate(await WorkingTree.open(directory));
      },
      recents: () => recents.list(),
      openRecent: async ({ path }) => {
        if (!(await recents.list()).some(entry => entry.path === path)) throw new Error("Choose a recent repository.");
        const tree = await WorkingTree.open(path);
        if (tree.info.path !== path) throw new Error("The saved path no longer points to that working tree.");
        return activate(tree);
      },
      forgetRecent: async ({ path }) => {
        await recents.forget(path);
        return recents.list();
      },
      clone: async ({ source, folder }) => {
        const parent = await chooseDirectory();
        if (!parent) return null;
        return activate(await WorkingTree.clone(parent, folder, source));
      },
      status: ({ id }) => repository(id).status(),
      diff: ({ id, path, staged }) => repository(id).preview(path, staged),
      stageHunk: ({ id, path, staged, version, index }) => repository(id).stageHunk(path, staged, version, index),
      stageLines: ({ id, path, staged, version, index, lines }) => repository(id).stageHunk(path, staged, version, index, lines),
      stage: ({ id, path, staged }) => repository(id).stage(path, staged),
      stageFiles: ({ id, paths, staged }) => repository(id).stageFiles(paths, staged),
      commit: ({ id, message }) => repository(id).commit(message),
      history: ({ id, head, offset, filter }) => repository(id).history(head, offset, filter),
      inspect: ({ id, commit }) => repository(id).inspect(commit),
      references: ({ id }) => repository(id).references(),
      switchBranch: ({ id, branch }) => repository(id).switchBranch(branch),
      createBranch: ({ id, branch }) => repository(id).createBranch(branch),
      renameBranch: ({ id, branch, name }) => repository(id).renameBranch(branch, name),
      deleteBranch: ({ id, branch }) => repository(id).deleteBranch(branch),
      createTag: ({ id, commit, tag, message }) => repository(id).createTag(commit, tag, message),
      comparisonRefs: ({ id }) => repository(id).comparisonRefs(),
      compare: ({ id, ref }) => repository(id).compare(ref),
      comparisonDiff: ({ id, base, head, file }) => repository(id).comparisonDiff(base, head, file),
      mergePreview: ({ id, head, target }) => repository(id).mergePreview(head, target),
      upstreamPreview: ({ id, head }) => repository(id).upstreamPreview(head),
      conflictMonitor: ({ id }) => repository(id).conflictMonitor(),
      findFiles: ({ id, head, query }) => repository(id).findFiles(head, query),
      fileView: ({ id, head, path, mode }) => repository(id).fileView(head, path, mode),
      lfs: ({ id, action, pattern }) => repository(id).lfs(action, pattern),
      startFlowBranch: ({ id, kind, name, base }) => repository(id).startFlowBranch(kind, name, base),
      mergeFlowBranch: ({ id, branch, target }) => repository(id).mergeFlowBranch(branch, target),
      flowFinish: ({ id }) => repository(id).flowFinish(),
      startFlowFinish: ({ id, primary, secondary, tag }) => repository(id).startFlowFinish({ primary, secondary, tag }),
      advanceFlowFinish: ({ id }) => repository(id).advanceFlowFinish(),
      cancelFlowFinish: ({ id }) => repository(id).cancelFlowFinish(),
      mergeBranch: ({ id, branch }) => repository(id).mergeBranch(branch),
      abortMerge: ({ id }) => repository(id).abortMerge(),
      rebase: ({ id, ref, branch, head, target }) => repository(id).rebase(ref, branch, { head, target }),
      rewritePlan: ({ id, count }) => repository(id).rewritePlan(count),
      rewrite: ({ id, plan }) => repository(id).rewrite(plan),
      applyCommit: ({ id, action, commit, parent, branch }) => repository(id).applyCommit(action, commit, branch, parent),
      finishOperation: ({ id, action, control }) => repository(id).finishOperation(action, control),
      resolve: ({ id, path, choice }) => repository(id).resolve(path, choice),
      conflictText: ({ id, path }) => repository(id).conflictText(path),
      saveResolution: ({ id, path, text, version }) => repository(id).saveResolution(path, text, version),
      stashes: ({ id }) => repository(id).stashes(),
      saveStash: ({ id, message, untracked }) => repository(id).saveStash(message, untracked),
      applyStash: ({ id, stash }) => repository(id).applyStash(stash),
      openWorktree: async ({ id, path }) => {
        const source = repository(id);
        const tree = await source.openWorktree(path);
        repository(id);
        return activate(tree);
      },
      createWorktree: async ({ id, folder, branch }) => {
        const parent = await chooseDirectory();
        if (!parent) return null;
        const tree = await repository(id).createWorktree(parent, folder, branch);
        repository(id);
        return activate(tree);
      },
      removeWorktree: ({ id, path }) => repository(id).removeWorktree(path),
      sync: ({ id, action, remote, branch }) => repository(id).sync(action, branch, remote),
      addRemote: ({ id, name, url }) => repository(id).addRemote(name, url),
    },
  },
});

new BrowserWindow({
  title: "Platypus",
  url: "views://workspace/index.html",
  frame: { width: 1240, height: 810, x: 90, y: 90 },
  rpc,
});

ApplicationMenu.setApplicationMenu([
  { label: "Platypus", submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }] },
  { label: "File", submenu: [{ label: "Open Repository…", accelerator: "o", action: "open-repository" }] },
  { label: "Edit", submenu: [
    { role: "undo" }, { role: "redo" }, { type: "separator" },
    { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" },
  ] },
]);
ApplicationMenu.on("application-menu-clicked", event => {
  const { data } = event as { data?: { action?: string } };
  if (data?.action === "open-repository") rpc.send.open(undefined);
});
