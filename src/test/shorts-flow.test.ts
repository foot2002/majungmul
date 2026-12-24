import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { SHELL_HTML } from "@/majungmul/shell";

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
  charge: vi.fn(),
  config: vi.fn(),
  script: vi.fn(),
  scopeKey: (scope: { owner: string; briefKey: string; mode: string; recoveryId?: string }) => JSON.stringify([scope.owner, scope.recoveryId || scope.briefKey, scope.mode]),
  completions: new Map<string, object>(),
}));
vi.mock("@/majungmul/shorts-completion-cache", () => ({
  cacheShortsCompletion: async (scope: unknown, value: object) => { mocks.completions.set(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string }), { ...value, settled: false }); },
  readShortsCompletion: async (scope: unknown) => mocks.completions.get(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string })) || null,
  markShortsCompletionSettled: async (scope: unknown) => {
    const value = mocks.completions.get(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string }));
    if (value) mocks.completions.set(mocks.scopeKey(scope as { owner: string; briefKey: string; mode: string; recoveryId?: string }), { ...value, settled: true });
  },
}));
vi.mock("@/lib/ai/client", () => ({
  aiRequestHeaders: () => new URLSearchParams(location.search).get("mode") === "guest" ? { "x-majungmul-mode": "guest" } : {},
  getAiConfiguration: mocks.config,
  resolveAiProvider: () => "openai",
  createAiSample: () => ({ json: mocks.script }),
  saveAiPreference: vi.fn(),
}));
vi.mock("@/lib/ai/shorts-functions", () => ({
  getShortsConfiguration: async () => ({
    image: true,
    speech: true,
    video: true,
    videoResolution: "480p",
  }),
  requestShortsImage: async () => ({ ok: true, value: { image: "data:image/jpeg;base64,AAAA" } }),
  requestShortsSpeech: async () => ({
    ok: true,
    value: { audio: "data:audio/wav;base64,AAAA", transcript: "테스트 음성" },
  }),
  requestShortsVideo: async () => ({ ok: true, value: { ticket: "test-ticket" } }),
  checkShortsVideo: async () => ({
    ok: true,
    value: { state: "ready", url: "https://example.com/scene.mp4" },
  }),
  chargeFinishedShorts: mocks.charge,
  beginShortsCompletion: async ({ data }: { data: { requestId: string } }) => ({ ok: true, requestId: data.requestId }),
}));
vi.mock("@/majungmul/shorts-video", async (original) => ({
  ...(await original<typeof import("@/majungmul/shorts-video")>()),
  cacheShortsVideo: async () => "blob:scene",
}));
vi.mock("@/majungmul/media", async (original) => ({
  ...(await original<typeof import("@/majungmul/media")>()),
  loadMediaImage: async () => ({ width: 720, height: 1280 }),
  videoMimeType: () => "video/mp4",
}));
vi.mock("@/majungmul/shorts-renderer", () => ({
  paintShortsFrame: vi.fn(),
  shortsTimeline: () => [],
  prepareShortsAudio: async () => ({ state: "running", close: async () => {} }),
  recordReferenceShorts: mocks.record,
  holdShortsScreen: async () => false,
  releaseShortsScreen: () => {},
  shortsScreenHeld: () => false,
  shortsWakeLockSupported: () => false,
}));

const key = "8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c";
const el = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const recording = () => ({
  blob: new Blob(["test-video"], { type: "video/mp4" }),
  extension: "mp4",
});
let removeListeners = () => {};
let left = 2;
let completeRecording: (value: ReturnType<typeof recording>) => void;

beforeEach(() => {
  vi.resetModules();
  left = 2;
  mocks.completions.clear();
  window.history.replaceState(null, "", "/?mode=guest");
  mocks.config.mockReset().mockResolvedValue({
    environment: "dev",
    defaultProvider: "openai",
    providers: [{ id: "openai", configured: true, label: "ChatGPT" }],
  });
  mocks.script.mockReset().mockResolvedValue({
    title: "오늘의 한 잔",
    accent: "유자 라떼",
    scenes: Array.from({ length: 3 }, () => ({
      narration: "따뜻한 유자 라떼 한 잔 어때요?",
      visual: "사진 속 음료를 가까이 보여준다",
      photoIndex: 0,
    })),
  });
  mocks.charge.mockReset().mockResolvedValue({ ok: true });
  mocks.record.mockReset().mockImplementation(
    (_project, options) =>
      new Promise((resolve, reject) => {
        completeRecording = resolve;
        options.signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) =>
      String(url).includes("/api/free/quota")
        ? Response.json({
            ok: true,
            quota: { used: 1, limit: 10, remaining: 9, shortsRemaining: left, shortsLimit: 2 },
          })
        : Response.json({ ok: false }, { status: 503 }),
    ),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL() {
        return "blob:finished-shorts";
      }
      static override revokeObjectURL() {}
    },
  );
  localStorage.setItem("mj_free_key", key);
  const drafts = Object.fromEntries(
    ["blog", "insta", "threads", "facebook", "shorts"].map((channel) => [
      channel,
      { title: "유자 라떼", body: "사진 속 따뜻한 한 잔을 소개해요." },
    ]),
  );
  localStorage.setItem(
    `gk2-free:${key}:state`,
    JSON.stringify({
      profile: {
        industry: "cafe",
        name: "테스트 가게",
        area: "동네",
        hours: "매일 10:00–21:00",
        menu: [],
        strengths: [],
        tone: "warm",
        banned: [],
        fields: {},
        extra: {},
      },
      draftFlow: {
        stage: "review",
        createStep: 3,
        tab: "shorts",
        topic: "유자 라떼",
        drafts,
        orig: drafts,
        photoMat: "photo",
        mats: ["photo"],
        selected: ["insta"],
        generatedBy: "ChatGPT",
      },
    }),
  );
  localStorage.setItem(
    `gk2-free:${key}:mats`,
    JSON.stringify({
      photo: {
        id: "photo",
        src: "photo",
        thumb: "data:image/jpeg;base64,AAAA",
        summary: "따뜻한 유자 라떼",
        status: "ready",
        storePhoto: true,
        at: Date.now(),
      },
    }),
  );
  const docEvents = vi.spyOn(document, "addEventListener");
  const windowEvents = vi.spyOn(window, "addEventListener");
  removeListeners = () => {
    docEvents.mock.calls.forEach(([type, listener, options]) =>
      document.removeEventListener(type, listener, options),
    );
    windowEvents.mock.calls.forEach(([type, listener, options]) =>
      window.removeEventListener(type, listener, options),
    );
  };
});

afterEach(async () => {
  const studio = await import("@/majungmul/shorts-studio");
  studio.clearShortsStudio();
  const publishing = await import("@/majungmul/official-publish");
  publishing.resetOfficialPublish();
  removeListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

async function openSettings(mode = "narration") {
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  const studio = await import("@/majungmul/shorts-studio");
  await waitFor(() => expect(studio.shortsStudioSnapshot().shortsLeft).toBe(left));
  fireEvent.click(el(`[data-act=shortsMode][data-v=${mode}]`));
  await waitFor(() => expect(studio.shortsStudioSnapshot().mode).toBe(mode));
  fireEvent.click(el("[data-act=v2Shorts][data-v=settings]"));
  await waitFor(() => expect(el("[data-act=shortsGenerate]")).toBeInTheDocument());
  return studio;
}

it.each([
  ["facebook_no_pages", /Facebook 페이지.*선택/],
  ["facebook_permissions_missing", /설정 수정.*게시 권한/],
])("shows the recovery action after OAuth returns %s", async (reason, message) => {
  window.history.replaceState(null, "", `/?mode=guest&sns_error=${reason}`);
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await waitFor(() => expect(document.body.textContent).toMatch(message));
  expect(window.location.search).toBe("?mode=guest");
});

async function startRecording() {
  fireEvent.click(el("[data-act=shortsGenerate]"));
  const studio = await import("@/majungmul/shorts-studio");
  await waitFor(() =>
    expect(mocks.record, JSON.stringify(studio.shortsStudioSnapshot())).toHaveBeenCalled(),
  );
  expect(el("[data-act=shortsCancel]")).toBeInTheDocument();
  expect(document.body.textContent).toContain("쇼츠를 만들고 있어요");
}

async function expectDone() {
  await waitFor(() =>
    expect(el('video[aria-label="완성된 쇼츠"]')).toHaveAttribute("src", "blob:finished-shorts"),
  );
  expect(document.body.textContent).toContain("쇼츠가 준비됐어요");
  expect(el("[data-act=v2Shorts][data-v=use]")).toBeInTheDocument();
  expect(document.querySelector("[data-act=shortsGenerate]")).toBeNull();
}

it.each(["narration", "video"])(
  "shows the completed %s video after settings and progress, without another generation",
  async (mode) => {
    const studio = await openSettings(mode);
    await startRecording();
    completeRecording(recording());
    await expectDone();
    expect(studio.completedShorts()?.blob).toBeInstanceOf(Blob);
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(mocks.charge).toHaveBeenCalledOnce();
    fireEvent.click(el("[data-act=v2Shorts][data-v=use]"));
    await waitFor(() => expect(document.body.textContent).toContain("어떤 사진을 올릴까요?"));
    expect(studio.completedShorts()).not.toBeNull();
    expect(mocks.record).toHaveBeenCalledOnce();
  },
);

it.each(["instagram", "threads", "facebook", "youtube"] as const)(
  'uploads the completed MP4 to %s after "use this shorts" without a second media selection',
  async (platform) => {
    await openSettings();
    await startRecording();
    const finished = recording();
    completeRecording(finished);
    await expectDone();
    const previousFetch = globalThis.fetch;
    const requests: { action: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input, init = {}) => {
        const url = new URL(String(input), window.location.origin);
        if (url.pathname !== "/api/sns/official")
          return previousFetch(input, init);
        const action = url.searchParams.get("action")!;
        requests.push({ action, init });
        if (action === "media")
          return Response.json({ id: "completed-shorts-upload" });
        if (action === "publish")
          return Response.json({
            id: "completed-shorts-job",
            requestId: JSON.parse(String(init.body)).requestId,
            platform,
            status: "queued",
            message: "게시 대기",
            createdAt: 1,
            updatedAt: 1,
          });
        return Response.json({
          configured: true,
          connected: true,
          accounts: [{ id: "my-account", name: "내 계정" }],
          selectedAccountId: "my-account",
          jobs: [],
        });
      }),
    );
    fireEvent.click(el("[data-act=v2Shorts][data-v=use]"));
    await waitFor(() =>
      expect(el("[data-act=createStep][data-v='4']")).toBeInTheDocument(),
    );
    fireEvent.click(el("[data-act=createStep][data-v='4']"));
    const channel =
      platform === "instagram"
        ? "insta"
        : platform === "youtube"
          ? "shorts"
          : platform;
    await waitFor(() =>
      expect(el(`[data-act=v2Channel][data-v=${channel}]`)).toBeInTheDocument(),
    );
    fireEvent.click(el(`[data-act=v2Channel][data-v=${channel}]`));
    await waitFor(() =>
      expect(el("[data-official=mode][data-v=generated]")).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
    if (platform === "youtube") {
      await waitFor(() =>
        expect(el("[data-official=kids][data-v=false]")).not.toBeDisabled(),
      );
      fireEvent.click(el("[data-official=kids][data-v=false]"));
      fireEvent.click(el("[data-official=altered][data-v=true]"));
    }

    const { publishOfficialSelected } =
      await import("@/majungmul/official-publish");
    await publishOfficialSelected([platform]);
    const uploads = requests.filter((request) => request.action === "media");
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.init.body).toBe(finished.blob);
    expect(uploads[0]!.init.headers).toEqual({ "Content-Type": "video/mp4" });
    expect(
      JSON.parse(
        String(
          requests.find((request) => request.action === "publish")!.init.body,
        ),
      ),
    ).toMatchObject({ mediaIds: ["completed-shorts-upload"] });
    expect(mocks.record).toHaveBeenCalledOnce();
  },
);

it("keeps the selected video while its upload is still pending", async () => {
  await openSettings();
  await startRecording();
  completeRecording(recording());
  await expectDone();
  const previousFetch = globalThis.fetch;
  let finishUpload: (value: Response) => void = () => {};
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), window.location.origin);
      if (url.pathname !== "/api/sns/official")
        return previousFetch(input, init);
      const action = url.searchParams.get("action")!;
      requests.push(action);
      if (action === "media")
        return new Promise<Response>((resolve) => {
          finishUpload = resolve;
        });
      if (action === "publish")
        return Response.json({
          id: "pending-upload-job",
          requestId: JSON.parse(String(init.body)).requestId,
          platform: "instagram",
          status: "queued",
          message: "게시 대기",
          createdAt: 1,
          updatedAt: 1,
        });
      return Response.json({
        configured: true,
        connected: true,
        accounts: [{ id: "my-account", name: "내 계정" }],
        selectedAccountId: "my-account",
        jobs: [],
      });
    }),
  );
  fireEvent.click(el("[data-act=v2Shorts][data-v=use]"));
  await waitFor(() =>
    expect(el("[data-act=createStep][data-v='4']")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=createStep][data-v='4']"));
  await waitFor(() => expect(el("[data-act=approve]")).not.toBeDisabled());
  fireEvent.click(el("[data-act=approve]"));
  await waitFor(() => expect(requests).toContain("media"));
  try {
    fireEvent.click(el("[data-act=createStep][data-v='3']"));
    await waitFor(() =>
      expect(el("[data-act=v2Shorts][data-v=type]")).toBeInTheDocument(),
    );
    fireEvent.click(el("[data-act=v2Shorts][data-v=type]"));
    await waitFor(() =>
      expect(el("[data-act=v2Shorts][data-v=image]")).toBeInTheDocument(),
    );
    fireEvent.click(el("[data-act=v2Shorts][data-v=image]"));
    await waitFor(() => expect(el("#toast")).toHaveTextContent("게시 중에는"));
    const saved = JSON.parse(localStorage.getItem(`gk2-free:${key}:state`)!);
    expect(saved.draftFlow.officialMediaCache.platforms.instagram.mode).toBe(
      "generated",
    );
    expect(saved.draftFlow.shortsChosen).toBe(true);
  } finally {
    finishUpload(Response.json({ id: "completed-video" }));
    await waitFor(() => expect(requests).toContain("publish"));
  }
});

it('returns to photos when "skip shorts" is chosen after using a completed video', async () => {
  await openSettings();
  await startRecording();
  completeRecording(recording());
  await expectDone();
  fireEvent.click(el("[data-act=v2Shorts][data-v=use]"));
  await waitFor(() =>
    expect(el("[data-act=v2Shorts][data-v=type]")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=v2Shorts][data-v=type]"));
  await waitFor(() =>
    expect(el("[data-act=v2Shorts][data-v=image]")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=v2Shorts][data-v=image]"));
  await waitFor(() =>
    expect(el("[data-act=createStep][data-v='4']")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=createStep][data-v='4']"));
  await waitFor(() =>
    expect(el("[data-act=v2Channel][data-v=threads]")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=v2Channel][data-v=threads]"));
  await waitFor(() =>
    expect(el("[data-official=mode][data-v=photos]")).toHaveAttribute(
      "aria-checked",
      "true",
    ),
  );
  expect(el("[data-official=mode][data-v=generated]")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  const studio = await import("@/majungmul/shorts-studio");
  expect(studio.completedShorts()?.blob.size).toBeGreaterThan(0);
});

it("allows explicit settings edits after completion and shows the regenerated result", async () => {
  await openSettings();
  await startRecording();
  completeRecording(recording());
  await expectDone();
  fireEvent.click(el("[data-act=v2Shorts][data-v=settings]"));
  await waitFor(() => expect(el("[data-act=shortsGenerate]")).toBeInTheDocument());
  fireEvent.click(el("[data-act=shortsMusic][data-v=calm]"));
  await waitFor(() =>
    expect(el("[data-act=shortsMusic][data-v=calm]")).toHaveAttribute("aria-pressed", "true"),
  );
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2));
  completeRecording(recording());
  await expectDone();
  expect(mocks.charge).toHaveBeenCalledTimes(2);
});

it("shows generation failure and lets a retry reach the completed video", async () => {
  await openSettings();
  mocks.record.mockRejectedValueOnce(new Error("영상 합성 실패"));
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(document.body.textContent).toContain("쇼츠를 다 만들지 못했어요"));
  expect(mocks.charge).not.toHaveBeenCalled();
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2));
  completeRecording(recording());
  await expectDone();
});

it("shows an immediate preflight failure instead of returning silently to settings", async () => {
  left = 0;
  await openSettings();
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(document.body.textContent).toContain("쇼츠를 다 만들지 못했어요"));
  expect(mocks.record).not.toHaveBeenCalled();
  expect(mocks.charge).not.toHaveBeenCalled();
});

it("shows a cancelled attempt as unfinished without charging or showing a completed video", async () => {
  await openSettings();
  await startRecording();
  fireEvent.click(el("[data-act=shortsCancel]"));
  await waitFor(() => expect(document.body.textContent).toContain("쇼츠를 다 만들지 못했어요"));
  expect(document.querySelector('video[aria-label="완성된 쇼츠"]')).toBeNull();
  expect(mocks.charge).not.toHaveBeenCalled();
});

it.each(["making", "done"])(
  "does not resume cleared %s generation as an active job",
  async (state) => {
    const studio = await openSettings();
    await startRecording();
    if (state === "done") {
      completeRecording(recording());
      await expectDone();
    }
    fireEvent.click(el("[data-act=v2Menu]"));
    await waitFor(() => expect(el("[data-act=v2Menu]")).toHaveAttribute("aria-expanded", "true"));
    fireEvent.click(el("[data-act=v2Leave]"));
    await waitFor(() => expect(el("[data-act=v2Resume][data-v=continue]")).toBeInTheDocument());
    fireEvent.click(el("[data-act=v2Resume][data-v=continue]"));
    await waitFor(() => expect(el("[data-act=v2Resume][data-v=continue]")).toBeNull());
    await waitFor(() => expect(studio.shortsStudioSnapshot()).toMatchObject({ busy: false, restoringCompletion: false }));
    expect(document.body.textContent).not.toContain("쇼츠를 만들고 있어요");
    if (state === "done") await expectDone();
    else {
      expect(studio.shortsStudioSnapshot().resultUrl).toBe("");
      await waitFor(() => expect(el("[data-act=shortsGenerate]")).toBeInTheDocument());
    }
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(mocks.charge).toHaveBeenCalledTimes(state === "done" ? 1 : 0);
  },
);


it("recovers a charged video's lost response after leaving and resuming the flow", async () => {
  const studio = await openSettings();
  mocks.charge.mockRejectedValueOnce(new Error("completion response lost"));
  await startRecording();
  completeRecording(recording());
  await waitFor(() => expect(studio.shortsStudioSnapshot()).toMatchObject({ busy: false, completionPending: true }));
  const request = mocks.charge.mock.calls[0]![0];
  fireEvent.click(el("[data-act=v2Menu]"));
  await waitFor(() => expect(el("[data-act=v2Leave]")).toBeInTheDocument());
  fireEvent.click(el("[data-act=v2Leave]"));
  await waitFor(() => expect(el("[data-act=v2Resume][data-v=continue]")).toBeInTheDocument());
  fireEvent.click(el("[data-act=v2Resume][data-v=continue]"));
  await waitFor(() => expect(el("[data-act=shortsGenerate]")).toHaveTextContent("완료 확인 다시 시도"));
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await expectDone();
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.charge.mock.calls[1]![0]).toEqual(request);
});

it.each(['image','settings'])('failed shorts screen can navigate to %s', async target => {
  const studio=await openSettings();
  mocks.record.mockRejectedValueOnce(new Error('서버 연결을 확인하지 못했어요.'));
  fireEvent.click(el('[data-act=shortsGenerate]'));
  await waitFor(() => expect(studio.shortsStudioSnapshot().error).toBe('서버 연결을 확인하지 못했어요.'));
  expect(document.body.textContent).toContain('쇼츠를 다 만들지 못했어요');
  fireEvent.click(el(`[data-act=v2Shorts][data-v=${target}]`));
  await waitFor(() => expect(document.body.textContent).toContain(target==='image'?'어떤 사진을 올릴까요?':'이 설정으로 쇼츠 만들기'));
});


it('full app reload restores a charged video-mode completion', async () => {
  const first=await openSettings('video');
  mocks.record.mockResolvedValueOnce(recording());
  fireEvent.click(el('[data-act=shortsGenerate]'));
  await waitFor(() => expect(first.shortsStudioSnapshot().resultUrl).toBeTruthy());
  expect(mocks.charge).toHaveBeenCalledTimes(1);
  first.clearShortsStudio();
  removeListeners();
  vi.resetModules();
  document.body.innerHTML=SHELL_HTML;
  const {startMajungmul}=await import('@/majungmul/app');
  startMajungmul();
  const next=await import('@/majungmul/shorts-studio');
  await waitFor(() => expect(next.shortsStudioSnapshot().shortsLeft).toBe(left));
  await waitFor(() => expect(next.shortsStudioSnapshot().restoringCompletion).toBe(false));
  expect(next.shortsStudioSnapshot().resultUrl, JSON.stringify(next.shortsStudioSnapshot())).toBeTruthy();
});

it("shows the actual failure detail and the stage that stopped", async () => {
  const studio = await openSettings();
  mocks.record.mockRejectedValueOnce(new Error("취소 여부를 확인하지 못했어요. 다시 확인해 주세요."));
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(studio.shortsStudioSnapshot().busy).toBe(false));
  await waitFor(() => expect(document.body.textContent).toContain("취소 여부를 확인하지 못했어요. 다시 확인해 주세요."));
  expect(studio.shortsStudioSnapshot().stage).toContain("영상 합성");
  expect(document.querySelector(".mj-v2-stages .is-fail b")?.textContent).toBe("합치기");
});

it("allows leaving a settlement failure while preserving the same completed video", async () => {
  const studio = await openSettings("video");
  mocks.charge.mockRejectedValueOnce(new Error("완료 응답을 받지 못했어요"));
  mocks.record.mockResolvedValueOnce(recording());
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(studio.shortsStudioSnapshot()).toMatchObject({ busy: false, completionPending: true }));
  const receipt = mocks.charge.mock.calls[0]![0];
  fireEvent.click(el("[data-act=v2Shorts][data-v=settings]"));
  await waitFor(() => expect(el("[data-act=shortsCaption]" )).toBeDisabled());
  expect(studio.shortsStudioSnapshot().completionPending).toBe(true);
  expect(el("[data-act=shortsGenerate]")).toHaveTextContent("완료 확인 다시 시도");
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await expectDone();
  expect(mocks.record).toHaveBeenCalledOnce();
  expect(mocks.charge.mock.calls[1]![0]).toEqual(receipt);
});

it("shows a new failure even if the previous identical error was acknowledged", async () => {
  const studio = await openSettings();
  mocks.record.mockRejectedValue(new Error("다시 연결해 주세요"));
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(studio.shortsStudioSnapshot().error).toBe("다시 연결해 주세요"));
  fireEvent.click(el("[data-act=v2Shorts][data-v=settings]"));
  await waitFor(() => expect(document.body.textContent).toContain("이 설정으로 쇼츠 만들기"));
  expect(studio.shortsStudioSnapshot().errorAcknowledged).toBe(true);
  fireEvent.click(el("[data-act=shortsGenerate]"));
  await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(document.body.textContent).toContain("쇼츠를 다 만들지 못했어요"));
  expect(studio.shortsStudioSnapshot().errorAcknowledged).toBe(false);
});
