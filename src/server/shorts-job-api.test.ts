// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import type { RenderWork } from "./shorts-jobs";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), pending: vi.fn(), render: vi.fn() }));
vi.mock("./ai-access", () => ({ resolveCaller: mocks.resolve, GUEST_COOKIE: "mj_guest" }));
vi.mock("./shorts-completion", () => ({
  shortsCompletionService: () => ({ pending: mocks.pending }),
}));
vi.mock("./shorts-encoder", () => ({ serverRendererAvailable: async () => true }));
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
  mocks.render.mockReset().mockImplementation(async ({ dir }: RenderWork) => {
    writeFileSync(join(dir, "result.mp4"), "finished");
    return input;
  });
});
afterEach(() => {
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
