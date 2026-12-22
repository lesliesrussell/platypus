import { Electroview } from "electrobun/view";
import type { AppRPC, Change, Commit, Comparison, ConflictMonitor, DiffPreview, FlowFinishPlan, HistoryFilter, OperationControl, RecentRepository, RemoteAction, Repository, RewritePlan, SequencedOperation, Snapshot } from "../shared";
import { drawGraph } from "./graph";

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function labelIcon(button: HTMLElement, glyph: string, label: string) {
  button.dataset.glyph = glyph;
  button.title = label;
  button.setAttribute("aria-label", label);
}

for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-glyph]")) {
  labelIcon(button, button.dataset.glyph!, button.getAttribute("aria-label") ?? button.textContent!.trim());
}
const message = element<HTMLTextAreaElement>("message");
const patch = element<HTMLPreElement>("patch");
const stage = element<HTMLButtonElement>("stage");
const commitButton = element<HTMLButtonElement>("commit");
const notice = element("notice");
const changesList = element("changes");
const historyList = element("history");
const changesTab = element("changes-tab");
const detail = element("detail");
const historyFilter = element<HTMLFormElement>("history-filter");
const historyQuery = element<HTMLInputElement>("history-query");
const historyBranches = element<HTMLInputElement>("history-branches");
const branchPicker = element<HTMLSelectElement>("branch-picker");
const worktreePicker = element<HTMLSelectElement>("worktree-picker");
const worktreeDialog = element<HTMLDialogElement>("worktree-dialog");
const worktreeError = element("worktree-error");
const createWorktree = element<HTMLFormElement>("create-worktree");
const removeWorktree = element<HTMLFormElement>("remove-worktree");
const removeTarget = element<HTMLSelectElement>("remove-target");
const drafts = new Map<string, string>();
const syncDialog = element<HTMLDialogElement>("sync-dialog");
const syncError = element("sync-error");
const syncStatus = element("sync-status");
const remotePicker = element<HTMLSelectElement>("remote-picker");
const branchDialog = element<HTMLDialogElement>("branch-dialog");
const monitorDialog = element<HTMLDialogElement>("conflict-monitor-dialog");
const rewriteForm = element<HTMLFormElement>("rewrite-form");
let rewritePlan: RewritePlan | null = null;
let flowFinishPlan: FlowFinishPlan | null = null;
const branchError = element("branch-error");
const mergeTarget = element<HTMLSelectElement>("merge-target");
const resolutionDialog = element<HTMLDialogElement>("resolution-dialog");
const resolutionError = element("resolution-error");
const resolveButton = element<HTMLButtonElement>("open-resolution");
const resolutionText = element<HTMLTextAreaElement>("resolution-text");
let resolutionVersion: string | null = null;
const stashDialog = element<HTMLDialogElement>("stash-dialog");
const stashPicker = element<HTMLSelectElement>("stash-picker");
const stashStatus = element("stash-status");
const stashUntracked = element<HTMLInputElement>("stash-untracked");
const cloneDialog = element<HTMLDialogElement>("clone-dialog");
const cloneStatus = element("clone-status");
const recentDialog = element<HTMLDialogElement>("recent-dialog");
const commitActionsDialog = element<HTMLDialogElement>("commit-actions-dialog");
const abortOperationDialog = element<HTMLDialogElement>("abort-operation-dialog");
let operationControl: Exclude<OperationControl, "continue"> = "abort";
const compareDialog = element<HTMLDialogElement>("compare-dialog");
const fileDialog = element<HTMLDialogElement>("file-dialog");
const fileQuery = element<HTMLInputElement>("file-query");
const filePicker = element<HTMLSelectElement>("file-picker");
const compareRef = element<HTMLSelectElement>("compare-ref");
const comparePatch = element<HTMLPreElement>("compare-patch");
const rebaseForm = element<HTMLFormElement>("rebase-form");
let compared: { ref: string; label: string; head: string; target: string } | null = null;
const mainline = element<HTMLSelectElement>("mainline");
const commitActions = ["cherry-pick", "revert"] as const;
const dialogs = new Map([
  [monitorDialog, element("conflict-monitor-error")],
  [worktreeDialog, worktreeError], [syncDialog, syncError], [branchDialog, branchError],
  [resolutionDialog, resolutionError], [stashDialog, element("stash-error")],
  [cloneDialog, element("clone-error")],
  [recentDialog, element("recent-error")],
  [commitActionsDialog, element("commit-actions-error")], [abortOperationDialog, element("abort-operation-error")],
  [compareDialog, element("compare-error")],
  [fileDialog, element("file-error")],
]);

const rpc = Electroview.defineRPC<AppRPC>({
  maxRequestTime: Infinity,
  handlers: { messages: { open: () => void openRepository() } },
});
new Electroview({ rpc });

let repo: Repository | null = null;
let snapshot: Snapshot | null = null;
let selected: Change | undefined;
let inspected: Commit | undefined;
let showingHistory = false;
let commits: Commit[] = [];
let filter: HistoryFilter = {};
let more = false;
let busy = false;

function setBusy(value: boolean) {
  busy = value;
  element<HTMLButtonElement>("open").disabled = value;
  element<HTMLButtonElement>("refresh").disabled = value;
  element<HTMLButtonElement>("open-clone").disabled = value;
  element<HTMLButtonElement>("open-recent").disabled = value;
  element<HTMLButtonElement>("open-commit-actions").disabled = value;
  element<HTMLButtonElement>("open-compare").disabled = value || !snapshot?.head;
  element<HTMLButtonElement>("open-files").disabled = value || !repo;
  element<HTMLButtonElement>("open-rebase").disabled = value || !canMerge();
  element<HTMLButtonElement>("continue-operation").disabled = value || Boolean(snapshot?.changes.some(change => change.conflict));
  element<HTMLButtonElement>("open-abort-operation").disabled = value;
  element<HTMLButtonElement>("open-skip-operation").disabled = value;
  mainline.disabled = value;
  for (const action of commitActions) {
    element<HTMLButtonElement>("commit-action-" + action).disabled =
      value || !canMerge() || Boolean(inspected && inspected.parents.length > 1 && !mainline.value);
  }
  historyQuery.disabled = value || !repo;
  historyBranches.disabled = value || !repo;
  for (const button of historyFilter.querySelectorAll("button")) button.disabled = value || !repo;
  (changesTab as HTMLButtonElement).disabled = value || !repo;
  branchPicker.disabled = value;
  worktreePicker.disabled = value;
  for (const dialog of dialogs.keys()) {
    for (const button of dialog.querySelectorAll("button")) button.disabled = value;
  }
  element<HTMLButtonElement>("advance-flow-finish").disabled = value || !canMerge();
  element<HTMLButtonElement>("merge-submit").disabled = value || !canMerge();
  for (const input of patch.querySelectorAll("input")) input.disabled = value;
  for (const button of changesList.querySelectorAll<HTMLButtonElement>(".stage-group")) button.disabled = value;
  for (const button of patch.querySelectorAll<HTMLButtonElement>(".hunk-action")) button.disabled = value;
  for (const button of patch.querySelectorAll<HTMLButtonElement>(".line-action")) {
    button.disabled = value || button.dataset.selected !== "true";
  }
  element<HTMLButtonElement>("manage-worktrees").disabled = value;
  element<HTMLButtonElement>("open-sync").disabled = value;
  element<HTMLButtonElement>("close-sync").disabled = value;
  remotePicker.disabled = value;
  element<HTMLButtonElement>("fetch").disabled = value || !remotePicker.value;
  element<HTMLButtonElement>("pull").disabled = value || !snapshot?.upstream;
  element<HTMLButtonElement>("merge-upstream").disabled = value || !canMerge();
  element<HTMLButtonElement>("push").disabled = value || !snapshot?.upstream;
  element<HTMLButtonElement>("publish").disabled = value || !remotePicker.value || !snapshot?.head || snapshot.detached;
  element<HTMLButtonElement>("show-stashes").disabled = value;
  element<HTMLButtonElement>("save-stash-button").disabled = value || !snapshot?.head || Boolean(snapshot.operation) ||
    snapshot.changes.some(change => change.conflict) ||
    !snapshot.changes.some(change => stashUntracked.checked || change.code !== "?");
  element<HTMLButtonElement>("apply-stash-button").disabled = value || !snapshot || Boolean(snapshot.operation) ||
    snapshot.changes.length > 0 || !stashPicker.value;
  stage.disabled = value;
  resolveButton.disabled = value;
  commitButton.disabled = value || !message.value.trim() || !snapshot ||
    snapshot.changes.some(change => change.conflict) || Boolean(snapshot.operation && !snapshot.merging) ||
    (!snapshot.merging && !snapshot.changes.some(change => change.staged));
}

async function perform(action: () => Promise<void>) {
  if (busy) return;
  setBusy(true);
  notice.hidden = true;
  for (const output of dialogs.values()) output.hidden = true;
  try {
    await action();
  } catch (error) {
    const destination = [...dialogs].find(([dialog]) => dialog.open)?.[1] ?? notice;
    destination.textContent = error instanceof Error ? error.message : String(error);
    destination.hidden = false;
  } finally {
    setBusy(false);
  }
}

function openRepository() {
  return perform(async () => {
    const next = await rpc.request.open(undefined);
    if (next) await enterRepository(next);
  });
}

function renderRecents(entries: RecentRepository[]) {
  const list = element("recent-list");
  list.replaceChildren();
  if (!entries.length) list.append(note("No recently opened repositories"));
  for (const entry of entries) {
    const row = document.createElement("section");
    row.className = "recent-row";
    const open = document.createElement("button");
    open.className = "row";
    const label = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = entry.name;
    const path = document.createElement("small");
    path.textContent = entry.path;
    label.append(name, path);
    open.append(label);
    open.title = entry.path;
    open.disabled = busy;
    open.onclick = () => void perform(async () => {
      const next = await rpc.request.openRecent({ path: entry.path });
      recentDialog.close();
      await enterRepository(next);
    });
    const forget = document.createElement("button");
    forget.className = "secondary";
    labelIcon(forget, "−", "Forget " + entry.name);
    forget.disabled = busy;
    forget.onclick = () => void perform(async () => renderRecents(await rpc.request.forgetRecent({ path: entry.path })));
    row.append(open, forget);
    list.append(row);
  }
}

async function enterRepository(next: Repository) {
  if (repo) drafts.set(repo.path, message.value);
  message.value = drafts.get(next.path) ?? "";
  repo = next;
  element("upstream-warning").hidden = true;
  renderFlowFinish(null);
  snapshot = null;
  selected = undefined;
  filter = { allBranches: true };
  historyFilter.reset();
  historyBranches.checked = true;
  resetHistory();
  setTab(false);
  detail.hidden = true;
  element("repository").textContent = next.name;
  element("repository").title = next.path;
  element("refresh").hidden = false;
  element("manage-worktrees").hidden = false;
  element("open-sync").hidden = false;
  await refresh();
}

async function loadReferences() {
  if (!repo || !snapshot) return;
  const [{ branches, worktrees, remotes }, plan, refs] = await Promise.all([
    rpc.request.references({ id: repo.id }), rpc.request.flowFinish({ id: repo.id }),
    rpc.request.comparisonRefs({ id: repo.id }),
  ]);
  const selectedRemote = remotePicker.value;
  remotePicker.replaceChildren(...remotes.map(remote => new Option(remote, remote)));
  if (remotes.includes(selectedRemote)) remotePicker.value = selectedRemote;
  branchPicker.replaceChildren(new Option("Switch branch…", ""));
  branchPicker.add(new Option("Manage branches…", ":manage"));
  mergeTarget.replaceChildren(new Option("Select a local branch…", ""));
  const flowBase = element<HTMLSelectElement>("flow-base");
  flowBase.replaceChildren(...branches.map(branch => new Option(branch, branch)));
  selectFlowBase();
  element("flow-branch-form").hidden = Boolean(snapshot.operation) || !branches.length;
  const flowTarget = element<HTMLSelectElement>("flow-target");
  const flowSecondary = element<HTMLSelectElement>("flow-secondary");
  const targets = branches.filter(branch => branch !== snapshot?.branch &&
    !worktrees.some(tree => !tree.current && tree.branch === branch));
  for (const picker of [flowTarget, flowSecondary]) {
    picker.replaceChildren(new Option("Select a target…", ""), ...targets.map(branch => new Option(branch, branch)));
  }
  const release = /^(release|hotfix)\//.test(snapshot.branch);
  const main = targets.find(name => name === "main" || name === "master");
  flowTarget.value = (release ? main : targets.find(name => name === "develop")) ?? "";
  flowSecondary.value = targets.includes("develop") ? "develop" : "";
  element("flow-release-fields").hidden = !release;
  flowSecondary.required = element<HTMLInputElement>("flow-tag").required = release;
  renderFlowFinish(plan);
  const deleteTarget = element<HTMLSelectElement>("delete-branch-name");
  deleteTarget.replaceChildren(new Option("Select a merged branch…", ""));
  const occupied = new Set(worktrees.filter(tree => !tree.current).map(tree => tree.branch));
  for (const branch of branches) {
    const option = new Option(branch, branch);
    if (occupied.has(branch)) {
      option.text += " (in another worktree)";
      option.disabled = true;
    }
    if (branch === snapshot.branch) option.disabled = true;
    branchPicker.add(option);
    if (branch !== snapshot.branch) mergeTarget.add(new Option(branch, branch));
    if (branch !== snapshot.branch && !occupied.has(branch)) deleteTarget.add(new Option(branch, branch));
  }
  branchPicker.hidden = false;
  mergeTarget.disabled = !canMerge();
  element("merge-destination").textContent = snapshot.branch;
  element("abort-merge").hidden = !snapshot.merging;
  element("merge-branch").hidden = Boolean(snapshot.operation) || mergeTarget.options.length < 2;
  element("create-branch").hidden = Boolean(snapshot.operation);
  element("rename-branch").hidden = snapshot.detached || Boolean(snapshot.operation);
  element("delete-branch").hidden = Boolean(snapshot.operation) || deleteTarget.options.length < 2;
  worktreePicker.replaceChildren(new Option("Open worktree…", ""));
  for (const tree of worktrees.filter(tree => !tree.current)) {
    const name = tree.path.split("/").at(-1);
    worktreePicker.add(new Option(`${name} · ${tree.branch ?? "Detached HEAD"}`, tree.path));
  }
  worktreePicker.hidden = worktreePicker.options.length < 2;
  removeTarget.replaceChildren(new Option("Select a linked worktree…", ""));
  for (const tree of worktrees.filter(tree => !tree.current && !tree.primary)) {
    removeTarget.add(new Option(tree.path, tree.path));
  }
  removeWorktree.hidden = removeTarget.options.length < 2;
  createWorktree.hidden = !snapshot.head;
  const tree = element("repository-tree");
  tree.replaceChildren();
  function group(title: string, rows: { name: string; run?: () => void; active?: boolean }[]) {
    if (!rows.length) return;
    const section = document.createElement("details");
    section.open = true;
    const label = document.createElement("summary");
    label.textContent = title;
    section.append(label);
    for (const row of rows) {
      const item = document.createElement(row.run ? "button" : "div");
      item.className = "tree-row";
      item.textContent = row.name;
      item.title = row.name;
      if (row.active) item.setAttribute("aria-current", "true");
      if (row.run) item.onclick = row.run;
      section.append(item);
    }
    tree.append(section);
  }
  const localBranches = [...new Set([snapshot.branch, ...branches])].filter(Boolean);
  group("Local branches", localBranches.map(name => ({
    name, active: name === snapshot?.branch,
    run: name === snapshot?.branch || occupied.has(name) ? undefined : () => {
      branchPicker.value = name;
      branchPicker.dispatchEvent(new Event("change"));
    },
  })));
  for (const [prefix, label] of [["refs/remotes/", "Remote branches"], ["refs/tags/", "Tags"]] as const) {
    group(label, refs.filter(ref => ref.ref.startsWith(prefix)).map(ref => ({
      name: ref.ref.slice(prefix.length),
      run: () => void openComparison(ref.ref),
    })));
  }
  group("Worktrees", worktrees.map(worktree => ({
    name: worktree.path.split("/").at(-1) ?? worktree.path,
    active: worktree.current,
    run: worktree.current ? undefined : () => {
      worktreePicker.value = worktree.path;
      worktreePicker.dispatchEvent(new Event("change"));
    },
  })));
}

function setTab(history: boolean) {
  showingHistory = history;
  renderOperation();
}

function matches(a: Change, b?: Change) {
  return a.path === b?.path && a.staged === b.staged;
}

function note(label: string) {
  const text = document.createElement("p");
  text.className = "empty";
  text.textContent = label;
  return text;
}

function renderChanges(changes: Change[]) {
  changesList.replaceChildren();
  if (!repo) return;
  for (const staged of [false, true]) {
    const group = changes.filter(change => change.staged === staged);
    const heading = document.createElement("header");
    heading.className = "change-group";
    const title = document.createElement("h2");
    title.textContent = `${staged ? "Staged" : "Unstaged"} · ${group.length}`;
    heading.append(title);
    const paths = group.filter(change => !change.conflict).map(change => change.path);
    if (paths.length > 1) {
      const action = document.createElement("button");
      action.className = "secondary stage-group";
      labelIcon(action, staged ? "⇈" : "⇊", staged ? "Unstage all" : "Stage all");
      action.disabled = busy;
      action.onclick = () => void perform(async () => {
        if (!repo) return;
        await applySnapshot(await rpc.request.stageFiles({ id: repo.id, paths, staged }));
      });
      heading.append(action);
    }
    changesList.append(heading);
    if (!group.length) changesList.append(note(staged ? "No staged files" : "No unstaged changes"));
    for (const change of group) {
      const row = document.createElement("button");
      row.className = "file row";
      row.setAttribute("aria-pressed", String(matches(change, selected)));
      row.title = change.path;
      const tag = document.createElement("span");
      tag.className = "status status-" + (change.code === "?" ? "new" : change.code);
      tag.textContent = change.code;
      const name = document.createElement("span");
      name.className = "filename";
      name.textContent = change.path;
      row.append(tag, name);
      row.onclick = () => void perform(async () => {
        setTab(false);
        detail.hidden = false;
        selected = change;
        changesList.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
        row.setAttribute("aria-pressed", "true");
        await showSelection();
      });
      changesList.append(row);
    }
  }
}

function renderHistory() {
  historyList.replaceChildren();
  if (!commits.length) historyList.append(note(!repo ? "Open a repository to view its history." :
    filter.query ? "No matching commits" : "No commits yet"));
  const graphs = filter.query ? [] : drawGraph(commits);
  for (const [index, item] of commits.entries()) {
    const row = document.createElement("button");
    row.className = "revision row";
    row.setAttribute("aria-pressed", String(inspected?.id === item.id));
    row.title = item.subject;
    const labels = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = item.subject || "(No subject)";
    const metadata = document.createElement("small");
    metadata.textContent = item.author;
    labels.append(title, metadata);
    if (item.refs) {
      const refs = document.createElement("small");
      refs.className = "refs";
      refs.textContent = item.refs.replace(/^HEAD -> /, "");
      refs.title = item.refs;
      labels.prepend(refs);
    }
    if (graphs[index]) row.append(graphs[index]);
    const date = document.createElement("time");
    date.dateTime = item.date;
    date.textContent = new Date(item.date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const hash = document.createElement("code");
    hash.textContent = item.id.slice(0, 8);
    row.append(labels, date, hash);
    row.onclick = () => void perform(async () => {
      setTab(true);
      detail.hidden = false;
      inspected = item;
      historyList.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      row.setAttribute("aria-pressed", "true");
      await showSelection();
    });
    historyList.append(row);
  }
  if (more) {
    const button = document.createElement("button");
    button.className = "secondary load";
    labelIcon(button, "↓", "Load older commits");
    button.onclick = () => void perform(loadHistory);
    historyList.append(button);
  }
}

async function loadHistory() {
  if (repo && snapshot) {
    const scroll = historyList.scrollTop;
    const page = await rpc.request.history({ id: repo.id, head: snapshot.head, offset: commits.length, filter });
    filter.anchor = page.anchor;
    commits.push(...page.commits);
    more = page.more;
    inspected ??= commits[0];
    renderHistory();
    historyList.scrollTop = scroll;
  } else {
    renderHistory();
  }
}

async function loadHistoryPageForDecorations(commit: string) {
  if (!repo || !snapshot) return;
  const offset = commits.findIndex(item => item.id === commit);
  if (offset === -1) return;
  const page = await rpc.request.history({ id: repo.id, head: snapshot.head, offset, filter });
  if (page.commits[0]?.id === commit) commits[offset] = inspected = page.commits[0];
  renderHistory();
}

function renderPatch(text: string, selection?: { change: Change; preview: DiffPreview }, target = patch) {
  const content = document.createDocumentFragment();
  let index = 0;
  let selectLine: ((row: HTMLSpanElement, line: number) => void) | undefined;
  let lineIndex = 0;
  const lineSupport = text.split(/(?=^@@ )/m).slice(1).map(hunk => !hunk.includes("\n\\"));
  for (const line of text.split("\n")) {
    const row = document.createElement("span");
    if (index === 0 && /^(\+\+\+|---|diff |index )/.test(line)) row.className = "patch-header";
    else if (line.startsWith("+")) row.className = "addition";
    else if (line.startsWith("-")) row.className = "deletion";
    else if (line.startsWith("@@")) row.className = "hunk";
    row.textContent = line + "\n";
    if (line.startsWith("@@ ")) {
      selectLine = undefined;
      lineIndex = 0;
      const hunkIndex = index++;
      if (selection?.preview.version && hunkIndex < selection.preview.hunkCount) {
        const { change, preview } = selection;
        const chosen = new Set<number>();
        const button = document.createElement("button");
        const lineButton = document.createElement("button");
        button.className = "secondary hunk-action";
        labelIcon(button, change.staged ? "↑" : "↓",
          `${change.staged ? "Unstage" : "Stage"} hunk ${hunkIndex + 1}`);
        button.disabled = busy;
        const apply = (lines?: number[]) => void perform(async () => {
          if (!repo || !preview.version) return;
          const scroll = patch.scrollTop;
          const request = { id: repo.id, path: change.path, staged: change.staged, version: preview.version, index: hunkIndex };
          try {
            const next = lines ? await rpc.request.stageLines({ ...request, lines }) : await rpc.request.stageHunk(request);
            await applySnapshot(next);
            patch.scrollTop = scroll;
          } catch (error) {
            await refresh().catch(() => {});
            throw error;
          }
        });
        button.onclick = () => apply();
        row.prepend(button);
        if (lineSupport[hunkIndex]) {
          lineButton.className = "secondary line-action";
          labelIcon(lineButton, change.staged ? "↥" : "↧", change.staged ? "Unstage selected lines" : "Stage selected lines");
          lineButton.disabled = true;
          lineButton.onclick = () => apply([...chosen]);
          row.insertBefore(lineButton, button.nextSibling);
          selectLine = (target, position) => {
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.disabled = busy;
            checkbox.setAttribute("aria-label", `Select ${target.textContent?.startsWith("+") ? "added" : "removed"} line ${position + 1} in hunk ${hunkIndex + 1}`);
            checkbox.onchange = () => {
              if (checkbox.checked) chosen.add(position);
              else chosen.delete(position);
              lineButton.dataset.selected = String(chosen.size > 0);
              lineButton.disabled = busy || chosen.size === 0;
            };
            target.prepend(checkbox);
          };
        }
      }
    } else if (index > 0) {
      if (/^[+-]/.test(line)) selectLine?.(row, lineIndex);
      lineIndex++;
    }
    content.append(row);
  }
  target.replaceChildren(content);
  target.scrollTop = 0;
  target.scrollLeft = 0;
}

async function showSelection() {
  if (!repo) return;
  if (!showingHistory && selected?.conflict) detail.hidden = false;
  if (detail.hidden) return;
  stage.hidden = true;
  resolveButton.hidden = true;
  element("open-commit-actions").hidden = true;
  patch.textContent = "";
  const title = element("selection");
  const meta = element("selection-meta");
  if (showingHistory && inspected) {
    title.textContent = inspected.subject || "(No subject)";
    meta.textContent = `${inspected.id.slice(0, 8)} · ${inspected.author}`;
    renderPatch(await rpc.request.inspect({ id: repo.id, commit: inspected.id }));
    element("open-commit-actions").hidden = false;
  } else if (!showingHistory && selected) {
    title.textContent = selected.path;
    meta.textContent = selected.conflict ? "Unmerged" : selected.staged ? "Staged" : "Unstaged";
    const preview = await rpc.request.diff({ id: repo.id, path: selected.path, staged: selected.staged });
    renderPatch(preview.text || "No textual diff available.", { change: selected, preview });
    labelIcon(stage, selected.staged ? "↑" : "↓", selected.staged ? "Unstage file" : "Stage file");
    stage.hidden = Boolean(selected.conflict);
    resolveButton.hidden = !selected.conflict;
  } else {
    title.textContent = showingHistory ? "Commit details" : "Diff";
    meta.textContent = "";
    renderPatch(showingHistory ? "Select a commit to inspect it." : "Your working tree is clean.");
  }
}

async function applySnapshot(next: Snapshot) {
  if (snapshot?.head !== next.head || snapshot.branch !== next.branch) resetHistory();
  snapshot = next;
  renderFlowFinish(flowFinishPlan);
  renderOperation();
  element("branch").textContent = next.branch;
  labelIcon(commitButton, "✓", next.merging ? "Commit merge" : "Commit staged files");
  element("tracking").textContent = next.upstream
    ? `${next.branch} → ${next.upstream} · ${next.ahead} ahead · ${next.behind} behind`
    : `${next.branch} has no upstream branch.`;
  element("push").hidden = !next.upstream;
  element("pull").hidden = !next.upstream;
  element("merge-upstream").hidden = !next.upstream || next.ahead === 0 || next.behind === 0;
  element("publish").hidden = Boolean(next.upstream) || next.detached || !next.head;
  element("count").textContent = String(next.changes.length);
  selected = next.changes.find(change => matches(change, selected))
    ?? next.changes.find(change => change.path === selected?.path)
    ?? next.changes[0];
  renderChanges(next.changes);
  if (!commits.length) await loadHistory();
  await showSelection();
  void refreshConflictMonitor();
}

let monitoring: string | null = null;
async function refreshConflictMonitor() {
  const id = repo?.id;
  if (!id || monitoring === id) return;
  monitoring = id;
  try {
    const result = await rpc.request.conflictMonitor({ id });
    if (repo?.id === id) renderConflictMonitor(result);
  } catch {
    if (repo?.id === id) renderConflictMonitor({ alerts: [], unavailable: 1 });
  } finally {
    if (monitoring === id) monitoring = null;
  }
}

function renderConflictMonitor({ alerts, unavailable }: ConflictMonitor) {
  const summary = element("conflict-summary");
  const count = alerts.length;
  const text = count === 1 ? "1 conflict alert" : `${count} conflict alerts`;
  const message = unavailable ? `${unavailable} checks unavailable` : "";
  const label = [count ? text : "", message].filter(Boolean).join(" · ");
  if (summary.textContent !== label) summary.textContent = label;
  element("upstream-warning").hidden = !count && !unavailable;
  const list = element("conflict-monitor-list");
  list.replaceChildren();
  for (const alert of alerts) {
    const section = document.createElement("section");
    section.className = "conflict-monitor-item";
    const title = document.createElement("strong");
    title.textContent = alert.worktree ? `${alert.branch} · unresolved conflicts` :
      `${alert.branch} → ${alert.upstream} · predicted merge conflicts`;
    const paths = document.createElement("pre");
    paths.textContent = alert.paths.join("\n");
    section.append(title, paths);
    if (alert.worktree && alert.worktree !== repo?.path) {
      const open = document.createElement("button");
      labelIcon(open, "↗", "Open worktree " + alert.worktree);
      open.className = "secondary";
      open.disabled = busy;
      open.onclick = () => void perform(async () => {
        if (!repo || !alert.worktree) return;
        const next = await rpc.request.openWorktree({ id: repo.id, path: alert.worktree });
        monitorDialog.close();
        await enterRepository(next);
      });
      section.append(open);
    }
    list.append(section);
  }
  if (unavailable) list.append(note(message));
  if (!count && !unavailable) list.append(note("No conflicts detected."));
}

element("show-conflict-monitor").onclick = () => monitorDialog.showModal();
element("close-conflict-monitor").onclick = () => monitorDialog.close();
window.setInterval(() => { if (!busy) void refreshConflictMonitor(); }, 30_000);

function currentSequencedOperation(): SequencedOperation | null {
  const operation = snapshot?.operation;
  return operation === "cherry-pick" || operation === "revert" || operation === "rebase" ? operation : null;
}

function renderOperation() {
  const operation = currentSequencedOperation();
  element("operation-banner").hidden = !operation;
  element("commit-form").hidden = !repo || Boolean(operation);
  if (!operation) return;
  const label = { "cherry-pick": "Cherry-pick", revert: "Revert", rebase: "Rebase" }[operation];
  element("operation-label").textContent = `${label} in progress`;
}

function resetHistory() {
  filter.anchor = undefined;
  commits = [];
  inspected = undefined;
  more = false;
}

async function refresh() {
  if (!repo) return;
  await applySnapshot(await rpc.request.status({ id: repo.id }));
  await loadReferences();
}

element("open").onclick = () => void openRepository();
element("open-recent").onclick = () => void perform(async () => {
  recentDialog.showModal();
  renderRecents(await rpc.request.recents(undefined));
});
element("close-recent").onclick = () => recentDialog.close();
recentDialog.oncancel = event => { if (busy) event.preventDefault(); };
function openComparison(ref?: string) {
  return perform(async () => {
  if (!repo) return;
  const refs = await rpc.request.comparisonRefs({ id: repo.id });
  compareRef.replaceChildren(new Option("Select a reference…", ""), ...refs.map(ref => new Option(ref.label, ref.ref)));
  if (ref && refs.some(item => item.ref === ref)) compareRef.value = ref;
  element("compare-result").hidden = true;
  element("merge-preview").hidden = true;
  element("compare-toolbar").hidden = true;
  rebaseForm.hidden = true;
  element("compare-summary").textContent = "";
  compareDialog.showModal();
  });
}
element("open-compare").onclick = () => void openComparison();
element("close-compare").onclick = () => compareDialog.close();
compareDialog.oncancel = event => { if (busy) event.preventDefault(); };
element<HTMLFormElement>("compare-form").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !compareRef.value) return;
    const selectedRef = compareRef.selectedOptions[0];
    compared = null;
    element("compare-result").hidden = true;
    element("merge-preview").hidden = true;
    element("compare-toolbar").hidden = true;
    rebaseForm.hidden = true;
    element("compare-summary").textContent = "";
    const comparison = await rpc.request.compare({ id: repo.id, ref: selectedRef.value });
    compared = { ref: selectedRef.value, label: selectedRef.text, head: comparison.head, target: comparison.target };
    await renderComparison(comparison);
    await previewComparison();
  });
};
async function previewComparison() {
  if (!repo || !compared) return;
  const output = element("merge-preview");
  output.hidden = true;
  try {
    const { conflicted, paths } = await rpc.request.mergePreview({ id: repo.id, head: compared.head, target: compared.target });
    output.textContent = conflicted
      ? ["Git predicts conflicts for these committed branch tips.", ...paths].join("\n")
      : "Git predicts a clean merge for these committed branch tips.";
  } catch (error) {
    output.textContent = error instanceof Error ? error.message : String(error);
  }
  output.hidden = false;
}
element("preview-merge").onclick = () => void perform(previewComparison);

let fileRevision: string | null = null;
async function findFiles() {
  if (!repo || !fileRevision) return;
  element("file-output").textContent = "";
  const paths = await rpc.request.findFiles({ id: repo.id, head: fileRevision, query: fileQuery.value });
  filePicker.replaceChildren(...paths.map(path => new Option(path, path)));
  if (!paths.length) element("file-output").textContent = "No matching tracked files.";
}
element("open-files").onclick = () => void perform(async () => {
  fileRevision = showingHistory ? inspected?.id ?? snapshot?.head ?? null : snapshot?.head ?? null;
  element("file-search").hidden = !fileRevision;
  element("file-history-form").hidden = !fileRevision;
  element("file-output").textContent = "";
  fileQuery.value = "";
  element("lfs-output").hidden = true;
  if (fileRevision) await findFiles();
  if (!showingHistory && selected && [...filePicker.options].some(option => option.value === selected?.path)) {
    filePicker.value = selected.path;
  }
  fileDialog.showModal();
});
element("close-files").onclick = () => fileDialog.close();
fileDialog.oncancel = event => { if (busy) event.preventDefault(); };
element<HTMLFormElement>("file-search").onsubmit = event => {
  event.preventDefault();
  void perform(findFiles);
};
for (const mode of ["history", "blame"] as const) {
  element("file-" + mode).onclick = () => void perform(async () => {
    if (!repo || !fileRevision || !filePicker.value) return;
    element("file-output").textContent = await rpc.request.fileView({
      id: repo.id, head: fileRevision, path: filePicker.value, mode,
    });
  });
}
element<HTMLFormElement>("lfs-form").onsubmit = event => event.preventDefault();
for (const action of ["status", "install", "track", "untrack", "pull"] as const) {
  element("lfs-" + action).onclick = () => void perform(async () => {
    if (!repo) return;
    const output = element("lfs-output");
    output.hidden = true;
    output.textContent = await rpc.request.lfs({
      id: repo.id, action, pattern: element<HTMLInputElement>("lfs-pattern").value,
    });
    output.hidden = !output.textContent;
    if (action !== "status") await refresh();
  });
}

async function renderComparison(comparison: Comparison) {
  if (!repo) return;
  const id = repo.id;
  const list = element("compare-files");
  list.replaceChildren();
  comparePatch.replaceChildren();
  const reference = compared?.label ?? "";
  element("compare-summary").textContent =
    `${snapshot?.branch} compared with ${reference} · ${comparison.ahead} ahead · ${comparison.behind} behind · ${comparison.files.length} changed ${comparison.files.length === 1 ? "file" : "files"} since the common ancestor`;
  element("compare-result").hidden = !comparison.files.length;
  element("compare-toolbar").hidden = false;
  const first = comparison.files[0];
  if (!first) return;
  async function showFile(file: Change) {
    const diff = await rpc.request.comparisonDiff({ id, base: comparison.base, head: comparison.head, file });
    renderPatch(diff || "No textual diff available.", undefined, comparePatch);
  }
  for (const file of comparison.files) {
    const button = document.createElement("button");
    button.className = "file row";
    button.setAttribute("aria-pressed", String(file === first));
    button.title = file.original ? `${file.original} → ${file.path}` : file.path;
    const code = document.createElement("span");
    code.className = "status status-" + file.code;
    code.textContent = file.code;
    const name = document.createElement("span");
    name.className = "filename";
    name.textContent = file.path;
    button.append(code, name);
    button.onclick = () => void perform(async () => {
      await showFile(file);
      list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
    });
    list.append(button);
  }
  await showFile(first);
}
element("open-rebase").onclick = () => {
  if (!compared || !snapshot || !canMerge()) return;
  rebaseForm.reset();
  element("compare-error").hidden = true;
  element("rebase-target").textContent = `Replay commits from ${snapshot.branch} onto ${compared.label}.`;
  rebaseForm.hidden = false;
  rebaseForm.querySelector("input")?.focus();
};
element("cancel-rebase").onclick = () => {
  rebaseForm.hidden = true;
  element("open-rebase").focus();
};
rebaseForm.onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !snapshot || !compared) return;
    const { ref, head, target } = compared;
    const next = await rpc.request.rebase({ id: repo.id, branch: snapshot.branch, ref, head, target });
    compareDialog.close();
    if (next.operation === "rebase") {
      setTab(false);
      selected = next.changes.find(change => change.conflict);
    }
    await applySnapshot(next);
    await loadReferences();
  });
};
element("open-clone").onclick = () => {
  element("clone-error").hidden = true;
  cloneDialog.showModal();
};
element("close-clone").onclick = () => cloneDialog.close();
cloneDialog.oncancel = event => { if (busy) event.preventDefault(); };
element<HTMLFormElement>("clone-form").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    const source = element<HTMLInputElement>("clone-source").value.trim();
    const folder = element<HTMLInputElement>("clone-folder").value.trim();
    if (!source || !folder) throw new Error("Enter a repository URL or path and a folder name.");
    cloneStatus.textContent = "Waiting for destination or clone to finish…";
    try {
      const next = await rpc.request.clone({ source, folder });
      if (!next) return;
      element<HTMLFormElement>("clone-form").reset();
      cloneDialog.close();
      await enterRepository(next);
    } finally {
      cloneStatus.textContent = "";
    }
  });
};
element("refresh").onclick = () => void perform(async () => {
  if (showingHistory) resetHistory();
  await refresh();
});
branchPicker.onchange = () => {
  const branch = branchPicker.value;
  branchPicker.value = "";
  void perform(async () => {
    if (!repo || !branch) return;
    if (branch === ":manage") {
      await refresh();
      rewritePlan = null;
      element("rewrite-plan").hidden = true;
      rewriteForm.hidden = !canMerge();
      branchDialog.showModal();
      return;
    }
    await applySnapshot(await rpc.request.switchBranch({ id: repo.id, branch }));
    await loadReferences();
  });
};
function canMerge() {
  return Boolean(snapshot?.head && !snapshot.detached && !snapshot.operation && !snapshot.changes.length);
}
function renderFlowFinish(plan: FlowFinishPlan | null) {
  flowFinishPlan = plan;
  element("flow-progress").hidden = element("flow-finish-plan").hidden = !plan;
  element("flow-merge-form").hidden = Boolean(plan) || !canMerge() ||
    !/^(feature|release|hotfix)\//.test(snapshot?.branch ?? "");
  if (!plan) return;
  const next = plan.targets.find(step => !step.merged);
  element("flow-progress-text").textContent = `Finishing ${plan.source} · ${next ? "merge into " + next.branch : "create " + plan.tag}`;
  const list = element("flow-finish-steps");
  list.replaceChildren();
  for (const target of plan.targets) {
    const item = document.createElement("li");
    item.textContent = `${target.merged ? "Merged into" : "Merge into"} ${target.branch}`;
    list.append(item);
  }
  if (plan.tag) {
    const item = document.createElement("li");
    item.textContent = `Tag the ${plan.targets[0].branch} merge as ${plan.tag}`;
    list.append(item);
  }
  element("flow-finish-hint").textContent = snapshot?.merging ? "Resolve the conflicts and commit the merge, then resume the plan." :
    "Clearing the plan keeps all completed merges and tags.";
}
element("open-flow-finish").onclick = () => void perform(async () => {
  await refresh();
  branchDialog.showModal();
});
element("close-branches").onclick = () => branchDialog.close();
branchDialog.oncancel = event => { if (busy) event.preventDefault(); };
function selectFlowBase() {
  const base = element<HTMLSelectElement>("flow-base");
  const kind = element<HTMLSelectElement>("flow-kind").value;
  const preferred = kind === "hotfix" ? ["main", "master"] : ["develop", "main", "master"];
  const fallback = base.options[0]?.value;
  const match = preferred.find(name => [...base.options].some(option => option.value === name));
  base.value = match ?? fallback ?? "";
}
element("flow-kind").onchange = selectFlowBase;
element<HTMLFormElement>("flow-branch-form").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const field = element<HTMLInputElement>("flow-name");
    const kind = element<HTMLSelectElement>("flow-kind").value as "feature" | "release" | "hotfix";
    const next = await rpc.request.startFlowBranch({
      id: repo.id, kind, name: field.value.trim(), base: element<HTMLSelectElement>("flow-base").value,
    });
    field.value = "";
    branchDialog.close();
    await applySnapshot(next);
    await loadReferences();
  });
};
element<HTMLFormElement>("flow-merge-form").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !snapshot) return;
    const release = !element("flow-release-fields").hidden;
    renderFlowFinish(await rpc.request.startFlowFinish({
      id: repo.id, primary: element<HTMLSelectElement>("flow-target").value,
      secondary: release ? element<HTMLSelectElement>("flow-secondary").value : undefined,
      tag: release ? element<HTMLInputElement>("flow-tag").value : undefined,
    }));
  });
};
element("advance-flow-finish").onclick = () => void perform(async () => {
  if (!repo || !canMerge()) return;
  try {
    const { plan, snapshot: next } = await rpc.request.advanceFlowFinish({ id: repo.id });
    renderFlowFinish(plan);
    if (!plan || next.merging) branchDialog.close();
    if (next.merging) {
      setTab(false);
      selected = next.changes.find(change => change.conflict);
    }
    await applySnapshot(next);
    await loadReferences();
  } catch (error) {
    await refresh().catch(() => {});
    throw error;
  }
});
element("cancel-flow-finish").onclick = () => void perform(async () => {
  if (!repo) return;
  await rpc.request.cancelFlowFinish({ id: repo.id });
  renderFlowFinish(null);
});
function renderRewrite() {
  const list = element("rewrite-steps");
  list.replaceChildren();
  if (!rewritePlan) return;
  for (const [index, step] of rewritePlan.steps.entries()) {
    const row = document.createElement("li");
    const subject = document.createElement("small");
    subject.textContent = `${step.id.slice(0, 8)} · ${step.merge ? "Merge · " : ""}${step.subject}`;
    const action = document.createElement("select");
    action.setAttribute("aria-label", "Action for " + step.subject);
    action.add(new Option("Pick", "pick"));
    action.add(new Option("Reword", "reword"));
    if (index && !step.merge && !rewritePlan.steps[index - 1].merge) {
      action.add(new Option("Squash into previous", "squash"));
      action.add(new Option("Fixup into previous", "fixup"));
    }
    action.value = step.action;
    const messageField = document.createElement("textarea");
    messageField.setAttribute("aria-label", "New message for " + step.subject);
    messageField.rows = 3;
    messageField.hidden = step.action !== "reword";
    messageField.required = !messageField.hidden;
    messageField.value = step.message ?? step.subject;
    messageField.oninput = () => { step.message = messageField.value; };
    action.onchange = () => {
      step.action = action.value as typeof step.action;
      messageField.hidden = step.action !== "reword";
      messageField.required = !messageField.hidden;
      if (!messageField.hidden) step.message = messageField.value;
    };
    const controls = document.createElement("div");
    controls.className = "sync-actions";
    controls.append(action);
    for (const [label, offset] of [["Move up", -1], ["Move down", 1]] as const) {
      if (step.merge || !rewritePlan.steps[index + offset] || rewritePlan.steps[index + offset].merge) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary";
      labelIcon(button, offset < 0 ? "↑" : "↓", label + " " + step.subject);
      button.onclick = () => {
        if (!rewritePlan || busy) return;
        rewritePlan.steps.splice(index, 1);
        rewritePlan.steps.splice(index + offset, 0, step);
        if (["squash", "fixup"].includes(rewritePlan.steps[0].action)) rewritePlan.steps[0].action = "pick";
        for (const [position, entry] of rewritePlan.steps.entries()) {
          if (rewritePlan.steps[position - 1]?.merge && ["squash", "fixup"].includes(entry.action)) entry.action = "pick";
        }
        renderRewrite();
        (list.children[index + offset] as HTMLElement | undefined)?.querySelector("select")?.focus();
      };
      controls.append(button);
    }
    row.append(subject, controls, messageField);
    list.append(row);
  }
}
element("load-rewrite").onclick = () => void perform(async () => {
  if (!repo) return;
  rewritePlan = await rpc.request.rewritePlan({ id: repo.id, count: element<HTMLInputElement>("rewrite-count").valueAsNumber });
  element<HTMLInputElement>("confirm-rewrite").checked = false;
  element("rewrite-plan").hidden = false;
  renderRewrite();
});
element("rewrite-count").oninput = () => {
  rewritePlan = null;
  element("rewrite-plan").hidden = true;
};
rewriteForm.onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !rewritePlan) return;
    const next = await rpc.request.rewrite({ id: repo.id, plan: rewritePlan });
    branchDialog.close();
    if (next.operation === "rebase") {
      setTab(false);
      selected = next.changes.find(change => change.conflict);
    }
    await applySnapshot(next);
    await loadReferences();
  });
};
element<HTMLFormElement>("create-branch").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const field = element<HTMLInputElement>("new-branch");
    const next = await rpc.request.createBranch({ id: repo.id, branch: field.value.trim() });
    field.value = "";
    branchDialog.close();
    await applySnapshot(next);
    await loadReferences();
  });
};
element<HTMLFormElement>("rename-branch").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !snapshot) return;
    const input = element<HTMLInputElement>("renamed-branch");
    const next = await rpc.request.renameBranch({ id: repo.id, branch: snapshot.branch, name: input.value.trim() });
    input.value = "";
    branchDialog.close();
    await applySnapshot(next);
    await loadReferences();
  });
};
element<HTMLFormElement>("delete-branch").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const branch = element<HTMLSelectElement>("delete-branch-name").value;
    if (!branch) return;
    await rpc.request.deleteBranch({ id: repo.id, branch });
    element<HTMLFormElement>("delete-branch").reset();
    branchDialog.close();
    if (showingHistory) resetHistory();
    await refresh();
  });
};
element<HTMLFormElement>("merge-branch").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !mergeTarget.value) return;
    const next = await rpc.request.mergeBranch({ id: repo.id, branch: mergeTarget.value });
    branchDialog.close();
    if (next.changes.some(change => change.conflict)) {
      setTab(false);
      selected = next.changes.find(change => change.conflict);
    }
    await applySnapshot(next);
    await loadReferences();
  });
};
element<HTMLFormElement>("abort-merge").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const next = await rpc.request.abortMerge({ id: repo.id });
    element<HTMLFormElement>("abort-merge").reset();
    branchDialog.close();
    await applySnapshot(next);
    await loadReferences();
  });
};
resolveButton.onclick = () => void perform(async () => {
  if (!repo || !selected?.conflict) return;
  const editor = await rpc.request.conflictText({ id: repo.id, path: selected.path });
  resolutionVersion = editor?.version ?? null;
  resolutionText.value = editor?.text ?? "";
  element("edit-resolution").hidden = !editor;
  element("resolution-path").textContent = selected.path;
  element("resolve-ours").hidden = !snapshot?.operation;
  element("resolve-theirs").hidden = !snapshot?.operation;
  labelIcon(element("resolve-ours"), "←", snapshot?.operation === "rebase" ? "Use rebased base version" : "Use current branch version");
  labelIcon(element("resolve-theirs"), "→", snapshot?.operation === "rebase" ? "Use replayed commit version" : "Use incoming version");
  resolutionError.hidden = true;
  resolutionDialog.showModal();
});
element("close-resolution").onclick = () => resolutionDialog.close();
resolutionDialog.oncancel = event => { if (busy) event.preventDefault(); };
element<HTMLFormElement>("edit-resolution").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !selected?.conflict || !resolutionVersion) return;
    const next = await rpc.request.saveResolution({
      id: repo.id, path: selected.path, text: resolutionText.value, version: resolutionVersion,
    });
    resolutionDialog.close();
    await applySnapshot(next);
  });
};
for (const choice of ["mark", "ours", "theirs"] as const) {
  element("resolve-" + choice).onclick = () => void perform(async () => {
    if (!repo || !selected?.conflict) return;
    const next = await rpc.request.resolve({ id: repo.id, path: selected.path, choice });
    resolutionDialog.close();
    await applySnapshot(next);
  });
}
element("open-commit-actions").onclick = () => {
  if (!snapshot || !inspected) return;
  element("commit-actions-error").hidden = true;
  element("commit-action-description").textContent = `${inspected.id.slice(0, 8)} · ${inspected.subject} → ${snapshot.branch}`;
  element("commit-action-blocked").hidden = canMerge();
  const merge = inspected.parents.length > 1;
  element("mainline-label").hidden = mainline.hidden = element("mainline-help").hidden = !merge;
  mainline.replaceChildren(new Option("Select a parent…", ""), ...inspected.parents.map((parent, index) =>
    new Option(`Parent ${index + 1} · ${parent.slice(0, 8)}`, String(index + 1))));
  commitActionsDialog.showModal();
  setBusy(busy);
};
element("close-commit-actions").onclick = () => commitActionsDialog.close();
commitActionsDialog.oncancel = event => { if (busy) event.preventDefault(); };
mainline.onchange = () => setBusy(busy);
element<HTMLFormElement>("create-tag").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !inspected) return;
    const commit = inspected.id;
    await rpc.request.createTag({
      id: repo.id, commit, tag: element<HTMLInputElement>("tag-name").value.trim(),
      message: element<HTMLInputElement>("tag-message").value,
    });
    element<HTMLFormElement>("create-tag").reset();
    commitActionsDialog.close();
    // Keep the inspected row and update its decoration without discarding older pages.
    await loadHistoryPageForDecorations(commit);
    await showSelection();
  });
};
for (const action of commitActions) {
  element("commit-action-" + action).onclick = () => void perform(async () => {
    if (!repo || !snapshot || !inspected) return;
    let next: Snapshot;
    try {
      next = await rpc.request.applyCommit({
        id: repo.id, action, branch: snapshot.branch, commit: inspected.id,
        parent: mainline.value ? Number(mainline.value) : undefined,
      });
    } catch (error) {
      await refresh().catch(() => {});
      if (snapshot?.operation === action) {
        commitActionsDialog.close();
        setTab(false);
        await showSelection();
      }
      throw error;
    }
    commitActionsDialog.close();
    if (next.operation === action) {
      setTab(false);
      selected = next.changes.find(change => change.conflict);
    }
    await applySnapshot(next);
  });
}
element("continue-operation").onclick = () => void perform(async () => {
  const action = currentSequencedOperation();
  if (!repo || !action) return;
  await applySnapshot(await rpc.request.finishOperation({ id: repo.id, action, control: "continue" }));
  await loadReferences();
});
function confirmOperationControl(control: Exclude<OperationControl, "continue">) {
  operationControl = control;
  const skip = control === "skip";
  element("abort-operation-title").textContent = skip ? "Skip current commit" : "Abort Git operation";
  element("abort-operation-confirmation").textContent = skip
    ? "Skip this commit and discard its pending changes" : "Discard changes made during this operation";
  labelIcon(element("abort-operation-submit"), skip ? "⇥" : "⊘", skip ? "Skip commit" : "Abort operation");
  element("abort-operation-error").hidden = true;
  element<HTMLFormElement>("abort-operation-form").reset();
  abortOperationDialog.showModal();
}
element("open-abort-operation").onclick = () => confirmOperationControl("abort");
element("open-skip-operation").onclick = () => confirmOperationControl("skip");
element("close-abort-operation").onclick = () => abortOperationDialog.close();
abortOperationDialog.oncancel = event => { if (busy) event.preventDefault(); };
element<HTMLFormElement>("abort-operation-form").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    const action = currentSequencedOperation();
    if (!repo || !action) return;
    const next = await rpc.request.finishOperation({ id: repo.id, action, control: operationControl });
    abortOperationDialog.close();
    await applySnapshot(next);
    await loadReferences();
  });
};
worktreePicker.onchange = () => {
  const path = worktreePicker.value;
  worktreePicker.value = "";
  void perform(async () => {
    if (repo && path) await enterRepository(await rpc.request.openWorktree({ id: repo.id, path }));
  });
};
element("manage-worktrees").onclick = () => void perform(async () => {
  await loadReferences();
  if (!snapshot?.head && removeWorktree.hidden) {
    throw new Error("Create the first commit before adding a linked worktree.");
  }
  worktreeDialog.showModal();
});
element("close-worktrees").onclick = () => worktreeDialog.close();
worktreeDialog.oncancel = event => { if (busy) event.preventDefault(); };
createWorktree.onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const branch = element<HTMLInputElement>("worktree-branch").value.trim();
    const folder = element<HTMLInputElement>("worktree-folder").value.trim();
    if (!branch || !folder) throw new Error("Enter a branch name and folder name.");
    const next = await rpc.request.createWorktree({ id: repo.id, branch, folder });
    if (!next) return;
    createWorktree.reset();
    worktreeDialog.close();
    await enterRepository(next);
  });
};
removeWorktree.onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !removeTarget.value) return;
    await rpc.request.removeWorktree({ id: repo.id, path: removeTarget.value });
    await refresh();
    worktreeDialog.close();
  });
};
element("open-sync").onclick = () => void perform(async () => {
  await refresh();
  syncStatus.textContent = "";
  syncDialog.showModal();
});
element("close-sync").onclick = () => syncDialog.close();
syncDialog.oncancel = event => { if (busy) event.preventDefault(); };
const syncMessages: Record<RemoteAction, [string, string]> = {
  fetch: ["Fetching…", "Fetch complete."],
  pull: ["Pulling…", "Pull complete."],
  "merge-upstream": ["Fetching and merging…", "Upstream merged."],
  push: ["Pushing…", "Push complete."],
  publish: ["Publishing branch…", "Branch published."],
};
for (const action of Object.keys(syncMessages) as RemoteAction[]) {
  element(action).onclick = () => void perform(async () => {
    if (!repo || !snapshot) return;
    syncStatus.textContent = syncMessages[action][0];
    try {
      const next = await rpc.request.sync({ id: repo.id, action, remote: remotePicker.value, branch: snapshot.branch });
      const conflict = next.changes.find(change => change.conflict);
      if (action === "merge-upstream" && conflict) {
        syncDialog.close();
        setTab(false);
        selected = conflict;
      }
      await applySnapshot(next);
      syncStatus.textContent = syncMessages[action][1];
    } catch (error) {
      syncStatus.textContent = "";
      await refresh().catch(() => {});
      throw error;
    }
  });
}
element<HTMLFormElement>("add-remote").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const name = element<HTMLInputElement>("remote-name").value.trim();
    const url = element<HTMLInputElement>("remote-url").value.trim();
    await rpc.request.addRemote({ id: repo.id, name, url });
    element<HTMLFormElement>("add-remote").reset();
    await loadReferences();
    remotePicker.value = name;
    syncStatus.textContent = `Remote ${name} added.`;
  });
};
async function loadStashes() {
  if (!repo) return;
  const selectedStash = stashPicker.value;
  const stashes = await rpc.request.stashes({ id: repo.id });
  stashPicker.replaceChildren(new Option("Select a stash…", ""),
    ...stashes.map(stash => new Option(`${stash.label} · ${stash.subject}`, stash.id)));
  if (stashes.some(stash => stash.id === selectedStash)) stashPicker.value = selectedStash;
  element("apply-stash").hidden = stashes.length === 0;
}
element("show-stashes").onclick = () => void perform(async () => {
  await loadStashes();
  stashStatus.textContent = "";
  stashDialog.showModal();
});
element("close-stash").onclick = () => stashDialog.close();
stashDialog.oncancel = event => { if (busy) event.preventDefault(); };
stashPicker.onchange = stashUntracked.onchange = () => setBusy(busy);
element<HTMLFormElement>("save-stash").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo) return;
    const field = element<HTMLInputElement>("stash-message");
    const next = await rpc.request.saveStash({ id: repo.id, message: field.value, untracked: stashUntracked.checked });
    field.value = "";
    await applySnapshot(next);
    await loadStashes();
    stashStatus.textContent = "Stash saved.";
  });
};
element<HTMLFormElement>("apply-stash").onsubmit = event => {
  event.preventDefault();
  void perform(async () => {
    if (!repo || !stashPicker.value) return;
    stashStatus.textContent = "";
    try {
      const next = await rpc.request.applyStash({ id: repo.id, stash: stashPicker.value });
      await applySnapshot(next);
      stashStatus.textContent = "Stash applied.";
    } catch (error) {
      await refresh().catch(() => {});
      throw error;
    }
  });
};
window.addEventListener("focus", () => {
  if (repo && ![...dialogs.keys()].some(dialog => dialog.open)) void perform(refresh);
});
window.addEventListener("keydown", event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "o") {
    event.preventDefault();
    void openRepository();
  }
});
changesTab.onclick = () => void perform(async () => {
  if (!repo) return;
  setTab(false);
  detail.hidden = false;
  await showSelection();
});
element("close-detail").onclick = () => { detail.hidden = true; };
function searchHistory() {
  return perform(async () => {
    filter = { query: historyQuery.value.trim(), allBranches: historyBranches.checked };
    resetHistory();
    await loadHistory();
    await showSelection();
  });
}
historyFilter.onsubmit = event => {
  event.preventDefault();
  void searchHistory();
};
historyBranches.onchange = () => void searchHistory();
stage.onclick = () => void perform(async () => {
  if (!repo || !selected) return;
  await applySnapshot(await rpc.request.stage({ id: repo.id, path: selected.path, staged: selected.staged }));
});
message.oninput = () => setBusy(busy);
element("repository-tree").append(note("No repository open"));
renderHistory();
renderChanges([]);
renderOperation();
setBusy(false);
element<HTMLFormElement>("commit-form").onsubmit = event => {
  event.preventDefault();
  if (commitButton.disabled) return;
  void perform(async () => {
    if (!repo) return;
    const draft = message.value;
    message.readOnly = true;
    try {
      const next = await rpc.request.commit({ id: repo.id, message: draft });
      message.value = "";
      await applySnapshot(next);
    } finally {
      message.readOnly = false;
    }
  });
};
