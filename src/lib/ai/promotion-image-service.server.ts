import { z } from "zod";
import { createSceneBudget, sceneConfiguration } from "./scene-service.server";
import {
  promotionImagePrompt,
  promotionImageRequestSchema,
  type PromotionImageRequest,
} from "./promotion-image-contracts";
import {
  promotionImagePlanPrompt,
  promotionImagePlanSchema,
  promotionImagePlanRequestSchema,
  type PromotionImagePlanRequest,
} from "./promotion-image-contracts";
import { generateJson, getAiStatus } from "./service.server";

const acquire = createSceneBudget();
type Environment = Record<string, string | undefined>;
const fail = (error: string) => ({ ok: false as const, error });
const IMAGE_RETRY_MESSAGE = "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.";

function logOpenAiImageFailure(status: number, body: string) {
  let code = "";
  let type = "";
  try {
    const parsed = JSON.parse(body) as { error?: { code?: unknown; type?: unknown } };
    code = typeof parsed.error?.code === "string" ? parsed.error.code : "";
    type = typeof parsed.error?.type === "string" ? parsed.error.type : "";
  } catch {
    code = "";
  }
  console.error("[openai-image]", JSON.stringify({ status, code, type }));
}
const promotionDrafts = new Set<string>();

export function resetPromotionDraftClaims() {
  promotionDrafts.clear();
}

export function beginPromotionDraft(draftKey?: string) {
  if (!draftKey) return { ok: true as const, finish(_ok: boolean) {} };
  if (promotionDrafts.has(draftKey))
    return { ok: false as const, error: "이 글의 홍보이미지는 이미 1장 만들었어요." };
  return {
    ok: true as const,
    finish(ok: boolean) {
      if (ok) promotionDrafts.add(draftKey);
    },
  };
}

export async function planPromotionImages(
  input: PromotionImagePlanRequest,
  env: Environment = process.env,
  fetcher: typeof fetch = fetch,
) {
  if (!promotionImagePlanRequestSchema.safeParse(input).success)
    return fail("사진과 글 내용을 확인해 주세요.");
  if (!sceneConfiguration(env).image) return fail("AI 홍보이미지를 만들 OpenAI 연결이 필요해요.");
  const status = getAiStatus(env);
  const provider =
    status.providers.find((p) => p.id === status.defaultProvider && p.configured) ||
    status.providers.find((p) => p.configured);
  if (!provider) return fail("이미지 구성을 판단할 AI 연결이 필요해요.");
  const result = await generateJson(
    {
      provider: provider.id,
      task: "promotionImagePlan",
      prompt: promotionImagePlanPrompt(input),
      images: input.images,
      modelTier: "default",
    },
    env,
    fetcher,
  );
  if (!result.ok) return fail(result.error.message);
  const plan = promotionImagePlanSchema.safeParse(JSON.parse(result.json));
  if (!plan.success || plan.data.images.some((p) => p.sourceIndex >= input.images.length))
    return fail("이미지 구성을 확인하지 못했어요. 다시 시도해 주세요.");
  return { ok: true as const, value: plan.data };
}

export async function generatePromotionImage(
  input: PromotionImageRequest,
  env: Environment = process.env,
  fetcher: typeof fetch = fetch,
) {
  if (!promotionImageRequestSchema.safeParse(input).success)
    return fail("사진과 홍보 주제를 확인해 주세요.");
  if (!sceneConfiguration(env).image) return fail("AI 홍보이미지를 만들 OpenAI 연결이 필요해요.");
  const release = acquire();
  if (!release) return fail("이미지 생성 요청이 많아요. 잠시 후 다시 시도해 주세요.");
  try {
    const response = await fetcher("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env["OPENAI_API_KEY"]!.trim()}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: sceneConfiguration(env).imageModel,
        images: [{ image_url: input.image }],
        prompt: promotionImagePrompt(input),
        n: 1,
        size: "1024x1536",
        quality: "medium",
        output_format: "jpeg",
        output_compression: 85,
      }),
    });
    if (!response.ok) {
      logOpenAiImageFailure(response.status, await response.text());
      return fail(IMAGE_RETRY_MESSAGE);
    }
    const result = z
      .object({
        data: z
          .array(
            z.object({
              b64_json: z
                .string()
                .min(4)
                .max(12_000_000)
                .regex(/^[A-Za-z0-9+/]+={0,2}$/),
            }),
          )
          .min(1),
      })
      .safeParse(await response.json());
    if (!result.success)
      return fail("AI 이미지 응답을 읽지 못했어요. 완성된 다른 이미지는 그대로 있어요.");
    return {
      ok: true as const,
      value: { image: `data:image/jpeg;base64,${result.data.data[0]!.b64_json}` },
    };
  } catch {
    return fail(
      "이미지 생성 응답을 받지 못했어요. 자동 재요청하지 않았어요. 완성된 이미지는 유지됩니다.",
    );
  } finally {
    release();
  }
}
