import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { guardAiCall } from "@/server/ai-guard";
import {
  promotionImageRequestSchema,
  promotionImagePlanRequestSchema,
} from "./promotion-image-contracts";

export const getPromotionImageConfiguration = createServerFn({ method: "GET" }).handler(
  async () => {
    const { sceneConfiguration } = await import("./scene-service.server");
    return { ready: sceneConfiguration().image };
  },
);
export const requestPromotionImage = createServerFn({ method: "POST" })
  .validator(promotionImageRequestSchema)
  .handler(async ({ data }) => {
    const { beginPromotionDraft, generatePromotionImage } = await import("./promotion-image-service.server");
    const claim = beginPromotionDraft(data.draftKey);
    if (!claim.ok) return claim;
    try {
      const result = await guardAiCall(getRequest(), { task: "promotionImage", shape: "text" }, () =>
        generatePromotionImage(data),
      );
      claim.finish(result.ok);
      return result;
    } catch (error) {
      claim.finish(false);
      throw error;
    }
  });
export const requestPromotionImagePlan = createServerFn({ method: "POST" })
  .validator(promotionImagePlanRequestSchema)
  .handler(async ({ data }) => {
    const { planPromotionImages } = await import("./promotion-image-service.server");
    return guardAiCall(getRequest(), { task: "promotionImagePlan", shape: "text" }, () =>
      planPromotionImages(data),
    );
  });
