# Homebrew installation

Platypus is packaged for Apple Silicon macOS. The hosted cask and its checksummed app archive are in the private [Platypus Homebrew tap](https://github.com/lesliesrussell/homebrew-platypus). Git must be able to clone that tap using an account with read access.

## Install the published build

```sh
brew tap lesliesrussell/platypus
brew trust --cask lesliesrussell/platypus/platypus
brew install --cask lesliesrussell/platypus/platypus
```

Open **Platypus** from Applications. The app uses the Git executable available on the Mac. Install Git LFS separately with `brew install git-lfs` if you use the LFS controls.

The build process signs the bundled code and verifies the complete app bundle locally. It requires no Apple Developer ID. If macOS asks for first-launch approval for your local build, follow Apple's instructions for opening an app from an unverified developer. [Safely open apps on your Mac](https://support.apple.com/en-us/102445)

## Upgrade or uninstall

```sh
brew update
brew upgrade --cask lesliesrussell/platypus/platypus
```

Run `brew uninstall --cask platypus` to remove the Homebrew-managed app.

## Install a development build

From the Platypus checkout on an Apple Silicon Mac with Bun, Git, and Just installed, run:

```sh
just setup
just package-homebrew
brew tap lesliesrussell/platypus-local "$PWD/artifacts/homebrew/tap"
brew trust --cask lesliesrussell/platypus-local/platypus
brew install --cask lesliesrussell/platypus-local/platypus
```

The local tap and archive live under `artifacts/homebrew/`. Keep them in place while using that tap. To install another build from the same checkout:

```sh
just package-homebrew
git -C "$(brew --repo lesliesrussell/platypus-local)" pull --ff-only
brew reinstall --cask lesliesrussell/platypus-local/platypus
```

The published and local casks both install `Platypus.app` in Applications. To switch between them, quit Platypus and uninstall the current Homebrew cask before installing the other one.
