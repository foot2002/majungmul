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
  if (input.task === "promotionImagePlan")
    return object({
      summary: string("사용자에게 보여줄 최종 이미지 구성 설명 한 문장, 120자 이내"),
      images: {
        type: "array",
        minItems: 1,
        // Claude's structured schema supports minItems 0/1 only. Enforce the
        // 1–3 bound in the prompt and Zod decoder before any image is generated.
        description:
          "홍보에 필요한 최소 장수. 1장이 충분하면 1개만. 중복된 정보로 2~3장을 채우지 않는다.",
        items: object({
          sourceIndex: { type: "integer", enum: input.images.map((_, i) => i) },
          role: string("이미지의 홍보 역할, 20자 이내"),
          title: string("확인된 사실만 담은 한국어 홍보 문구, 24자 이내"),
          direction: string("실제 사진을 보완할 조명·색감·구도 지시, 600자 이내"),
        }),
      },
    });
  if (!["photoPromotion", "photoPreparation", "drafts"].includes(input.task)) return undefined;
  const drafts = object({
    blog: draft(true, "600~900자, 사실이 부족하면 더 짧게, 최대 1100자."),
    insta: draft(false, "250자 이내."),
    shorts: draft(true, "정확히 3줄, 각 줄 18자 이내, 줄 사이는 JSON 이스케이프 \\n."),
    threads: draft(false, "180자 이내."),
    facebook: draft(false, "300자 이내."),
    daangn: draft(true, "300자 이내."),
  });
  if (input.task === "drafts") return drafts;
  const photoOutput = object({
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
        facts: {
          type: "array",
          description:
            "사진 속 글자에서 직접 읽은 확인 대기 사실, 최대 50개. 등록 정보와 달라도 기록하되 홍보 문구에 넣지 않는다. 없으면 빈 배열.",
          items: {
            anyOf: [
              object({
                type: { type: "string", enum: ["price"] },
                item: string("사진에서 읽은 메뉴 이름, 80자 이내"),
                value: {
                  type: "integer",
                  description: "명확히 읽은 0 이상의 원 단위 가격. 미확인 가격에 0을 쓰지 않는다.",
                },
              }),
              object({
                type: { type: "string", enum: ["menu"] },
                item: string(
                  "사진에서 읽은 메뉴 이름, 80자 이내. 가격을 읽지 못했을 때 사용하며 신메뉴 출시를 뜻하지 않는다.",
                ),
              }),
              object({
                type: { type: "string", enum: ["event"] },
                title: string("사진에서 명확히 읽은 행사 이름/내용, 160자 이내"),
                ends: string("명시된 종료일 YYYY-MM-DD, 연도나 날짜가 불명확하면 빈 문자열"),
              }),
            ],
          },
        },
      }),
    },
    drafts,
  });
  if (input.task !== "photoPreparation") return photoOutput;
  const choices = (description: string) => ({ type: "array", items: string(description) });
  return object({
    topic: string("사진에 맞는 홍보 주제 30자 이내"),
    topics: choices("사진에 근거한 서로 다른 주제, 30자 이내. 총 3~5개"),
    description: string(
      "사진에서 관찰한 사실과 제공된 가게 정보만 사용한 2~3문장 설명 초안, 300자 이내",
    ),
    audiences: choices("관심을 가질 추천 대상. 20자 이내, 3~5개"),
    reasons: choices(
      "확인된 사실에 맞는 홍보 방향. 20자 이내, 3~5개. 확인되지 않은 할인·기간·인기 금지",
    ),
    questions: choices(
      "사진만으로 알 수 없어 사장님에게 확인할 짧은 질문, 정확히 2개, 각 80자 이내",
    ),
    photos: (photoOutput["properties"] as Record<string, JsonSchema>)["photos"]!,
  });
}
