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
  mocks.charge.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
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
afterEach(() => {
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
    expect(document.querySelector<HTMLButtonElement>('[data-act="shortsGenerate"]')?.disabled).toBe(
      false,
    ),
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
