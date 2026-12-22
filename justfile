set positional-arguments

# Show the available development commands.
default:
    @just --list

# Check the staged changes for oversized files and secrets.
check-staged:
    python3 .githooks/check.py staged

# Check history locally before a push. Defaults to HEAD.
preflight *refs:
    python3 .githooks/check.py preflight "$@"

# Install pinned JavaScript dependencies and the Electrobun devkit.
setup:
    bun install --frozen-lockfile
    bunx electrobun sync

dev:
    bun run dev

build:
    bun run build

# Build the local Homebrew cask and app archive on an Apple Silicon Mac.
package-homebrew:
    bunx electrobun build --env=stable
    bun scripts/package-homebrew.ts

test:
    bun test

check:
    bun run check
