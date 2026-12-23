import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fromInstanceMetadata } from "@smithy/credential-provider-imds";
import { mediaStorageConfig } from "./media-storage";
import type { SupportAttachment } from "./support";

const instanceCredentials = fromInstanceMetadata({ timeout: 2000, maxRetries: 2 });
const TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
function localRoot() {
  return process.env["SUPPORT_PHOTO_LOCAL_ROOT"] || join(process.cwd(), ".local-support-photos");
}

export const SUPPORT_PHOTO_MAX = 5 * 1024 * 1024;

function client() {
  const config = mediaStorageConfig();
  if (!config) return null;
  return {
    config,
    s3: new S3Client({
      region: config.region,
      ...(process.env["S3_USE_INSTANCE_ROLE"] === "1" ? { credentials: instanceCredentials } : {}),
      requestChecksumCalculation: "WHEN_REQUIRED",
      requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 },
    }),
  };
}

function photoEnvironment() {
  return mediaStorageConfig()?.environment || (process.env["APP_ENV"] === "prod" ? "prod" : "dev");
}

function localFallbackAllowed() {
  return process.env["APP_ENV"] !== "prod" && process.env["S3_USE_INSTANCE_ROLE"] !== "1";
}

function credentialMissing(error: unknown) {
  return error instanceof Error && (error.name === "CredentialsProviderError" || /Could not load credentials/.test(error.message));
}

function localPhotoPath(key: string) {
  if (!key || key.includes("..")) return "";
  const root = resolve(localRoot());
  const path = resolve(root, key);
  return path === root || path.startsWith(root + sep) ? path : "";
}

async function writeLocalSupportPhoto(key: string, bytes: Buffer) {
  const path = localPhotoPath(key);
  if (!path) throw new Error("Invalid photo key");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
}

export async function readLocalSupportPhoto(key: string) {
  const path = localPhotoPath(key);
  if (!path) return null;
  try {
    const bytes = await readFile(path);
    const ext = key.split(".").pop();
    const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    return { bytes, type };
  } catch {
    return null;
  }
}

export function supportPhotoPrefix(ownerId: string) {
  if (!ownerId) return "";
  return `${photoEnvironment()}/support/${ownerId}/`;
}

export function isOwnedSupportPhoto(key: string, ownerId: string) {
  const prefix = supportPhotoPrefix(ownerId);
  return Boolean(prefix && key.startsWith(prefix) && !key.includes(".."));
}

export async function putSupportPhoto(ownerId: string, file: { name: string; type: string; bytes: Buffer }) {
  const ext = TYPES[file.type as keyof typeof TYPES];
  if (!ext) return { ok: false as const, error: "jpg, png, webp 사진만 올릴 수 있어요." };
  if (file.bytes.length > SUPPORT_PHOTO_MAX) return { ok: false as const, error: "사진은 장당 5MB까지예요." };
  if (!ownerId) return { ok: false as const, error: "사진을 올릴 사용자를 확인하지 못했어요." };
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .replaceAll("-", "/");
  const key = `${photoEnvironment()}/support/${ownerId}/${date}/${randomUUID()}.${ext}`;
  const attachment: SupportAttachment = {
    key,
    name: file.name.slice(0, 80) || `photo.${ext}`,
    type: file.type,
    size: file.bytes.length,
  };
  const ready = client();
  if (ready) {
    try {
      await ready.s3.send(
        new PutObjectCommand({
          Bucket: ready.config.bucket,
          Key: key,
          Body: file.bytes,
          ContentType: file.type,
          ContentLength: file.bytes.length,
        }),
      );
      return { ok: true as const, attachment };
    } catch (error) {
      if (!(localFallbackAllowed() && credentialMissing(error))) throw error;
    }
  } else if (!localFallbackAllowed()) {
    return { ok: false as const, error: "사진 보관을 준비 중이에요. 사진 없이 문의를 남겨 주세요." };
  }
  await writeLocalSupportPhoto(key, file.bytes);
  return { ok: true as const, attachment };
}

export function supportPhotoDownloadName(name: string) {
  return name.replace(/["\\\r\n]/g, "").slice(0, 80) || "photo";
}

export function supportPhotoDisposition(name: string) {
  const safe = supportPhotoDownloadName(name);
  const ascii = safe.replace(/[^\x20-\x7E]/g, "_") || "photo";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

export async function supportPhotoUrl(key: string, download?: { filename: string }) {
  if (await readLocalSupportPhoto(key)) {
    const params = new URLSearchParams({ file: "1", key });
    if (download) {
      params.set("download", "1");
      params.set("name", supportPhotoDownloadName(download.filename));
    }
    return `/api/support/photos?${params.toString()}`;
  }
  const ready = client();
  if (!ready) return "";
  return getSignedUrl(
    ready.s3,
    new GetObjectCommand({
      Bucket: ready.config.bucket,
      Key: key,
      ...(download ? { ResponseContentDisposition: supportPhotoDisposition(download.filename) } : {}),
    }),
    { expiresIn: 600 },
  );
}
