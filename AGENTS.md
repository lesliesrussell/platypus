# GitHub repository setup

Create the GitHub repository first, then clone it into the intended local checkout directory using the GitHub CLI. The agent runs both commands and verifies the checkout. The user does not need to run terminal commands.

For Platypus, these commands worked from the empty `~/repo/platypus` directory:

```sh
gh repo create lesliesrussell/platypus --private
gh repo clone lesliesrussell/platypus .
```

For a new repository, use the intended owner, name, and visibility. Before cloning into `.`, confirm that the directory is empty. After cloning, verify the checkout root and confirm that `origin` points to the GitHub repository for fetch and push.

In the managed workspace, direct `git clone` failed when creating `.git`. `gh repo clone` succeeded in the same directory.

## Repository layout

Every repository starts with an MIT `LICENSE` at the root, a `docs/` directory for project documentation, and a `site/` directory for its GitHub Pages site. Use an empty `.gitkeep` to retain either directory in Git until it has content. Begin site development and configure GitHub Pages when the project is ready for its first release.

Every repository has a root `justfile` tailored to its development stack. Expose the project's actual build, test, and other common development commands as they become available. Update the recipes when tooling changes.

## Homebrew installation

Plan for Homebrew installation from the start. Keep a reproducible, noninteractive build and install path that works in a clean environment with declared dependencies.

For the first release, add a formula to the project's Homebrew tap and update it with each release. Use a versioned source archive or release asset, record its SHA-256 checksum, declare dependencies, and include a formula test that exercises the installed program. Ensure the tap and package download are accessible to the intended audience.

The agent qualifies each release with `brew audit --strict <owner>/<tap>/<formula>`, a clean `brew install <owner>/<tap>/<formula>`, and `brew test <owner>/<tap>/<formula>` on the supported macOS targets. Record the verified install command in the release documentation and on the project site.

## Keep Git ignores current

When adding or changing a build tool, dependency manager, test runner, or local configuration, check which files it creates. Update `.gitignore` in the same change for new machine-local files and generated output. Prefer exact paths for project-specific output and verify new patterns with `git check-ignore -v -- <path>`. Keep lockfiles and configuration templates for the project versioned. Use placeholders in templates.

Before committing, the agent reviews the staged file list and diff for credentials, local configuration, and generated output. Before pushing, review the commits being sent, including earlier commits in the push. Ignore rules only apply to untracked files. If a secret appears in a commit, stop the push and report it without reproducing the value.

## Run checks before committing and pushing

After cloning with `gh repo clone`, the agent checks for Python 3 and Gitleaks (8.24.3 or newer) and sets `git config --local core.hooksPath .githooks`. If the workspace blocks writes to Git config, use `git -c core.hooksPath=.githooks` for each commit and push. Resolve missing dependencies before attempting those operations.

Before contacting GitHub to push, run `just preflight` from the checkout root. It checks all history reachable from `HEAD` by default. Pass the local refs explicitly if pushing other refs. The pre-push hook also checks the outgoing range Git supplies for each updated ref. Both checks block blobs over 50 MiB and run Gitleaks with redacted output. The pre-commit hook checks staged files, and `just check-staged` runs the same check on demand.
