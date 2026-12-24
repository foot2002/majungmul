import { MAX_PROMOTION_PHOTOS } from "@/lib/ai/photo-limits";
import type { PromotionImages } from "./promotion-images";

export type NaverMobileDraft = {
  title: string;
  text: string;
  photos: string[];
  photoNotice?: string;
};

/** A saved selection must be fully restored; never substitute originals or omit missing cards. */
export function naverMobilePhotos(
  originals: string[],
  state?: PromotionImages,
): Pick<NaverMobileDraft, "photos" | "photoNotice"> {
  const making =
    state?.phase === "planning" || state?.phase === "generating" || state?.phase === "error";
  if (state?.mode === "ai" && !making) {
    const selected = state.cards.filter((card) => card.selected).sort((a, b) => a.slot - b.slot);
    if (selected.some((card) => !card.src))
      return {
        photos: [],
        photoNotice:
          "선택한 홍보사진을 모두 불러오지 못했어요. 잠시 기다려 주세요. 계속 보이지 않으면 이미지 다시 불러오기를 눌러 주세요.",
      };
    if (selected.length) return { photos: selected.map((card) => card.src!) };
  }
  return { photos: [...originals] };
}
const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** Load every selected photo before publication; never send a partial attachment list. */
export async function prepareNaverPhotos(sources: string[], signal: AbortSignal): Promise<File[]> {
  if (sources.length > MAX_PROMOTION_PHOTOS) throw new Error("사진이 너무 많아요.");
  const files: File[] = [];
  let bytes = 0;
  for (const [index, src] of sources.entries()) {
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    if (!/^(https?:\/\/|blob:|data:image\/|\/(?!\/))/i.test(src))
      throw new Error("사진 주소를 확인해 주세요.");
    const response = await fetch(src, { signal, credentials: "same-origin" });
    if (!response.ok) throw new Error("사진을 불러오지 못했어요.");
    const blob = await response.blob();
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    const extension = extensions[blob.type];
    bytes += blob.size;
    if (!extension || !blob.size || blob.size > 20 * 1024 * 1024 || bytes > 50 * 1024 * 1024)
      throw new Error("올릴 사진의 형식이나 크기를 확인해 주세요.");
    files.push(new File([blob], `blog-photo-${index + 1}.${extension}`, { type: blob.type }));
  }
  return files;
}

/** A missing source must not silently disappear from a saved draft's attachments. */
export function missingNaverPhoto(
  selected: string[],
  materials: Record<string, { src?: string }>,
  usable: string[],
) {
  const available = new Set(usable);
  return selected.some(
    (id) => !materials[id] || (materials[id]?.src === "photo" && !available.has(id)),
  );
}
