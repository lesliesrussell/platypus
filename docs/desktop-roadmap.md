# Platypus desktop roadmap

Platypus is a local-first desktop Git client built with Bun, TypeScript, and Electrobun. The initial development target is macOS. The application uses a native window, system webview, directory picker, application menu, and keyboard shortcuts. The interface is bundled with the app and works offline for local Git operations.

## First milestone

1. Launch Platypus from a packaged macOS app and open an existing working tree through the system directory picker.
2. Show the current branch or detached HEAD, staged and unstaged changes, and untracked files. Refresh when the window regains focus and after each Git operation.
3. Review staged and unstaged diffs, stage and unstage whole files, and create a commit. Surface Git errors in the window and keep the commit draft when a commit fails.
4. Browse paginated commit history and inspect commit details. Include a branch and merge graph once pagination preserves continuity across page boundaries.

The milestone is ready when a user can launch a packaged build, complete the review-to-commit workflow on a disposable repository, and confirm from Git that only the intended files were committed. Exercise a fresh repository, detached HEAD, a linked worktree, and filenames containing spaces.

## Architecture

- Use Electrobun's Bun main process for filesystem access, Git execution, and native dialogs. Use a bundled TypeScript webview with typed RPC for repository operations.
- Start with the installed Git executable. Pass arguments directly to the subprocess and use machine-readable Git output for status and history. Keep Git operations behind a TypeScript module that can be exercised with temporary repositories using Bun's test runner.
- Keep repository paths in the main process after selection. Use repository IDs in the webview and serialize writes per working tree. Refresh from Git after mutations so the UI reflects changes from the terminal and other clients.
- Bound history and diff responses from the start. Choose graph rendering and diff libraries when representative repositories can validate their performance and behavior.
- Add build, test, and launch recipes to the existing `justfile` as they become available. Verify a clean packaged macOS launch before qualifying the first release for Homebrew and publishing the GitHub Pages site.

## Local branch and worktree navigation

The repository toolbar can switch local branches and open existing linked worktrees. Git checks whether a branch switch would overwrite local changes. The app retains commit drafts per worktree during the session.

The Worktrees dialog can create a linked checkout on a new branch from the current commit and remove an inactive linked checkout through Git's normal checks.

## Remote repositories and change review

The desktop app can clone a repository, add and fetch a remote, publish a branch, and push to its upstream. The Sync dialog shows the branch's ahead and behind counts, with an explicit fetch-and-merge action for divergent histories alongside fast-forward pulls.

Tracked text modifications support staging and unstaging by hunk or by line. Platypus checks that the diff still matches the preview before applying a selection. The full-file controls cover changes such as renames and binary files.

The branch dialog supports local merges and aborting a merge in progress. The conflict controls include an editor for UTF-8 text files up to 128 KiB, either side of a merge, and an action for staging external edits. The editor checks for external changes before saving. Stash apply restores staged changes and keeps the saved stash.

History can browse the current branch or all local branches and search commit messages by literal text. Pagination keeps its starting branch tips while more pages are loaded.

## Repository navigation and recovery

The app remembers recent repositories locally. The changes list can stage or unstage a group in one operation. Branch comparison shows divergence and file changes from the common ancestor, and a rebase checks that both tips still match the comparison before starting.

Commit actions include cherry-pick, revert, and local tagging. Continue, skip, and abort controls work with Git's operation state, including in linked worktrees. Branch deletion uses Git's merged-branch check.

## Subsequent milestones

- Interactive rebase, Git LFS controls, and Gitflow branch start and merge are available. Conflict previews run on branch comparison and when a refreshed working tree has a diverged upstream.
- Qualify the macOS package and its Homebrew installation. The current packaging workflow requires no Apple Developer ID.
- Validate Windows and Linux support after the macOS workflow is working.

## Product references

GitKraken's visual history and repository navigation inform the graph and reference browsing. Tower's everyday Git workflows inform staging and recovery. Platypus will use its own visual design. [GitKraken Desktop interface](https://help.gitkraken.com/gitkraken-desktop/interface/) · [Tower](https://www.git-tower.com/)

Electrobun provides the native window and system webview and supports Bun as the main-process runtime. [Electrobun Bun guide](https://docs.electrobun.dev/electrobun/guides/hello-world-bun/)
