import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { mkdir, readFile, writeFile, rename, chmod, rm } from "node:fs/promises";
import { join } from "node:path";

const REPLACE_LOCK_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

export async function atomicJson(path, value) {
  const tmp = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  await writeFile(tmp, JSON.stringify(value), { mode: 0o600 });
  let last;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await rename(tmp, path);
      return;
    } catch (error) {
      last = error;
      if (!REPLACE_LOCK_CODES.has(error?.code)) break;
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  await rm(tmp, { force: true }).catch(() => {});
  throw last;
}
export class Vault {
  constructor(root) {
    this.root = join(root, "accounts");
  }
  async init() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await chmod(this.root, 0o700);
    const keyPath = join(this.root, "key");
    try {
      await writeFile(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    await chmod(keyPath, 0o600);
    this.key = await readFile(keyPath);
    if (this.key.length !== 32) throw new Error("SNS 보관 키를 확인해 주세요.");
  }
  path(owner) {
    if (!/^[a-f0-9]{64}$/.test(owner)) throw new Error("잘못된 회원 식별자");
    return join(this.root, `${owner}.json`);
  }
  async read(owner) {
    let value;
    try {
      value = JSON.parse(await readFile(this.path(owner), "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(value.iv, "base64"));
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    return JSON.parse(
      Buffer.concat([
        decipher.update(Buffer.from(value.data, "base64")),
        decipher.final(),
      ]).toString("utf8"),
    );
  }
  async save(owner, credentials) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(owner));
    const data = Buffer.concat([cipher.update(JSON.stringify(credentials)), cipher.final()]);
    await atomicJson(this.path(owner), {
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: data.toString("base64"),
    });
  }
  async remove(owner) {
    await rm(this.path(owner), { force: true });
  }
}
