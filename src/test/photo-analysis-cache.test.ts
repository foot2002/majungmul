import { describe, expect, it } from "vitest";
import { photoPreparationSchema } from "@/lib/ai/contracts";
import {
  createPhotoAnalysisKey,
  makePhotoAnalysisCache,
  readPhotoAnalysisCache,
} from "@/lib/ai/photo-analysis-cache";

const photo = {
  index: 0,
  summary: "창가 테이블",
  kind: "공간",
  storePhoto: true,
  faces: false,
  menu: [],
};
const result = photoPreparationSchema.parse({
  topic: "창가 자리",
  topics: ["창가 자리", "나무 테이블", "가게의 한 장면"],
  description: "창 옆에 나무 테이블이 있어요.",
  audiences: ["동네 이웃"],
  reasons: ["공간 소개"],
  questions: ["언제 이용할 수 있나요?", "이 자리의 특징은 뭔가요?"],
  photos: [photo, { ...photo, index: 1 }],
});
const photos = [
  { id: "library|1", revision: 2 },
  { id: "library|2", revision: 1 },
];
const input = {
  photos,
  shopId: "shop-1",
  storeInfo: "연남동 카페",
  industry: "카페",
  today: "2026-12-23",
  topic: "직접 적은 주제",
  note: "",
};

describe("saved photo preparation", () => {
  it("reuses a serialized record for matching photos and inputs after cosmetic material edits", () => {
    const key = createPhotoAnalysisKey(input);
    const cache = makePhotoAnalysisCache(result, key);
    expect(cache).toMatchObject({ version: 1, contextKey: key });
    const edited = photos.map((item) => ({
      ...item,
      tags: ["정정"],
      faceCleared: true,
      updatedAt: Date.now(),
    }));
    expect(
      readPhotoAnalysisCache(
        JSON.parse(JSON.stringify(cache)),
        createPhotoAnalysisKey({ ...input, photos: edited }),
      ),
    ).toEqual(result);
  });

  it.each([
    { photos: [{ id: "other", revision: 2 }, photos[1]!] },
    { photos: [...photos].reverse() },
    { photos: [{ ...photos[0]!, revision: 3 }, photos[1]!] },
    { photos: photos.slice(1) },
    { shopId: "shop-2" },
    { storeInfo: "다른 가게 정보" },
    { industry: "공방" },
    { today: "2026-12-24" },
    { topic: "수정한 주제" },
    { note: "새로 직접 쓴 설명" },
  ])("misses changed context %j", (changes) => {
    const cache = makePhotoAnalysisCache(result, createPhotoAnalysisKey(input));
    expect(
      readPhotoAnalysisCache(cache, createPhotoAnalysisKey({ ...input, ...changes })),
    ).toBeNull();
  });

  it("treats historical or corrupt records and incomplete photo coverage as misses", () => {
    const key = createPhotoAnalysisKey(input);
    for (const cache of [
      null,
      { version: 0, contextKey: key, result },
      { version: 1, contextKey: key, result: { topic: "" } },
    ]) {
      expect(readPhotoAnalysisCache(cache, key)).toBeNull();
    }
    for (const findings of [[photo], [photo, photo], [photo, { ...photo, index: 2 }]]) {
      const invalid = { ...result, photos: findings };
      expect(makePhotoAnalysisCache(invalid, key)).toBeNull();
      expect(
        readPhotoAnalysisCache({ version: 1, contextKey: key, result: invalid }, key),
      ).toBeNull();
    }
  });
});
