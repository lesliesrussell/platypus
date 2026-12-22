# Platypus

Platypus is a desktop Git client built with Bun, TypeScript, and Electrobun.

- Open or clone a repository and reopen it from **Recent…**.
- Review staged and unstaged changes. Stage groups, whole files, or selected hunks and lines in supported text diffs.
- Browse and search the commit graph, cherry-pick or revert a commit, and create lightweight or annotated tags.
- In **Manage branches…**, reorder, reword, squash, or fix up up to 100 recent linear commits above the root.
- Use **Files…** to see a tracked file's history across renames and blame at a selected commit.
- Create, switch, rename, merge, and delete merged local branches. Compare the current branch with a branch or tag and rebase onto that reference.
- Resolve conflicts in the text editor, choose a side, or stage a resolution edited outside the app. Continue, skip, or abort a paused cherry-pick, revert, or rebase.
- Use **Check merge conflicts** in Compare to preview a merge of the two committed branch tips. The preview leaves the index and working tree intact.
- Comparing refs automatically forecasts conflicts. Platypus also checks for conflicts with a diverged upstream when repository status refreshes.
- Start feature, release, or hotfix branches from a selected base and merge a workflow branch into a selected target from **Manage branches…**. Use the merge action once per target and create release tags from commit history.
- In **Files… → Git LFS**, check status, enable Git LFS for a repository, track or untrack patterns, and pull objects. Install the Git LFS executable with `brew install git-lfs` to use these controls.
- Save staged and unstaged changes in a stash and reapply them to a clean checkout.
- Add a remote, fetch, fast-forward pull, push to the upstream, or publish a branch through **Sync…**. When local and upstream histories diverge, you can explicitly fetch and merge. Authentication uses Git's configured credential helpers or SSH setup.

## Develop on macOS

Install Bun, Git, and Just. Then run:

```sh
just setup
just dev
```

Use **Open repository…** to select a working tree. Run `just check` for TypeScript checks, `just test` for Git integration tests, and `just build` to create a local app bundle under `build/`.

On Apple Silicon, `just package-mac` builds a local disk image at `artifacts/macos-arm64-Platypus.dmg`. It contains a runnable app bundle that you can copy out of the disk image. This build requires no Apple Developer ID.

Use **Worktrees** to create a linked checkout on a new branch or remove an inactive linked checkout. Git protects worktrees with local changes, and removal keeps the branch.

See the [desktop roadmap](docs/desktop-roadmap.md) for the initial milestone and subsequent work.
