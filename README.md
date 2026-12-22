# Platypus

Platypus is a desktop Git client built with Bun, TypeScript, and Electrobun.

- Open or clone a repository and reopen it from **Recent…**.
- Review staged and unstaged changes. Stage groups, whole files, or selected hunks and lines in supported text diffs.
- Browse and search the commit graph, cherry-pick or revert a commit, and create lightweight or annotated tags.
- In **Manage branches…**, rewrite up to 100 recent first-parent commits, including the root. Reorder, squash, and fix up within linear segments, or reword a merge commit while preserving its parents.
- Use **Files…** to see a tracked file's history across renames and blame at a selected commit.
- Create, switch, rename, merge, and delete merged local branches. Compare the current branch with a branch or tag and rebase onto that reference.
- Resolve conflicts in the text editor, choose a side, or stage a resolution edited outside the app. Continue, skip, or abort a paused cherry-pick, revert, or rebase.
- Use **Check merge conflicts** in Compare to preview a merge of the two committed branch tips. The preview leaves the index and working tree intact.
- Comparing refs automatically forecasts conflicts. While a repository is open, Platypus checks all its linked worktrees for unresolved files and all local branches with upstreams for predicted merge conflicts on refresh and every 30 seconds. It uses locally available refs.
- Start feature, release, or hotfix branches from a selected base in **Manage branches…**. Guided finish saves its progress per worktree, pauses for conflicts, and creates an annotated release or hotfix tag on the primary target's merge after both target merges are complete.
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

## Install with Homebrew

On Apple Silicon macOS, use GitHub credentials with read access to the [private Platypus tap](https://github.com/lesliesrussell/homebrew-platypus):

```sh
brew tap lesliesrussell/platypus
brew trust --cask lesliesrussell/platypus/platypus
brew install --cask lesliesrussell/platypus/platypus
```

Open **Platypus** from Applications. For later versions, run `brew update` and `brew upgrade --cask lesliesrussell/platypus/platypus`.

### Install a development build with Homebrew

To build and install the current source checkout locally:

```sh
just setup
just package-homebrew
brew tap lesliesrussell/platypus-local "$PWD/artifacts/homebrew/tap"
brew trust --cask lesliesrussell/platypus-local/platypus
brew install --cask lesliesrussell/platypus-local/platypus
```

Open **Platypus** from Applications. To install a new build from this checkout, run `just package-homebrew`, then:

```sh
git -C "$(brew --repo lesliesrussell/platypus-local)" pull --ff-only
brew reinstall --cask lesliesrussell/platypus-local/platypus
```

Run `brew uninstall --cask platypus` to remove the app. The local build requires no Apple Developer ID.

Use **Worktrees** to create a linked checkout on a new branch or remove an inactive linked checkout. Git protects worktrees with local changes, and removal keeps the branch.

See the [desktop roadmap](docs/desktop-roadmap.md) for the initial milestone and subsequent work.
