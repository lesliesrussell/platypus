# Development

The development environment targets Apple Silicon macOS and uses Bun, Git, Just, and Electrobun. Python 3 and Gitleaks 8.24.3 or newer are required for the repository's Git hooks.

```sh
just setup
just dev
```

`just setup` installs dependencies from the Bun lockfile and synchronizes the pinned Electrobun devkit. `just dev` builds and runs the native development app.

## Checks

| Command | Purpose |
| --- | --- |
| `just check` | Type-check the app, tests, and packaging script |
| `just test` | Run the Bun suite against disposable Git repositories |
| `just build` | Build the native development app under `build/` |
| `just check-staged` | Scan staged changes for secrets and oversized files |
| `just preflight` | Scan history reachable from HEAD before a push |
| `just package-homebrew` | Build, seal, verify, and archive the macOS app for the local Homebrew tap |

The Git LFS integration test runs when `git-lfs` is installed. Check a native build with a disposable repository when changing picker behavior, workspace layout, or other interactions that the Git tests do not exercise.

## Code and assets

- `src/main/` holds Git execution, native dialogs, repository state, and window setup.
- `src/shared.ts` defines the typed RPC contract between the main process and webview.
- `src/ui/` contains the workspace, CSS, history renderer, and action icon labels.
- `assets/Platypus.iconset/` contains the app icon in macOS sizes. The build also embeds a toolbar-sized image.
- `scripts/package-homebrew.ts` signs nested code and the app bundle, verifies the bundle, and generates the checksummed ZIP and local cask.

The workspace palette uses warm paper and timber neutrals, dark ink, canopy green, and aqua. The supplied platypus image inspired the app icon.

## Package with Homebrew

Run `just package-homebrew` to create a build in `artifacts/homebrew/`. The packaging script applies a local ad hoc signature to the nested executables and app bundle, then performs a strict signature check before archiving. The [Homebrew guide](homebrew.md) covers the commands to install or reinstall that local cask.

The hosted tap is a separate private Git repository. It stores a versioned app archive and a cask with the archive's SHA-256 checksum. Building from the source checkout updates the local tap only. Verify a hosted update by fetching its cask from a clean tap checkout and checking install and launch on the supported Mac. See the [private hosted tap](https://github.com/lesliesrussell/homebrew-platypus).

## Project site

Run `just site` and open <http://127.0.0.1:4173> to preview the GitHub Pages site. The HTML, CSS, and JavaScript in `site/` are served directly. The interactive playground uses sample data and runs in the browser.

To publish, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** and run **Publish site to GitHub Pages** from the Actions tab. The workflow uploads only `site/`. The project uses a private source repository and a private Homebrew tap. Check the repository's Pages eligibility and site visibility before enabling publication.
