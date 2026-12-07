import { randomBytes } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicJson } from "./storage.mjs";
import { digest, UserError } from "./protocol.mjs";

const TTL = 2 * 60 * 60_000;
export class ConnectorSessions {
  constructor(root = null, now = Date.now) {
    this.root = root;
    this.now = now;
    this.entries = new Map();
    this.writes = Promise.resolve();
  }
  async init() {
    if (!this.root) return;
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    try {
      for (const entry of JSON.parse(await readFile(join(this.root, "sessions.json"), "utf8"))) {
        if (
          /^[a-f0-9]{64}$/.test(entry.hash) &&
          /^[a-f0-9]{64}$/.test(entry.owner) &&
          typeof entry.member === "boolean" &&
          typeof entry.origin === "string" &&
          Number.isFinite(entry.expires) &&
          entry.expires > this.now()
        ) {
          this.entries.set(entry.hash, entry);
        }
      }
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    await this.persist();
  }
  prune() {
    for (const [hash, session] of this.entries)
      if (session.expires <= this.now()) this.entries.delete(hash);
  }
  get(token, origin) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const session = this.entries.get(digest(token));
    return session && session.origin === origin && session.expires > this.now() ? session : null;
  }
  persist() {
    if (!this.root) return Promise.resolve();
    const snapshot = [...this.entries.values()].map((value) => ({ ...value }));
    const task = this.writes
      .catch(() => {})
      .then(() => atomicJson(join(this.root, "sessions.json"), snapshot));
    this.writes = task;
    return task;
  }
  async connect(origin, member, verifiedOwner, resumeToken) {
    this.prune();
    const previous = this.get(resumeToken, origin);
    if (previous && previous.member === member && (!member || previous.owner === verifiedOwner)) {
      const resumed = { ...previous, expires: this.now() + TTL };
      this.entries.set(previous.hash, resumed);
      try {
        await this.persist();
      } catch (error) {
        this.entries.set(previous.hash, previous);
        throw error;
      }
      return { token: resumeToken, expires: resumed.expires, resumed: true };
    }
    if (this.entries.size >= 100)
      throw new UserError("연결 요청이 많아요. 잠시 후 다시 시도해 주세요.", 429);
    const token = randomBytes(32).toString("base64url"),
      hash = digest(token);
    this.entries.set(hash, {
      hash,
      origin,
      member,
      owner: member ? verifiedOwner : digest(`${origin}:guest:${randomBytes(32).toString("hex")}`),
      expires: this.now() + TTL,
    });
    try {
      await this.persist();
    } catch (error) {
      this.entries.delete(hash);
      throw error;
    }
    return { token, expires: this.entries.get(hash).expires, resumed: false };
  }
}
