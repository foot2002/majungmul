import { randomUUID } from "node:crypto";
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

export function supportPhotoPrefix(ownerId: string) {
  const config = mediaStorageConfig();
  if (!config) return "";
  return `${config.environment}/support/${ownerId}/`;
}

export function isOwnedSupportPhoto(key: string, ownerId: string) {
  const prefix = supportPhotoPrefix(ownerId);
  return Boolean(prefix && key.startsWith(prefix) && !key.includes(".."));
}

export async function putSupportPhoto(ownerId: string, file: { name: string; type: string; bytes: Buffer }) {
  const ext = TYPES[file.type as keyof typeof TYPES];
  if (!ext) return { ok: false as const, error: "jpg, png, webp 사진만 올릴 수 있어요." };
  if (file.bytes.length > SUPPORT_PHOTO_MAX) return { ok: false as const, error: "사진은 장당 5MB까지예요." };
  const ready = client();
  if (!ready) return { ok: false as const, error: "사진 보관을 준비 중이에요. 사진 없이 문의를 남겨 주세요." };
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .replaceAll("-", "/");
  const key = `${ready.config.environment}/support/${ownerId}/${date}/${randomUUID()}.${ext}`;
  await ready.s3.send(
    new PutObjectCommand({
      Bucket: ready.config.bucket,
      Key: key,
      Body: file.bytes,
      ContentType: file.type,
      ContentLength: file.bytes.length,
    }),
  );
  const attachment: SupportAttachment = {
    key,
    name: file.name.slice(0, 80) || `photo.${ext}`,
    type: file.type,
    size: file.bytes.length,
  };
  return { ok: true as const, attachment };
}

export async function supportPhotoUrl(key: string) {
  const ready = client();
  if (!ready) return "";
  return getSignedUrl(
    ready.s3,
    new GetObjectCommand({
      Bucket: ready.config.bucket,
      Key: key,
    }),
    { expiresIn: 600 },
  );
}
