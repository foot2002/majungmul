export type OfficialMediaScope = { account: string; flowId: string; sourceKey: string };
export type OfficialMediaEntry = OfficialMediaScope & {
  id: string;
  expiresAt: number;
  name?: string;
};
const CACHE = "mj-official-video-v1";
const TTL = 2 * 60 * 60 * 1000;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const unavailable = () =>
  new Error(
    "준비한 영상을 브라우저에 임시 저장하지 못했어요. 영상을 다운로드해 보관한 뒤 다시 연결하거나 다른 브라우저를 사용해 주세요.",
  );
const key = (entry: OfficialMediaEntry) =>
  new URL(
    `/__mj-official-media/${encodeURIComponent(entry.account)}/${entry.flowId}/${entry.id}`,
    window.location.origin,
  ).href;
async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
const scopeHash = (scope: OfficialMediaScope) =>
  digest(JSON.stringify([scope.account, scope.flowId, scope.sourceKey]));
async function openCache() {
  if (!globalThis.caches) throw unavailable();
  return caches.open(CACHE);
}
async function cleanup(cache: Cache) {
  const keys = (await cache.keys()).slice(0, 64);
  const valid: { request: Request; expiresAt: number }[] = [];
  for (const request of keys) {
    const response = await cache.match(request);
    const expiresAt = Number(response?.headers.get("X-MJ-Expires"));
    if (!expiresAt || expiresAt <= Date.now()) await cache.delete(request);
    else valid.push({ request, expiresAt });
  }
  valid.sort((a, b) => a.expiresAt - b.expiresAt);
  for (const entry of valid.slice(0, Math.max(0, valid.length - 7)))
    await cache.delete(entry.request);
}
export async function cacheOfficialVideo(
  blob: Blob,
  scope: OfficialMediaScope,
  name?: string,
): Promise<OfficialMediaEntry> {
  if (
    !UUID.test(scope.flowId) ||
    !blob.size ||
    blob.size > 100 * 1024 * 1024 ||
    !/^video\/mp4(;|$)/.test(blob.type)
  )
    throw new Error("임시 보관할 영상을 100MB 이하 MP4 파일로 준비해 주세요.");
  try {
    const cache = await openCache();
    await cleanup(cache);
    const entry = {
      ...scope,
      sourceKey: await digest(scope.sourceKey),
      id: crypto.randomUUID(),
      expiresAt: Date.now() + TTL,
      ...(name ? { name } : {}),
    };
    await cache.put(
      key(entry),
      new Response(blob, {
        headers: {
          "Content-Type": "video/mp4",
          "X-MJ-Expires": String(entry.expiresAt),
          "X-MJ-Scope": await scopeHash(scope),
        },
      }),
    );
    return entry;
  } catch {
    throw unavailable();
  }
}
export async function readOfficialVideo(
  entry: OfficialMediaEntry,
  scope: OfficialMediaScope,
): Promise<Blob | null> {
  if (
    !UUID.test(entry.id) ||
    !UUID.test(entry.flowId) ||
    entry.account !== scope.account ||
    entry.flowId !== scope.flowId
  )
    return null;
  try {
    if (entry.sourceKey !== (await digest(scope.sourceKey))) return null;
    const cache = await openCache();
    if (!Number.isFinite(entry.expiresAt) || entry.expiresAt <= Date.now()) {
      await cache.delete(key(entry));
      return null;
    }
    const response = await cache.match(key(entry));
    if (
      !response ||
      response.headers.get("X-MJ-Scope") !== (await scopeHash(scope)) ||
      Number(response.headers.get("X-MJ-Expires")) !== entry.expiresAt
    )
      return null;
    const blob = await response.blob();
    return blob.type === "video/mp4" && blob.size > 0 && blob.size <= 100 * 1024 * 1024
      ? blob
      : null;
  } catch {
    throw unavailable();
  }
}
