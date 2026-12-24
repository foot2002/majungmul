// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { renderInputSchema, type RenderWork } from "./shorts-jobs";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), pending: vi.fn(), render: vi.fn(), available: vi.fn() }));
vi.mock("./ai-access", () => ({ resolveCaller: mocks.resolve, GUEST_COOKIE: "mj_guest" }));
vi.mock("./shorts-completion", () => ({
  shortsCompletionService: () => ({ pending: mocks.pending }),
}));
vi.mock("./shorts-encoder", () => ({ serverRendererAvailable: mocks.available }));
vi.mock("./shorts-pipeline", () => ({ runShortsPipeline: mocks.render }));

let root: string;
const id = crypto.randomUUID();
const input = {
  facts: { name: "온기", area: "성수", hours: "", menus: [], topic: "라떼" },
  photos: [{ image: createCanvas(120, 180).toDataURL("image/jpeg"), caption: "테스트" }],
  mode: "narration",
  voice: "none",
  music: "bright",
  captionPreset: "bold",
  style: "menu",
  provider: "openai",
  useAiImages: false,
  storeInfo: "",
};
const headers = {
  "Content-Type": "application/json",
  "x-mj-shorts": "1",
  cookie: "mj_session=member; mj_guest=guest; other=drop",
};
async function send(action: string, extra = {}, requestHeaders = headers) {
  const { handleShortsJob } = await import("./shorts-job-api");
  return handleShortsJob(
    new Request("https://app.test/api/shorts/video", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({ id, action, ...extra }),
    }),
  );
}
beforeEach(() => {
  vi.resetModules();
  root = mkdtempSync(join(tmpdir(), "mj-shorts-api-"));
  vi.stubEnv("SHORTS_JOB_DIR", root);
  mocks.resolve.mockReset().mockResolvedValue({ kind: "member", userId: "A" });
  mocks.pending.mockReset().mockResolvedValue(true);
  mocks.available.mockReset().mockResolvedValue(true);
  mocks.render.mockReset().mockImplementation(async ({ dir }: RenderWork) => {
    writeFileSync(join(dir, "result.mp4"), "finished");
    return input;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("requires same-origin JSON, an authenticated caller and a matching pending receipt", async () => {
  expect((await send("start", { input }, { ...headers, "x-mj-shorts": "" })).status).toBe(403);
  mocks.resolve.mockResolvedValueOnce(null);
  expect((await send("status")).status).toBe(401);
  mocks.pending.mockResolvedValueOnce(false);
  expect((await send("start", { input })).status).toBe(404);
  expect(
    (
      await send("start", {
        input: { ...input, photos: [{ image: "http://127.0.0.1:3000", caption: "" }] },
      })
    ).status,
  ).toBe(400);
  expect(mocks.render).not.toHaveBeenCalled();
});
it("isolates result, status, retry and cancellation and retains only the active owner's session in memory", async () => {
  expect((await send("start", { input })).status).toBe(200);
  const workerRequest = mocks.render.mock.calls[0]![0].request as Request;
  expect(workerRequest.headers.get("cookie")).toBe("mj_session=member");
  const response = await send("result");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("content-type")).toBe("video/mp4");
  expect(await response.text()).toBe("finished");
  for (const next of [
    { kind: "member", userId: "B" },
    { kind: "guest", key: "guest" },
  ]) {
    mocks.resolve.mockResolvedValue(next);
    for (const action of ["result", "status", "cancel", "retry"])
      expect((await send(action)).status).toBe(404);
  }
  expect(mocks.render).toHaveBeenCalledOnce();
});

it('real handler can return missing before an already accepted HTTP start has created the durable job', async () => {
  let releasePending!: (value:boolean) => void;
  mocks.pending.mockImplementationOnce(() => new Promise<boolean>(resolve => { releasePending=resolve; }));
  const starting=send('start',{input:{...input,music:'none'}});
  await vi.waitFor(() => expect(mocks.pending).toHaveBeenCalledTimes(1));
  expect((await send('status')).status).toBe(404);
  expect(mocks.render).not.toHaveBeenCalled();
  releasePending(true);
  expect((await starting).status).toBe(200);
  expect(mocks.render).toHaveBeenCalledTimes(1);
  await vi.waitFor(async () => expect((await (await send('status')).json()).state).toBe('ready'));
});


it.each(["renderer", "authentication", "origin"])("lets the real client start again after definite %s pre-admission failures and recovery", async failure => {
  const { handleShortsJob } = await import("./shorts-job-api");
  const { backgroundShorts, savedJob } = await import("../majungmul/shorts-background");
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  });
  const requests: { action: string; id: string }[] = [];
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return handleShortsJob(new Request(new URL(String(url), "https://app.test"), init));
  });
  const scope = { owner: "member:A", briefKey: "renderer-recovery", mode: "narration" as const };
  let originAllowed = false;
  const startOrResume = () => {
    const previous = savedJob(scope);
    return backgroundShorts({
      scope,
      receipt: previous ?? { id: crypto.randomUUID(), sourceBriefKey: scope.briefKey, sourceIds: ["photo"], title: "쇼츠" },
      ...(previous ? {} : { input: renderInputSchema.parse({ ...input, music: "none" }) }),
      resumeOnly: false,
      signal: new AbortController().signal,
      headers: failure === "origin" && !originAllowed ? { ...headers, "sec-fetch-site": "cross-site" } : headers,
      update: () => {},
    });
  };
  if (failure === "renderer") mocks.available.mockResolvedValue(false);
  else if (failure === "authentication") mocks.resolve.mockResolvedValue(null);
  const message = failure === "renderer" ? "서버 합성을 준비하지 못했어요" : failure === "authentication" ? "다시 로그인해 주세요" : "요청을 확인해 주세요";
  await expect(startOrResume()).rejects.toThrow(message);
  await expect(startOrResume()).rejects.toThrow(message);
  mocks.available.mockResolvedValue(true);
  mocks.resolve.mockResolvedValue({ kind: "member", userId: "A" });
  originAllowed = true;
  mocks.render.mockImplementation(async ({ dir }: RenderWork) => {
    writeFileSync(join(dir, "result.mp4"), "finished");
    return {
      title: "가게 소개", accent: "오늘의 한 잔",
      scenes: Array.from({ length: 3 }, () => ({ narration: "따뜻한 한 잔을 소개해요", visual: "사진 속 음료를 보여준다", photoIndex: 0 })),
    };
  });
  const completed = await startOrResume();
  expect(await completed.blob.text()).toBe("finished");
  expect(requests.map(request => request.action)).toEqual(["start", "start", "start", "status", "result"]);
  expect(new Set(requests.slice(0, 3).map(request => request.id)).size).toBe(3);
  expect(mocks.render).toHaveBeenCalledOnce();
});

it("distinguishes a failed start preflight from an uncertain error after admission began", async () => {
  mocks.pending.mockRejectedValueOnce(new Error("receipt store unavailable"));
  const rejected = await send("start", { input });
  expect(rejected.status).toBe(503);
  expect(await rejected.json()).toMatchObject({ code: "SHORTS_NOT_ACCEPTED" });
  mocks.render.mockImplementationOnce(() => { throw new Error("renderer response lost after dispatch"); });
  const uncertain = await send("start", { input });
  expect(uncertain.status).toBe(503);
  expect(await uncertain.json()).not.toHaveProperty("code", "SHORTS_NOT_ACCEPTED");
});
