import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { MediaBrief } from "../majungmul/media";
import { shortsImageSchema } from "../lib/ai/shorts-contracts";

const mocks = vi.hoisted(() => ({
  speech: vi.fn(),
  image: vi.fn(),
  script: vi.fn(),
  record: vi.fn(),
  prepareAudio: vi.fn(),
  closeAudio: vi.fn(),
  video: vi.fn(),
  poll: vi.fn(),
  provider: vi.fn(),
  download: vi.fn(),
  member: vi.fn(),
  saveFile: vi.fn(),
  config: vi.fn(),
  shortsConfig: vi.fn(),
  charge: vi.fn(),
  begin: vi.fn(),
  cacheCompletion: vi.fn(),
  readCompletion: vi.fn(),
  markCompletion: vi.fn(),
  scopeKey: (scope: { owner: string; briefKey: string; mode: string; recoveryId?: string }) => JSON.stringify([scope.owner, scope.recoveryId || scope.briefKey, scope.mode]),
  completions: new Map<string, unknown>(),
}));
vi.mock("../majungmul/shorts-completion-cache", () => ({
  cacheShortsCompletion: mocks.cacheCompletion,
  readShortsCompletion: mocks.readCompletion,
  markShortsCompletionSettled: mocks.markCompletion,
}));
vi.mock("../lib/member-media-client", () => ({
  mediaAccount: mocks.member,
  uploadMemberFile: mocks.saveFile,
}));
vi.mock("../majungmul/member-media-library", () => ({ refreshMemberMediaLibrary: vi.fn() }));
vi.mock("../majungmul/shorts-video", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../majungmul/shorts-video")>()),
  cacheShortsVideo: mocks.download,
}));
vi.mock("../lib/ai/client", () => ({
  aiRequestHeaders: () => new URLSearchParams(location.search).get("mode") === "guest" ? { "x-majungmul-mode": "guest" } : {},
  getAiConfiguration: () => mocks.config(),
  resolveAiProvider: () => "anthropic",
  createAiSample: (provider: string) => {
    mocks.provider(provider);
    return { json: mocks.script };
  },
}));
vi.mock("../lib/ai/shorts-functions", () => ({
  getShortsConfiguration: () => mocks.shortsConfig(),
  requestShortsImage: mocks.image,
  requestShortsSpeech: mocks.speech,
  requestShortsVideo: mocks.video,
  checkShortsVideo: mocks.poll,
  chargeFinishedShorts: mocks.charge,
  beginShortsCompletion: mocks.begin,
}));
vi.mock("../majungmul/media", () => ({
  loadMediaImage: async () => ({ width: 720, height: 720 }),
  videoMimeType: () => "video/mp4",
}));
vi.mock("../majungmul/shorts-renderer", () => ({
  paintShortsFrame: () => {},
  shortsTimeline: () => [],
  recordReferenceShorts: mocks.record,
  prepareShortsAudio: mocks.prepareAudio,
  holdShortsScreen: async () => false,
  releaseShortsScreen: () => {},
  shortsScreenHeld: () => false,
  shortsWakeLockSupported: () => false,
}));
const brief = {
  name: "온기카페",
  area: "성수동",
  hours: "10–21",
  topic: "유자 라떼",
  menus: ["유자 라떼"],
  captions: "",
  photos: [
    { id: "a", src: "/a.jpg", caption: "유자 라떼", example: false },
    { id: "b", src: "/b.jpg", caption: "카페 내부", example: false },
  ],
};
const script = {
  title: "성수동의 오후",
  accent: "유자 라떼",
  scenes: Array.from({ length: 3 }, () => ({
    narration: "따뜻한 유자 라떼 한 잔 어때요?",
    visual: "음료가 있는 창가 사진을 보여준다",
    photoIndex: 0,
  })),
};
beforeEach(() => {
  localStorage.clear();
  window.history.pushState({}, "", "/");
  mocks.config.mockReset().mockResolvedValue({
    defaultProvider: "anthropic",
    providers: [
      { id: "anthropic", configured: true },
      { id: "openai", configured: true },
    ],
  });
  mocks.shortsConfig.mockReset().mockResolvedValue({
    image: true,
    speech: true,
    video: true,
    videoResolution: "480p",
  });
  mocks.member.mockReset().mockReturnValue(null);
  mocks.completions.clear();
  mocks.cacheCompletion.mockReset().mockImplementation(async (scope, value) => { mocks.completions.set(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string }), { ...value, settled: false }); });
  mocks.readCompletion.mockReset().mockImplementation(async scope => mocks.completions.get(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string })) || null);
  mocks.markCompletion.mockReset().mockImplementation(async scope => {
    const value = mocks.completions.get(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string }));
    if (value) mocks.completions.set(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string }), { ...value as object, settled: true });
  });
  mocks.charge.mockReset().mockResolvedValue({ ok: true });
  mocks.begin.mockReset().mockImplementation(async ({ data }) => ({ ok: true, requestId: data.requestId }));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    if (String(input).includes("/api/free/quota")) {
      return Response.json({ ok: true, quota: { shortsRemaining: 2, shortsLimit: 2 } });
    }
    if (String(input).includes("/api/points")) {
      return new Response(JSON.stringify({ ok: true, points: { balance: 1000, cost: 100, after: 900 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("{}", { status: 404 });
  });
  mocks.saveFile.mockReset().mockResolvedValue({ id: "stored-file" });
  vi.resetModules();
  mocks.closeAudio.mockReset().mockResolvedValue(undefined);
  mocks.prepareAudio
    .mockReset()
    .mockImplementation(async () => ({ state: "running", close: mocks.closeAudio }));
  mocks.image
    .mockReset()
    .mockResolvedValue({ ok: true, value: { image: "data:image/jpeg;base64,AAAA" } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");
  mocks.script.mockReset().mockImplementation(async () => structuredClone(script));
  mocks.provider.mockReset();
  mocks.download.mockReset().mockResolvedValue("blob:completed-scene");
  mocks.video.mockReset().mockImplementation(async ({ data }) => ({
    ok: true,
    value: { ticket: `ticket-${data.requestId}` },
  }));
  mocks.poll.mockReset().mockResolvedValue({
    ok: true,
    value: { state: "ready", url: "https://replicate.delivery/video.mp4" },
  });
  mocks.speech.mockReset().mockResolvedValue({
    ok: true,
    value: { audio: "data:audio/wav;base64,AAAA", transcript: "테스트" },
  });
  mocks.record.mockReset().mockResolvedValue({ blob: new Blob(["video"]), extension: "mp4" });
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL() {
        return "blob:shorts";
      }
      static override revokeObjectURL() {}
    },
  );
});
afterEach(async () => {
  (await import("../majungmul/shorts-studio")).clearShortsStudio();
  window.history.pushState({}, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function setup(input: MediaBrief = brief) {
  const studio = await import("../majungmul/shorts-studio");
  const render = () => {
    document.body.innerHTML = studio.shortsStudioHtml(input);
    studio.mountShortsStudio(render);
  };
  render();
  await studio.handleShortsAction("shortsSettings", "", render, vi.fn());
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLButtonElement>('[data-act="shortsGenerate"]')?.disabled === false ||
      !!studio.shortsStudioSnapshot().resultUrl,
    ).toBe(true),
  );
  return {
    studio,
    render,
    act: (a: string, v = "") => studio.handleShortsAction(a, v, render, vi.fn()),
  };
}
describe("one-click shorts generation", () => {
  it("only offers a completed video for its source brief and signed-in owner", async () => {
    const { act, studio } = await setup();
    await act("shortsGenerate");
    expect(studio.completedShorts(brief)?.blob).toBeInstanceOf(Blob);
    expect(studio.completedShorts({ ...brief, topic: "다른 주제" })).toBeNull();
    mocks.member.mockReturnValue("another-owner");
    expect(studio.completedShorts(brief)).toBeNull();
  });
  it("offers two 15-second modes and preserves each finished result across toggles", async () => {
    const { act } = await setup();
    expect(document.querySelectorAll('[data-act="shortsMode"]')).toHaveLength(2);
    await act("shortsGenerate");
    await act("shortsMode", "video");
    expect(document.querySelector('[data-act="shortsProvider"]')).toBeNull();
    expect(document.querySelector('[data-act="shortsImages"]')).toBeNull();
    await act("shortsGenerate");
    expect(mocks.provider.mock.calls.map(([id]) => id)).toEqual(["anthropic", "openai"]);
    expect(mocks.video).toHaveBeenCalledTimes(3);
    expect(mocks.speech).toHaveBeenCalledTimes(6);
    expect(mocks.image).toHaveBeenCalledTimes(3);
    expect(mocks.record.mock.calls[1]![0]).toMatchObject({ mode: "video", narrated: true });
    expect(mocks.record.mock.calls[1]![0].assets.every((a: { video: string }) => a.video)).toBe(
      true,
    );
    expect(document.querySelector("a[download]")?.getAttribute("download")).toBe(
      "온기카페-영상쇼츠-15초.mp4",
    );
    await act("shortsMode", "narration");
    expect(document.querySelector("a[download]")?.getAttribute("download")).toBe(
      "온기카페-내레이션쇼츠-15초.mp4",
    );
    await act("shortsMode", "video");
    expect(document.querySelector("a[download]")?.getAttribute("download")).toBe(
      "온기카페-영상쇼츠-15초.mp4",
    );
    expect(mocks.record).toHaveBeenCalledTimes(2);
  });
  it("resumes the same accepted video after a polling error without submitting another paid job", async () => {
    const { act } = await setup();
    await act("shortsMode", "video");
    mocks.poll.mockResolvedValueOnce({ ok: false, error: "조회 연결 오류" });
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledOnce();
    expect(mocks.record).not.toHaveBeenCalled();
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledTimes(3);
    expect(mocks.poll.mock.calls[0]![0].data.ticket).toBe(mocks.poll.mock.calls[1]![0].data.ticket);
    expect(mocks.image).not.toHaveBeenCalled();
    expect(mocks.record).toHaveBeenCalledOnce();
  });
  it("keeps videos when only narration changes and regenerates only a changed photo's video", async () => {
    const { act } = await setup();
    await act("shortsMode", "video");
    await act("shortsGenerate");
    const text = document.querySelector<HTMLTextAreaElement>('[data-shorts-line="0"]')!;
    text.value = "고즈넉한 공간에서 쉬어가세요.";
    text.dispatchEvent(new Event("change"));
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledTimes(3);
    expect(mocks.speech).toHaveBeenCalledTimes(4);
    const photo = document.querySelector<HTMLSelectElement>('[data-shorts-photo="1"]')!;
    photo.value = "1";
    photo.dispatchEvent(new Event("change"));
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledTimes(4);
    expect(mocks.speech).toHaveBeenCalledTimes(4);
  });
  it("retries only the download after a completed video cannot be fetched", async () => {
    const { act, studio } = await setup();
    await act("shortsMode", "video");
    mocks.download.mockRejectedValueOnce(new Error("영상 다운로드 실패"));
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledOnce();
    expect(mocks.record).not.toHaveBeenCalled();
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledTimes(3);
    expect(mocks.download).toHaveBeenCalledTimes(4);
    expect(
      mocks.record.mock.calls[0]![0].assets.every((asset: { video: string }) =>
        asset.video.startsWith("blob:"),
      ),
    ).toBe(true);
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    studio.clearShortsStudio();
    expect(revoke).toHaveBeenCalledWith("blob:completed-scene");
  });
  it("waits for explicit retry after a failed video and never exports a still-photo substitute", async () => {
    const { act } = await setup();
    await act("shortsMode", "video");
    mocks.poll.mockResolvedValueOnce({
      ok: true,
      value: { state: "failed", error: "영상 생성 실패" },
    });
    await act("shortsGenerate");
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledOnce();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(document.querySelector('[data-act="shortsRetryVideo"]')).not.toBeNull();
    await act("shortsRetryVideo", "0");
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledTimes(4);
    expect(mocks.record).toHaveBeenCalledOnce();
  });
  it("retains the accepted receipt when cancelled during video submission", async () => {
    const { act } = await setup();
    await act("shortsMode", "video");
    let finish: (v: unknown) => void = () => {};
    mocks.video.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = act("shortsGenerate");
    await vi.waitFor(() => expect(mocks.video).toHaveBeenCalledOnce());
    await act("shortsCancel");
    finish({ ok: true, value: { ticket: "accepted-before-cancel" } });
    await pending;
    expect(mocks.record).not.toHaveBeenCalled();
    await act("shortsGenerate");
    expect(mocks.video).toHaveBeenCalledTimes(3);
    expect(mocks.poll.mock.calls[0]![0].data.ticket).toBe("accepted-before-cancel");
  });
  it("completes guest shorts with empty store facts through the image API validator", async () => {
    const guest = { ...brief, name: "", area: "", hours: "", menus: [] };
    mocks.image.mockImplementation(async ({ data }) => {
      shortsImageSchema.parse(data);
      return { ok: true, value: { image: "data:image/jpeg;base64,AAAA" } };
    });
    const { act } = await setup(guest);
    await act("shortsGenerate");
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(mocks.image).toHaveBeenCalledTimes(3);
    expect(mocks.image.mock.calls[0]![0].data.facts.name).toBe("");
    expect(mocks.speech).toHaveBeenCalledTimes(3);
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(mocks.record.mock.calls[0]![0].name).toBe("");
    expect(document.querySelector("a[download]")?.getAttribute("download")).toBe(
      "홍보-내레이션쇼츠-15초.mp4",
    );
  });
  it("unlocks audio on the initial click and completes script, images, speech and video in one action", async () => {
    const { act } = await setup();
    expect(
      document.querySelector(
        '[data-act="shortsScript"], [data-act="shortsPrepare"], [data-act="shortsRecord"]',
      ),
    ).toBeNull();
    expect(document.querySelector(".shorts-editor")).toBeNull();
    await act("shortsStyle", "visit");
    await act("shortsGenerate");
    expect(mocks.prepareAudio.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.script.mock.invocationCallOrder[0]!,
    );
    expect(mocks.script.mock.calls[0]![0]).toContain("대본 스타일: 방문 유도");
    expect(mocks.image).toHaveBeenCalledTimes(3);
    expect(mocks.speech).toHaveBeenCalledTimes(3);
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(mocks.record.mock.calls[0]![1].audioContext.close).toBe(mocks.closeAudio);
    expect(mocks.closeAudio).toHaveBeenCalledOnce();
    expect(document.querySelector("a[download]")?.getAttribute("download")).toBe(
      "온기카페-내레이션쇼츠-15초.mp4",
    );
    expect(document.querySelector<HTMLDetailsElement>(".shorts-editor")?.open).toBe(false);
  });
  it("keeps completed audio after failure and resumes through export without redoing the script", async () => {
    const { act } = await setup();
    await act("shortsImages", "photos");
    mocks.speech
      .mockResolvedValueOnce({
        ok: true,
        value: { audio: "data:audio/wav;base64,AAAA", transcript: "테스트" },
      })
      .mockResolvedValueOnce({ ok: false, error: "일시적인 오류" });
    await act("shortsGenerate");
    expect(mocks.speech).toHaveBeenCalledTimes(2);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("2번 음성");
    expect(document.querySelector('[data-act="shortsGenerate"]')?.textContent).toBe(
      "이어서 쇼츠 생성",
    );
    await act("shortsGenerate");
    expect(mocks.script).toHaveBeenCalledOnce();
    expect(mocks.speech).toHaveBeenCalledTimes(4);
    expect(mocks.record).toHaveBeenCalledOnce();
  });
  it("hides the ready preview when a scene image fails and offers continue", async () => {
    const { act } = await setup();
    mocks.image.mockResolvedValueOnce({
      ok: false,
      error: "OpenAI 잔액·사용 한도를 확인하고 다시 시도해 주세요.",
    });
    await act("shortsGenerate");
    expect(document.body.textContent).toContain("쇼츠를 다 만들지 못했어요");
    expect(document.body.textContent).not.toContain("쇼츠가 준비됐어요");
    expect(document.body.textContent).not.toContain("잔액");
    expect(document.querySelector("canvas, video.shorts-output")).toBeNull();
    expect(document.querySelector('[data-act="shortsGenerate"]')?.textContent).toBe("이어서 만들기");
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.charge).not.toHaveBeenCalled();
  });
  it("ignores duplicate generation clicks and does not restore late results after navigation", async () => {
    const { act, studio } = await setup();
    let finish: (v: unknown) => void = () => {};
    mocks.script.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = act("shortsGenerate");
    await vi.waitFor(() => expect(mocks.script).toHaveBeenCalledOnce());
    await act("shortsGenerate");
    expect(mocks.prepareAudio).toHaveBeenCalledOnce();
    studio.clearShortsStudio();
    finish(structuredClone(script));
    await pending;
    expect(mocks.speech).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.closeAudio).toHaveBeenCalled();
    expect(studio.shortsStudioHtml({ ...brief, name: "다른 가게" })).not.toContain(
      "data-shorts-line",
    );
  });
  it("reuses paid voice clips after changing a photo and rejects an empty title", async () => {
    const { act } = await setup();
    await act("shortsImages", "photos");
    await act("shortsGenerate");
    const photo = document.querySelector<HTMLSelectElement>('[data-shorts-photo="0"]')!;
    photo.value = "1";
    photo.dispatchEvent(new Event("change"));
    await act("shortsGenerate");
    expect(mocks.speech).toHaveBeenCalledTimes(3);
    expect(mocks.record.mock.calls[1]![0].assets[0].image).toBe("/b.jpg");
    const title = document.querySelector<HTMLInputElement>('[data-shorts-title="title"]')!;
    title.value = "";
    title.dispatchEvent(new Event("change"));
    await act("shortsGenerate");
    expect(mocks.record).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("제목은 18자");
    expect(document.querySelector<HTMLDetailsElement>(".shorts-editor")?.open).toBe(true);
  });
  it("allows original photos and captions with no image or speech generation", async () => {
    const { act } = await setup();
    await act("shortsImages", "photos");
    await act("shortsVoice", "none");
    await act("shortsGenerate");
    expect(mocks.image).not.toHaveBeenCalled();
    expect(mocks.speech).not.toHaveBeenCalled();
    expect(mocks.record.mock.calls[0]![0].narrated).toBe(false);
  });
  it("stops before paid requests when audio activation fails", async () => {
    const { act } = await setup();
    mocks.prepareAudio.mockRejectedValueOnce(new Error("음성을 시작하지 못했어요."));
    await act("shortsGenerate");
    expect(mocks.script).not.toHaveBeenCalled();
    expect(mocks.image).not.toHaveBeenCalled();
    expect(mocks.speech).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("음성을 시작하지");
  });
  it("automatically saves a member's finished short without changing guest behavior", async () => {
    mocks.member.mockReturnValue("fixture-member");
    const { act } = await setup();
    await act("shortsGenerate");
    await vi.waitFor(() => expect(document.body.textContent).toContain("내 자료함에 저장했어요"));
    expect(mocks.saveFile).toHaveBeenCalledTimes(1);
    expect(mocks.saveFile.mock.calls[0]![1]).toMatchObject({
      role: "video",
      mode: "narration",
      duration: 15,
      sourceIds: ["a", "b"],
    });
    expect(mocks.saveFile.mock.calls[0]![2]).toBe("fixture-member");
  });
  it("retries only storage with the same request ID after a save failure", async () => {
    mocks.member.mockReturnValue("fixture-member");
    mocks.saveFile.mockRejectedValueOnce(new Error("저장 연결 실패"));
    const { act } = await setup();
    await act("shortsGenerate");
    await vi.waitFor(() => expect(document.body.textContent).toContain("자료함 저장 다시 시도"));
    const requestId = mocks.saveFile.mock.calls[0]![1].requestId;
    await act("shortsSave");
    expect(mocks.saveFile.mock.calls[1]![1].requestId).toBe(requestId);
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.script).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("내 자료함에 저장했어요");
  });
});


it("carries current registered store details into both modes and invalidates old scripts when details change", async () => {
  const input = { ...brief, storeInfo: "유자 라떼 5,500원 · 말투: 다정한 존댓말 · 쓰지 말 것: 최고" };
  const { act, render } = await setup(input);
  await act("shortsGenerate");
  await act("shortsMode", "video");
  await act("shortsGenerate");
  for (const [prompt] of mocks.script.mock.calls) {
    expect(prompt).toContain(input.storeInfo);
    expect(prompt).toContain(brief.photos[0]!.caption);
  }
  input.storeInfo = "유자 라떼 6,000원 · 말투: 깔끔한 존댓말";
  render();
  await act("shortsGenerate");
  expect(mocks.script).toHaveBeenCalledTimes(3);
  expect(mocks.script.mock.calls[2]![0]).toContain(input.storeInfo);
  expect(mocks.script.mock.calls[2]![0]).not.toContain("5,500원");
});

it("does not call server AI when example mode generates a short", async () => {
  window.history.pushState({}, "", "/?mode=example");
  const studio = await import("../majungmul/shorts-studio");
  const render = () => {
    document.body.innerHTML = studio.shortsStudioHtml(brief);
    studio.mountShortsStudio(render);
  };
  render();
  expect(document.querySelector<HTMLButtonElement>('[data-act="shortsGenerate"]')?.disabled).toBe(false);
  expect(document.body.textContent?.split("예시 가게는 준비된 샘플만 보여요.").length).toBe(2);
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  await studio.handleShortsAction("shortsGenerate", "", render, vi.fn());
  expect(mocks.config).not.toHaveBeenCalled();
  expect(mocks.shortsConfig).not.toHaveBeenCalled();
  expect(mocks.provider).not.toHaveBeenCalled();
  expect(mocks.script).not.toHaveBeenCalled();
  expect(mocks.image).not.toHaveBeenCalled();
  expect(mocks.speech).not.toHaveBeenCalled();
  expect(mocks.video).not.toHaveBeenCalled();
  expect(mocks.poll).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "예시 화면에서는 쇼츠를 만들지 않아요. 회원가입하면 쇼츠 2편을 무료로 만들어 볼 수 있어요.",
  );
  expect(document.body.textContent).not.toContain("/media/demo/shorts-narration.mp4");
  expect(document.querySelector('[data-act="nav"][data-v="signup"]')?.textContent).toContain("회원가입");
  expect(consoleError.mock.calls.some((call) => String(call[0]).includes("/media/demo/shorts-narration.mp4"))).toBe(
    true,
  );
  consoleError.mockRestore();
});


describe("finished shorts billing", () => {
  it.each(["script", "image", "speech", "render"])("does not charge when the %s stage fails", async (stage) => {
    mocks.member.mockReturnValue("fixture-member");
    const { act } = await setup();
    const target = { script: mocks.script, image: mocks.image, speech: mocks.speech, render: mocks.record }[stage]!;
    target.mockRejectedValueOnce(new Error("generation failed"));
    await act("shortsGenerate");
    expect(mocks.charge).not.toHaveBeenCalled();
  });

  it("retries settlement with the same receipt and completed video after a lost response", async () => {
    mocks.member.mockReturnValue("fixture-member");
    mocks.charge.mockRejectedValueOnce(new Error("completion response lost"));
    const { act, studio } = await setup();
    await act("shortsGenerate");
    expect(mocks.record).toHaveBeenCalledOnce();
    await act("shortsGenerate");
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(mocks.script).toHaveBeenCalledOnce();
    expect(mocks.charge).toHaveBeenCalledTimes(2);
    expect(mocks.charge.mock.calls[0]![0]).toEqual(mocks.charge.mock.calls[1]![0]);
    expect(mocks.charge.mock.calls[0]![0]).toMatchObject({ data: { requestId: expect.any(String) } });
    expect(studio.completedShorts(brief)).not.toBeNull();
  });

  it("keeps an already completed video when cancellation arrives during settlement", async () => {
    mocks.member.mockReturnValue("fixture-member");
    let finish!: (value: unknown) => void;
    mocks.charge.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { act, studio } = await setup();
    const pending = act("shortsGenerate");
    await vi.waitFor(() => expect(mocks.charge).toHaveBeenCalledOnce());
    await act("shortsCancel");
    finish({ ok: true });
    await pending;
    expect(studio.completedShorts(brief)).not.toBeNull();
    expect(mocks.charge).toHaveBeenCalledOnce();
  });

  it("does not charge an attempt after its signed-in account changes", async () => {
    mocks.member.mockReturnValue("fixture-member");
    let finish!: (value: unknown) => void;
    mocks.record.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { act } = await setup();
    const pending = act("shortsGenerate");
    await vi.waitFor(() => expect(mocks.record).toHaveBeenCalledOnce());
    mocks.member.mockReturnValue("different-member");
    finish({ blob: new Blob(["video"]), extension: "mp4" });
    await pending;
    expect(mocks.charge).not.toHaveBeenCalled();
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });

  it("preserves the last completed video when another attempt fails", async () => {
    mocks.member.mockReturnValue("fixture-member");
    const { act, studio } = await setup();
    await act("shortsGenerate");
    const completed = studio.completedShorts(brief);
    mocks.record.mockRejectedValueOnce(new Error("render failed"));
    await act("shortsGenerate");
    expect(studio.completedShorts(brief)).toBe(completed);
    expect(mocks.charge).toHaveBeenCalledOnce();
  });

  it("does not settle an empty recording", async () => {
    mocks.member.mockReturnValue("fixture-member");
    const { act, studio } = await setup();
    mocks.record.mockResolvedValueOnce({ blob: new Blob([]), extension: "mp4" });
    await act("shortsGenerate");
    expect(mocks.charge).not.toHaveBeenCalled();
    expect(studio.completedShorts(brief)).toBeNull();
  });
});


it.each(["member", "guest"])("keeps %s completion retry available at zero balance without another render", async (caller) => {
  if (caller === "member") mocks.member.mockReturnValue("fixture-member");
  else window.history.pushState({}, "", "/?mode=guest");
  const { act, studio } = await setup();
  mocks.charge.mockImplementationOnce(async () => {
    vi.stubGlobal("fetch", async () => Response.json({ ok: true, points: { balance: 0, cost: 1 }, quota: { shortsRemaining: 0, shortsLimit: 2 } }));
    throw new Error("response lost");
  });
  await act("shortsGenerate");
  await vi.waitFor(() => expect(studio.shortsStudioSnapshot().shortsLeft).toBe(0));
  // The settlement retry is allowed even if a quota refresh sees the committed charge.
  expect(document.querySelector<HTMLButtonElement>('[data-act="shortsGenerate"]')?.disabled).toBe(false);
  await act("shortsGenerate");
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.begin).toHaveBeenCalledOnce();
  expect(mocks.charge).toHaveBeenCalledTimes(2);
  expect(studio.completedShorts(brief)).not.toBeNull();
});

it.each([
  ["member", "script"], ["member", "image"], ["member", "speech"], ["member", "render"],
  ["guest", "script"], ["guest", "image"], ["guest", "speech"], ["guest", "render"],
])("does not charge %s cancellation during %s", async (caller, stage) => {
  if (caller === "member") mocks.member.mockReturnValue("fixture-member");
  else window.history.pushState({}, "", "/?mode=guest");
  const { act, studio } = await setup();
  let finish!: (value: unknown) => void;
  const target = { script: mocks.script, image: mocks.image, speech: mocks.speech, render: mocks.record }[stage]!;
  target.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const pending = act("shortsGenerate");
  await vi.waitFor(() => expect(target).toHaveBeenCalledOnce());
  await act("shortsCancel");
  finish(stage === "script" ? structuredClone(script) : stage === "render" ? { blob: new Blob(["video"]), extension: "mp4" } : { ok: true, value: { image: "image", audio: "audio" } });
  await pending;
  expect(mocks.charge).not.toHaveBeenCalled();
  expect(studio.completedShorts(brief)).toBeNull();
});

it("saves a completed member video if navigation changes during settlement", async () => {
  mocks.member.mockReturnValue("fixture-member");
  let finish!: (value: unknown) => void;
  mocks.charge.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { act, studio } = await setup();
  const pending = act("shortsGenerate");
  await vi.waitFor(() => expect(studio.shortsStudioSnapshot().finalizing).toBe(true));
  studio.clearShortsStudio();
  finish({ ok: true });
  await pending;
  expect(mocks.saveFile).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(studio.completedShorts(brief)).not.toBeNull());
});


it.each(["narration", "video"])("keeps every %s RPC in free mode when a member account remains", async mode => {
  window.history.pushState({}, "", "/?mode=guest");
  mocks.member.mockReturnValue("member-still-signed-in");
  const { act, studio } = await setup();
  if (mode === "video") await act("shortsMode", "video");
  await act("shortsGenerate");
  const calls = [mocks.begin, mocks.speech, mocks.charge, ...(mode === "video" ? [mocks.video, mocks.poll] : [mocks.image])];
  for (const call of calls) {
    expect(call).toHaveBeenCalled();
    for (const [request] of call.mock.calls) expect(request.headers).toEqual({ "x-majungmul-mode": "guest" });
  }
  expect(studio.completedShorts(brief)).not.toBeNull();
  expect(mocks.begin.mock.calls[0]![0].data.accountId).toBeNull();
  expect(mocks.saveFile).not.toHaveBeenCalled();
});


it("does not charge until the completed blob and receipt are durably saved", async () => {
  mocks.member.mockReturnValue("fixture-member");
  const { act, studio } = await setup();
  mocks.cacheCompletion.mockRejectedValueOnce(new Error("storage unavailable"));
  await act("shortsGenerate");
  expect(mocks.cacheCompletion).toHaveBeenCalledOnce();
  expect(mocks.charge).not.toHaveBeenCalled();
  expect(studio.shortsStudioSnapshot().completionPending).toBe(true);
  await act("shortsGenerate");
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.charge).toHaveBeenCalledOnce();
});

it.each(["navigation", "reload"])("recovers the saved receipt after a lost charge response and %s", async reset => {
  mocks.member.mockReturnValue("fixture-member");
  const first = await setup();
  mocks.charge.mockRejectedValueOnce(new Error("committed response lost"));
  await first.act("shortsGenerate");
  const request = mocks.charge.mock.calls[0]![0];
  first.studio.clearShortsStudio();
  if (reset === "reload") vi.resetModules();
  const recovered = await setup();
  await recovered.act("shortsGenerate");
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.begin).toHaveBeenCalledOnce();
  expect(mocks.charge.mock.calls[1]![0]).toEqual(request);
  expect(recovered.studio.completedShorts(brief)).not.toBeNull();
});

it("does not restore a member's saved completion into another account", async () => {
  mocks.member.mockReturnValue("fixture-member");
  const first = await setup();
  mocks.charge.mockRejectedValueOnce(new Error("committed response lost"));
  await first.act("shortsGenerate");
  first.studio.clearShortsStudio();
  mocks.member.mockReturnValue("another-member");
  const next = await setup();
  expect(next.studio.shortsStudioSnapshot().completionPending).toBe(false);
  expect(next.studio.completedShorts(brief)).toBeNull();
});

it("can cancel a new generation while an older completion response is still in flight", async () => {
  mocks.member.mockReturnValue("fixture-member");
  let settle!: (value: unknown) => void;
  mocks.charge.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
  const first = await setup();
  const oldAttempt = first.act("shortsGenerate");
  await vi.waitFor(() => expect(mocks.charge).toHaveBeenCalledOnce());
  first.studio.clearShortsStudio();
  let rendered!: (value: unknown) => void;
  mocks.record.mockImplementationOnce(() => new Promise(resolve => { rendered = resolve; }));
  const next = await setup({ ...brief, topic: "새 주제" });
  const newAttempt = next.act("shortsGenerate");
  await vi.waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2));
  await next.act("shortsCancel");
  rendered({ blob: new Blob(["video"]), extension: "mp4" });
  await newAttempt;
  expect(mocks.charge).toHaveBeenCalledOnce();
  settle({ ok: true });
  await oldAttempt;
});


it("recovers the same material receipt after its signed image URL changes on reload", async () => {
  mocks.member.mockReturnValue("fixture-member");
  const first = await setup({ ...brief, photos: brief.photos.map(photo => ({ ...photo, src: `${photo.src}?signature=old` })) });
  mocks.charge.mockRejectedValueOnce(new Error("response lost"));
  await first.act("shortsGenerate");
  first.studio.clearShortsStudio();
  const recovered = await setup({ ...brief, photos: brief.photos.map(photo => ({ ...photo, src: `${photo.src}?signature=new` })) });
  await recovered.act("shortsGenerate");
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.charge.mock.calls[1]![0]).toEqual(mocks.charge.mock.calls[0]![0]);
});


it.each(["account", "brief"])("does not resume an old generation click after %s changes during cache recovery", async changed => {
  mocks.member.mockReturnValue("fixture-member");
  const input = { ...brief };
  const { act, studio, render } = await setup(input);
  studio.clearShortsStudio();
  let finish!: (value: unknown) => void;
  mocks.readCompletion.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render();
  const pending = act("shortsGenerate");
  await vi.waitFor(() => expect(typeof finish).toBe("function"));
  if (changed === "account") mocks.member.mockReturnValue("another-member");
  else input.topic = "다른 주제";
  render();
  await vi.waitFor(() => expect(studio.shortsStudioSnapshot().shortsLeft).not.toBeNull());
  finish(null);
  await pending;
  expect(mocks.begin).not.toHaveBeenCalled();
  expect(mocks.script).not.toHaveBeenCalled();
  expect(mocks.charge).not.toHaveBeenCalled();
});


it("retries an unavailable cache read without starting a fresh video", async () => {
  mocks.member.mockReturnValue("fixture-member");
  const { act, studio, render } = await setup();
  studio.clearShortsStudio();
  mocks.readCompletion.mockRejectedValueOnce(new Error("saved completion unavailable"));
  render();
  await vi.waitFor(() => expect(studio.shortsStudioSnapshot().recoveryError).toBe(true));
  await act("shortsRestore");
  expect(studio.shortsStudioSnapshot().recoveryError).toBe(false);
  expect(mocks.begin).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
  expect(mocks.charge).not.toHaveBeenCalled();
});


it.each([false, true])("recovers a flow's charged receipt after store edits without publishing a stale video (photos removed: %s)", async photosRemoved => {
  mocks.member.mockReturnValue("fixture-member");
  const input = { ...brief, recoveryId: "flow-123", storeInfo: "매일 10시 · 라떼 5,000원" };
  const first = await setup(input);
  mocks.charge.mockRejectedValueOnce(new Error("committed response lost"));
  await first.act("shortsGenerate");
  const request = mocks.charge.mock.calls[0]![0];
  first.studio.clearShortsStudio();
  const changed = { ...input, photos: photosRemoved ? [] : input.photos, hours: "11–22", storeInfo: "매일 11시 · 라떼 6,000원 · 금지: 최고" };
  const recovered = await setup(changed);
  await recovered.act("shortsGenerate");
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.charge.mock.calls[1]![0]).toEqual(request);
  expect(recovered.studio.shortsStudioSnapshot()).toMatchObject({ resultStale: true, resultUrl: "blob:shorts", completionPending: false });
  expect(recovered.studio.completedShorts(changed)).toBeNull();
  expect(mocks.saveFile).toHaveBeenCalledOnce();
});

it("previews caption choices, keeps them per flow and mode, and renders the selected preset", async () => {
  const input = { ...brief, recoveryId: "caption-preview" };
  const { act, studio } = await setup(input);
  await act("shortsCaption", "bold");
  expect(document.querySelector('[data-act="shortsCaption"][data-v="bold"]')?.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector('[data-caption-preview="bold"]')?.textContent).toContain("자막");
  await act("shortsMode", "video");
  expect(studio.shortsStudioSnapshot().captionPreset).toBe("basic");
  await act("shortsMode", "narration");
  await act("shortsGenerate");
  expect(mocks.record.mock.calls[0]?.[0].captionPreset).toBe("bold");
  studio.clearShortsStudio();
  await setup(input);
  expect(studio.shortsStudioSnapshot().captionPreset).toBe("bold");
  studio.clearShortsStudio();
  await setup({ ...input, recoveryId: "another-flow" });
  expect(studio.shortsStudioSnapshot().captionPreset).toBe("basic");
});

function serverFixture() {
  mocks.member.mockReturnValue("server-fixture");
  mocks.shortsConfig.mockResolvedValue({ image: true, speech: true, video: true, serverRender: true });
  const http = globalThis.fetch;
  const requests: { action: string; id: string; input?: Record<string, unknown> }[] = [];
  let ready = false;
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url) !== "/api/shorts/video") return http(url, init);
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    if (body.action === "result") return new Response("video", { headers: { "content-type": "video/mp4" } });
    if (body.action === "cancel") return Response.json({ state: "cancelled", stage: "취소했어요" });
    return Response.json({ state: ready ? "ready" : "running", stage: "서버에서 만드는 중", script });
  });
  return { requests, complete() { ready = true; } };
}
it("reconnects after navigation without a second render, saves before charging, and never uses browser recording", async () => {
  const server = serverFixture();
  const input = { ...brief, recoveryId: "server-recovery" };
  const first = await setup(input);
  await first.act("shortsCaption", "soft");
  const making = first.act("shortsGenerate");
  await vi.waitFor(() => expect(first.studio.shortsStudioSnapshot().background).toBe(true));
  expect(server.requests[0]?.input).toMatchObject({ captionPreset: "soft", provider: "anthropic", mode: "narration" });
  first.studio.clearShortsStudio();
  await making;
  expect(mocks.charge).not.toHaveBeenCalled();
  server.complete();
  vi.resetModules();
  const next = await setup(input);
  await vi.waitFor(() => expect(next.studio.completedShorts(input)).not.toBeNull());
  expect(server.requests.map(r => r.action)).toEqual(["start", "status", "result"]);
  expect(server.requests.every(r => r.id === mocks.begin.mock.calls[0]![0].data.requestId)).toBe(true);
  expect(mocks.record).not.toHaveBeenCalled();
  expect(mocks.script).not.toHaveBeenCalled();
  expect(mocks.prepareAudio).not.toHaveBeenCalled();
  expect(mocks.cacheCompletion.mock.invocationCallOrder[0]).toBeLessThan(mocks.charge.mock.invocationCallOrder[0]!);
});
it("sends an explicit cancellation to the server and never charges that job", async () => {
  const server = serverFixture();
  const { act, studio } = await setup({ ...brief, recoveryId: "cancel-server" });
  const making = act("shortsGenerate");
  await vi.waitFor(() => expect(studio.shortsStudioSnapshot().background).toBe(true));
  await act("shortsCancel");
  await making;
  expect(server.requests.map(r => r.action)).toEqual(["start", "cancel"]);
  expect(mocks.charge).not.toHaveBeenCalled();
});

it.each(["cache", "charge"])("reuses server output after a lost %s acknowledgement without duplicate billing", async phase => {
  const server = serverFixture();
  server.complete();
  const { act, studio } = await setup({ ...brief, recoveryId: "ack-" + phase });
  const failing = phase === "cache" ? mocks.cacheCompletion : mocks.charge;
  failing.mockRejectedValueOnce(new Error("lost"));
  await act("shortsGenerate");
  expect(studio.shortsStudioSnapshot().completionPending).toBe(true);
  expect(mocks.charge).toHaveBeenCalledTimes(phase === "cache" ? 0 : 1);
  await act("shortsGenerate");
  expect(server.requests.map(r => r.action)).toEqual(["start", "result"]);
  expect(mocks.charge.mock.calls.every(([data]) => data.data.requestId === server.requests[0]!.id)).toBe(true);
  expect(studio.shortsStudioSnapshot().resultUrl).toBeTruthy();
});

it("does not resume or charge another member's detached job", async () => {
  const server = serverFixture();
  const input = { ...brief, recoveryId: "server-owners" };
  const first = await setup(input);
  const making = first.act("shortsGenerate");
  await vi.waitFor(() => expect(first.studio.shortsStudioSnapshot().background).toBe(true));
  first.studio.clearShortsStudio();
  await making;
  server.complete();
  mocks.member.mockReturnValue("another-member");
  const next = await setup(input);
  expect(next.studio.completedShorts(input)).toBeNull();
  expect(server.requests.map(r => r.action)).toEqual(["start"]);
  expect(mocks.charge).not.toHaveBeenCalled();
});

it("reports a lost server cancellation instead of asserting that the server stopped", async () => {
  serverFixture();
  const http = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url) === "/api/shorts/video" && JSON.parse(String(init?.body)).action === "cancel") throw new Error("offline");
    return http(url, init);
  });
  const { studio, act } = await setup({ ...brief, recoveryId: "cancel-offline" });
  const making = act("shortsGenerate");
  await vi.waitFor(() => expect(studio.shortsStudioSnapshot().background).toBe(true));
  await act("shortsCancel");
  await making;
  expect(studio.shortsStudioSnapshot().error).toContain("취소 여부");
  expect(mocks.charge).not.toHaveBeenCalled();
});

it('completed video-mode output should reappear after a fresh module reload', async () => {
  const server = serverFixture();
  server.complete();
  const input = { ...brief, recoveryId: 'audit-video-complete-reload' };
  const first = await setup(input);
  await first.act('shortsMode', 'video');
  await first.act('shortsMusic', 'none');
  await first.act('shortsGenerate');
  expect(first.studio.completedShorts(input)).not.toBeNull();
  expect(mocks.charge).toHaveBeenCalledTimes(1);
  first.studio.clearShortsStudio();
  vi.resetModules();
  const next = await setup(input);
  await vi.waitFor(() => expect(next.studio.shortsStudioSnapshot().restoringCompletion).toBe(false));
  expect(next.studio.shortsStudioSnapshot().mode).toBe('video');
  expect(next.studio.completedShorts(input)).not.toBeNull();
  expect(mocks.charge).toHaveBeenCalledTimes(1);
  expect(server.requests.map(request => request.action)).toEqual(['start', 'result']);
});

it('lost settlement in video mode should remain recoverable on reload', async () => {
  const server = serverFixture();
  server.complete();
  const input = { ...brief, recoveryId: 'audit-video-pending-reload' };
  const first = await setup(input);
  await first.act('shortsMode', 'video');
  await first.act('shortsMusic', 'none');
  mocks.charge.mockRejectedValueOnce(new Error('ack lost after commit'));
  await first.act('shortsGenerate');
  expect(first.studio.shortsStudioSnapshot().completionPending).toBe(true);
  first.studio.clearShortsStudio();
  vi.resetModules();
  const next = await setup(input);
  await vi.waitFor(() => expect(next.studio.shortsStudioSnapshot().restoringCompletion).toBe(false));
  expect(next.studio.shortsStudioSnapshot()).toMatchObject({ mode: 'video', completionPending: true });
  await next.act('shortsGenerate');
  expect(next.studio.completedShorts(input)).not.toBeNull();
  expect(mocks.charge.mock.calls[1]![0]).toEqual(mocks.charge.mock.calls[0]![0]);
  expect(server.requests.map(request => request.action)).toEqual(['start', 'result']);
});

it('settings changes after an ambiguous server start must preserve the running receipt', async () => {
  serverFixture();
  const http = globalThis.fetch;
  const requests: {action:string;id:string}[] = [];
  vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url) !== '/api/shorts/video') return http(url, init);
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    // The real server has accepted the first start, but its response is lost.
    if (body.action === 'start') throw new TypeError('response lost after server acceptance');
    return Response.json({state:'running',stage:'서버에서 만드는 중',script});
  });
  const input = { ...brief, recoveryId: 'audit-settings-orphan' };
  const first = await setup(input);
  await first.act('shortsVoice', 'none');
  await first.act('shortsMusic', 'none');
  await first.act('shortsGenerate');
  const keys = () => Array.from({length:localStorage.length}, (_,i) => localStorage.key(i)!).filter(k => k.startsWith('mj-shorts-job:'));
  expect(keys()).toHaveLength(1);
  await first.act('shortsCaption', 'soft');
  expect(first.studio.shortsStudioSnapshot().captionPreset).toBe('basic');
  expect(keys(), 'caption selection forgot a job that remains active on the server').toHaveLength(1);
});

it('a running video-mode job resumes in video mode on reload', async () => {
  const server=serverFixture();
  const input={...brief,recoveryId:'audit-running-video-control'};
  const first=await setup(input);
  await first.act('shortsMode','video');
  await first.act('shortsMusic','none');
  const making=first.act('shortsGenerate');
  await vi.waitFor(() => expect(first.studio.shortsStudioSnapshot().background).toBe(true));
  first.studio.clearShortsStudio();
  await making;
  server.complete();
  vi.resetModules();
  const next=await setup(input);
  await vi.waitFor(() => expect(next.studio.completedShorts(input)).not.toBeNull());
  expect(next.studio.shortsStudioSnapshot().mode).toBe('video');
  expect(server.requests.map(r=>r.action)).toEqual(['start','status','result']);
  expect(mocks.charge).toHaveBeenCalledTimes(1);
});

it("can regenerate a recovered video with the video provider after reload", async () => {
  const server = serverFixture();
  server.complete();
  const input = { ...brief, recoveryId: "video-settings-after-reload" };
  const first = await setup(input);
  await first.act("shortsMode", "video");
  await first.act("shortsGenerate");
  first.studio.clearShortsStudio();
  vi.resetModules();
  const next = await setup(input);
  expect(next.studio.shortsStudioSnapshot().mode).toBe("video");
  await next.act("shortsCaption", "soft");
  await next.act("shortsGenerate");
  expect(next.studio.shortsStudioSnapshot().error).toBe("");
  expect(server.requests.filter(request => request.action === "start")).toHaveLength(2);
  expect(server.requests.at(-2)?.input).toMatchObject({ mode: "video", provider: "openai", captionPreset: "soft" });
});

it("prioritizes an unacknowledged video over an older completed narration on reload", async () => {
  const server = serverFixture();
  server.complete();
  const input = { ...brief, recoveryId: "two-mode-completions" };
  const first = await setup(input);
  await first.act("shortsGenerate");
  await first.act("shortsMode", "video");
  mocks.charge.mockRejectedValueOnce(new Error("ack lost"));
  await first.act("shortsGenerate");
  const receipt = mocks.charge.mock.calls[1]![0];
  first.studio.clearShortsStudio();
  vi.resetModules();
  const next = await setup(input);
  expect(next.studio.shortsStudioSnapshot()).toMatchObject({ mode: "video", completionPending: true });
  await next.act("shortsGenerate");
  expect(mocks.charge.mock.calls[2]![0]).toEqual(receipt);
  expect(server.requests.filter(request => request.action === "start")).toHaveLength(2);
  expect(next.studio.completedShorts(input)).not.toBeNull();
});

it("does not restore a completed or unsettled video to a different owner", async () => {
  const server = serverFixture();
  server.complete();
  const input = { ...brief, recoveryId: "video-completion-owners" };
  const first = await setup(input);
  await first.act("shortsMode", "video");
  mocks.charge.mockRejectedValueOnce(new Error("ack lost"));
  await first.act("shortsGenerate");
  first.studio.clearShortsStudio();
  vi.resetModules();
  mocks.member.mockReturnValue("another-member");
  const next = await setup(input);
  expect(next.studio.shortsStudioSnapshot()).toMatchObject({ completionPending: false, resultUrl: "" });
  expect(mocks.charge).toHaveBeenCalledOnce();
  expect(server.requests.map(request => request.action)).toEqual(["start", "result"]);
});

it("unlocks settings and starts again when the server explicitly did not accept the first attempt", async () => {
  const server = serverFixture();
  server.complete();
  const http = globalThis.fetch;
  let rejected = false;
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url) === "/api/shorts/video" && !rejected) {
      rejected = true;
      return Response.json({ error: "서버 합성을 준비하지 못했어요.", code: "SHORTS_NOT_ACCEPTED" }, { status: 503 });
    }
    return http(url, init);
  });
  const input = { ...brief, recoveryId: "renderer-unavailable-settings" };
  const { act, studio } = await setup(input);
  await act("shortsGenerate");
  expect(studio.shortsStudioSnapshot()).toMatchObject({ error: "서버 합성을 준비하지 못했어요.", serverRecoveryPending: false });
  await act("shortsCaption", "soft");
  expect(studio.shortsStudioSnapshot().captionPreset).toBe("soft");
  await act("shortsGenerate");
  expect(studio.completedShorts(input)).not.toBeNull();
  expect(server.requests.map(request => request.action)).toEqual(["start", "result"]);
  expect(server.requests[0]?.input).toMatchObject({ captionPreset: "soft" });
  expect(mocks.charge).toHaveBeenCalledOnce();
});
