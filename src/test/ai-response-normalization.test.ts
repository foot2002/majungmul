import { describe, expect, it, vi } from "vitest";
import { generateSchema } from "@/lib/ai/contracts";
import { generateJson } from "@/lib/ai/service.server";

const env = {
  LLM_ENABLED: "true",
  ANTHROPIC_API_KEY: "test-anthropic-secret",
  OPENAI_API_KEY: "test-openai-secret",
  LLM_ANTHROPIC_MODEL: "test-claude",
  LLM_ANTHROPIC_QUICK_MODEL: "test-claude-quick",
  LLM_OPENAI_MODEL: "test-gpt",
  LLM_OPENAI_QUICK_MODEL: "test-gpt-quick",
};
const input = generateSchema.parse({ provider: "openai", task: "rewrite", prompt: "고쳐 주세요" });
const chat = (content: string, finish_reason = "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });

describe("AI draft transport normalization", () => {
  const photoResult = {
    topic: "사진 속 라떼",
    photos: [
      {
        index: 0,
        summary: "잔에 담긴 음료",
        kind: "메뉴",
        storePhoto: true,
        faces: false,
        menu: [],
        facts: [],
      },
    ],
    drafts: Object.fromEntries(
      ["blog", "insta", "shorts", "threads", "facebook", "daangn"].map((channel) => [
        channel,
        { body: `${channel} 홍보 글` },
      ]),
    ),
  };
  it.each(["anthropic", "openai"] as const)(
    "preserves %s photo drafts when caption lines arrive as an array",
    async (provider) => {
      const lines = ["유리잔에 담긴 한 잔", "노란 빛을 담았어요", "편하게 들러주세요"];
      const content = JSON.stringify({
        ...photoResult,
        drafts: { ...photoResult.drafts, shorts: { title: "오늘의 추천", body: lines } },
      });
      const fetcher = vi
        .fn()
        .mockResolvedValue(
          provider === "anthropic"
            ? Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: content }] })
            : chat(content),
        );
      const result = await generateJson(
        { ...input, provider, task: "photoPromotion", images: ["data:image/jpeg;base64,YWJj"] },
        env,
        fetcher,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("Expected normalized photo drafts");
      const value = JSON.parse(result.json);
      expect(value.drafts.shorts).toEqual({ title: "오늘의 추천", body: lines.join("\n") });
      expect(value.photos).toEqual(photoResult.photos);
      expect(value.drafts.blog).toEqual(photoResult.drafts["blog"]);
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it("normalizes paragraph arrays in a channel revision without rewriting the copy", async () => {
    const paragraphs = ["첫 문단이에요.", "", "편하게 방문해 주세요."];
    const result = await generateJson(
      { ...input, task: "drafts" },
      env,
      vi.fn().mockResolvedValue(
        chat(
          JSON.stringify({
            ...photoResult.drafts,
            blog: { body: paragraphs },
          }),
        ),
      ),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(JSON.parse(result.json).blog.body).toBe(paragraphs.join("\n"));
  });
  it.each(
    [
      [],
      [" ", ""],
      ["본문", 1],
      [{ text: "본문" }],
      [null],
      ["가".repeat(12_001)],
      Array(101).fill("글"),
    ].map((body, index) => ({ body, index })),
  )("rejects invalid body array $index", async ({ body }) => {
    expect(
      await generateJson(input, env, vi.fn().mockResolvedValue(chat(JSON.stringify({ body })))),
    ).toMatchObject({ ok: false, error: { code: "invalid_response" } });
  });
});
