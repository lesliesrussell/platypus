import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import config from "../electrobun.config";

if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("The Platypus Homebrew package currently targets Apple Silicon macOS.");
}

const app = resolve("build/stable-macos-arm64/Platypus.app");
if (!await Bun.file(resolve(app, "Contents/Resources/app/views/workspace/index.html")).exists()) {
  throw new Error("Build the expanded macOS app before packaging it for Homebrew.");
}

function run(command: string[], failure: string) {
  const result = Bun.spawnSync(command, { stdout: "inherit", stderr: "inherit" });
  if (result.exitCode !== 0) throw new Error(failure);
}

// Sign nested code first. Electrobun may modify bundled executables during
// packaging, and a linker signature alone does not seal the app resources.
const executables = resolve(app, "Contents/MacOS");
for (const entry of await readdir(executables, { withFileTypes: true })) {
  if (entry.isFile() && entry.name !== "launcher") {
    const binary = resolve(executables, entry.name);
    run(["codesign", "--force", "--preserve-metadata=entitlements", "--sign", "-", binary],
      `Could not sign the bundled ${entry.name}.`);
  }
}
run(["codesign", "--force", "--sign", "-", resolve(app, "Contents/Resources/uninstall")],
  "Could not sign the bundled uninstaller.");
run(["codesign", "--force", "--sign", "-", app], "Could not sign the local macOS app bundle.");
run(["codesign", "--verify", "--deep", "--strict", app], "The macOS app bundle failed signature verification.");

const output = resolve("artifacts/homebrew");
await mkdir(output, { recursive: true });

function git(directory: string, ...args: string[]) {
  const result = Bun.spawnSync(["git", "-C", directory, ...args], { stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim());
  return result.stdout.toString().trim();
}

const temporary = resolve(output, `platypus-${crypto.randomUUID()}.zip`);
try {
  run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app, temporary], "Could not archive the macOS app.");

  const checksum = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(temporary).stream()) checksum.update(chunk);
  const digest = checksum.digest("hex");
  const version = config.app.version;
  const zip = resolve(output, `Platypus-${version}-${digest.slice(0, 12)}-arm64.zip`);
  await rename(temporary, zip);

  const tap = resolve(output, "tap");
  await mkdir(resolve(tap, "Casks"), { recursive: true });
  git(tap, "init", "--quiet", "--initial-branch=main");
  const cask = resolve(tap, "Casks/platypus.rb");
  await Bun.write(cask, `cask "platypus" do
  version "${version},${digest.slice(0, 12)}"
  sha256 "${digest}"

  url "${pathToFileURL(zip).href}"
  name "Platypus"
  desc "Desktop Git client"
  homepage "https://github.com/lesliesrussell/platypus"

  depends_on arch: :arm64

  app "Platypus.app"
end
`);
  git(tap, "add", "--", "Casks/platypus.rb");
  if (git(tap, "diff", "--cached", "--name-only")) {
    git(tap, "-c", "user.name=Platypus Build", "-c", "user.email=build@platypus.invalid",
      "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", `Package Platypus ${version}`);
  }
  console.log(cask);
} finally {
  await rm(temporary, { force: true });
}
