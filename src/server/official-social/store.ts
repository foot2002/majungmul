import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { decryptSecret, encryptSecret } from "../channel-credentials";
import type { Platform, Tokens } from "./shared";

export type JobStatus = "queued" | "publishing" | "done" | "failed" | "uncertain";
export type PublicJob = {
  id: string;
  requestId: string;
  platform: Platform;
  status: JobStatus;
  message: string;
  url?: string;
  createdAt: number;
  updatedAt: number;
};
export type StoredJob = PublicJob & {
  owner: string;
  fingerprint: string;
  revision: string;
  input: {
    title: string;
    text: string;
    mediaIds: string[];
    madeForKids?: boolean;
    alteredContent?: boolean;
  };
};
export type StoredConnection = { tokens: Tokens; revision: string };
export type StoredOwner = {
  expiresAt: number | null;
  connections: Partial<Record<Platform, StoredConnection>>;
  generations: Partial<Record<Platform, string>>;
};
export type OAuthState = {
  owner: string;
  binding: string;
  mode: "guest" | "member";
  platform: Platform;
  verifier: string;
  returnPath: string;
  popup?: boolean;
  expiresAt: number;
  generation: string;
};
export type OfficialState = {
  version: 1;
  owners: Record<string, StoredOwner>;
  states: Record<string, OAuthState>;
  jobs: Record<string, StoredJob>;
};

const DIRECTORY_SYNC_CODES = new Set(["EPERM", "EINVAL", "ENOTSUP", "EISDIR"]);

/** Windows cannot fsync a directory. Linux still treats that failure as a failed write. */
export function ignoreDirectorySyncError(error: unknown, platform = process.platform) {
  if (platform !== "win32") return false;
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === "string" && DIRECTORY_SYNC_CODES.has(code);
}

const mutexes = new Map<string, Promise<unknown>>();
const empty = (): OfficialState => ({ version: 1, owners: {}, states: {}, jobs: {} });

/** A single encrypted, atomic journal keeps OAuth and request-id claims in the same transaction. */
export class OfficialStore {
  private initialized = false;
  constructor(
    private readonly root: string,
    private readonly key: Buffer,
    private readonly now: () => number = Date.now,
  ) {}

  async transaction<T>(operation: (state: OfficialState) => T): Promise<T> {
    const previous = mutexes.get(this.root) || Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then(async () => {
        await mkdir(this.root, { recursive: true, mode: 0o700 });
        const release = await this.lock();
        try {
          const state = await this.read();
          const now = this.now();
          if (!this.initialized) {
            for (const job of Object.values(state.jobs)) {
              if (job.status === "queued" || job.status === "publishing") {
                job.status = "uncertain";
                job.updatedAt = now;
                job.message =
                  "서버가 다시 시작되어 게시 결과를 확인할 수 없어요. SNS에서 확인한 뒤 새 게시를 시작해 주세요.";
              }
            }
          }
          for (const [owner, data] of Object.entries(state.owners)) {
            if (data.expiresAt !== null && data.expiresAt <= now) {
              delete state.owners[owner];
              for (const [id, job] of Object.entries(state.jobs))
                if (job.owner === owner) delete state.jobs[id];
            }
          }
          for (const [id, value] of Object.entries(state.states)) {
            if (value.expiresAt <= now || !state.owners[value.owner]) delete state.states[id];
          }
          const result = operation(state);
          await this.write(state);
          this.initialized = true;
          return structuredClone(result);
        } finally {
          await release();
        }
      });
    mutexes.set(this.root, current);
    try {
      return await current;
    } finally {
      if (mutexes.get(this.root) === current) mutexes.delete(this.root);
    }
  }

  private async read(): Promise<OfficialState> {
    let payload: string;
    try {
      payload = await readFile(join(this.root, "state.enc"), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty();
      throw error;
    }
    const state = JSON.parse(decryptSecret(payload, this.key)) as OfficialState;
    if (state.version !== 1 || !state.owners || !state.states || !state.jobs)
      throw new Error("Invalid official social journal");
    return state;
  }

  private async write(state: OfficialState) {
    const path = join(this.root, `state-${randomBytes(12).toString("hex")}.tmp`);
    const file = await open(path, "wx", 0o600);
    try {
      await file.writeFile(encryptSecret(JSON.stringify(state), this.key));
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      await rename(path, join(this.root, "state.enc"));
      const directory = await open(this.root, "r");
      try {
        await directory.sync();
      } catch (error) {
        if (!ignoreDirectorySyncError(error)) throw error;
      } finally {
        await directory.close();
      }
    } finally {
      await rm(path, { force: true });
    }
  }

  private async lock(): Promise<() => Promise<void>> {
    const path = join(this.root, ".journal.lock");
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const file = await open(path, "wx", 0o600);
        try {
          await file.writeFile(String(process.pid));
        } finally {
          await file.close();
        }
        return () => rm(path, { force: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        try {
          const pid = Number(await readFile(path, "utf8"));
          let alive = false;
          if (Number.isInteger(pid) && pid > 0) {
            try {
              process.kill(pid, 0);
              alive = true;
            } catch (error) {
              alive = (error as NodeJS.ErrnoException).code !== "ESRCH";
            }
          }
          if (!alive && Date.now() - (await stat(path)).mtimeMs > 1000) {
            await rm(path, { force: true });
            continue;
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    throw new Error("Official social journal is busy");
  }
}

export function publicJob(job: StoredJob): PublicJob {
  return {
    id: job.id,
    requestId: job.requestId,
    platform: job.platform,
    status: job.status,
    message: job.message,
    ...(job.url ? { url: job.url } : {}),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}
