import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import type { RecentRepository } from "../shared";

const limit = 16;

export class RecentRepositories {
  private pending: Promise<unknown> = Promise.resolve();
  private readonly file: string;

  constructor(private readonly directory: string) {
    this.file = join(directory, "recent-repositories.json");
  }

  async list(): Promise<RecentRepository[]> {
    let contents: string;
    try {
      contents = await readFile(this.file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    let paths: unknown;
    try {
      paths = JSON.parse(contents);
    } catch {
      return [];
    }
    if (!Array.isArray(paths)) return [];
    return [...new Set(paths.filter((path): path is string =>
      typeof path === "string" && isAbsolute(path) && !path.includes("\0")))]
      .slice(0, limit).map(path => ({ path, name: basename(path) || path }));
  }

  remember(path: string) {
    return this.update(paths => [path, ...paths.filter(entry => entry !== path)]);
  }

  forget(path: string) {
    return this.update(paths => paths.filter(entry => entry !== path));
  }

  private update(change: (paths: string[]) => string[]) {
    const next = this.pending.then(async () => {
      const paths = (await this.list()).map(entry => entry.path);
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const temporary = join(this.directory, "recent-" + crypto.randomUUID() + ".tmp");
      try {
        await writeFile(temporary, JSON.stringify(change(paths).slice(0, limit)), { flag: "wx", mode: 0o600 });
        await rename(temporary, this.file);
      } finally {
        await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
      }
    });
    this.pending = next.catch(() => {});
    return next;
  }
}
