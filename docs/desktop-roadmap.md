# Platypus desktop roadmap

Platypus is a local-first desktop Git client for Apple Silicon Macs. Its desktop scope covers everyday Git workflows and conflict recovery.

## Current source checkout

- The app opens directly into a three-pane workspace with repository navigation, a searchable commit graph, and working changes. File and commit diffs open below the graph. Action controls use Unicode icons with hover labels.
- Core operations include clone, branch and tag management, worktrees, stashes, file/hunk/line staging where supported, commit history and blame, remote sync, and Git LFS.
- Recovery includes cherry-pick, revert, topology-aware interactive rebase, and persisted Gitflow finish plans.
- Conflict support includes merge previews, timed checks of linked worktrees and locally tracked upstreams, and an editor for supported text conflicts.

For keyboard and mouse workflows, see the [desktop user guide](user-guide.md).

## Distribution

The private hosted Homebrew tap provides the published Apple Silicon build. The source checkout can produce a newer signed development archive and local cask. See the [Homebrew installation guide](homebrew.md).

## Remaining validation

- Validate Windows and Linux builds and native interactions before declaring either platform supported.
- Exercise hosted private-repository authentication and history performance across a wider range of real repositories and Git setups.
- Qualify published Homebrew updates separately from local development builds.

## Architecture and design

Electrobun hosts the native window, directory picker, and platform webview. The Bun main process owns repository state and invokes Git with explicit arguments. The TypeScript webview calls repository operations through typed RPC. Updates in the UI use Git's state after mutations, and history and diff responses are bounded.

GitKraken's visual history and Tower's everyday Git workflows informed the workspace structure. Platypus uses its own palette, typography, icon, and controls. [GitKraken Desktop interface](https://help.gitkraken.com/gitkraken-desktop/interface/) · [Tower](https://www.git-tower.com/)
