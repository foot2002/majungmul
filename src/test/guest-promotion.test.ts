import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { getAiConfiguration, requestAiJson } from "@/lib/ai/functions";
import type { AiStatus } from "@/lib/ai/contracts";
import { SHELL_HTML } from "@/majungmul/shell";

vi.mock("@/lib/ai/functions", () => ({ getAiConfiguration: vi.fn(), requestAiJson: vi.fn() }));
vi.mock("@/majungmul/media-studio", () => ({
  clearMediaStudio: vi.fn(),
  handleMediaAction: async () => false,
  mediaStudioHtml: () => "",
  mountMediaCards: vi.fn(),
  promotionBrief: () => ({ photos: [] }),
}));

const aiStatus: AiStatus = {
  environment: "dev",
  defaultProvider: "openai",
  providers: [
    { id: "openai", label: "ChatGPT", model: "test", quickModel: "test", configured: true },
  ],
};
const drafts = Object.fromEntries(
  ["blog", "insta", "shorts", "threads", "facebook", "daangn"].map((channel) => [
    channel,
    {
      title: "사진 속 음료",
      body:
        channel === "shorts"
          ? "잔에 담긴 음료\n테이블 위 한 잔\n편하게 문의해요"
          : "잔에 담긴 음료예요.\n편하게 문의해 주세요.",
    },
  ]),
);
const promotion = (faces = false) => ({
  ok: true as const,
  provider: "openai" as const,
  model: "test",
  json: JSON.stringify({
    topic: "사진 속 음료",
    photos: [
      {
        index: 0,
        summary: "테이블 위 음료 한 잔",
        kind: "메뉴",
        storePhoto: true,
        faces,
        menu: [],
      },
    ],
    drafts,
  }),
});
const el = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
let removeListeners = () => {};

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/?mode=guest");
  vi.mocked(getAiConfiguration).mockResolvedValue(aiStatus);
  vi.mocked(requestAiJson).mockResolvedValue(promotion());
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(
    JSON.stringify(String(url).includes("/api/free/quota")
      ? { ok: true, quota: { used: 0, limit: 10, remaining: 10 } }
      : { ok: false }),
    { status: String(url).includes("/api/free/quota") ? 200 : 503,
      headers: { "content-type": "application/json" } },
  )));
  vi.stubGlobal(
    "Image",
    class {
      width = 1200;
      height = 900;
      onload: (() => void) | undefined;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:guest-photo"),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    fillRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillText: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4).fill(128),
    }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,YWJj");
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

afterEach(() => {
  removeListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  document.body.innerHTML = "";
});

async function startGuest() {
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await waitFor(() => expect(getAiConfiguration).toHaveBeenCalled());
}
async function uploadPhoto() {
  fireEvent.click(el("[data-act=openPhotoSrc]"));
  await waitFor(() => expect(el("[data-act=photoAlbum]")).toBeInTheDocument());
  fireEvent.click(el("[data-act=photoAlbum]"));
  await waitFor(() => expect(document.querySelector(".modal")).not.toBeInTheDocument());
  fireEvent.change(el("#fileLib"), {
    target: { files: [new File(["photo"], "photo.jpg", { type: "image/jpeg" })] },
  });
  await waitFor(() => expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument());
  await waitFor(() => expect(el<HTMLButtonElement>('[data-act=generate]').disabled).toBe(false));
}
async function chooseOptions() {
  fireEvent.click(el('[data-act=setFlowInd][data-v="restaurant"]'));
  await waitFor(() => expect(el('[data-act=setFlowInd][data-v="restaurant"]')).toHaveAttribute("aria-pressed", "true"));
  fireEvent.input(el("#fNote"), { target: { value: "오늘 준비한 음료를 소개해요" } });
}
async function expectReview() {
  await waitFor(() => expect(document.querySelector("#dBody")).toBeInTheDocument());
  expect(el(".prep-step.on")).toHaveTextContent("글 확인");
  expect(document.querySelector("#naver-publish-panel")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("어디에, 언제 올릴까요?");
}

it("restores a guest draft with the hidden Daangn tab to blog without restoring member data", async () => {
  localStorage.setItem("mj_free_key", "8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c");
  localStorage.setItem("gk2-state", JSON.stringify({ profile: { name: "PRIVATE_MEMBER_STORE" } }));
  localStorage.setItem(
    "gk2-free:8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c:state",
    JSON.stringify({
      profile: { industry: "", name: "", area: "", hours: "", menu: [], strengths: [], tone: "warm", banned: [], extra: {}, fields: {} },
      draftFlow: {
        stage: "review",
        tab: "daangn",
        topic: "보관한 홍보 글",
        drafts,
        orig: drafts,
        mats: [],
        selected: ["blog", "daangn"],
        generatedBy: "ChatGPT",
      },
    }),
  );
  await startGuest();
  await expectReview();
  expect(el<HTMLInputElement>("#dTitle").value).toBe("사진 속 음료");
  expect(document.querySelector("#naver-publish-panel")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("PRIVATE_MEMBER_STORE");
  expect(document.querySelector('[data-act=tab][data-v=daangn]')).toBeNull();
  expect(document.body.textContent).not.toContain("당근");
  expect(requestAiJson).not.toHaveBeenCalled();
});

it("creates guest promotion with one click and keeps saved store data private", async () => {
  const savedState = JSON.stringify({
    setupDone: true,
    example: false,
    seenLanding: true,
    profile: {
      industry: "academy",
      name: "PRIVATE_STORE_NAME",
      area: "PRIVATE_AREA",
      hours: "09:00–22:00",
      menu: [{ name: "PRIVATE_MENU", price: 77777 }],
      strengths: ["PRIVATE_STRENGTH"],
      tone: "warm",
      banned: [],
      extra: {},
      fields: {},
    },
    stories: [{ q: "PRIVATE_QUESTION", a: "PRIVATE_STORY" }],
  });
  const savedMaterials = JSON.stringify({ private: { summary: "PRIVATE_MATERIAL" } });
  localStorage.setItem("gk2-state", savedState);
  localStorage.setItem("gk2-mats", savedMaterials);
  localStorage.setItem("majungmul-ai-provider", "off");
  await startGuest();
  expect(el("h1")).toHaveTextContent("글 준비");
  expect(document.querySelector("#promotionProvider")).not.toBeInTheDocument();
  expect(document.querySelector("[data-field=name]")).not.toBeInTheDocument();
  expect(document.querySelector("[data-act=nav][data-v=store]")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/PRIVATE_|사진과 함께 사용할 기본 정보/);
  expect(el<HTMLButtonElement>("[data-act=generate]").disabled).toBe(true);
  await uploadPhoto();
  await chooseOptions();
  expect(el<HTMLButtonElement>("[data-act=generate]").disabled).toBe(false);
  expect(requestAiJson).not.toHaveBeenCalled();
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(requestAiJson).toHaveBeenCalledTimes(1);
  const request = vi.mocked(requestAiJson).mock.calls[0]![0].data;
  expect(request.task).toBe("photoPromotion");
  expect(request.provider).toBe("openai");
  expect(request.images).toEqual(["data:image/jpeg;base64,YWJj"]);
  expect(request.prompt).toContain("오늘 준비한 음료를 소개해요");
  expect(request.prompt).not.toMatch(/PRIVATE_|77777|09:00|22:00/);
  expect(el<HTMLTextAreaElement>("#dBody").value).toContain("잔에 담긴 음료예요.");
  expect(localStorage.getItem("gk2-state")).toBe(savedState);
  expect(localStorage.getItem("gk2-mats")).toBe(savedMaterials);
  expect(Object.keys(JSON.parse(localStorage.getItem(`gk2-free:${localStorage.getItem("mj_free_key")}:mats`)!))).toHaveLength(1);
});

it("waits for AI configuration after a single click and prevents duplicate generation", async () => {
  const connection = deferred<AiStatus>();
  vi.mocked(getAiConfiguration).mockReturnValue(connection.promise);
  await startGuest();
  await uploadPhoto();
  await chooseOptions();
  const button = el("[data-act=generate]");
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() =>
    expect(document.querySelector("[data-act=cancelGeneration]")).toBeInTheDocument(),
  );
  await waitFor(() => expect(document.body).toHaveTextContent("AI 연결을 확인하고 있어요"));
  expect(requestAiJson).not.toHaveBeenCalled();
  connection.resolve(aiStatus);
  await expectReview();
  expect(getAiConfiguration).toHaveBeenCalledTimes(1);
  expect(requestAiJson).toHaveBeenCalledTimes(1);
});

it("does not start generation when a pending connection check is cancelled", async () => {
  const connection = deferred<AiStatus>();
  vi.mocked(getAiConfiguration).mockReturnValue(connection.promise);
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() =>
    expect(document.querySelector("[data-act=cancelGeneration]")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=cancelGeneration]"));
  await waitFor(() => expect(el("h1")).toHaveTextContent("글 준비"));
  connection.resolve(aiStatus);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(document.querySelector("#dBody")).not.toBeInTheDocument();
  expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument();
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(requestAiJson).toHaveBeenCalledTimes(1);
});

it("shows generation errors, preserves the photo and choices, and allows an explicit retry", async () => {
  vi.mocked(requestAiJson).mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout", message: "AI 응답 시간이 길어지고 있어요. 다시 시도해 주세요." },
  });
  await startGuest();
  await uploadPhoto();
  await chooseOptions();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() =>
    expect(el("[role=alert]")).toHaveTextContent("AI 응답 시간이 길어지고 있어요"),
  );
  expect(el("h1")).toHaveTextContent("글 준비");
  expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument();
  expect(el<HTMLInputElement>("#fNote").value).toBe("오늘 준비한 음료를 소개해요");
  expect(el('[data-act=setFlowInd][data-v="restaurant"]')).toHaveAttribute("aria-pressed", "true");
  expect(requestAiJson).toHaveBeenCalledTimes(1);
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(requestAiJson).toHaveBeenCalledTimes(2);
});

it("shows the consent action when photo analysis requires approval", async () => {
  vi.mocked(requestAiJson).mockResolvedValue(promotion(true));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() => expect(el("[role=alert]")).toHaveTextContent("얼굴 사용 동의"));
  expect(document.querySelector("#dBody")).not.toBeInTheDocument();
  expect(requestAiJson).toHaveBeenCalledTimes(1);
  fireEvent.click(el("[data-act=approvePhotoFaces]"));
  await waitFor(() =>
    expect(document.querySelector("[data-act=approvePhotoFaces]")).not.toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
});

it("keeps the DB branch sample review when AI is unavailable without consuming quota", async () => {
  vi.mocked(getAiConfiguration).mockRejectedValueOnce(new Error("connection unavailable"));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.some(([url, init]) =>
    String(url).includes("/api/free/quota") && init?.method === "POST")).toBe(false);
});

it("keeps example review simulated and never connects to the local SNS publisher", async () => {
  window.history.replaceState(null, "", "/?mode=example");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  fireEvent.click(el('[data-act=nav][data-v=create]'));
  await waitFor(() => expect(el("#fTopic")).toBeInTheDocument());
  fireEvent.input(el("#fTopic"), { target: { value: "예시 가게 소개" } });
  fireEvent.click(el('[data-act=generate]'));
  await waitFor(() => expect(el("#dBody")).toBeInTheDocument());
  fireEvent.click(el('[data-act=tab][data-v=blog]'));
  await waitFor(() => expect(el("#dTitle")).toBeInTheDocument());
  expect(document.querySelector("#naver-publish-panel")).not.toBeInTheDocument();
  expect(document.body).toHaveTextContent("시연: 실제로는 안 올라가요");
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(localStorage.getItem("gk2-state")).toBeNull();
});
