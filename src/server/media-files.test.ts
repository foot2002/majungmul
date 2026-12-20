// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mediaUploadSchema } from "@/lib/media-files";
import { mediaObjectKey } from "./media-storage";
import { handleShopMedia } from "@/routes/api/shop.media";
import { getUserFromRequest } from "./auth";
import { mediaFileService } from "./media-files";

vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getUserFromRequest: vi.fn(),
}));
vi.mock("./media-files", () => ({ mediaFileService: vi.fn() }));
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "fixture@example.com",
  name: "Fixture",
  grade: "member" as const,
};
const input = {
  requestId: "22222222-2222-4222-8222-222222222222",
  role: "video",
  contentType: "video/mp4",
  size: 100,
  sha256: "A".repeat(43) + "=",
};
beforeEach(() => {
  vi.stubEnv("APP_ENV", "dev");
  vi.stubEnv("AWS_REGION", "ap-northeast-3");
  vi.stubEnv("S3_MEDIA_BUCKET", "fixture-bucket");
  vi.mocked(getUserFromRequest).mockReset().mockResolvedValue(user);
  vi.mocked(mediaFileService).mockReset();
});
afterEach(() => vi.unstubAllEnvs());
const post = (body: unknown, origin = "http://localhost:5180") =>
  handleShopMedia(
    new Request("http://localhost:5180/api/shop/media", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
it("rejects guest file storage before database/file access", async () => {
  vi.mocked(getUserFromRequest).mockResolvedValue(null);
  expect((await post({ action: "reserve", accountId: user.id, file: input })).status).toBe(401);
  expect(mediaFileService).not.toHaveBeenCalled();
});
it("rejects cross-origin writes and changed login accounts", async () => {
  expect((await post({}, "https://other.example")).status).toBe(403);
  const reserve = vi.fn();
  vi.mocked(mediaFileService).mockReturnValue({ reserve } as never);
  expect((await post({ action: "reserve", accountId: "another-member", file: input })).status).toBe(
    409,
  );
  expect(reserve).not.toHaveBeenCalled();
});
it("uses the authenticated owner for a reservation", async () => {
  const reserve = vi.fn().mockResolvedValue({ file: { id: "test" }, complete: true });
  vi.mocked(mediaFileService).mockReturnValue({ reserve } as never);
  const r = await post({ action: "reserve", accountId: user.id, file: input });
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toContain("no-store");
  expect(reserve).toHaveBeenCalledWith(user.id, input);
});
it("requires small metadata, supported types and matching photo/video roles", async () => {
  expect((await post({ long: "x".repeat(17000) })).status).toBe(413);
  expect(mediaUploadSchema.safeParse({ ...input, size: 101 * 1024 * 1024 }).success).toBe(false);
  expect(mediaUploadSchema.safeParse({ ...input, role: "original" }).success).toBe(false);
  expect(mediaUploadSchema.safeParse({ ...input, object_key: "other-user/file" }).success).toBe(
    false,
  );
});
it("separates environments and files, using Korea upload date", () => {
  const at = new Date("2026-12-09T15:00:00Z");
  expect(mediaObjectKey("dev", user.id, "file-a", "video", "video/webm", at)).toBe(
    `dev/users/${user.id}/2026/12/10/shorts/file-a/final.webm`,
  );
  expect(mediaObjectKey("prod", user.id, "file-b", "original", "image/jpeg", at)).toBe(
    `prod/users/${user.id}/2026/12/10/photos/file-b/original.jpg`,
  );
});
