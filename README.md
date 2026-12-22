# Platypus

Platypus is a local-first Git client for Apple Silicon Macs, built with Bun, TypeScript, and Electrobun. It opens directly into a workspace with the repository tree on the left, the commit graph in the center, and working changes and commit controls on the right. Selecting a file or commit opens its diff below the graph. Action buttons use Unicode icons with hover labels and accessible names.

[Explore the Platypus project site](https://lesliesrussell.github.io/platypus/).

## Install with Homebrew

Install from the [Platypus Homebrew tap](https://github.com/lesliesrussell/homebrew-platypus):

```sh
brew tap lesliesrussell/platypus
brew trust --cask lesliesrussell/platypus/platypus
brew install --cask lesliesrussell/platypus/platypus
```

Open **Platypus** from Applications. The hosted cask serves the published build. Use the local development cask to try changes from this checkout. See [installation, upgrades, and local builds](docs/homebrew.md).

## Use Platypus

- Open, clone, or reopen a repository. Browse branches, tags, worktrees, file history and blame, and the searchable commit graph.
- Review diffs, stage files or select hunks and lines, save and restore stashes, and commit. Manage Git LFS patterns and objects from **Files…**.
- Compare refs, forecast and resolve conflicts, and manage branch workflows with interactive rebase, cherry-pick, revert, and guided Gitflow finish.
- Fetch, fast-forward pull, push, or publish a branch using Git's configured credential helpers or SSH setup.

See the [desktop user guide](docs/user-guide.md) for the workspace layout, icon reference, and workflow details.

## Develop on macOS

Install Bun, Git, and Just, then run:

```sh
just setup
just dev
```

See the [developer guide](docs/development.md) for checks, packaging, and repository conventions, and the [desktop roadmap](docs/desktop-roadmap.md) for current scope.
