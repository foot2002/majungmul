// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminLogin, handleAdminLogout, handleAdminSession } from "./admin-auth";
import { handlePasswordLogin } from "./auth-login";
import { resetLoginAttempts } from "./login-attempts";

const mocks = vi.hoisted(() => ({ db: vi.fn(), available: vi.fn(), session: vi.fn(), user: vi.fn(), destroy: vi.fn() }));
vi.mock("./db", () => ({ getDb: () => mocks.db, hasDatabaseUrl: mocks.available }));
vi.mock("./auth", async (original) => ({
  ...await original<typeof import("./auth")>(),
  createSession: mocks.session,
  getUserFromRequest: mocks.user,
  destroySession: mocks.destroy,
}));
const admin = { id: "admin-id", email: "admin@example.test", name: "관리자", grade: "admin", account_status: "active", password_hash: "plain:fixture-only" };
function login(body: unknown = { email: admin.email, password: "fixture-only" }, headers: Record<string, string> = {}) {
  return new Request("https://app.test/api/auth/admin", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "127.0.0.1", ...headers }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.clearAllMocks();
  resetLoginAttempts();
  vi.stubEnv("ADMIN_EMAILS", "support@example.test");
  mocks.available.mockReturnValue(true);
  mocks.db.mockResolvedValue([admin]);
  mocks.user.mockResolvedValue(admin);
  mocks.session.mockResolvedValue({ token: "fixture-session" });
  mocks.destroy.mockResolvedValue(undefined);
});

describe("management logout", () => {
  const request = () => new Request("https://app.test/api/auth/admin", { method: "DELETE", headers: { cookie: "mj_session=fixture-session" } });
  it("revokes the session before clearing the cookie", async () => {
    const response = await handleAdminLogout(request());
    expect(response.status).toBe(200);
    expect(mocks.destroy).toHaveBeenCalledWith("fixture-session");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("retains the cookie and reports a retryable error if revocation fails", async () => {
    mocks.destroy.mockRejectedValue(new Error("database unavailable"));
    const response = await handleAdminLogout(request());
    expect(response.status).toBe(503);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(await response.json()).toMatchObject({ ok: false });
  });
  it("does not revoke a session for a cross-site request", async () => {
    const response = await handleAdminLogout(new Request(request(), { headers: { origin: "https://other.test" } }));
    expect(response.status).toBe(403);
    expect(mocks.destroy).not.toHaveBeenCalled();
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("management password login", () => {
  it("issues a secure HttpOnly session for an administrator after normalizing email", async () => {
    const response = await handleAdminLogin(login({ email: " ADMIN@EXAMPLE.TEST ", password: "fixture-only" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, admin: true, access: "admin" });
    expect(response.headers.get("set-cookie")).toMatch(/mj_session=fixture-session;.*HttpOnly; SameSite=Lax;.*Secure/);
    expect(mocks.db.mock.calls[0]?.slice(1)).toContain("admin@example.test");
    expect(mocks.session).toHaveBeenCalledWith(admin.id);
  });
  it("denies an ordinary member without issuing a session even when the client claims to be admin", async () => {
    mocks.db.mockResolvedValue([{ ...admin, grade: "member" }]);
    const response = await handleAdminLogin(login({ email: admin.email, password: "fixture-only", grade: "admin", admin: true }));
    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("관리자");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("preserves the existing restricted support operator role", async () => {
    mocks.db.mockResolvedValue([{ ...admin, email: "support@example.test", grade: "member" }]);
    const response = await handleAdminLogin(login({ email: "support@example.test", password: "fixture-only" }));
    expect(await response.json()).toMatchObject({ ok: true, admin: false, access: "support" });
  });
  it.each(["admin", "member"])("denies a blocked %s account before issuing a session", async (grade) => {
    mocks.db.mockResolvedValue([{ ...admin, grade, account_status: "blocked" }]);
    expect((await handleAdminLogin(login())).status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it.each([{ rows: [] }, { rows: [{ ...admin, password_hash: "plain:other" }] }])("rejects invalid credentials without disclosing membership", async ({ rows }) => {
    mocks.db.mockResolvedValue(rows);
    const response = await handleAdminLogin(login());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "이메일 또는 비밀번호가 맞지 않아요" });
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("shares brute-force throttling with the ordinary login endpoint", async () => {
    mocks.db.mockResolvedValue([]);
    for (let i = 0; i < 10; i++) await handlePasswordLogin(login());
    expect((await handleAdminLogin(login())).status).toBe(429);
    expect(mocks.db).toHaveBeenCalledTimes(10);
  });
  it("continues to allow ordinary member login through the existing handler", async () => {
    mocks.db.mockResolvedValue([{ ...admin, grade: "member" }]);
    const response = await handlePasswordLogin(login());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, admin: false });
    expect(mocks.session).toHaveBeenCalledOnce();
  });
  it("rejects a cross-site login attempt", async () => {
    const response = await handleAdminLogin(login(undefined, { origin: "https://other.test" }));
    expect(response.status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("requires both fields", async () => {
    expect((await handleAdminLogin(login({ email: "bad", password: "" }))).status).toBe(400);
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("handles malformed JSON without throwing", async () => {
    const response = await handleAdminLogin(new Request("https://app.test/api/auth/admin", { method: "POST", headers: { "content-type": "application/json" }, body: "null" }));
    expect(response.status).toBe(400);
  });
});

describe("management session probe", () => {
  const request = () => new Request("https://app.test/api/auth/admin");
  it("returns only the role and prevents cached authentication results", async () => {
    const response = await handleAdminSession(request());
    expect(await response.json()).toEqual({ ok: true, access: "admin" });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("returns 401 for a missing, expired or blocked session", async () => {
    mocks.user.mockResolvedValue(null);
    expect((await handleAdminSession(request())).status).toBe(401);
  });
  it("returns 403 for ordinary members", async () => {
    mocks.user.mockResolvedValue({ ...admin, grade: "member" });
    expect((await handleAdminSession(request())).status).toBe(403);
  });
  it("recognizes support operators without granting full administration", async () => {
    mocks.user.mockResolvedValue({ ...admin, grade: "member", email: "support@example.test" });
    expect(await (await handleAdminSession(request())).json()).toEqual({ ok: true, access: "support" });
  });
  it("distinguishes unavailable database configuration from authentication failure", async () => {
    mocks.available.mockReturnValue(false);
    expect((await handleAdminSession(request())).status).toBe(503);
    expect((await handleAdminLogin(login())).status).toBe(503);
    expect(mocks.user).not.toHaveBeenCalled();
  });
  it("returns a retryable error without exposing database details", async () => {
    mocks.user.mockRejectedValue(new Error("private database details"));
    const response = await handleAdminSession(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private database details");
  });
});
