import { afterEach, expect, it, vi } from "vitest";
import { backgroundShorts, savedJob } from "@/majungmul/shorts-background";

const scope = { owner: "member:receipt-owner", briefKey: "initial-start", mode: "narration" as const };
const receipt = () => ({ id: crypto.randomUUID(), sourceBriefKey: scope.briefKey, sourceIds: [], title: "쇼츠" });
const options = (value = receipt()) => ({ receipt: value, scope, resumeOnly: true, headers: {}, signal: new AbortController().signal, update: () => {} });
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it("retains recovery when a status 404 races an initial start still being accepted", async () => {
  let acceptStart!: (response: Response) => void;
  const value = receipt();
  const controller = new AbortController();
  vi.stubGlobal("fetch", async (_url: RequestInfo | URL, init?: RequestInit) => {
    const data = JSON.parse(String(init?.body));
    if (data.action === "start") return new Promise<Response>(resolve => { acceptStart = resolve; });
    return Response.json({ error: "접수 상태를 확인하지 못했어요" }, { status: 404 });
  });
  const starting = backgroundShorts({ ...options(value), input: {} as never, signal: controller.signal }).catch(() => null);
  expect(savedJob(scope)?.id).toBe(value.id);
  await expect(backgroundShorts(options(value))).rejects.toThrow();
  const recoveryWhileAccepting = savedJob(scope);
  controller.abort();
  acceptStart(Response.json({ state: "running", stage: "accepted" }));
  await starting;
  expect(recoveryWhileAccepting?.id).toBe(value.id);
  expect(savedJob(scope)?.id).toBe(value.id);
});

it("releases a confirmed old receipt when its retained job expires", async () => {
  const value = receipt();
  const controller = new AbortController();
  vi.stubGlobal("fetch", async () => Response.json({ state: "running", stage: "accepted" }));
  const starting = backgroundShorts({ ...options(value), input: {} as never, signal: controller.signal, update: () => controller.abort() }).catch(() => null);
  await starting;
  expect(savedJob(scope)?.id).toBe(value.id);
  vi.stubGlobal("fetch", async () => Response.json({ error: "expired" }, { status: 404 }));
  await expect(backgroundShorts(options(value))).rejects.toThrow("expired");
  expect(savedJob(scope)).toBeNull();
});

it.each([400, 404, 409, 413])("releases an initial start explicitly rejected with %s", async status => {
  const value = receipt();
  vi.stubGlobal("fetch", async () => Response.json({ error: "rejected" }, { status }));
  await expect(backgroundShorts({ ...options(value), input: {} as never })).rejects.toThrow("rejected");
  expect(savedJob(scope)).toBeNull();
});

it("ignores a stale missing status response issued before acceptance was confirmed", async () => {
  const value = receipt();
  const controller = new AbortController();
  let acceptStart!: (response: Response) => void;
  let missingStatus!: (response: Response) => void;
  vi.stubGlobal("fetch", async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (JSON.parse(String(init?.body)).action === "start") return new Promise<Response>(resolve => { acceptStart = resolve; });
    return new Promise<Response>(resolve => { missingStatus = resolve; });
  });
  const starting = backgroundShorts({ ...options(value), input: {} as never, signal: controller.signal, update: () => controller.abort() }).catch(() => null);
  const status = backgroundShorts(options(value)).catch(() => null);
  acceptStart(Response.json({ state: "running", stage: "accepted" }));
  await starting;
  missingStatus(Response.json({ error: "missing before acceptance" }, { status: 404 }));
  await status;
  expect(savedJob(scope)?.id).toBe(value.id);
});

it("releases a receipt only after the server confirms cancellation", async () => {
  const value = receipt();
  const controller = new AbortController();
  vi.stubGlobal("fetch", async (_url: RequestInfo | URL, init?: RequestInit) => {
    const cancelling = JSON.parse(String(init?.body)).action === "cancel";
    return Response.json({ state: cancelling ? "cancelled" : "running", stage: cancelling ? "취소했어요" : "접수했어요" });
  });
  await expect(backgroundShorts({ ...options(value), input: {} as never, signal: controller.signal, update: () => controller.abort("shortsCancel") })).rejects.toBe("shortsCancel");
  expect(savedJob(scope)).toBeNull();
});

it("retains work when a cancellation response does not confirm it stopped", async () => {
  const value = receipt();
  const controller = new AbortController();
  vi.stubGlobal("fetch", async () => Response.json({ state: "running", stage: "만드는 중" }));
  await expect(backgroundShorts({ ...options(value), input: {} as never, signal: controller.signal, update: () => controller.abort("shortsCancel") })).rejects.toThrow("취소 여부");
  expect(savedJob(scope)?.id).toBe(value.id);
});


it("retains an uncertain receipt after a generic gateway 503 and subsequent missing status", async () => {
  const value = receipt();
  vi.stubGlobal("fetch", async () => Response.json({ error: "gateway unavailable" }, { status: 503 }));
  await expect(backgroundShorts({ ...options(value), input: {} as never })).rejects.toThrow("gateway unavailable");
  vi.stubGlobal("fetch", async () => Response.json({ error: "missing" }, { status: 404 }));
  await expect(backgroundShorts(options(value))).rejects.toThrow("접수 중일 수 있어요");
  expect(savedJob(scope)?.id).toBe(value.id);
});

it("releases a start rejected by the unsupported Worker runtime", async () => {
  const { handleShortsJob } = await import("../server/shorts-worker");
  vi.stubGlobal("fetch", async () => handleShortsJob(new Request("https://app.test/api/shorts/video", { method: "POST" })));
  await expect(backgroundShorts({ ...options(), input: {} as never })).rejects.toThrow("브라우저");
  expect(savedJob(scope)).toBeNull();
});

it("does not use a retry preflight rejection to forget an earlier uncertain start", async () => {
  const value = receipt();
  vi.stubGlobal("fetch", async () => { throw new TypeError("start response lost"); });
  await expect(backgroundShorts({ ...options(value), input: {} as never })).rejects.toThrow("start response lost");
  vi.stubGlobal("fetch", async () => Response.json({ error: "runtime unavailable", code: "SHORTS_NOT_ACCEPTED" }, { status: 503 }));
  await expect(backgroundShorts({ ...options(value), resumeOnly: false })).rejects.toThrow("runtime unavailable");
  expect(savedJob(scope)?.id).toBe(value.id);
});
