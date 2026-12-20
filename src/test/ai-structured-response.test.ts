import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateSchema } from "@/lib/ai/contracts";
import { buildProviderRequest, generateJson } from "@/lib/ai/service.server";

const env = {
  LLM_ENABLED: "true",
  ANTHROPIC_API_KEY: "private-key",
  OPENAI_API_KEY: "private-openai",
  LLM_ANTHROPIC_MODEL: "test-claude",
  LLM_OPENAI_MODEL: "test-gpt",
};
const input = generateSchema.parse({
  provider: "anthropic",
  task: "photoPromotion",
  prompt: "private-store-facts",
  images: ["data:image/jpeg;base64,YWJj"],
});
const photo = {
  index: 0,
  summary: "유리잔",
  kind: "메뉴",
  storePhoto: true,
  faces: false,
  menu: [],
};
const valid = {
  topic: "오늘의 추천",
  photos: [photo],
  drafts: Object.fromEntries(
    ["blog", "insta", "shorts", "threads", "facebook", "daangn"].map((k) => [
      k,
      { title: "안내", body: "편하게 들러주세요." },
    ]),
  ),
};
const reply = (value: unknown, stop = "end_turn") =>
  Response.json({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify(value) }] });
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("structured promotion protocol", () => {
  it("uses Sonnet 5.5's supported thinking setting without dropping the output schema", () => {
    const body = buildProviderRequest(input, "claude-sonnet-5-5").body as any;
    expect(body.thinking).toEqual({ type: "between_tools" });
    expect(body.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
    expect(buildProviderRequest(input, "claude-sonnet-5").body).toMatchObject({
      thinking: { type: "disabled" },
    });
  });
  it.each(["anthropic", "openai"] as const)(
    "sends %s a closed schema and the original photos",
    (provider) => {
      const body = buildProviderRequest({ ...input, provider }, "model").body as any;
      const schema =
        provider === "anthropic"
          ? body.output_config.format.schema
          : body.response_format.json_schema.schema;
      expect(schema.required).toEqual(["topic", "photos", "drafts"]);
      expect(schema.properties.drafts.required).toHaveLength(6);
      expect(schema.properties.drafts.properties.shorts.properties.body.type).toBe("string");
      expect(schema.properties.photos.items.properties.index.enum).toEqual([0]);
      expect(schema.properties.photos.items.properties.kind.enum).toContain("공간");
      const walk = (s: any) => {
        if (s.type === "object") {
          expect(s.additionalProperties).toBe(false);
          expect(s.required).toEqual(Object.keys(s.properties));
          Object.values(s.properties).forEach(walk);
        }
        if (s.items) walk(s.items);
      };
      walk(schema);
      expect(JSON.stringify(body)).toContain("YWJj");
      expect(JSON.stringify(body)).not.toContain("private-key");
      if (provider === "openai") expect(body.response_format.json_schema.strict).toBe(true);
    },
  );
  it("repairs a schema failure once with the same facts/photos and no raw response in diagnostics", async () => {
    const invalid = { ...valid, photos: [{ ...photo, kind: "private-upstream-content" }] };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply(invalid))
      .mockResolvedValueOnce(reply(valid));
    const result = await generateJson(input, env, fetcher);
    expect(result.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const second = JSON.parse(fetcher.mock.calls[1]![1].body);
    expect(second.messages[0].content[0].text).toContain(input.prompt);
    expect(second.messages[0].content[0].text).toContain("photos.0.kind");
    expect(second.messages[0].content[1].source.data).toBe("YWJj");
    const logs = JSON.stringify([
      vi.mocked(console.warn).mock.calls,
      vi.mocked(console.info).mock.calls,
    ]);
    expect(logs).toContain("recovered");
    expect(logs).toContain("photos.0.kind");
    for (const secret of ["private-key", "private-store-facts", "private-upstream-content", "YWJj"])
      expect(logs).not.toContain(secret);
  });
  it("rejects duplicate photo indexes, retries once, then accepts a complete set", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply({ ...valid, photos: [photo, photo] }))
      .mockResolvedValueOnce(reply({ ...valid, photos: [photo, { ...photo, index: 1 }] }));
    const result = await generateJson(
      { ...input, images: [...input.images, ...input.images] },
      env,
      fetcher,
    );
    expect(result.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).toContain("photo_indexes");
  });
  it("stops after one unsuccessful format repair", async () => {
    const fetcher = vi.fn().mockImplementation(() => Promise.resolve(reply({ drafts: {} })));
    expect(await generateJson(input, env, fetcher)).toMatchObject({
      ok: false,
      error: { code: "invalid_response" },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each(["refusal", "max_tokens"])("handles %s distinctly", async (stop) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply(valid, stop))
      .mockResolvedValueOnce(reply(valid));
    const result = await generateJson(input, env, fetcher);
    expect(result.ok).toBe(stop === "max_tokens");
    expect(fetcher).toHaveBeenCalledTimes(stop === "refusal" ? 1 : 2);
  });
  it("does not retry HTTP errors", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({}, { status: 429 }));
    expect(await generateJson(input, env, fetcher)).toMatchObject({
      ok: false,
      error: { code: "rate_limited" },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not retry an OpenAI refusal", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        choices: [
          { finish_reason: "stop", message: { content: null, refusal: "private refusal" } },
        ],
      }),
    );
    expect(await generateJson({ ...input, provider: "openai" }, env, fetcher)).toMatchObject({
      ok: false,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("private refusal");
  });
  it("does not begin a repair when little of the deadline remains", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(reply({})), 41_000);
        }),
    );
    const result = generateJson(input, env, fetcher);
    await vi.advanceTimersByTimeAsync(41_000);
    expect(await result).toMatchObject({ ok: false, error: { code: "invalid_response" } });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("keeps repair within the original 60-second deadline", async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply({}))
      .mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) =>
            init.signal.addEventListener("abort", () => reject(new Error("aborted"))),
          ),
      );
    const result = generateJson(input, env, fetcher);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await result).toMatchObject({ ok: false, error: { code: "timeout" } });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
