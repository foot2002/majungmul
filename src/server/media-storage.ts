import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CopyObjectCommand,
  type HeadObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fromInstanceMetadata } from "@smithy/credential-provider-imds";

const instanceCredentials = fromInstanceMetadata({ timeout: 2000, maxRetries: 2 });

export class MediaStorageError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function mediaStorageConfig() {
  const bucket = process.env["S3_MEDIA_BUCKET"]?.trim();
  const region = process.env["AWS_REGION"]?.trim();
  const environment = process.env["APP_ENV"];
  if (!bucket || !region || !["dev", "prod"].includes(environment || "")) return null;
  return { bucket, region, environment: environment as "dev" | "prod" };
}
function client() {
  const config = mediaStorageConfig();
  if (!config)
    throw new MediaStorageError(
      "파일 보관 연결을 준비 중이에요. 다운로드로 먼저 저장해 주세요.",
      503,
    );
  // Local AWS profile / explicit EC2 IAM role. No browser credentials.
  return new S3Client({
    region: config.region,
    // EC2 uses its role directly; local development retains the CLI credential chain.
    ...(process.env["S3_USE_INSTANCE_ROLE"] === "1" ? { credentials: instanceCredentials } : {}),
    requestChecksumCalculation: "WHEN_REQUIRED",
    requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 },
  });
}
export function mediaObjectKey(
  environment: string,
  userId: string,
  fileId: string,
  role: string,
  contentType: string,
  at = new Date(),
) {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(at)
    .replaceAll("-", "/");
  const extension = (
    {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "video/mp4": "mp4",
      "video/webm": "webm",
    } as Record<string, string>
  )[contentType];
  return `${environment}/users/${userId}/${date}/${role === "original" ? "photos" : "shorts"}/${fileId}/${role === "video" ? "final" : role}.${extension}`;
}
export type StoredObject = {
  id: string;
  bucket: string;
  object_key: string;
  content_type: string;
  size_bytes: number | string;
  sha256: string;
};
const stagingKey = (file: StoredObject) => `${file.object_key.split("/")[0]}/tmp/${file.id}/upload`;
function matches(file: StoredObject, head: HeadObjectCommandOutput) {
  return (
    head.ContentLength === Number(file.size_bytes) &&
    head.ContentType === file.content_type &&
    head.Metadata?.["media-id"] === file.id &&
    head.ChecksumSHA256 === file.sha256
  );
}
export const objectStorage = {
  async uploadUrl(file: StoredObject) {
    return getSignedUrl(
      client(),
      new PutObjectCommand({
        Bucket: file.bucket,
        Key: stagingKey(file),
        ContentType: file.content_type,
        ContentLength: Number(file.size_bytes),
        ChecksumSHA256: file.sha256,
        IfNoneMatch: "*",
        Metadata: { "media-id": file.id },
      }),
      {
        expiresIn: 600,
        signableHeaders: new Set(["content-type", "content-length", "if-none-match"]),
        unhoistableHeaders: new Set(["x-amz-checksum-sha256", "x-amz-meta-media-id"]),
      },
    );
  },
  async verify(file: StoredObject) {
    const s3 = client();
    // Completion is retryable even when the previous response/DB update was lost.
    let head: HeadObjectCommandOutput;
    try {
      head = await s3.send(
        new HeadObjectCommand({
          Bucket: file.bucket,
          Key: stagingKey(file),
          ChecksumMode: "ENABLED",
        }),
      );
    } catch (error) {
      const existing = await s3.send(
        new HeadObjectCommand({
          Bucket: file.bucket,
          Key: file.object_key,
          ChecksumMode: "ENABLED",
        }),
      );
      if (matches(file, existing)) return;
      throw error;
    }
    if (!matches(file, head))
      throw new MediaStorageError("업로드된 파일이 요청한 파일과 달라요. 다시 저장해 주세요.", 409);
    await s3.send(
      new CopyObjectCommand({
        Bucket: file.bucket,
        Key: file.object_key,
        CopySource: `${file.bucket}/${stagingKey(file)}`,
        CopySourceIfMatch: head.ETag!,
        ChecksumAlgorithm: "SHA256",
      }),
    );
    // A reused upload URL can only recreate a temporary object, never change a saved file.
    await s3
      .send(new DeleteObjectCommand({ Bucket: file.bucket, Key: stagingKey(file) }))
      .catch(() => {});
  },
  async accessUrl(file: StoredObject, download = false) {
    const extension = file.object_key.split(".").at(-1);
    return getSignedUrl(
      client(),
      new GetObjectCommand({
        Bucket: file.bucket,
        Key: file.object_key,
        ResponseContentType: file.content_type,
        ...(download
          ? { ResponseContentDisposition: `attachment; filename="${file.id}.${extension}"` }
          : {}),
      }),
      { expiresIn: 900 },
    );
  },
  async remove(file: StoredObject) {
    await client().send(new DeleteObjectCommand({ Bucket: file.bucket, Key: file.object_key }));
    await client().send(new DeleteObjectCommand({ Bucket: file.bucket, Key: stagingKey(file) }));
  },
};
