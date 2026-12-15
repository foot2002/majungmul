import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { cacheOfficialVideo, readOfficialVideo } from "@/lib/sns/official-media-cache";

const scope = {
  account: "member@shop.test",
  flowId: "733c84d2-cf89-45e6-8445-8179feeb7192",
  sourceKey: "photo-and-topic-v1",
};
let entries: Map<string, Response>;
beforeEach(() => {
  entries = new Map();
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("caches", {
    open: async () => ({
      put: async (key: string, response: Response) => {
        entries.set(key, response.clone());
      },
      match: async (key: string | Request) =>
        entries.get(typeof key === "string" ? key : key.url)?.clone(),
      delete: async (key: string | Request) =>
        entries.delete(typeof key === "string" ? key : key.url),
      keys: async () => [...entries.keys()].map((key) => new Request(key)),
    }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("round-trips local MP4 bytes without network access and refuses another owner, flow or source", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const metadata = await cacheOfficialVideo(
    new Blob(["mp4 bytes"], { type: "video/mp4" }),
    scope,
    "shop.mp4",
  );
  expect((await readOfficialVideo(metadata, scope))?.type).toBe("video/mp4");
  expect(await (await readOfficialVideo(metadata, scope))?.text()).toBe("mp4 bytes");
  for (const other of [
    { ...scope, account: "someone-else" },
    { ...scope, flowId: "different" },
    { ...scope, sourceKey: "new photos" },
  ])
    expect(await readOfficialVideo(metadata, other)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(new URL([...entries.keys()][0]!).origin).toBe(window.location.origin);
  expect(metadata.name).toBe("shop.mp4");
});

it("expires after two hours and deletes expired bytes", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T00:00:00Z"));
  const metadata = await cacheOfficialVideo(new Blob(["mp4"], { type: "video/mp4" }), scope);
  vi.advanceTimersByTime(2 * 60 * 60 * 1000 + 1);
  expect(await readOfficialVideo(metadata, scope)).toBeNull();
  expect(entries.size).toBe(0);
});

it("keeps temporary storage bounded and removes expired entries while writing new media", async () => {
  vi.useFakeTimers();
  for (let index = 0; index < 12; index++) {
    await cacheOfficialVideo(new Blob([`mp4-${index}`], { type: "video/mp4" }), scope);
    vi.advanceTimersByTime(1);
  }
  expect(entries.size).toBeLessThanOrEqual(8);
  vi.advanceTimersByTime(2 * 60 * 60 * 1000 + 1);
  await cacheOfficialVideo(new Blob(["current"], { type: "video/mp4" }), scope);
  expect(entries.size).toBe(1);
});

it("reports unavailable storage without pretending the prepared video is saved", async () => {
  vi.stubGlobal("caches", undefined);
  await expect(cacheOfficialVideo(new Blob(["mp4"], { type: "video/mp4" }), scope)).rejects.toThrow(
    "영상",
  );
  vi.stubGlobal("caches", {
    open: async () => {
      throw new Error("quota private detail");
    },
  });
  await expect(
    cacheOfficialVideo(new Blob(["mp4"], { type: "video/mp4" }), scope),
  ).rejects.not.toThrow("private detail");
});

it("stores a compact source digest instead of copying inline source images into flow metadata", async () => {
  const largeScope = { ...scope, sourceKey: `data:image/png;base64,${"a".repeat(100000)}` };
  const entry = await cacheOfficialVideo(new Blob(["mp4"], { type: "video/mp4" }), largeScope);
  expect(/^[a-f0-9]{64}$/.test(entry.sourceKey)).toBe(true);
  expect(JSON.stringify(entry).length).toBeLessThan(500);
  expect(await readOfficialVideo(entry, largeScope)).not.toBeNull();
});
