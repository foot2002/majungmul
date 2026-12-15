import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMediaStager } from "./media";
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.map((p) => rm(p, { recursive: true, force: true })));
});
const stream = (data: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(data);
      c.close();
    },
  });
const jpeg = new Uint8Array([255, 216, 255, 224, 1, 2, 3]);
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "social-media-"));
  roots.push(root);
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    service: createMediaStager({
      root,
      environment: "dev",
      put: async (key, path) => {
        objects.set(key, new Uint8Array(await readFile(path)));
      },
      url: async (key) => `https://example.s3.amazonaws.com/${key}?signed=yes`,
      remove: async (key) => {
        objects.delete(key);
      },
    }),
  };
}
it("stages actual bytes privately and resolves only the owner; removed objects cannot be reused", async () => {
  const { service, objects } = await fixture();
  const result = await service.stage("a".repeat(64), stream(jpeg), "image/jpeg");
  expect(objects.size).toBe(1);
  expect([...objects.values()][0]).toEqual(jpeg);
  await expect(service.resolve("b".repeat(64), [result.id])).rejects.toThrow();
  const media = await service.resolve("a".repeat(64), [result.id]);
  expect(media[0]?.mimeType).toBe("image/jpeg");
  expect(media[0]?.url).toMatch(/^https:/);
  await service.remove("a".repeat(64), [result.id]);
  expect(objects.size).toBe(0);
  await expect(service.resolve("a".repeat(64), [result.id])).rejects.toThrow();
});
it("rejects non-JPEG bytes, excess photos and path traversal before storage access", async () => {
  const { service, objects } = await fixture();
  await expect(
    service.stage("a".repeat(64), stream(new Uint8Array([1, 2, 3])), "image/jpeg"),
  ).rejects.toThrow();
  expect(objects.size).toBe(0);
  await expect(service.resolve("a".repeat(64), ["../../secret"])).rejects.toThrow();
  await expect(service.resolve("a".repeat(64), Array(6).fill("123"))).rejects.toThrow();
});
it("expired media cannot be published", async () => {
  const { service } = await fixture();
  const result = await service.stage("a".repeat(64), stream(jpeg), "image/jpeg");
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * 60 * 60 * 1000);
  try {
    await expect(service.resolve("a".repeat(64), [result.id])).rejects.toThrow(/만료/);
  } finally {
    vi.restoreAllMocks();
  }
});
