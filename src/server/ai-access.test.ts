import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUserFromRequest } from "./auth";

vi.mock("./auth", async (original) => {
  const actual = await original<typeof import("./auth")>();
  return { ...actual, getUserFromRequest: vi.fn() };
});

import { cookieSecureFlag, destroyOtherSessions } from "./auth";
import {
  assertProductionSessionSecret,
  guestCookieHeader,
  issueGuestToken,
  LOGIN_REQUIRED,
  readGuestKey,
} from "./ai-access";
import { guardAiCall } from "./ai-guard";
import {
  createMemoryUsageStore,
  freeLimitMessage,
  IP_DAILY_LIMIT_MESSAGE,
  MEMBER_HOURLY_MESSAGE,
  readGuestQuota,
} from "./ai-usage";
import {
  loginDenied,
  noteLoginFailure,
  noteLoginSuccess,
  resetLoginAttempts,
} from "./login-attempts";

const SECRET = "test-session-secret-value";
const TASKS = [
  "drafts",
  "photoPromotion",
  "shortsImage",
  "shortsSpeech",
  "shortsVideo",
  "promotionImage",
  "promotionImagePlan",
  "sceneImage",
  "sceneVideo",
] as const;

function guestRequest(value?: string, ip = "203.0.113.50") {
  const headers: Record<string, string> = { "x-real-ip": ip };
  if (value) headers["cookie"] = `mj_guest=${value}`;
  return new Request("http://localhost/api/ai", { headers });
}

beforeEach(() => {
  process.env["SESSION_SECRET"] = SECRET;
  vi.mocked(getUserFromRequest).mockReset();
  vi.mocked(getUserFromRequest).mockResolvedValue(null);
  resetLoginAttempts();
});

describe("AI caller gate", () => {
  it("rejects every AI task without a caller and does not run the provider", async () => {
    for (const task of TASKS) {
      const run = vi.fn();
      const call = guardAiCall(guestRequest(), { task, shape: "text" }, run, {
        store: createMemoryUsageStore(),
      });
      if (task === "shortsImage" || task === "shortsSpeech" || task === "shortsVideo") {
        await expect(call).rejects.toMatchObject({ status: 401 });
      } else {
        await expect(call).resolves.toEqual({ ok: false, error: LOGIN_REQUIRED });
      }
      expect(run).not.toHaveBeenCalled();
    }
    const status = vi.fn();
    await expect(
      guardAiCall(guestRequest(), { task: "shortsVideoStatus", shape: "text", charge: false }, status, {
        store: createMemoryUsageStore(),
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(status).not.toHaveBeenCalled();
  });

  it("lets a guest cookie start a shorts call while free shorts remain", async () => {
    const request = guestRequest(issueGuestToken().value);
    const store = createMemoryUsageStore();
    const script = vi.fn(async () => ({ ok: true as const }));
    await expect(guardAiCall(request, { task: "shortsScript", shape: "json" }, script, {
      store,
      guestShorts: async () => ({ ok: true }),
    })).resolves.toEqual({ ok: true });
    expect(script).toHaveBeenCalledOnce();
  });

  it("stops a guest shorts call when the free shorts are used", async () => {
    const request = guestRequest(issueGuestToken().value);
    const store = createMemoryUsageStore();
    const script = vi.fn(async () => ({ ok: true as const }));
    await expect(guardAiCall(request, { task: "shortsScript", shape: "json" }, script, {
      store,
      guestShorts: async () => ({ ok: false, error: "가입하면 쇼츠 2편을 더 받아요" }),
    })).resolves.toEqual({ ok: false, error: { code: "quota_exceeded", message: "가입하면 쇼츠 2편을 더 받아요" } });
    expect(script).not.toHaveBeenCalled();
  });

  it("rejects a member with no shorts left before generation starts", async () => {
    vi.mocked(getUserFromRequest).mockResolvedValue({
      id: "member-1",
      email: "member@example.com",
      name: "회원",
      grade: "member",
    });
    const request = new Request("https://maonai.co.kr/api/ai", { headers: { cookie: "mj_session=member" } });
    const store = createMemoryUsageStore();
    const spend = vi.fn();
    const run = vi.fn();
    const denied = await guardAiCall(request, { task: "shortsVideo", shape: "text", points: true }, run, {
      store,
      spend,
      shortsRemaining: async () => 0,
    });
    expect(run).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
    expect(denied).toEqual({ ok: false, error: "남은 쇼츠가 없어요." });
    expect(store.rows).toHaveLength(0);
  });

  it("rejects a forged or expired guest cookie", async () => {
    const issued = issueGuestToken();
    const forged = `${issued.value.slice(0, -1)}${issued.value.endsWith("a") ? "b" : "a"}`;
    expect(readGuestKey(guestRequest(forged))).toBeNull();
    const expired = issueGuestToken(Date.now() - 40 * 24 * 60 * 60 * 1000);
    expect(readGuestKey(guestRequest(expired.value))).toBeNull();
    const run = vi.fn();
    const result = await guardAiCall(guestRequest(forged), { task: "drafts", shape: "json" }, run, {
      store: createMemoryUsageStore(),
    });
    expect(run).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it("stops a guest at the free limit and the daily IP limit", async () => {
    const store = createMemoryUsageStore({ limit: 10 });
    const issued = issueGuestToken();
    const request = guestRequest(issued.value);
    for (let i = 0; i < 10; i++) {
      const run = vi.fn(async () => ({ ok: true as const }));
      const result = await guardAiCall(request, { task: "drafts", shape: "text" }, run, { store });
      expect(result.ok).toBe(true);
    }
    const blocked = vi.fn();
    const over = await guardAiCall(request, { task: "drafts", shape: "text" }, blocked, { store });
    expect(blocked).not.toHaveBeenCalled();
    expect(over).toEqual({ ok: false, error: freeLimitMessage(10) });

    const ipStore = createMemoryUsageStore();
    const env = { FREE_DAILY_IP_LIMIT: "2" };
    for (let i = 0; i < 2; i++) {
      const token = issueGuestToken();
      const run = vi.fn(async () => ({ ok: true as const }));
      const result = await guardAiCall(guestRequest(token.value), { task: "drafts", shape: "text" }, run, {
        store: ipStore,
        env,
      });
      expect(result.ok).toBe(true);
    }
    const third = vi.fn();
    const limited = await guardAiCall(guestRequest(issueGuestToken().value), { task: "drafts", shape: "text" }, third, {
      store: ipStore,
      env,
    });
    expect(third).not.toHaveBeenCalled();
    expect(limited).toEqual({ ok: false, error: IP_DAILY_LIMIT_MESSAGE });
  });

  it("refunds a failed call so the remaining free count does not drop", async () => {
    const store = createMemoryUsageStore({ limit: 10 });
    const issued = issueGuestToken();
    const run = vi.fn(async () => ({ ok: false as const, error: "AI 응답 형식이 맞지 않아요. 다시 시도해 주세요." }));
    const result = await guardAiCall(guestRequest(issued.value), { task: "photoPromotion", shape: "text" }, run, {
      store,
    });
    expect(result.ok).toBe(false);
    expect(store.rows[0]?.status).toBe("refunded");
    expect(await readGuestQuota(store, issued.key)).toEqual({ limit: 10, used: 0, remaining: 10 });
  });

  it("keeps a photo revision inside the promotion reservation", async () => {
    const store = createMemoryUsageStore();
    const request = guestRequest(issueGuestToken().value);
    await guardAiCall(request, { task: "photoPromotion", shape: "json" }, async () => ({
      ok: true as const,
      json: "{}",
      provider: "openai" as const,
      model: "test",
    }), { store });
    const revision = vi.fn(async () => ({
      ok: true as const,
      json: "{}",
      provider: "openai" as const,
      model: "test",
    }));
    await guardAiCall(request, { task: "drafts", shape: "json", followupTask: "photoPromotion" }, revision, { store });
    expect(revision).toHaveBeenCalledOnce();
    expect(store.rows).toHaveLength(1);
  });

  it("does not call video generation without points and returns points when generation fails", async () => {
    vi.mocked(getUserFromRequest).mockResolvedValue({
      id: "member-1",
      email: "member@example.com",
      name: "회원",
      grade: "member",
    });
    const request = new Request("https://maonai.co.kr/api/ai", { headers: { cookie: "mj_session=member" } });
    const store = createMemoryUsageStore();
    const spend = vi.fn(async () => ({ ok: false as const, error: "포인트가 부족해요. 기간이 끝나기 전에 추가 충전을 받을 수 있어요." }));
    const replicate = vi.fn();
    const denied = await guardAiCall(request, { task: "shortsVideo", shape: "text", points: true }, replicate, {
      store,
      spend,
      shortsRemaining: async () => 1,
    });
    expect(replicate).not.toHaveBeenCalled();
    expect(denied).toEqual({ ok: false, error: "포인트가 부족해요. 기간이 끝나기 전에 추가 충전을 받을 수 있어요." });
    expect(store.rows[0]?.status).toBe("refunded");

    const refund = vi.fn(async () => ({ ok: true }));
    const paid = vi.fn(async () => ({ ok: true as const }));
    const failedRun = vi.fn(async () => ({ ok: false as const, error: "영상 접수 여부를 확인하지 못했어요." }));
    await guardAiCall(request, { task: "sceneVideo", shape: "text", points: true }, failedRun, {
      store,
      spend: paid,
      refundPoints: refund,
    });
    expect(paid).toHaveBeenCalledOnce();
    expect(refund).toHaveBeenCalledWith("member-1");
    expect(store.rows.filter((row) => row.status === "done")).toHaveLength(0);
  });

  it("limits a member to the hourly allowance", async () => {
    vi.mocked(getUserFromRequest).mockResolvedValue({
      id: "member-2",
      email: "member@example.com",
      name: "회원",
      grade: "member",
    });
    const request = new Request("http://localhost/api/ai", { headers: { cookie: "mj_session=member" } });
    const store = createMemoryUsageStore();
    const env = { MEMBER_HOURLY_LIMIT: "1" };
    const first = await guardAiCall(request, { task: "drafts", shape: "text" }, async () => ({ ok: true as const }), {
      store,
      env,
    });
    expect(first.ok).toBe(true);
    const second = await guardAiCall(request, { task: "drafts", shape: "text" }, vi.fn(), { store, env });
    expect(second).toEqual({ ok: false, error: MEMBER_HOURLY_MESSAGE });
  });
});

describe("login lock and session cookies", () => {
  it("locks an email after 10 failures and an IP after 20, then clears the email on success", () => {
    for (let i = 0; i < 10; i++) noteLoginFailure("203.0.113.10", "owner@example.com", 1_000 + i);
    expect(loginDenied("203.0.113.10", "owner@example.com", 2_000)).toBe(true);
    noteLoginSuccess("owner@example.com");
    expect(loginDenied("203.0.113.10", "owner@example.com", 2_000)).toBe(false);
    for (let i = 0; i < 20; i++) noteLoginFailure("203.0.113.20", `user${i}@example.com`, 3_000 + i);
    expect(loginDenied("203.0.113.20", "new@example.com", 4_000)).toBe(true);
    expect(loginDenied("203.0.113.20", "new@example.com", 3_000 + 20 * 60 * 1000)).toBe(false);
  });

  it("drops other sessions when the password changes", async () => {
    const values: unknown[] = [];
    const db = (strings: TemplateStringsArray, ...bound: unknown[]) => {
      values.push(strings.join("?"), ...bound);
      return Promise.resolve([]);
    };
    const token = "current-session-token";
    await destroyOtherSessions(db, "user-1", token);
    expect(values.join(" ")).toContain("delete from sessions");
    expect(values).toContain("user-1");
    expect(values).not.toContain(token);
    expect(values.some((value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value))).toBe(true);
  });

  it("marks cookies Secure for production, HTTPS, and the explicit flag", () => {
    expect(cookieSecureFlag(undefined, { NODE_ENV: "test" })).toBe("");
    expect(cookieSecureFlag(undefined, { NODE_ENV: "production" })).toBe("; Secure");
    expect(cookieSecureFlag(undefined, { COOKIE_SECURE: "1" })).toBe("; Secure");
    const proxied = new Request("http://127.0.0.1/api/auth/login", { headers: { "x-forwarded-proto": "https" } });
    expect(cookieSecureFlag(proxied, { NODE_ENV: "development" })).toBe("; Secure");
    expect(guestCookieHeader("abc", proxied)).toContain("Secure");
    expect(() => assertProductionSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "" })).toThrow(/SESSION_SECRET/);
  });
});
