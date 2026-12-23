// @vitest-environment node
import { expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runShortsPipeline } from "./shorts-pipeline";
import type { RenderWork } from "./shorts-jobs";

const mocks = vi.hoisted(() => ({
  script: vi.fn(),
  image: vi.fn(),
  speech: vi.fn(),
  encode: vi.fn(),
  guard: vi.fn(async (_request, _options, run) => run()),
  video: vi.fn(),
  poll: vi.fn(),
  download: vi.fn(),
}));
vi.mock("./ai-guard", () => ({ guardAiCall: mocks.guard }));
vi.mock("./shorts-encoder", () => ({ encodeShorts: mocks.encode }));
vi.mock("@/lib/ai/service.server", () => ({ generateJson: mocks.script }));
vi.mock("@/lib/ai/shorts-service.server", () => ({
  generateShortsImage: mocks.image,
  generateShortsSpeech: mocks.speech,
}));
vi.mock("@/lib/ai/replicate-shorts.server", () => ({
  submitShortsVideo: mocks.video,
  pollShortsVideo: mocks.poll,
  downloadShortsVideo: mocks.download,
}));
const script = {
  title: "오늘의 한 잔",
  accent: "유자 라떼",
  scenes: Array.from({ length: 3 }, () => ({
    narration: "따뜻한 유자 라떼 한 잔 어때요?",
    visual: "카페 내부를 보여준다",
    photoIndex: 0,
  })),
};
it.each(["narration", "video"] as const)(
  "keeps every paid %s stage on the server and reuses checkpoints after encoding fails",
  async (mode) => {
    vi.clearAllMocks();
    mocks.script.mockResolvedValue({ ok: true, json: JSON.stringify(script) });
    mocks.image.mockResolvedValue({ ok: true, value: { image: "image" } });
    mocks.speech.mockResolvedValue({ ok: true, value: { audio: "audio" } });
    mocks.video.mockResolvedValue({ ok: true, value: { ticket: "signed-receipt" } });
    mocks.poll.mockResolvedValue({ ok: true, value: { state: "ready", url: "ignored" } });
    mocks.download.mockImplementation(async () => new Response("clip"));
    mocks.encode.mockRejectedValueOnce(new Error("interrupted")).mockResolvedValue(undefined);
    const job: RenderWork = {
      input: {
        facts: { name: "온기", area: "성수", hours: "", menus: [], topic: "라떼" },
        photos: [{ image: "image", caption: "테스트" }],
        mode,
        voice: "marin",
        music: "bright",
        captionPreset: "soft",
        style: "story",
        provider: "openai",
        useAiImages: true,
        storeInfo: "수요일 휴무",
      },
      dir: mkdtempSync(join(tmpdir(), "mj-pipeline-")),
      request: new Request("https://app.test/"),
      signal: new AbortController().signal,
      update: vi.fn(),
    };
    try {
      await expect(runShortsPipeline(job)).rejects.toThrow("interrupted");
      expect(await runShortsPipeline(job)).toEqual(script);
      expect(mocks.script).toHaveBeenCalledOnce();
      expect(mocks.script.mock.calls[0]![0].prompt).toContain("수요일 휴무");
      expect(mocks.guard).toHaveBeenCalledTimes(7);
      expect(mocks.speech).toHaveBeenCalledTimes(3);
      expect(mocks.image).toHaveBeenCalledTimes(mode === "video" ? 0 : 3);
      expect(mocks.video).toHaveBeenCalledTimes(mode === "video" ? 3 : 0);
      expect(mocks.encode).toHaveBeenCalledTimes(2);
      expect(mocks.encode.mock.calls[1]![1]).toMatchObject({
        mode,
        narrated: true,
        captionPreset: "soft",
      });
    } finally {
      rmSync(job.dir, { recursive: true, force: true });
    }
  },
);

it("checks access even when edited script and photo-only settings require no provider calls", async () => {
  vi.clearAllMocks();
  mocks.guard.mockResolvedValueOnce({ ok: false, error: "사용할 수 없어요." });
  const dir = mkdtempSync(join(tmpdir(), "mj-pipeline-"));
  try {
    await expect(
      runShortsPipeline({
        input: {
          facts: { name: "온기", area: "성수", hours: "", menus: [], topic: "라떼" },
          photos: [{ image: "image", caption: "테스트" }],
          mode: "narration",
          voice: "none",
          music: "none",
          captionPreset: "soft",
          style: "story",
          provider: "openai",
          useAiImages: false,
          storeInfo: "",
          script,
        },
        dir,
        request: new Request("https://app.test/"),
        signal: new AbortController().signal,
        update: vi.fn(),
      }),
    ).rejects.toThrow("사용할 수 없어요.");
    expect(mocks.encode).not.toHaveBeenCalled();
    expect(mocks.script).not.toHaveBeenCalled();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it.each([429, 402, 503, "network"] as const)(
  "retries only a confirmed rejection after the second video submission encounters %s",
  async (failure) => {
    vi.clearAllMocks();
    const { createReplicateShortsService } = await vi.importActual<
      typeof import("@/lib/ai/replicate-shorts.server")
    >("@/lib/ai/replicate-shorts.server");
    const service = createReplicateShortsService();
    const env = { LLM_ENABLED: "true", REPLICATE_API_KEY: "fixture-key" };
    const accepted = () => Response.json({ id: "abc123abc123abc123abc123ab" });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(accepted());
    if (failure === "network") fetcher.mockRejectedValueOnce(new TypeError("connection lost"));
    else fetcher.mockResolvedValueOnce(new Response(null, { status: failure }));
    fetcher.mockImplementation(async () => accepted());
    mocks.video.mockImplementation((data) => service.submit(data, env, fetcher));
    const scenes = script.scenes.map((scene, i) => ({ ...scene, visual: "camera motion " + i }));
    mocks.script.mockResolvedValue({ ok: true, json: JSON.stringify({ ...script, scenes }) });
    mocks.speech.mockResolvedValue({ ok: true, value: { audio: "audio" } });
    mocks.poll.mockResolvedValue({ ok: true, value: { state: "ready", url: "ignored" } });
    mocks.download.mockImplementation(async () => new Response("clip"));
    mocks.encode.mockResolvedValue(undefined);
    const job: RenderWork = {
      input: {
        facts: { name: "온기", area: "성수", hours: "", menus: [], topic: "라떼" },
        photos: [{ image: "data:image/jpeg;base64,AAAA", caption: "테스트" }],
        mode: "video",
        voice: "marin",
        music: "none",
        captionPreset: "basic",
        style: "story",
        provider: "openai",
        useAiImages: false,
        storeInfo: "",
      },
      dir: mkdtempSync(join(tmpdir(), "mj-submit-")),
      request: new Request("https://app.test/"),
      signal: new AbortController().signal,
      update: vi.fn(),
    };
    try {
      await expect(runShortsPipeline(job)).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(mocks.speech).toHaveBeenCalledOnce();
      if (failure === 429 || failure === 402) {
        await expect(runShortsPipeline(job)).resolves.toEqual({ ...script, scenes });
        expect(mocks.video.mock.calls.map(([input]) => input.visual)).toEqual([
          "camera motion 0",
          "camera motion 1",
          "camera motion 1",
          "camera motion 2",
        ]);
        expect(fetcher).toHaveBeenCalledTimes(4);
        expect(mocks.speech).toHaveBeenCalledTimes(3);
        expect(mocks.encode).toHaveBeenCalledOnce();
      } else {
        await expect(runShortsPipeline(job)).rejects.toThrow("중복 요청");
        expect(mocks.video).toHaveBeenCalledTimes(2);
        expect(fetcher).toHaveBeenCalledTimes(2);
        expect(mocks.encode).not.toHaveBeenCalled();
      }
      expect(mocks.script).toHaveBeenCalledOnce();
    } finally {
      rmSync(job.dir, { recursive: true, force: true });
    }
  },
);
