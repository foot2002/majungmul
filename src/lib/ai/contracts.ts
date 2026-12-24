import { z } from "zod";
import { MAX_PROMOTION_PHOTOS } from "./photo-limits";
export { MAX_PROMOTION_PHOTOS } from "./photo-limits";
import { shortsScriptSchema } from "./shorts-contracts";
import { promotionImagePlanSchema } from "./promotion-image-contracts";
import { validMaterialFactDate } from "../../majungmul/material-facts";

export const providerSchema = z.enum(["anthropic", "openai"]);
export type AiProvider = z.infer<typeof providerSchema>;
export const PROVIDER_LABELS: Record<AiProvider, string> = {
  anthropic: "Claude",
  openai: "ChatGPT",
};

const text = z.string().max(12_000);
// Models sometimes return caption lines or paragraphs as a string array. Preserve
// their text while normalizing the transport shape before the UI calls trim().
const draftBody = z.preprocess(
  (value) =>
    Array.isArray(value) && value.length <= 100 && value.every((line) => typeof line === "string")
      ? value.join("\n")
      : value,
  text.min(1).refine((value) => value.trim().length > 0),
);
const draft = z.object({ title: text.optional(), body: draftBody });
const channelDrafts = z.object({
  blog: draft,
  insta: draft,
  shorts: draft,
  threads: draft,
  facebook: draft,
  daangn: draft,
});
const factItem = z.string().trim().min(1).max(80);
export const observedMaterialFactSchema = z.union([
  z.object({
    type: z.literal("price"),
    item: factItem,
    value: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  }),
  z.object({ type: z.literal("menu"), item: factItem }),
  z.object({
    type: z.literal("event"),
    title: z.string().trim().min(1).max(160),
    ends: z
      .string()
      .trim()
      .max(10)
      .refine((value) => value === "" || validMaterialFactDate(value))
      .default(""),
  }),
]);
export type ObservedMaterialFact = z.infer<typeof observedMaterialFactSchema>;
const photoAnalysisSchema = z.object({
  index: z
    .number()
    .int()
    .min(0)
    .max(MAX_PROMOTION_PHOTOS - 1),
  summary: z.string().trim().min(1).max(160),
  kind: z.enum(["메뉴", "공간", "사람", "과정", "이벤트", "후기", "글"]),
  storePhoto: z.boolean(),
  faces: z.boolean(),
  menu: z.array(z.string().max(80)).max(10),
  facts: z.array(observedMaterialFactSchema).max(50).default([]),
});
const analyzedPhotos = z.array(photoAnalysisSchema).min(1).max(MAX_PROMOTION_PHOTOS);
export const photoPreparationSchema = z.object({
  topic: z.string().trim().min(1).max(80),
  topics: z.array(z.string().trim().min(1).max(80)).min(3).max(5),
  description: z.string().trim().min(1).max(600),
  audiences: z.array(z.string().trim().min(1).max(40)).min(1).max(5),
  reasons: z.array(z.string().trim().min(1).max(40)).min(1).max(5),
  questions: z.array(z.string().trim().min(1).max(120)).length(2),
  photos: analyzedPhotos,
});
export type PhotoPreparation = z.infer<typeof photoPreparationSchema>;
export const photoPromotionSchema = z.object({
  topic: z.string().trim().min(1).max(80),
  photos: analyzedPhotos,
  drafts: channelDrafts,
});
export type PhotoPromotion = z.infer<typeof photoPromotionSchema>;

// Validate model output before legacy rendering and post-processing use it.
export const outputSchemas = {
  promotionImagePlan: promotionImagePlanSchema,
  shortsScript: shortsScriptSchema,
  drafts: channelDrafts,
  photoPromotion: photoPromotionSchema,
  photoPreparation: photoPreparationSchema,
  rewrite: draft,
  topics: z.object({
    topics: z
      .array(
        z.object({
          title: text.min(1),
          why: text,
          tag: text,
          kind: text,
          matIds: z.array(text).max(5).default([]),
          basis: z
            .array(z.object({ k: text, v: text }))
            .max(10)
            .default([]),
        }),
      )
      .min(1)
      .max(3),
  }),
  selection: z.object({ ids: z.array(text).max(5) }),
  tags: z.object({
    kind: z.enum(["메뉴", "공간", "사람", "과정", "이벤트", "후기", "글"]),
    summary: text,
    menu: z.array(text).max(50).default([]),
    tags: z.array(text).max(10).default([]),
    facts: z.array(observedMaterialFactSchema).max(50).default([]),
    faces: z.boolean().default(false),
    storePhoto: z.boolean().optional(),
    topicIdea: text.optional(),
    questions: z.array(text).max(2).default([]),
  }),
  menu: z.object({
    items: z
      .array(
        z.object({ name: text.trim().min(1), price: z.number().int().nonnegative().nullable(), priceKind: z.enum(["range", "from"]).optional(), priceMax: z.number().int().nonnegative().optional() }).superRefine((item,ctx)=>{
          if(item.priceKind==='range'&&(item.price===null||item.priceMax===undefined||item.priceMax<item.price))ctx.addIssue({code:'custom',message:'범위 가격을 확인해 주세요'});
          if(item.priceKind==='from'&&item.price===null)ctx.addIssue({code:'custom',message:'시작 가격을 확인해 주세요'});
          if(item.priceKind!=='range'&&item.priceMax!==undefined)ctx.addIssue({code:'custom',message:'최대 가격은 범위에만 사용해 주세요'});
        }),
      )
      .max(100),
  }),
  connection: z.object({ connected: z.literal(true) }),
};
export type AiTask = keyof typeof outputSchemas;

const postRulesSchema = z.object({
  banned: z.array(z.string().max(200)).max(100),
  menu: z.array(z.object({
    name: z.string().max(200),
    price: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    priceKind: z.enum(["range", "from"]).optional(),
    priceMax: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  })).max(500),
  hours: z.string().max(4_000),
  ownerNotes: z.string().max(20_000),
  photoPermissions: z.array(z.object({ face: z.boolean(), store: z.boolean() })).max(MAX_PROMOTION_PHOTOS),
});
export type PostRules = z.infer<typeof postRulesSchema>;

export const generateSchema = z
  .object({
    provider: providerSchema,
    task: z.enum([
      "promotionImagePlan",
      "shortsScript",
      "drafts",
      "photoPromotion",
      "photoPreparation",
      "rewrite",
      "topics",
      "selection",
      "tags",
      "menu",
      "connection",
    ]),
    prompt: z.string().trim().min(1).max(40_000),
    postRules: postRulesSchema.optional(),
    modelTier: z.enum(["default", "quick"]).default("default"),
    images: z
      .array(
        z
          .string()
          .max(2_800_000)
          .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
      )
      .max(MAX_PROMOTION_PHOTOS)
      .default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const photoTask = ["photoPromotion", "photoPreparation", "promotionImagePlan"].includes(
      value.task,
    );
    if ((photoTask && value.images.length < 1) || (!photoTask && value.images.length > 1)) {
      ctx.addIssue({
        code: "custom",
        path: ["images"],
        message: `사진 기반 홍보에는 1~${MAX_PROMOTION_PHOTOS}장, 다른 작업에는 최대 1장이 필요합니다.`,
      });
    }
  });
export type GenerateInput = z.infer<typeof generateSchema>;

export interface AiStatus {
  environment?: "prod" | "dev";
  defaultProvider: AiProvider;
  providers: {
    id: AiProvider;
    label: string;
    configured: boolean;
    model: string;
    quickModel: string;
  }[];
}

export type AiErrorCode =
  | "not_configured"
  | "not_granted"
  | "rate_limited"
  | "quota_exceeded"
  | "timeout"
  | "invalid_response"
  | "unavailable";
export type AiResult =
  | { ok: true; json: string; provider: AiProvider; model: string }
  | { ok: false; error: { code: AiErrorCode; message: string } };

export class AiClientError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AiClientError";
  }
}
