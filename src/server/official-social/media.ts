import { createReadStream } from "node:fs";
import { mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fromInstanceMetadata } from "@smithy/credential-provider-imds";
import { officialEnvironment, officialRoot } from "./config";
import { SocialError, type ProviderMedia } from "./shared";
const TTL = 2 * 60 * 60 * 1000;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Entry = { id: string; owner: string; key: string; mimeType: string; expires: number };
type Storage = {
  root: string;
  environment: string;
  put: (key: string, path: string, mime: string) => Promise<void>;
  url: (key: string) => Promise<string>;
  remove: (key: string) => Promise<void>;
};
export function createMediaStager(storage: Storage) {
  const root = join(storage.root, "media");
  const ownerPath = (owner: string) => {
    if (!/^[a-f0-9]{64}$/.test(owner))
      throw new SocialError("파일 소유자를 확인하지 못했어요.", 403);
    return join(root, owner);
  };
  const entryPath = (owner: string, id: string) => {
    if (!idPattern.test(id)) throw new SocialError("파일을 확인해 주세요.");
    return join(ownerPath(owner), id);
  };
  async function load(owner: string, id: string): Promise<Entry> {
    try {
      const e = JSON.parse(await readFile(entryPath(owner, id) + ".json", "utf8")) as Entry;
      if (e.owner !== owner || e.id !== id) throw new Error();
      return e;
    } catch {
      throw new SocialError("게시할 파일을 찾지 못했어요. 다시 선택해 주세요.", 404);
    }
  }
  async function remove(owner: string, ids: string[]) {
    for (const id of ids) {
      let entry: Entry;
      try {
        entry = await load(owner, id);
      } catch {
        continue;
      }
      await storage.remove(entry.key);
      await rm(entryPath(owner, id), { force: true });
      await rm(entryPath(owner, id) + ".json", { force: true });
    }
  }
  async function cleanup() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    // Bounded metadata-only cleanup; an external daily sweep is documented for idle environments.
    let count = 0;
    for (const owner of await readdir(root)) {
      if (!/^[a-f0-9]{64}$/.test(owner)) continue;
      for (const name of await readdir(ownerPath(owner))) {
        if (++count > 200) return;
        if (!name.endsWith(".json")) continue;
        const id = name.slice(0, -5);
        try {
          const e = await load(owner, id);
          if (e.expires < Date.now()) await remove(owner, [id]);
        } catch {
          /* Next upload can retry transient object-storage errors. */
        }
      }
    }
  }
  async function stage(owner: string, body: ReadableStream<Uint8Array> | null, mimeType: string) {
    if (!["image/jpeg", "video/mp4"].includes(mimeType))
      throw new SocialError("JPG 사진 또는 MP4 영상만 게시할 수 있어요.", 415);
    if (!body) throw new SocialError("빈 파일은 게시할 수 없어요.");
    await cleanup();
    await mkdir(ownerPath(owner), { recursive: true, mode: 0o700 });
    // Bound unused media per browser/account, including abandoned connection flows.
    if ((await readdir(ownerPath(owner))).filter((n) => n.endsWith(".json")).length >= 20)
      throw new SocialError(
        "준비 중인 파일이 많아요. 기존 게시를 완료하거나 잠시 후 다시 시도해 주세요.",
        429,
      );
    const id = randomUUID(),
      path = entryPath(owner, id),
      key = `${storage.environment}/sns-temp/${owner}/${id}.${mimeType === "image/jpeg" ? "jpg" : "mp4"}`;
    const handle = await open(path, "wx", 0o600),
      reader = body.getReader();
    let total = 0,
      first = Buffer.alloc(0),
      uploaded = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > (mimeType === "image/jpeg" ? 8 : 100) * 1024 * 1024) {
          await reader.cancel();
          throw new SocialError("사진은 8MB, 영상은 100MB 이하만 게시할 수 있어요.", 413);
        }
        if (first.length < 16)
          first = Buffer.concat([
            first,
            Buffer.from(value.subarray(0, 16 - first.length)),
          ]).subarray(0, 16);
        await handle.writeFile(value);
      }
      if (
        total === 0 ||
        (mimeType === "image/jpeg"
          ? !first.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
          : first.subarray(4, 8).toString() !== "ftyp")
      )
        throw new SocialError(
          "파일 형식과 내용이 맞지 않아요. JPG/MP4 파일을 다시 선택해 주세요.",
          415,
        );
      await handle.close();
      await storage.put(key, path, mimeType);
      uploaded = true;
      const entry: Entry = { id, owner, key, mimeType, expires: Date.now() + TTL };
      await writeFile(path + ".json", JSON.stringify(entry), { mode: 0o600, flag: "wx" });
      return { id };
    } catch (e) {
      await handle.close().catch(() => {});
      await rm(path, { force: true });
      if (uploaded) await storage.remove(key).catch(() => {});
      throw e;
    } finally {
      reader.releaseLock();
    }
  }
  async function resolve(owner: string, ids: string[]): Promise<ProviderMedia[]> {
    if (!Array.isArray(ids) || ids.length > 5 || new Set(ids).size !== ids.length)
      throw new SocialError("사진은 최대 5장, 영상은 1개를 선택해 주세요.");
    const entries = await Promise.all(ids.map((id) => load(owner, id)));
    if (entries.some((e) => e.expires <= Date.now()))
      throw new SocialError("첨부 파일이 만료됐어요. 다시 선택해 주세요.", 410);
    if (entries.some((e) => e.mimeType === "video/mp4") && entries.length !== 1)
      throw new SocialError("영상은 한 번에 1개만 게시할 수 있어요.");
    return Promise.all(
      entries.map(async (e) => ({
        url: await storage.url(e.key),
        mimeType: e.mimeType,
        ...(e.mimeType === "video/mp4" ? { bytes: await readFile(entryPath(owner, e.id)) } : {}),
      })),
    );
  }
  return { stage, resolve, remove, cleanup };
}
function defaultStager() {
  const env = officialEnvironment(),
    bucket = env["S3_MEDIA_BUCKET"],
    region = env["AWS_REGION"];
  if (!bucket || !region)
    throw new SocialError("SNS 미디어 저장소 설정이 필요해요. 관리자에게 문의해 주세요.", 503);
  const client = new S3Client({
    region,
    ...(env["S3_USE_INSTANCE_ROLE"] === "1"
      ? { credentials: fromInstanceMetadata({ timeout: 2000, maxRetries: 2 }) }
      : {}),
    requestChecksumCalculation: "WHEN_REQUIRED",
    requestHandler: { connectionTimeout: 5000, requestTimeout: 120000 },
  });
  return createMediaStager({
    root: officialRoot(),
    environment: env["APP_ENV"] === "prod" ? "prod" : "dev",
    put: async (key, path, mime) => {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: createReadStream(path),
          ContentLength: (await stat(path)).size,
          ContentType: mime,
        }),
      );
    },
    url: (key) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 }),
    remove: async (key) => {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  });
}
export const stageOfficialMedia = (
  owner: string,
  body: ReadableStream<Uint8Array> | null,
  mimeType: string,
) => defaultStager().stage(owner, body, mimeType);
export const resolveOfficialMedia = (owner: string, ids: string[]) =>
  ids.length ? defaultStager().resolve(owner, ids) : Promise.resolve([]);
export const removeOfficialMedia = (owner: string, ids: string[]) =>
  ids.length ? defaultStager().remove(owner, ids) : Promise.resolve();
