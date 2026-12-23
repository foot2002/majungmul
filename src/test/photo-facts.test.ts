import { describe, expect, it } from "vitest";
import { generateSchema, outputSchemas } from "@/lib/ai/contracts";
import { buildProviderRequest } from "@/lib/ai/service.server";

const photo = {
  index: 0,
  summary: "메뉴판",
  kind: "메뉴",
  storePhoto: false,
  faces: false,
  menu: [],
};
const preparation = {
  topic: "메뉴 소개",
  topics: ["메뉴 소개", "공간 소개", "가게 소식"],
  description: "가게 메뉴를 소개해요.",
  audiences: ["이웃"],
  reasons: ["메뉴 소개"],
  questions: ["알릴 메뉴가 있나요?", "어떤 이야기가 있나요?"],
  photos: [photo],
};
const promotion = {
  topic: "메뉴 소개",
  photos: [photo],
  drafts: Object.fromEntries(
    ["blog", "insta", "shorts", "threads", "facebook", "daangn"].map((c) => [
      c,
      { body: "들러주세요." },
    ]),
  ),
};

describe("observed photo facts", () => {
  it.each(["photoPreparation", "photoPromotion"] as const)(
    "preserves %s facts separately from public text and defaults old photos to no facts",
    (task) => {
      const payload = task === "photoPreparation" ? preparation : promotion;
      expect(outputSchemas[task].parse(payload).photos[0]).toHaveProperty("facts", []);
      const facts = [
        { type: "price", item: "라떼", value: 0 },
        { type: "menu", item: "유자차" },
        { type: "event", title: "겨울 행사", ends: "2026-12-31" },
      ];
      const parsed = outputSchemas[task].parse({ ...payload, photos: [{ ...photo, facts }] });
      expect(parsed.photos[0]).toHaveProperty("facts", facts);
    },
  );

  it("keeps legacy tag price/event facts and supports a menu without inventing a price", () => {
    expect(
      outputSchemas.tags.parse({
        kind: "글",
        summary: "메뉴",
        facts: [
          { type: "price", item: "라떼", value: 5500 },
          { type: "event", title: "행사" },
          { type: "menu", item: "유자차" },
        ],
      }).facts,
    ).toEqual([
      { type: "price", item: "라떼", value: 5500 },
      { type: "event", title: "행사", ends: "" },
      { type: "menu", item: "유자차" },
    ]);
  });

  it.each([
    { type: "price", item: "라떼", value: -1 },
    { type: "price", item: "라떼", value: 1.5 },
    { type: "price", item: "라떼", value: Number.MAX_SAFE_INTEGER + 1 },
    { type: "price", item: " ", value: 1000 },
    { type: "menu", item: "x".repeat(81) },
    { type: "event", title: " ", ends: "" },
    { type: "event", title: "행사", ends: "2026-02-30" },
  ])("rejects an invalid fact instead of sending it to confirmation: %j", (fact) => {
    expect(
      outputSchemas.photoPreparation.safeParse({
        ...preparation,
        photos: [{ ...photo, facts: [fact] }],
      }).success,
    ).toBe(false);
  });

  it("bounds observations per photo", () => {
    expect(
      outputSchemas.photoPreparation.safeParse({
        ...preparation,
        photos: [{ ...photo, facts: Array(51).fill({ type: "menu", item: "메뉴" }) }],
      }).success,
    ).toBe(false);
  });

  it.each(["openai", "anthropic"] as const)(
    "requests all fact types through %s strict transport",
    (provider) => {
      for (const task of ["photoPreparation", "photoPromotion"] as const) {
        const input = generateSchema.parse({
          provider,
          task,
          prompt: "사진 분석",
          images: ["data:image/jpeg;base64,YWJj"],
        });
        const request = buildProviderRequest(input, "test-model");
        const body = request.body as any;
        const schema =
          provider === "openai"
            ? body.response_format.json_schema.schema
            : body.output_config.format.schema;
        const photoSchema = schema.properties.photos.items;
        expect(photoSchema.required).toContain("facts");
        expect(photoSchema.properties.facts).toMatchObject({
          type: "array",
          items: {
            anyOf: [
              {
                additionalProperties: false,
                required: ["type", "item", "value"],
                properties: { type: { enum: ["price"] }, value: { type: "integer" } },
              },
              {
                additionalProperties: false,
                required: ["type", "item"],
                properties: { type: { enum: ["menu"] } },
              },
              {
                additionalProperties: false,
                required: ["type", "title", "ends"],
                properties: { type: { enum: ["event"] } },
              },
            ],
          },
        });
      }
    },
  );
});
