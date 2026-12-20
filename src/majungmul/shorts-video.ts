/** Download once: previews and recording reuse a local blob, including on mobile. */
export async function cacheShortsVideo(url: string, signal: AbortSignal): Promise<string> {
  const source = new URL(url, location.origin);
  if (source.origin !== location.origin || source.pathname !== "/api/shorts/video")
    throw new Error("완성된 영상 주소를 확인하지 못했어요.");
  const response = await fetch(source, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    credentials: "same-origin",
    redirect: "error",
  });
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "video/mp4") {
    await response.body?.cancel();
    throw new Error(
      "완성된 영상을 가져오지 못했어요. 이어서 생성하면 기존 작업부터 다시 확인해요.",
    );
  }
  const blob = await response.blob();
  signal.throwIfAborted();
  if (!blob.size || blob.size > 24 * 1024 * 1024)
    throw new Error("영상 파일 크기를 확인하지 못했어요.");
  return URL.createObjectURL(blob);
}

export function releaseShortsVideos(assets: ({ video?: string } | null)[]) {
  for (const asset of assets)
    if (asset?.video?.startsWith("blob:")) URL.revokeObjectURL(asset.video);
}
