import type { MediaUpload, SavedMediaFile } from "./media-files";

let accountId: string | null = null;
let session = new AbortController();
export function setMediaAccount(next: string | null) {
  if (next === accountId) return;
  session.abort();
  session = new AbortController();
  accountId = next;
}
export const mediaAccount = () => accountId;
async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(`/api/shop/media${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "파일을 저장하지 못했어요.");
  return data;
}
export async function uploadMemberFile(
  blob: Blob,
  input: Omit<MediaUpload, "size" | "sha256" | "contentType">,
  expectedAccount = accountId,
) {
  if (!expectedAccount || accountId !== expectedAccount)
    throw new Error("로그인 계정이 바뀌었어요. 다시 저장해 주세요.");
  const signal = session.signal;
  const check = () => {
    if (signal.aborted || accountId !== expectedAccount)
      throw new Error("로그인 계정이 바뀌어 저장을 중단했어요.");
  };
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
  const sha256 = btoa(String.fromCharCode(...digest));
  const contentType = blob.type.split(";")[0] || "video/mp4";
  const post = (body: unknown) =>
    request("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  check();
  const reservation = await post({
    action: "reserve",
    accountId: expectedAccount,
    file: { ...input, contentType, size: blob.size, sha256 },
  });
  check();
  if (!reservation.complete) {
    const uploaded = await fetch(reservation.uploadUrl, {
      method: "PUT",
      headers: reservation.headers,
      body: blob,
      signal,
    });
    // A successful upload with a lost response is recovered through the same reservation.
    if (!uploaded.ok && uploaded.status !== 412)
      throw new Error("파일 업로드가 완료되지 않았어요. 저장을 다시 시도해 주세요.");
    check();
    const completed = await post({
      action: "complete",
      accountId: expectedAccount,
      id: reservation.file.id,
    });
    check();
    return completed.file as SavedMediaFile;
  }
  return reservation.file as SavedMediaFile;
}
export async function listMemberFiles(
  before?: SavedMediaFile,
): Promise<{ files: SavedMediaFile[]; hasMore: boolean }> {
  return request(
    before ? `?before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : "",
    { signal: session.signal },
  );
}
export async function memberFileUrl(id: string, download = false): Promise<string> {
  const result = await request(
    `?action=access&id=${encodeURIComponent(id)}${download ? "&download=1" : ""}`,
    { signal: session.signal },
  );
  return result.url;
}
