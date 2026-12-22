import { constants } from "node:fs";
import { open, realpath, rename, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

const limit = 128 * 1024;

export async function readConflictFile(root: string, path: string) {
  const target = resolve(root, path);
  const within = relative(root, target);
  if (!within || within === ".." || within.startsWith(".." + sep)) return null;
  try {
    if (await realpath(dirname(target)) !== dirname(target)) return null;
    const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > limit) return null;
      const bytes = Buffer.alloc(limit + 1);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await handle.read(bytes, length, bytes.length - length);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      if (length > limit) return null;
      const contents = bytes.subarray(0, length);
      if (contents.includes(0)) return null;
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(contents);
      const crlf = text.includes("\r\n");
      const normalized = text.replaceAll("\r\n", "\n");
      if (normalized.includes("\r") || (crlf && /(?<!\r)\n/.test(text))) return null;
      return { target, text: normalized, crlf, mode: stat.mode & 0o777 };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error instanceof TypeError || ["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
}

export function conflictVersion(signature: string, file: NonNullable<Awaited<ReturnType<typeof readConflictFile>>>) {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify([signature, file.text, file.crlf, file.mode])).digest("hex");
}

export async function writeConflictFile(
  file: NonNullable<Awaited<ReturnType<typeof readConflictFile>>>,
  text: string,
  verify: () => Promise<void>,
) {
  if (text.includes("\0") || Buffer.byteLength(text) > limit) throw new Error("The conflict editor accepts up to 128 KiB of text.");
  const contents = file.crlf ? text.replaceAll("\n", "\r\n") : text;
  if (Buffer.byteLength(contents) > limit) throw new Error("The conflict editor accepts up to 128 KiB of text.");
  const temporary = join(dirname(file.target), ".platypus-resolve-" + crypto.randomUUID());
  const handle = await open(temporary, "wx", file.mode);
  try {
    try {
      await handle.writeFile(contents, "utf8");
      await handle.chmod(file.mode);
    } finally {
      await handle.close();
    }
    await verify();
    await rename(temporary, file.target);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
}
