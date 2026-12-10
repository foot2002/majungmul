import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { waitFor, fireEvent } from "@testing-library/dom";
import { webcrypto } from "node:crypto";
import {
  promotionImagePrompt,
  promotionImageRequestSchema,
} from "@/lib/ai/promotion-image-contracts";
import { generatePromotionImage } from "@/lib/ai/promotion-image-service.server";
import { requestPromotionImage } from "@/lib/ai/promotion-image-functions";
import { uploadMemberFile, memberFileUrl } from "@/lib/member-media-client";
import {
  handlePromotionImageAction,
  promotionImagesHtml,
  promotionPublishMedia,
  promotionImageKey,
  serializePromotionImages,
  mountPromotionImages,
  type PromotionImageContext,
  type PromotionFlow,
} from "@/majungmul/promotion-images";
import { NaverPanel } from "@/majungmul/naver-publish";
import { SocialPanel } from "@/majungmul/social-publish";
import type { NaverClient } from "@/lib/sns/naver-client";
import type { SocialClient } from "@/lib/sns/social-client";
import type { MediaBrief } from "@/majungmul/media";

vi.mock("@/lib/ai/promotion-image-functions", () => ({
  getPromotionImageConfiguration: vi.fn(async () => ({ ready: true })),
  requestPromotionImage: vi.fn(),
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
  await act("promoCount", "2");
  vi.mocked(requestPromotionImage)
    .mockResolvedValueOnce({ ok: true, value: { image: "data:image/jpeg;base64,YQ==" } })
    .mockResolvedValueOnce({ ok: false, error: "일시 오류" });
  await act("promoGenerate");
  expect(flow.promotionImages?.cards).toHaveLength(1);
  const first = promotionPublishMedia(flow, ctx.brief).photos[0];
  expect(document.body.textContent).toContain("일시 오류");
  await act("promoGenerate");
  expect(requestPromotionImage).toHaveBeenCalledTimes(3);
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
  await act("promoCount", "2");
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
  expect(promotionPublishMedia(flow, changed).photos).toEqual([brief.photos[0]!.src]);
  const example = setup();
  example.ctx.example = true;
  await example.act("promoGenerate");
  expect(requestPromotionImage).toHaveBeenCalledTimes(2);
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
