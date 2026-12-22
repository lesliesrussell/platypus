# Platypus user guide

The workspace is visible as soon as Platypus opens. With a repository open, the left pane shows local and remote branches, tags, and worktrees. The center shows the commit graph, and the right pane shows unstaged files, staged files, and the commit message. Click a commit or file to open a diff below the graph.

Hover over an icon button to read its action. The same name is available to screen readers. The workflows below use those action names.

## Open a repository

| Icon | Action | Where |
| --- | --- | --- |
| ↗ | Open repository | Toolbar, or press ⌘O |
| ⧉ | Clone | Toolbar |
| ◷ | Recent | Toolbar |
| ↻ | Refresh | Toolbar |
| ⇅ | Sync | Toolbar |
| ⊞ | Worktrees | Toolbar |
| ⇄ | Compare | Repository pane |
| ▤ | Files | Repository pane |
| ▣ | Stash | Repository pane |
| ✓ | Commit staged files | Working changes pane |

Select a local branch in the repository tree to switch to it. Select a remote branch or tag to open Compare with that ref selected. Choose **Manage branches…** from the branch picker to create, rename, merge, or delete a merged branch. In **Worktrees**, create a linked checkout on a new branch or remove an inactive checkout. Git checks for local changes, and worktree removal keeps its branch.

## Review changes and commit

1. Select a file under **Unstaged** or **Staged**. Its diff opens below the graph while both file groups stay visible.
2. Use **Stage file** or **Unstage file** in the diff header. The group controls stage or unstage eligible files together.
3. In supported text diffs, use **Stage hunk** or select individual lines and use **Stage selected lines**. The staged diff offers the corresponding unstage actions. Use the whole-file controls for binary files and renames.
4. Enter a commit message and use **Commit staged files**. Platypus keeps the draft if the commit fails.

Use **Stash** to save staged and unstaged work, with an option to include untracked files. Applying a stash requires a clean working tree. Applying restores the staged state and keeps the stash available.

## Browse history and compare refs

Search commit messages from the graph. The history can include all local branches or focus on the current branch. Use **Load older commits** to continue through the pinned history. Select a commit to inspect its changes, then open **Commit actions…** to cherry-pick, revert, or create a lightweight or annotated tag.

Use **Files…** to find a tracked file and view its history across renames or its blame at the selected revision. The Git LFS controls in the same dialog support repository setup, status, tracking and untracking patterns, and pulling objects.

Use **Compare** to see how far apart your current branch and a selected ref are, and to review file changes from their common ancestor. Platypus forecasts merge conflicts for the compared commit tips. Choosing **Rebase onto this reference…** starts a rebase after confirmation, provided both tips still match the comparison.

In **Manage branches…**, interactive rebase can rewrite up to 100 recent first-parent commits, including the root when it is in that range. Reorder commits within linear segments, reword a commit, or squash and fix up commits into a previous one. Merge commits can be reworded while preserving their parents.

## Sync, resolve conflicts, and finish a branch

**Sync** shows the upstream and ahead/behind counts. Use it to add a remote, fetch, fast-forward pull, push to the upstream, or publish a branch. For diverged history, use the explicit fetch-and-merge action. Remote authentication uses Git's credential helpers or SSH configuration.

While the repository is open, Platypus checks linked worktrees for unmerged files and previews merges between local branches and their available upstream refs. Checks run on refresh and at 30-second intervals. Open **View conflicts** in the alert bar to see which branch or worktree needs attention.

Select an unmerged file and use **Resolve conflict…**. You can take the appropriate side, mark a file resolved after editing it elsewhere, or edit a UTF-8 text file up to 128 KiB in Platypus and use **Save and stage**. Once conflicts are resolved, commit a merge or continue the paused cherry-pick, revert, or rebase. These paused operations also offer skip and abort controls.

Start feature, release, or hotfix branches from **Manage branches…**. The guided finish saves the plan per worktree, runs one target merge at a time, and can resume after resolving conflicts or reopening the app. Release and hotfix plans create an annotated tag on the primary target's merge after both target merges are complete.
