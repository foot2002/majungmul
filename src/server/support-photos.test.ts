import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { S3Client } from "@aws-sdk/client-s3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { putSupportPhoto, readLocalSupportPhoto, supportPhotoUrl } from "./support-photos";

const previous = {
  APP_ENV: process.env["APP_ENV"],
  S3_MEDIA_BUCKET: process.env["S3_MEDIA_BUCKET"],
  AWS_REGION: process.env["AWS_REGION"],
  S3_USE_INSTANCE_ROLE: process.env["S3_USE_INSTANCE_ROLE"],
  AWS_ACCESS_KEY_ID: process.env["AWS_ACCESS_KEY_ID"],
  AWS_SECRET_ACCESS_KEY: process.env["AWS_SECRET_ACCESS_KEY"],
  SUPPORT_PHOTO_LOCAL_ROOT: process.env["SUPPORT_PHOTO_LOCAL_ROOT"],
};

afterEach(() => {
  vi.restoreAllMocks();
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("support photos", () => {
  it("stores an inquiry photo locally when S3 credentials are missing", async () => {
    // The SDK also reads ~/.aws and instance metadata. Simulate the missing
    // credentials at the S3 boundary instead of contacting a developer's AWS account.
    vi.spyOn(S3Client.prototype, "send").mockRejectedValue(
      Object.assign(new Error("Could not load credentials"), { name: "CredentialsProviderError" }),
    );
    const dir = await mkdtemp(join(tmpdir(), "support-photos-"));
    process.env["APP_ENV"] = "dev";
    process.env["S3_MEDIA_BUCKET"] = "example-bucket";
    process.env["AWS_REGION"] = "ap-northeast-3";
    process.env["S3_USE_INSTANCE_ROLE"] = "0";
    process.env["SUPPORT_PHOTO_LOCAL_ROOT"] = dir;
    delete process.env["AWS_ACCESS_KEY_ID"];
    delete process.env["AWS_SECRET_ACCESS_KEY"];
    try {
      const saved = await putSupportPhoto("owner-1", {
        name: "screen.png",
        type: "image/png",
        bytes: Buffer.from("png-bytes"),
      });
      expect(saved.ok).toBe(true);
      if (!saved.ok) return;
      const local = await readLocalSupportPhoto(saved.attachment.key);
      expect(local?.type).toBe("image/png");
      expect(local?.bytes.toString()).toBe("png-bytes");
      expect(await supportPhotoUrl(saved.attachment.key)).toContain("/api/support/photos?file=1");
      expect(await supportPhotoUrl(saved.attachment.key, { filename: "screen.png" })).toContain("download=1");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
