import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import {
  cacheShortsCompletion,
  readShortsCompletion,
  markShortsCompletionSettled,
} from "@/majungmul/shorts-completion-cache";

const scope = {
  owner: "member:member-a",
  briefKey: "shop/photos/topic",
  mode: "narration" as const,
};
const video = () => ({
  requestId: "337ab51f-5673-4514-a216-2fc76018d182",
  accountId: "member-a",
  extension: "mp4",
  title: "유자 라떼 쇼츠",
  mode: "narration" as const,
  sourceIds: ["photo-a"],
  blob: new Blob(["finished-video"], { type: "video/mp4" }),
});
let entries: Map<string, Response>;
beforeEach(() => {
  entries = new Map();
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("caches", {
    open: async () => ({
      put: async (key: string, value: Response) => {
        entries.set(key, value.clone());
      },
      match: async (key: string | Request) =>
        entries.get(typeof key === "string" ? key : key.url)?.clone(),
      keys: async () => [...entries.keys()].map((key) => new Request(key)),
    }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("retains the complete blob and receipt across reloads without networking", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await cacheShortsCompletion(scope, video());
  vi.resetModules();
  const reloaded = await import("@/majungmul/shorts-completion-cache");
  const recovered = await reloaded.readShortsCompletion(scope);
  expect(recovered).toMatchObject({
    requestId: video().requestId,
    accountId: "member-a",
    settled: false,
    title: "유자 라떼 쇼츠",
  });
  expect(await recovered?.blob.text()).toBe("finished-video");
  expect(fetch).not.toHaveBeenCalled();
});

it("never restores another owner, brief or mode", async () => {
  await cacheShortsCompletion(scope, video());
  for (const other of [
    { ...scope, owner: "member:member-b" },
    { ...scope, briefKey: "another topic" },
    { ...scope, mode: "video" as const },
  ])
    expect(await readShortsCompletion(other)).toBeNull();
});

it("keeps charged videos beyond short-lived media cache limits", async () => {
  vi.useFakeTimers();
  await cacheShortsCompletion(scope, video());
  await markShortsCompletionSettled(scope, video().requestId);
  for (let index = 0; index < 10; index++)
    await cacheShortsCompletion(
      { ...scope, briefKey: `other-${index}` },
      { ...video(), requestId: crypto.randomUUID() },
    );
  vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1000);
  expect(await readShortsCompletion(scope)).toMatchObject({
    settled: true,
    requestId: video().requestId,
  });
  expect(entries.size).toBe(11);
});

it("fails clearly if the completed artifact cannot be saved", async () => {
  vi.stubGlobal("caches", {
    open: async () => ({
      put: async () => {
        throw new Error("quota internal detail");
      },
    }),
  });
  await expect(cacheShortsCompletion(scope, video())).rejects.toThrow("차감하지 않았어요");
});

it("finds a flow's receipt after store details change while retaining its original source key", async () => {
  const started = { ...scope, recoveryId: "flow-123" };
  await cacheShortsCompletion(started, video());
  const recovered = await readShortsCompletion({
    ...started,
    briefKey: "changed hours and prices",
  });
  expect(recovered).toMatchObject({ requestId: video().requestId, sourceBriefKey: scope.briefKey });
  expect(
    await readShortsCompletion({
      ...started,
      recoveryId: "another-flow",
      briefKey: "changed hours and prices",
    }),
  ).toBeNull();
});
