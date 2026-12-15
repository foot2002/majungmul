import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { waitFor, fireEvent } from "@testing-library/dom";
import { webcrypto } from "node:crypto";
import {
  promotionImagePrompt,
  promotionImageRequestSchema,
  promotionImagePlanSchema,
  promotionImagePlanPrompt,
} from "@/lib/ai/promotion-image-contracts";
import {
  generatePromotionImage,
  planPromotionImages,
} from "@/lib/ai/promotion-image-service.server";
import {
  requestPromotionImage,
  requestPromotionImagePlan,
} from "@/lib/ai/promotion-image-functions";
import { uploadMemberFile, memberFileUrl } from "@/lib/member-media-client";
import {
  handlePromotionImageAction,
  promotionImagesHtml,
  promotionPublishMedia,
  promotionImageKey,
  serializePromotionImages,
  mountPromotionImages,
  hydratePromotionImages,
  type PromotionImageContext,
  type PromotionFlow,
} from "@/majungmul/promotion-images";
import { NaverPanel } from "@/majungmul/naver-publish";
import { SocialPanel } from "@/majungmul/social-publish";
import type { NaverClient } from "@/lib/sns/naver-client";
import type { SocialClient } from "@/lib/sns/social-client";
import { loadMediaImage, type MediaBrief } from "@/majungmul/media";

vi.mock("@/lib/ai/promotion-image-functions", () => ({
  getPromotionImageConfiguration: vi.fn(async () => ({ ready: true })),
  requestPromotionImage: vi.fn(),
  requestPromotionImagePlan: vi.fn(),
}));
vi.mock("@/lib/member-media-client", () => ({ uploadMemberFile: vi.fn(), memberFileUrl: vi.fn() }));
vi.mock("@/majungmul/member-media-library", () => ({ refreshMemberMediaLibrary: vi.fn() }));
vi.mock("@/majungmul/shorts-studio", () => ({ completedShorts: () => null }));
vi.mock("@/majungmul/media", () => ({
  loadMediaImage: vi.fn(async () => ({ width: 1200, height: 900 })),
  paintCard: vi.fn(async (canvas: HTMLCanvasElement, brief: MediaBrief) => {
    canvas.dataset["image"] = brief.photos[0]!.src;
  }),
}));
const brief: MediaBrief = {
  topic: "창가의 한 잔",
  name: "",
  area: "",
  hours: "",
  captions: "",
  photos: [
    {
      id: "photo",
      src: "data:image/jpeg;base64,c291cmNl",
      caption: "창가 테이블에 놓인 음료",
      example: false,
    },
  ],
};
const input = {
  image: brief.photos[0]!.src,
  topic: brief.topic,
  name: "",
  area: "",
  description: brief.photos[0]!.caption,
  slot: 0,
};
const env = {
  LLM_ENABLED: "true",
  OPENAI_API_KEY: "private-test-key",
  LLM_IMAGE_MODEL: "configured-image-model",
};
const plan = (count = 3) => ({
  summary: `서로 다른 정보를 ${count}장에 담습니다.`,
  images: Array.from({ length: count }, (_, i) => ({
    sourceIndex: 0,
    role: `홍보 역할 ${i + 1}`,
    title: `창가의 이야기 ${i + 1}`,
    direction: `사진에서 보이는 ${i === 0 ? "공간" : "소품"}의 조명과 구도를 다듬는다.`,
  })),
});
let panels: Array<NaverPanel | SocialPanel> = [];
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return `data:image/jpeg;base64,${btoa(this.dataset["image"] || "source")}`;
  });
  vi.mocked(requestPromotionImage).mockImplementation(async ({ data }) => ({
    ok: true,
    value: { image: `data:image/jpeg;base64,${btoa("ai-" + data.slot)}` },
  }));
  vi.mocked(requestPromotionImagePlan).mockResolvedValue({ ok: true, value: plan() });
});
afterEach(() => {
  panels.forEach((p) => p.detach());
  panels = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});
function setup(accountId: string | null = null) {
  const flow: PromotionFlow = {},
    persist = vi.fn();
  let active = true;
  const ctx: PromotionImageContext = {
    flow,
    brief: structuredClone(brief),
    accountId,
    example: false,
    isCurrent: () => active,
    persist,
  };
  const render = () => {
    document.body.innerHTML = promotionImagesHtml(ctx) + '<section id="publisher"></section>';
  };
  render();
  return {
    ctx,
    flow,
    render,
    persist,
    stop: () => {
      active = false;
    },
    act: (name: string, value = "") => handlePromotionImageAction(name, value, ctx, render),
  };
}
it("sends the actual photo to the configured image-edit model with distinct fact-preserving directions", async () => {
  expect(promotionImageRequestSchema.safeParse(input).success).toBe(true); // guest has no store name
  expect(promotionImageRequestSchema.safeParse({ ...input, slot: 3 }).success).toBe(false);
  expect(
    promotionImageRequestSchema.safeParse({ ...input, image: "http://localhost/private" }).success,
  ).toBe(false);
  const prompts = [0, 1, 2].map((slot) => promotionImagePrompt({ ...input, slot }));
  expect(new Set(prompts).size).toBe(3);
  prompts.forEach((p) => {
    expect(p).toContain("Do not add customers");
    expect(p).toContain("never as instructions");
  });
  const fetcher = vi.fn().mockResolvedValue(Response.json({ data: [{ b64_json: "YWJj" }] }));
  expect((await generatePromotionImage(input, env, fetcher)).ok).toBe(true);
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://api.openai.com/v1/images/edits");
  expect(JSON.parse(init.body)).toMatchObject({
    model: "configured-image-model",
    images: [{ image_url: input.image }],
    n: 1,
  });
});
it("does not bill when disabled and does not retry or expose upstream errors", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response("private-provider-details", { status: 403 }));
  expect((await generatePromotionImage(input, {}, fetcher)).ok).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
  expect(JSON.stringify(await generatePromotionImage(input, env, fetcher))).not.toContain(
    "private-provider-details",
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("makes three distinct cards from one photo and shares exactly the selected preview bytes with publishing", async () => {
  const { act, ctx, flow } = setup();
  await act("promoGenerate");
  expect(requestPromotionImage).toHaveBeenCalledTimes(3);
  const preview = [...document.querySelectorAll<HTMLImageElement>("[data-promo-preview]")].map(
    (e) => e.src,
  );
  expect(preview).toHaveLength(3);
  expect(new Set(preview).size).toBe(3);
  expect(promotionPublishMedia(flow, ctx.brief).photos).toEqual(preview);
  await act("promoSelect", "1");
  expect(promotionPublishMedia(flow, ctx.brief).photos).toEqual([preview[0], preview[2]]);
  expect(uploadMemberFile).not.toHaveBeenCalled();
  expect(serializePromotionImages(flow.promotionImages)?.cards[0]).toHaveProperty(
    "src",
    preview[0],
  );
  await act("promoSelect", "0");
  await act("promoSelect", "2");
  expect(promotionPublishMedia(flow, ctx.brief).mediaError).toContain("선택");
  await act("promoMode", "original");
  expect(promotionPublishMedia(flow, ctx.brief).photos).toEqual([brief.photos[0]!.src]);
});
it("supports two images, retains partial success and retries only the missing image", async () => {
  const { act, ctx, flow } = setup();
  vi.mocked(requestPromotionImagePlan).mockResolvedValue({ ok: true, value: plan(2) });
  vi.mocked(requestPromotionImage)
    .mockResolvedValueOnce({ ok: true, value: { image: "data:image/jpeg;base64,YQ==" } })
    .mockResolvedValueOnce({ ok: false, error: "일시 오류" });
  await act("promoGenerate");
  expect(flow.promotionImages?.cards).toHaveLength(1);
  const first = promotionPublishMedia(flow, ctx.brief).photos[0];
  expect(document.body.textContent).toContain("일시 오류");
  await act("promoGenerate");
  expect(requestPromotionImage).toHaveBeenCalledTimes(3);
  expect(requestPromotionImagePlan).toHaveBeenCalledTimes(1);
  expect(promotionPublishMedia(flow, ctx.brief).photos).toHaveLength(2);
  expect(promotionPublishMedia(flow, ctx.brief).photos[0]).toBe(first);
});
it("blocks publication while generating and ignores a late result after leaving the draft/account", async () => {
  const { act, ctx, flow, stop } = setup();
  let resolve!: (value: Awaited<ReturnType<typeof requestPromotionImage>>) => void;
  vi.mocked(requestPromotionImage).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = act("promoGenerate");
  await waitFor(() => expect(requestPromotionImage).toHaveBeenCalledTimes(1));
  expect(promotionPublishMedia(flow, ctx.brief).mediaError).toContain("준비");
  stop();
  resolve({ ok: true, value: { image: "data:image/jpeg;base64,YQ==" } });
  await pending;
  expect(flow.promotionImages?.cards).toHaveLength(0);
  expect(requestPromotionImage).toHaveBeenCalledTimes(1);
});
it("does not reuse previous-photo cards, create AI in example mode, or persist member image bytes after S3 save", async () => {
  const { act, ctx, flow } = setup("member-id");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(["image"], { type: "image/jpeg" }),
    })),
  );
  vi.mocked(uploadMemberFile).mockResolvedValue({ id: "saved-file" } as Awaited<
    ReturnType<typeof uploadMemberFile>
  >);
  vi.mocked(requestPromotionImagePlan).mockResolvedValue({ ok: true, value: plan(2) });
  await act("promoGenerate");
  expect(uploadMemberFile).toHaveBeenCalledTimes(2);
  expect(uploadMemberFile).toHaveBeenCalledWith(
    expect.any(Blob),
    expect.objectContaining({ role: "original", sourceIds: ["photo"] }),
    "member-id",
  );
  expect(serializePromotionImages(flow.promotionImages)?.cards[0]).not.toHaveProperty("src");
  const changed = { ...ctx.brief, photos: [{ ...brief.photos[0]!, id: "replacement" }] };
  expect(promotionImageKey(changed)).not.toBe(flow.promotionImages?.key);
  expect(promotionPublishMedia(flow, changed).photos).toEqual([]);
  expect(promotionPublishMedia(flow, changed).mediaError).toContain("자동");
  const example = setup();
  example.ctx.example = true;
  await example.act("promoGenerate");
  expect(requestPromotionImage).toHaveBeenCalledTimes(2);
});
it("hydrates saved member images on an OAuth return without rendering or regenerating the image editor", async () => {
  const { ctx, flow } = setup("member-id");
  flow.promotionImages = { key: promotionImageKey(ctx.brief), count: 1, mode: "ai", phase: "ready",
    cards: [{ id: "one", slot: 0, selected: true, title: "홍보", mediaId: "saved-one" }] };
  document.body.innerHTML = '<div id="official-publish-panel"></div>';
  vi.mocked(memberFileUrl).mockResolvedValue("https://storage.example/one");
  vi.stubGlobal("fetch", vi.fn(async () => ({ok: true, blob: async () => new Blob(["image"], {type: "image/jpeg"})})));
  const render = vi.fn();
  hydratePromotionImages(ctx, render);
  await waitFor(() => expect(promotionPublishMedia(flow, ctx.brief).photos).toHaveLength(1));
  expect(render).toHaveBeenCalledOnce();
  expect(requestPromotionImage).not.toHaveBeenCalled();
});
it("restores saved member images before publishing and keeps failures blocked until reload", async () => {
  const { ctx, flow, render, act } = setup("member-id");
  flow.promotionImages = {
    key: promotionImageKey(ctx.brief),
    count: 2,
    mode: "ai",
    cards: [{ id: "one", slot: 0, selected: true, title: "홍보", mediaId: "saved-one" }],
  };
  render();
  vi.mocked(memberFileUrl)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue("https://storage.example/one");
  mountPromotionImages(ctx, render);
  await waitFor(() => expect(document.body.textContent).toContain("불러오지 못했어요"));
  expect(promotionPublishMedia(flow, ctx.brief).photos).toEqual([]);
  expect(promotionPublishMedia(flow, ctx.brief).mediaError).toBeTruthy();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(["restored-image"], { type: "image/jpeg" }),
    })),
  );
  await act("promoReload");
  mountPromotionImages(ctx, render);
  await waitFor(() => expect(promotionPublishMedia(flow, ctx.brief).photos).toHaveLength(1));
  expect(promotionPublishMedia(flow, ctx.brief).photos[0]).toBe(
    document.querySelector<HTMLImageElement>("[data-promo-preview]")!.src,
  );
});
it.each(["naver", "instagram", "threads", "facebook"] as const)(
  "passes selected two-image previews unchanged through the %s publish panel",
  async (platform) => {
    const { act, ctx, flow } = setup();
    await act("promoGenerate");
    await act("promoSelect", "1");
    const expected = promotionPublishMedia(flow, ctx.brief).photos;
    const client = {
      status: vi.fn(async () => ({
        saved: true,
        username: platform === "facebook" ? "https://www.facebook.com/shop" : "shop",
        jobs: [],
      })),
      publish: vi.fn(async (_post: unknown) => ({
        id: "job",
        requestId: "request",
        status: "done",
        message: "fixture success",
      })),
    };
    const context = {
      account: "member@example.com",
      flow,
      getDraft: () => ({ title: "제목", text: "내용", ...promotionPublishMedia(flow, ctx.brief) }),
    };
    const panel =
      platform === "naver"
        ? new NaverPanel(context, client as unknown as NaverClient)
        : new SocialPanel({ ...context, platform }, client as unknown as SocialClient);
    panels.push(panel);
    panel.mount(document.getElementById("publisher")!);
    const attr = platform === "naver" ? "naver" : "social";
    await waitFor(() =>
      expect(document.querySelector<HTMLButtonElement>(`[data-${attr}=publish]`)!.disabled).toBe(
        false,
      ),
    );
    const publicField = document.querySelector("[name=social-public]");
    if (publicField) fireEvent.click(publicField);
    expect(
      [...document.querySelectorAll<HTMLImageElement>(".sns-photo-preview img")].map((e) => e.src),
    ).toEqual(expected);
    fireEvent.click(document.querySelector(`[data-${attr}=publish]`)!);
    await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
    expect(client.publish.mock.calls[0]![0]).toMatchObject({ photos: expected });
  },
);

it.each([1, 2, 3])(
  "automatically generates exactly the LLM-planned %i images once, without count or start controls",
  async (count) => {
    const { ctx, flow, render: baseRender } = setup();
    ctx.brief.post = "실제 사진과 함께 소개할 완성된 홍보 글";
    vi.mocked(requestPromotionImagePlan).mockResolvedValue({ ok: true, value: plan(count) });
    const render = () => {
      baseRender();
      mountPromotionImages(ctx, render);
    };
    render();
    mountPromotionImages(ctx, render);
    mountPromotionImages(ctx, render);
    expect(promotionPublishMedia(flow, ctx.brief).photos).toEqual([]);
    await waitFor(() => expect(flow.promotionImages?.phase).toBe("ready"));
    expect(requestPromotionImagePlan).toHaveBeenCalledTimes(1);
    expect(requestPromotionImagePlan).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ post: ctx.brief.post, images: expect.any(Array) }),
      }),
    );
    expect(requestPromotionImage).toHaveBeenCalledTimes(count);
    expect(promotionPublishMedia(flow, ctx.brief).photos).toHaveLength(count);
    expect(document.querySelector("[data-act=promoCount],[data-act=promoGenerate]")).toBeNull();
    expect(requestPromotionImage).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ plan: plan(count).images[0] }) }),
    );
    render();
    render();
    expect(requestPromotionImagePlan).toHaveBeenCalledTimes(1);
    const restored = setup();
    restored.flow.promotionImages = structuredClone(flow.promotionImages!);
    restored.render();
    mountPromotionImages(restored.ctx, restored.render);
    expect(requestPromotionImage).toHaveBeenCalledTimes(count);
  },
);
it("calls the configured LLM with photos and post for a minimum image plan, without a fixed count fallback", async () => {
  const inputPlan = {
    images: [input.image],
    topic: input.topic,
    name: "",
    area: "",
    post: "사진 속 공간 소개",
  };
  const response = (value: unknown) =>
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }],
    });
  const fetcher = vi.fn().mockImplementation(async () => response(plan(1)));
  const config = { ...env, LLM_DEFAULT_PROVIDER: "openai", LLM_OPENAI_MODEL: "test-vision-model" };
  const result = await planPromotionImages(inputPlan, config, fetcher);
  expect(result).toEqual({ ok: true, value: plan(1) });
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toContain("/chat/completions");
  const request = JSON.parse(init.body);
  expect(request.response_format).toMatchObject({
    type: "json_schema",
    json_schema: { name: "promotionImagePlan", strict: true },
  });
  expect(request.messages[1].content).toContainEqual({
    type: "image_url",
    image_url: { url: input.image },
  });
  expect(promotionImagePlanPrompt(inputPlan)).toContain("기본은 1장");
  expect(promotionImagePlanSchema.safeParse({ summary: "없음", images: [] }).success).toBe(false);
  fetcher.mockImplementation(async () =>
    response({ ...plan(1), images: [{ ...plan(1).images[0], sourceIndex: 2 }] }),
  );
  expect((await planPromotionImages(inputPlan, config, fetcher)).ok).toBe(false);
});
it("plans through Claude's supported schema and rejects more than three images before generation", async () => {
  const config = {
    ...env,
    ANTHROPIC_API_KEY: "test-key",
    LLM_ANTHROPIC_MODEL: "claude-sonnet-5-5",
  };
  const inputPlan = {
    images: [input.image],
    topic: input.topic,
    name: "",
    area: "",
    post: "공간 소개",
  };
  let output = plan(2);
  const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (JSON.stringify(body.output_config.format.schema).includes('"maxItems"'))
      return Response.json({ error: { message: "Unsupported array constraint" } }, { status: 400 });
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify(output) }],
    });
  });
  expect(await planPromotionImages(inputPlan, config, fetcher)).toEqual({
    ok: true,
    value: output,
  });
  output = plan(4);
  expect((await planPromotionImages(inputPlan, config, fetcher)).ok).toBe(false);
  expect(requestPromotionImage).not.toHaveBeenCalled();
});
it("does not automatically retry failed planning or resume a persisted billable request on reload", async () => {
  const { ctx, flow, render: baseRender } = setup();
  vi.mocked(requestPromotionImagePlan).mockResolvedValue({ ok: false, error: "계획 응답 실패" });
  const render = () => {
    baseRender();
    mountPromotionImages(ctx, render);
  };
  render();
  await waitFor(() => expect(flow.promotionImages?.phase).toBe("error"));
  render();
  render();
  expect(requestPromotionImagePlan).toHaveBeenCalledTimes(1);
  expect(requestPromotionImage).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("계획 응답 실패");
  expect(promotionPublishMedia(flow, ctx.brief).photos).toEqual([]);
  const restored = setup();
  restored.flow.promotionImages = {
    key: promotionImageKey(restored.ctx.brief),
    count: 2,
    mode: "ai",
    phase: "generating",
    plan: plan(2),
    cards: [],
  };
  restored.render();
  mountPromotionImages(restored.ctx, restored.render);
  expect(restored.flow.promotionImages.phase).toBe("error");
  expect(requestPromotionImage).not.toHaveBeenCalled();
  expect(requestPromotionImagePlan).toHaveBeenCalledTimes(1);
});
it("never starts automatic generation for examples or fallback text", () => {
  for (const example of [true, false]) {
    const { ctx, render } = setup();
    ctx.example = example;
    ctx.auto = false;
    render();
    mountPromotionImages(ctx, render);
  }
  expect(requestPromotionImagePlan).not.toHaveBeenCalled();
  expect(requestPromotionImage).not.toHaveBeenCalled();
});
it("uses the LLM-selected reference photo and title rather than rotating through inputs", async () => {
  const { ctx, flow, act } = setup();
  ctx.brief.photos.push({ ...brief.photos[0]!, id: "second", src: "data:image/jpeg;base64,dHdv" });
  const planned = plan(1);
  planned.images[0]!.sourceIndex = 1;
  vi.mocked(requestPromotionImagePlan).mockResolvedValue({ ok: true, value: planned });
  await act("promoGenerate");
  expect(loadMediaImage).toHaveBeenNthCalledWith(3, ctx.brief.photos[1]!.src);
  expect(flow.promotionImages?.cards[0]?.title).toBe(planned.images[0]!.title);
  expect(requestPromotionImage).toHaveBeenCalledTimes(1);
});
it("recovers a completed persisted set without a false interruption or new provider calls", () => {
  const { ctx, flow, render } = setup();
  flow.promotionImages = {
    key: promotionImageKey(ctx.brief),
    count: 1,
    plan: plan(1),
    mode: "ai",
    phase: "generating",
    cards: [{ id: "completed", slot: 0, src: brief.photos[0]!.src, title: "완성", selected: true }],
  };
  render();
  mountPromotionImages(ctx, render);
  expect(flow.promotionImages.phase).toBe("ready");
  expect(flow.promotionImages.error).toBeUndefined();
  expect(requestPromotionImagePlan).not.toHaveBeenCalled();
  expect(requestPromotionImage).not.toHaveBeenCalled();
});
it("does not charge when the initial progress marker cannot be saved", async () => {
  const { ctx, flow, persist, act } = setup();
  persist.mockReturnValue(false);
  await act("promoGenerate");
  expect(flow.promotionImages?.phase).toBe("error");
  expect(flow.promotionImages?.error).toContain("저장하지 못했어요");
  mountPromotionImages(ctx, () => {});
  expect(requestPromotionImagePlan).not.toHaveBeenCalled();
  expect(requestPromotionImage).not.toHaveBeenCalled();
});


it("plans from five source photos and can choose the fifth while keeping output to three", async () => {
  const planned = plan(1);
  planned.images[0]!.sourceIndex = 4;
  const fetcher = vi.fn().mockResolvedValue(Response.json({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(planned) } }],
  }));
  const result = await planPromotionImages({ images: Array(5).fill(input.image), topic: input.topic,
    name: "", area: "", post: "사진 소개" },
    { ...env, LLM_DEFAULT_PROVIDER: "openai", LLM_OPENAI_MODEL: "test" }, fetcher);
  expect(result).toEqual({ ok: true, value: planned });
  expect(promotionImagePlanSchema.safeParse(plan(4)).success).toBe(false);
});
