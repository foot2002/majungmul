import { describe, expect, it } from "vitest";
import { buildPhotoPreparationPrompt, PHOTO_FACE_RULES } from "@/lib/ai/photo-preparation";
import { buildPhotoPromotionPrompt } from "@/lib/ai/photo-promotion";

describe("face consent prompt", () => {
  const common = { storeInfo: "", topic: "", note: "", photoCount: 1 };
  it.each([
    buildPhotoPreparationPrompt({ ...common, industry: "" }),
    buildPhotoPromotionPrompt({ ...common, audience: [], reason: "", materials: "", stories: [] }),
  ])("applies one visible-face standard for consent across photo tasks", (prompt) => {
    for (const cue of [
      "실제 사람",
      "얼굴 특징",
      "손",
      "뒷모습",
      "실루엣",
      "흐린",
      "문양",
      "로고",
      "일러스트",
      "포스터",
      "불확실",
      "faces=false",
      "faces=true",
      "신원",
    ]) {
      expect(prompt).toContain(cue);
    }
    expect(prompt).toContain(PHOTO_FACE_RULES);
  });
});
