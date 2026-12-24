import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { getAiConfiguration, requestAiJson } from "@/lib/ai/functions";
import type { AiStatus } from "@/lib/ai/contracts";
import { SHELL_HTML } from "@/majungmul/shell";

vi.mock("@/lib/ai/functions", () => ({ getAiConfiguration: vi.fn(), requestAiJson: vi.fn() }));
vi.mock("@/lib/member-media-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/member-media-client")>()),
  uploadMemberFile: vi.fn(async () => ({ id: "fixture-file" })),
}));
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
const preparation = {
  topic: "테이블 위 음료 한 잔",
  topics: ["테이블 위 음료 한 잔", "유리잔에 담긴 한 잔", "사진으로 보는 오늘의 음료"],
  description: "테이블 위 유리잔에 음료가 담겨 있어요. 잔의 색과 테이블 배치를 소개해요.",
  audiences: ["음료가 궁금한 분", "동네 이웃", "처음 방문할 분"],
  reasons: ["음료 사진 소개", "한 잔의 모습", "오늘의 한 장"],
  questions: ["이 음료의 이름은 무엇인가요?", "이 음료에 관해 더 알릴 내용이 있나요?"],
  photos: [
    {
      index: 0,
      summary: "테이블 위 음료 한 잔",
      kind: "메뉴",
      storePhoto: true,
      faces: false,
      menu: [],
    },
  ],
};
const prepReply = (result = preparation) => ({
  ok: true as const,
  provider: "openai" as const,
  model: "test",
  json: JSON.stringify(result),
});
const promotionCalls = () =>
  vi
    .mocked(requestAiJson)
    .mock.calls.filter(([request]) => request.data.task !== "photoPreparation");
function mockGeneration(...replies: ReturnType<typeof promotion>[]) {
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) =>
    data.task === "photoPreparation"
      ? prepReply()
      : replies.length > 1
        ? replies.shift()!
        : replies[0]!,
  );
}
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
  vi.spyOn(window, "open").mockReturnValue(null);
  window.history.replaceState(null, "", "/?mode=guest");
  vi.mocked(getAiConfiguration).mockResolvedValue(aiStatus);
  mockGeneration(promotion());
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            String(url).includes("/api/free/quota")
              ? { ok: true, quota: { used: 0, limit: 10, remaining: 10 } }
              : { ok: false },
          ),
          {
            status: String(url).includes("/api/free/quota") ? 200 : 503,
            headers: { "content-type": "application/json" },
          },
        ),
    ),
  );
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
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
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
  if (document.body.textContent?.includes("글 4개를 만들었어요")) return;
  if (!document.querySelector("[data-act=photoAlbum]")) {
    fireEvent.click(el("[data-act=homePhoto]"));
    await waitFor(() => expect(el("[data-act=photoAlbum]")).toBeInTheDocument());
  }
}

async function uploadPhoto(count = 1, waitReady = true) {
  if (!document.querySelector("[data-act=photoAlbum]")) {
    const back = document.querySelector("[data-act=v2Prep][data-v=photo]");
    if (back) fireEvent.click(back);
    await waitFor(() => expect(el("[data-act=photoAlbum]")).toBeInTheDocument());
  }
  fireEvent.click(el("[data-act=photoAlbum]"));
  await waitFor(() => expect(el("#fileAlbum")).toBeInTheDocument());
  fireEvent.change(el("#fileAlbum"), {
    target: {
      files: Array.from(
        { length: count },
        (_, i) => new File(["photo"], `photo-${i}.jpg`, { type: "image/jpeg" }),
      ),
    },
  });
  await waitFor(() => expect(document.querySelector(".mj-v2-tile.is-on")).toBeInTheDocument());
  await waitFor(() =>
    expect(document.getElementById("photoBusyLayer")?.style.display).toBe("none"),
  );
  fireEvent.click(el("[data-act=v2Prep][data-v=idea]"));
  await waitFor(() => expect(document.querySelector("#fTopic")).toBeInTheDocument());
  if (waitReady)
    await waitFor(() => expect(document.querySelector("[data-act=generate]")).not.toBeDisabled());
}

import { guardAiCall } from "@/server/ai-guard";
import { createMemoryUsageStore, readGuestQuota } from "@/server/ai-usage";
import { generatePostSet } from "@/lib/ai/post-generation.server";
vi.mock("@/server/ai-access", () => ({
  resolveCaller: async () => ({ kind: "guest", key: "audit-guest" }),
  LOGIN_REQUIRED: "login",
}));
vi.mock("@/server/db", () => ({
  getDb: () => {
    throw new Error("Audit forbids real DB");
  },
  hasDatabaseUrl: () => false,
}));
vi.mock("@tanstack/react-start/server", () => ({ setResponseStatus: vi.fn() }));
it("rejects empty guest drafts before settling usage with the same banned-expression rules", async () => {
  const store = createMemoryUsageStore({ limit: 5 });
  const bad = { ...drafts, shorts: { title: "음료 소개", body: "최고\n최고\n최고" } };
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) => {
    if (data.task === "photoPreparation") return prepReply();
    const request = new Request("https://audit.invalid");
    return guardAiCall(
      request,
      { task: data.task, shape: "json" },
      () =>
        generatePostSet(
          { ...data, images: data.images ?? [], modelTier: data.modelTier ?? "default" },
          async (next) => ({
            ok: true,
            provider: "openai",
            model: "audit",
            json: JSON.stringify(
              next.task === "drafts"
                ? bad
                : { topic: preparation.topic, photos: preparation.photos, drafts: bad },
            ),
          }),
          request.signal,
        ),
      { store },
    );
  });
  vi.mocked(fetch).mockImplementation(async (url) =>
    Response.json(
      String(url).includes("/api/free/quota")
        ? { ok: true, quota: await readGuestQuota(store, "audit-guest") }
        : { ok: false },
      { status: String(url).includes("/api/free/quota") ? 200 : 503 },
    ),
  );
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el('[data-act=setFlowInd][data-v="restaurant"]'));
  await waitFor(() => expect(el("[data-act=generate]")).not.toBeDisabled());
  await waitFor(() => {
    const button = document.querySelector("[data-act=generate]");
    if (button) fireEvent.click(button);
    expect(store.rows.some((r) => r.task === "photoPromotion")).toBe(true);
  });
  await waitFor(() => expect(document.querySelector("[data-act=cancelGeneration]")).toBeNull());
  expect(el("#mj-v2-notice-title")).toHaveTextContent("글을 만들지 못했어요");
  const sent = vi
    .mocked(requestAiJson)
    .mock.calls.find(([req]) => req.data.task === "photoPromotion")![0].data;
  expect(sent.postRules?.banned).toContain("최고");
  expect(await readGuestQuota(store, "audit-guest")).toMatchObject({ used: 0, remaining: 5 });
});
