import { setResponseStatus } from "@tanstack/react-start/server";
import { clientAddress } from "./free-quota";
import { LOGIN_REQUIRED, resolveCaller, type Caller } from "./ai-access";
import {
  AiLimitError,
  createPostgresUsageStore,
  refundUsage,
  reserveUsage,
  settleUsage,
  type UsageStore,
} from "./ai-usage";
import { readPointBalance, refundPoints, spendPoints, SHORTS_POINT_COST } from "./points";
import { getDb, hasDatabaseUrl } from "./db";
import { memberCreateBlock } from "./service-access";
import { assertGuestShortsAvailable, createPostgresGuestShorts } from "./guest-shorts";

const SHORTS_CALLS = new Set(["shortsScript", "shortsImage", "shortsSpeech", "shortsVideo", "shortsVideoStatus"]);
const SHORTS_STARTS = new Set(["shortsScript", "shortsImage", "shortsSpeech", "shortsVideo"]);
const CREATE_TASKS = new Set([
  "drafts",
  "photoPromotion",
  "promotionImage",
  "promotionImagePlan",
  "sceneImage",
  "sceneVideo",
  ...SHORTS_STARTS,
]);

type Shape = "json" | "text";
type OkResult = { ok: boolean; analysisOnly?: boolean };

export type GuardOptions = {
  task: string;
  shape: Shape;
  charge?: boolean;
  points?: boolean;
};

type SpendResult = { ok: true } | { ok: false; error: string };
type Deps = {
  store?: UsageStore;
  now?: () => number;
  spend?: (userId: string) => Promise<SpendResult>;
  refundPoints?: (userId: string) => Promise<unknown>;
  shortsRemaining?: (userId: string) => Promise<number>;
  canCreate?: (userId: string) => Promise<string | null>;
  guestShorts?: (key: string, ip: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  env?: Record<string, string | undefined>;
};

function rejectSignedOut(): never {
  try {
    setResponseStatus(401);
  } catch {
    // Direct calls in tests have no HTTP response to mark.
  }
  throw Object.assign(new Error("로그인해 주세요"), { status: 401 });
}

async function shortsLeft(userId: string, deps: Deps) {
  if (deps.shortsRemaining) return deps.shortsRemaining(userId);
  const balance = await readPointBalance(getDb(), userId);
  return Math.floor(balance.balance / SHORTS_POINT_COST);
}

function deny(shape: Shape, message: string, code: "unavailable" | "quota_exceeded" = "quota_exceeded") {
  if (shape === "json") return { ok: false as const, error: { code, message } };
  return { ok: false as const, error: message };
}

async function defaultSpend(userId: string): Promise<SpendResult> {
  const result = await spendPoints(getDb(), userId, SHORTS_POINT_COST);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

async function defaultRefund(userId: string) {
  await refundPoints(getDb(), userId, SHORTS_POINT_COST);
}

async function createBlock(userId: string, deps: Deps) {
  if (deps.canCreate) return deps.canCreate(userId);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) || !hasDatabaseUrl()) {
    return null;
  }
  try {
    return await memberCreateBlock(getDb(), userId, deps.now ? new Date(deps.now()) : new Date());
  } catch (error) {
    console.error("[service-access]", error instanceof Error ? error.message : "check");
    return null;
  }
}

export function guardAiCall<T extends OkResult>(
  request: Request,
  options: GuardOptions & { shape: "json" },
  run: () => Promise<T>,
  deps?: Deps,
): Promise<T | { ok: false; error: { code: "unavailable" | "quota_exceeded"; message: string } }>;
export function guardAiCall<T extends OkResult>(
  request: Request,
  options: GuardOptions & { shape: "text" },
  run: () => Promise<T>,
  deps?: Deps,
): Promise<T | { ok: false; error: string }>;
export async function guardAiCall<T extends OkResult>(
  request: Request,
  options: GuardOptions,
  run: () => Promise<T>,
  deps: Deps = {},
): Promise<T | ReturnType<typeof deny>> {
  const caller = await resolveCaller(request, deps.now?.());
  if (SHORTS_CALLS.has(options.task) && !caller) rejectSignedOut();
  if (caller?.kind === "member" && SHORTS_STARTS.has(options.task)) {
    const left = await shortsLeft(caller.userId, deps);
    if (left < 1) return deny(options.shape, "남은 쇼츠가 없어요.");
  }
  if (caller?.kind === "member" && CREATE_TASKS.has(options.task)) {
    const blocked = await createBlock(caller.userId, deps);
    if (blocked) return deny(options.shape, blocked);
  }
  if (caller?.kind === "guest" && SHORTS_STARTS.has(options.task)) {
    const ip = clientAddress(request);
    const gate = deps.guestShorts
      ? await deps.guestShorts(caller.key, ip)
      : await assertGuestShortsAvailable(createPostgresGuestShorts(), caller.key, ip, deps.now?.() ?? Date.now(), deps.env);
    if (!gate.ok) return deny(options.shape, gate.error);
  }
  if (!caller) return deny(options.shape, LOGIN_REQUIRED, "unavailable");
  if (request.signal.aborted) return deny(options.shape, "요청이 취소되었어요.", "unavailable");
  if (options.charge === false && options.task === "shortsVideoStatus") return run();
  const store = deps.store ?? createPostgresUsageStore();
  let usage: Awaited<ReturnType<typeof reserveUsage>>;
  try {
    const reserveOptions: {
      now?: number;
      points?: boolean;
      env?: Record<string, string | undefined>;
    } = {};
    if (deps.now) reserveOptions.now = deps.now();
    if (options.points) reserveOptions.points = true;
    if (deps.env) reserveOptions.env = deps.env;
    usage = await reserveUsage(store, caller, options.task, clientAddress(request), reserveOptions);
  } catch (error) {
    if (error instanceof AiLimitError) return deny(options.shape, error.message);
    console.error("[ai-usage]", error instanceof Error ? error.message : String(error));
    return deny(options.shape, "사용량을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.", "unavailable");
  }
  let charged = false;
  const giveBack = async () => {
    await refundUsage(store, usage.id, deps.now?.());
    if (charged && caller.kind === "member") {
      await (deps.refundPoints ?? defaultRefund)(caller.userId);
    }
  };
  try {
    if (options.points && caller.kind === "member" && usage.units >= SHORTS_POINT_COST) {
      const spent = await (deps.spend ?? defaultSpend)(caller.userId);
      if (!spent.ok) {
        await refundUsage(store, usage.id, deps.now?.());
        return deny(options.shape, spent.error);
      }
      charged = true;
    }
    const result = await run();
    if (request.signal.aborted) {
      await giveBack();
      return deny(options.shape, "요청이 취소되었어요.", "unavailable");
    }
    if (!result.ok || result.analysisOnly) await giveBack();
    else if (!(await settleUsage(store, usage, deps.now))) {
      return deny(options.shape, "생성 시간이 초과되었어요. 다시 시도해 주세요.", "unavailable");
    }
    return result;
  } catch (error) {
    await giveBack().catch(() => undefined);
    throw error;
  }
}

export type { Caller };
