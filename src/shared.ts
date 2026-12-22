import type { RPCSchema } from "electrobun/view";

export type Change = {
  path: string;
  original?: string;
  code: string;
  staged: boolean;
  conflict?: boolean;
};

export type Repository = { id: string; name: string; path: string };
export type RecentRepository = Pick<Repository, "name" | "path">;
export type CommitAction = "cherry-pick" | "revert";
export type SequencedOperation = CommitAction | "rebase";
export type OperationControl = "continue" | "abort" | "skip";
export type Operation = SequencedOperation | "merge";
export type Commit = { id: string; parents: string[]; author: string; date: string; subject: string; refs: string };
export type Snapshot = {
  branch: string; head: string | null; changes: Change[];
  detached: boolean; upstream: string | null; ahead: number; behind: number; merging: boolean; operation: Operation | null;
};
export type HistoryFilter = { allBranches?: boolean; query?: string; anchor?: string[] };
export type History = { commits: Commit[]; more: boolean; anchor: string[] };
export type Worktree = { path: string; branch: string | null; current: boolean; primary: boolean };
export type References = { branches: string[]; worktrees: Worktree[]; remotes: string[] };
export type RemoteAction = "fetch" | "pull" | "push" | "publish" | "merge-upstream";
export type DiffPreview = { text: string; hunkCount: number; version: string | null };
export type Stash = { id: string; label: string; subject: string };
export type ConflictText = { text: string; version: string };
export type ComparisonRef = { ref: string; label: string };
export type Comparison = { base: string; head: string; target: string; files: Change[]; ahead: number; behind: number };
type Request<P, R> = { params: P; response: R };
type Repo = { id: string };

export type AppRPC = {
  bun: RPCSchema<{
    requests: {
      open: Request<undefined, Repository | null>;
      recents: Request<undefined, RecentRepository[]>;
      openRecent: Request<{ path: string }, Repository>;
      forgetRecent: Request<{ path: string }, RecentRepository[]>;
      clone: Request<{ source: string; folder: string }, Repository | null>;
      status: Request<Repo, Snapshot>;
      diff: Request<Repo & { path: string; staged: boolean }, DiffPreview>;
      stageHunk: Request<Repo & { path: string; staged: boolean; version: string; index: number }, Snapshot>;
      stageLines: Request<Repo & { path: string; staged: boolean; version: string; index: number; lines: number[] }, Snapshot>;
      stage: Request<Repo & { path: string; staged: boolean }, Snapshot>;
      stageFiles: Request<Repo & { paths: string[]; staged: boolean }, Snapshot>;
      commit: Request<Repo & { message: string }, Snapshot>;
      history: Request<Repo & { head: string | null; offset: number; filter?: HistoryFilter }, History>;
      inspect: Request<Repo & { commit: string }, string>;
      references: Request<Repo, References>;
      switchBranch: Request<Repo & { branch: string }, Snapshot>;
      createBranch: Request<Repo & { branch: string }, Snapshot>;
      renameBranch: Request<Repo & { branch: string; name: string }, Snapshot>;
      deleteBranch: Request<Repo & { branch: string }, References>;
      createTag: Request<Repo & { commit: string; tag: string; message: string }, void>;
      comparisonRefs: Request<Repo, ComparisonRef[]>;
      compare: Request<Repo & { ref: string }, Comparison>;
      comparisonDiff: Request<Repo & { base: string; head: string; file: Change }, string>;
      mergePreview: Request<Repo & { head: string; target: string }, { conflicted: boolean; paths: string[] }>;
      findFiles: Request<Repo & { head: string; query: string }, string[]>;
      fileView: Request<Repo & { head: string; path: string; mode: "history" | "blame" }, string>;
      mergeBranch: Request<Repo & { branch: string }, Snapshot>;
      abortMerge: Request<Repo, Snapshot>;
      rebase: Request<Repo & { ref: string; branch: string; head: string; target: string }, Snapshot>;
      applyCommit: Request<Repo & { action: CommitAction; commit: string; parent?: number; branch: string }, Snapshot>;
      finishOperation: Request<Repo & { action: SequencedOperation; control: OperationControl }, Snapshot>;
      resolve: Request<Repo & { path: string; choice: "mark" | "ours" | "theirs" }, Snapshot>;
      conflictText: Request<Repo & { path: string }, ConflictText | null>;
      saveResolution: Request<Repo & { path: string; text: string; version: string }, Snapshot>;
      stashes: Request<Repo, Stash[]>;
      saveStash: Request<Repo & { message: string; untracked: boolean }, Snapshot>;
      applyStash: Request<Repo & { stash: string }, Snapshot>;
      openWorktree: Request<Repo & { path: string }, Repository>;
      createWorktree: Request<Repo & { folder: string; branch: string }, Repository | null>;
      removeWorktree: Request<Repo & { path: string }, References>;
      sync: Request<Repo & { action: RemoteAction; remote?: string; branch: string }, Snapshot>;
      addRemote: Request<Repo & { name: string; url: string }, void>;
    };
    messages: {};
  }>;
  webview: RPCSchema<{ requests: {}; messages: { open: undefined } }>;
};
