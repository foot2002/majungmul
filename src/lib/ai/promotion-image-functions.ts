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
    const { generatePromotionImage } = await import("./promotion-image-service.server");
    return guardAiCall(getRequest(), { task: "promotionImage", shape: "text" }, () =>
      generatePromotionImage(data),
    );
  });
export const requestPromotionImagePlan = createServerFn({ method: "POST" })
  .validator(promotionImagePlanRequestSchema)
  .handler(async ({ data }) => {
    const { planPromotionImages } = await import("./promotion-image-service.server");
    return guardAiCall(getRequest(), { task: "promotionImagePlan", shape: "text" }, () =>
      planPromotionImages(data),
    );
  });
