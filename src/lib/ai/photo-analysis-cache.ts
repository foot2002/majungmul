import { z } from "zod";
import { MAX_PROMOTION_PHOTOS, photoPreparationSchema, type PhotoPreparation } from "./contracts";

type PhotoAnalysisContext = {
  photos: ReadonlyArray<{ id: string; revision: number | string }>;
  shopId?: string;
  industry: string;
  storeInfo: string;
  today: string;
  topic: string;
  note: string;
};

/** Image revisions stay stable when the owner changes consent or edits material tags. */
export function createPhotoAnalysisKey(context: PhotoAnalysisContext) {
  const photos = context.photos.map(({ id, revision }) => [id, revision]);
  return JSON.stringify({
    photos,
    shopId: context.shopId ?? "",
    industry: context.industry,
    storeInfo: context.storeInfo,
    today: context.today,
    topic: context.topic,
    note: context.note,
  });
}

const recordSchema = z.object({
  version: z.literal(1),
  contextKey: z.string(),
  result: photoPreparationSchema,
});

export function readPhotoAnalysisCache(cache: unknown, key: string): PhotoPreparation | null {
  const record = recordSchema.safeParse(cache);
  if (!record.success || record.data.contextKey !== key) return null;
  const { result } = record.data;
  try {
    const photos = JSON.parse(key)?.photos;
    if (
      !Array.isArray(photos) ||
      photos.length !== result.photos.length ||
      photos.length > MAX_PROMOTION_PHOTOS
    )
      return null;
    const indexes = new Set(result.photos.map((photo) => photo.index));
    if (!photos.every((_, index) => indexes.has(index))) return null;
  } catch {
    return null;
  }
  return result;
}

export function makePhotoAnalysisCache(result: unknown, key: string) {
  const parsed = readPhotoAnalysisCache({ version: 1, contextKey: key, result }, key);
  return parsed && { version: 1 as const, contextKey: key, result: parsed };
}
