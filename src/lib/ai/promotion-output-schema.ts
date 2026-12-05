import type { GenerateInput } from "./contracts";

type JsonSchema = Record<string, unknown>;
const object = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const string = (description: string): JsonSchema => ({ type: "string", description });
const draft = (title: boolean, description: string) =>
  object({
    ...(title ? { title: string("한국어 제목, 30자 이내") } : {}),
    body: string(
      `비어 있지 않은 한국어 본문 문자열. 배열이 아닌 하나의 문자열 안에 줄바꿈을 넣는다. ${description}`,
    ),
  });

// Use the common OpenAI/Claude JSON Schema subset. Length and photo-index
// completeness are still checked by the original Zod contract after decoding.
export function promotionOutputSchema(input: GenerateInput): JsonSchema | undefined {
  if (input.task !== "photoPromotion" && input.task !== "drafts") return undefined;
  const drafts = object({
    blog: draft(true, "600~900자, 사실이 부족하면 더 짧게, 최대 1100자."),
    insta: draft(false, "250자 이내."),
    shorts: draft(true, "정확히 3줄, 각 줄 18자 이내, 줄 사이는 JSON 이스케이프 \\n."),
    threads: draft(false, "180자 이내."),
    facebook: draft(false, "300자 이내."),
    daangn: draft(true, "300자 이내."),
  });
  if (input.task === "drafts") return drafts;
  return object({
    topic: string("홍보 주제, 비어 있지 않은 한국어 30자 이내"),
    photos: {
      type: "array",
      minItems: 1,
      description: `첨부 사진 ${input.images.length}장만 분석. index 0부터 ${input.images.length - 1}까지 각각 정확히 한 번씩 포함.`,
      items: object({
        index: { type: "integer", enum: input.images.map((_, i) => i) },
        summary: string("사진에서 실제 보이는 내용, 비어 있지 않은 한국어 80자 이내"),
        kind: { type: "string", enum: ["메뉴", "공간", "사람", "과정", "이벤트", "후기", "글"] },
        storePhoto: { type: "boolean" },
        faces: { type: "boolean" },
        menu: {
          type: "array",
          items: string("확인된 등록 메뉴 이름 80자 이내"),
          description: "확실한 메뉴만 최대 10개. 없으면 빈 배열.",
        },
      }),
    },
    drafts,
  });
}
