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
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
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
  await waitFor(() => expect(document.querySelector('img[alt="대표 사진"]')).toBeInTheDocument());
}
async function chooseOptions() {
  fireEvent.input(el("[data-pq='0']"), { target: { value: "오늘 준비한 음료를 소개해요" } });
  fireEvent.click(el('[data-act=tglAud][data-v="가족 외식"]'));
  await waitFor(() =>
    expect(el('[data-act=tglAud][data-v="가족 외식"]')).toHaveAttribute("aria-pressed", "true"),
  );
  fireEvent.click(el('[data-act=tglWhy][data-v="오늘의 추천"]'));
  await waitFor(() =>
    expect(el('[data-act=tglWhy][data-v="오늘의 추천"]')).toHaveAttribute("aria-pressed", "true"),
  );
}
async function expectReview() {
  await waitFor(() => expect(document.querySelector("#dBody")).toBeInTheDocument());
  expect(el(".prep-step.on")).toHaveTextContent("글 확인");
}

it("restores the reviewed guest draft after reload without restoring member store data", async () => {
  sessionStorage.setItem(
    "gk2-guest-state",
    JSON.stringify({
      profile: { name: "PRIVATE_MEMBER_STORE" },
      draftFlow: {
        stage: "review",
        tab: "blog",
        topic: "보관한 홍보 글",
        drafts,
        orig: drafts,
        mats: [],
        selected: ["blog"],
        generatedBy: "ChatGPT",
      },
    }),
  );
  await startGuest();
  await expectReview();
  expect(el<HTMLInputElement>("#dTitle").value).toBe("사진 속 음료");
  expect(document.querySelector("#naver-publish-panel")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("PRIVATE_MEMBER_STORE");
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
  expect(request.prompt).toContain("가족 외식");
  expect(request.prompt).toContain("오늘의 추천");
  expect(request.prompt).not.toMatch(/PRIVATE_|77777|09:00|22:00/);
  expect(el<HTMLTextAreaElement>("#dBody").value).toContain("잔에 담긴 음료예요.");
  expect(localStorage.getItem("gk2-state")).toBe(savedState);
  expect(localStorage.getItem("gk2-mats")).toBe(savedMaterials);
  expect(Object.keys(JSON.parse(sessionStorage.getItem("gk2-guest-mats")!))).toHaveLength(1);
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
  expect(document.body).toHaveTextContent("AI 연결을 확인하고 있어요");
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
  expect(document.querySelector('img[alt="대표 사진"]')).toBeInTheDocument();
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
  expect(document.querySelector('img[alt="대표 사진"]')).toBeInTheDocument();
  expect(el<HTMLInputElement>("[data-pq='0']").value).toBe("오늘 준비한 음료를 소개해요");
  expect(el('[data-act=tglAud][data-v="가족 외식"]')).toHaveAttribute("aria-pressed", "true");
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

it("offers a connection retry when configuration could not be loaded", async () => {
  vi.mocked(getAiConfiguration).mockRejectedValueOnce(new Error("connection unavailable"));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() => expect(el("[role=alert]")).toHaveTextContent("AI"));
  expect(requestAiJson).not.toHaveBeenCalled();
  fireEvent.click(el("[data-act=refreshAi]"));
  await waitFor(() => expect(getAiConfiguration).toHaveBeenCalledTimes(2));
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(requestAiJson).toHaveBeenCalledTimes(1);
});
