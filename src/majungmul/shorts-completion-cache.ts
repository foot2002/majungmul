import { z } from "zod";
import type { ShortsMode } from "@/lib/ai/shorts-contracts";

const CACHE = "mj-shorts-completions-v1";
const metadataSchema = z.object({
  requestId: z.string().uuid(),
  accountId: z.string().nullable(),
  extension: z.enum(["mp4", "webm"]),
  title: z.string(),
  mode: z.enum(["narration", "video"]),
  sourceIds: z.array(z.string()),
  sourceBriefKey: z.string(),
  createdAt: z.number().finite(),
});
export type ShortsCompletionScope = {
  owner: string;
  briefKey: string;
  mode: ShortsMode;
  recoveryId?: string;
};
export type StoredShortsCompletion = Omit<z.infer<typeof metadataSchema>, "createdAt"> & {
  blob: Blob;
  settled: boolean;
};
type CompletionInput = Omit<StoredShortsCompletion, "settled" | "extension" | "sourceBriefKey"> & {
  extension: string;
  sourceBriefKey?: string;
};
const prefix = (owner: string) =>
  new URL(`/__mj-shorts-completions/${encodeURIComponent(owner)}/`, location.origin).href;
const key = (owner: string, requestId: string) => `${prefix(owner)}${requestId}`;
const unavailable = () =>
  new Error("보관한 쇼츠를 확인하지 못했어요. 브라우저 저장 공간을 확인하고 다시 시도해 주세요.");
async function openCache() {
  if (!globalThis.caches) throw unavailable();
  return caches.open(CACHE);
}
async function scopeHash(scope: ShortsCompletionScope) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([
        scope.owner,
        scope.recoveryId ? ["flow", scope.recoveryId] : ["brief", scope.briefKey],
        scope.mode,
      ]),
    ),
  );
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
function owned(scope: ShortsCompletionScope, accountId: string | null) {
  return accountId ? scope.owner === `member:${accountId}` : scope.owner.startsWith("guest:");
}

/** Keep billing artifacts independently of the expiring publication media cache. */
export async function cacheShortsCompletion(scope: ShortsCompletionScope, value: CompletionInput) {
  try {
    const metadata = metadataSchema.parse({
      ...value,
      sourceBriefKey: value.sourceBriefKey || scope.briefKey,
      createdAt: Date.now(),
    });
    if (
      !owned(scope, value.accountId) ||
      value.mode !== scope.mode ||
      !value.blob.size ||
      !/^video\/(mp4|webm)(;|$)/.test(value.blob.type)
    )
      throw unavailable();
    const cache = await openCache();
    await cache.put(
      key(scope.owner, value.requestId),
      new Response(value.blob, {
        headers: {
          "Content-Type": value.blob.type,
          "X-MJ-Shorts-Scope": await scopeHash(scope),
          "X-MJ-Shorts-Metadata": encodeURIComponent(JSON.stringify(metadata)),
          "X-MJ-Shorts-Settled": "0",
        },
      }),
    );
  } catch {
    throw new Error(
      "완성된 영상을 브라우저에 보관하지 못해 차감하지 않았어요. 저장 공간을 확인하고 완료 확인을 다시 시도해 주세요.",
    );
  }
}

export async function readShortsCompletion(
  scope: ShortsCompletionScope,
): Promise<StoredShortsCompletion | null> {
  try {
    const cache = await openCache();
    const hash = await scopeHash(scope);
    const matches: (StoredShortsCompletion & { createdAt: number })[] = [];
    for (const request of await cache.keys()) {
      if (!request.url.startsWith(prefix(scope.owner))) continue;
      const response = await cache.match(request);
      if (!response || response.headers.get("X-MJ-Shorts-Scope") !== hash) continue;
      const metadata = metadataSchema.safeParse(
        JSON.parse(decodeURIComponent(response.headers.get("X-MJ-Shorts-Metadata") || "null")),
      );
      if (
        !metadata.success ||
        !owned(scope, metadata.data.accountId) ||
        metadata.data.mode !== scope.mode ||
        request.url !== key(scope.owner, metadata.data.requestId)
      )
        continue;
      const blob = await response.blob();
      if (!blob.size || !/^video\/(mp4|webm)(;|$)/.test(blob.type)) continue;
      matches.push({
        ...metadata.data,
        blob,
        settled: response.headers.get("X-MJ-Shorts-Settled") === "1",
      });
    }
    matches.sort((a, b) => Number(a.settled) - Number(b.settled) || b.createdAt - a.createdAt);
    return matches[0] ?? null;
  } catch {
    throw unavailable();
  }
}

export async function markShortsCompletionSettled(scope: ShortsCompletionScope, requestId: string) {
  const cache = await openCache();
  const response = await cache.match(key(scope.owner, requestId));
  if (!response || response.headers.get("X-MJ-Shorts-Scope") !== (await scopeHash(scope)))
    throw unavailable();
  const headers = new Headers(response.headers);
  headers.set("X-MJ-Shorts-Settled", "1");
  await cache.put(key(scope.owner, requestId), new Response(await response.blob(), { headers }));
}
