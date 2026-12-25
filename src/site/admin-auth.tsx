import { useEffect, useRef, useState, type FormEvent } from "react";
import "./admin-auth.css";

export class AdminApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function adminRequest(path: string, init?: RequestInit, redirectOnExpiry = true) {
  const controller = new AbortController();
  // Authentication should be retryable; keep existing long-running management actions unrestricted.
  const timeout = path.startsWith("/api/auth/") ? window.setTimeout(() => controller.abort(), 15000) : undefined;
  try {
    const res = await fetch(path, {
      ...init,
      credentials: "include",
      cache: "no-store",
      headers: { "content-type": "application/json", ...init?.headers },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (res.status === 401 && redirectOnExpiry) window.location.replace("/admin/login");
    if (!res.ok || data?.["ok"] !== true) {
      const message = typeof data?.["error"] === "string"
        ? data["error"]
        : typeof data?.["message"] === "string"
          ? data["message"]
          : "요청 결과를 확인하지 못했어요. 다시 시도해 주세요.";
      throw new AdminApiError(message, res.status);
    }
    return data;
  } catch (error) {
    if (error instanceof AdminApiError) throw error;
    throw new AdminApiError("서버에 연결하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.", 0);
  } finally {
    if (timeout !== undefined) window.clearTimeout(timeout);
  }
}

export function AdminLoginPage() {
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  useEffect(() => {
    let active = true;
    void adminRequest("/api/auth/admin", undefined, false).then((data) => {
      if (!active) return;
      if (data["access"] === "admin" || data["access"] === "support") {
        window.location.replace("/admin");
      } else {
        setError("관리자 권한을 확인하지 못했어요. 다시 로그인해 주세요.");
        setChecking(false);
      }
    }).catch((reason: AdminApiError) => {
      if (!active) return;
      if (reason.status !== 401) setError(reason.message);
      setChecking(false);
    });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !password) {
      setError("이메일과 비밀번호를 입력해 주세요.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const data = await adminRequest("/api/auth/admin", { method: "POST", body: JSON.stringify({ email: email.trim(), password }) }, false);
      if (data["access"] !== "admin" && data["access"] !== "support") throw new Error("관리자 권한을 확인하지 못했어요. 다시 시도해 주세요.");
      setPassword("");
      window.location.replace("/admin");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "로그인하지 못했어요. 다시 시도해 주세요.");
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="admin-login">
      <section className="admin-login-panel" aria-labelledby="admin-login-title">
        <a className="admin-login-brand" href="/" aria-label="마중물ON 홈"><img src="/brand/logo-horizontal.svg" alt="마중물ON" width="180" height="48" /></a>
        <h1 id="admin-login-title">관리자 로그인</h1>
        <p className="admin-login-description">관리자 계정으로 로그인해 주세요.</p>
        {checking ? <p className="admin-login-status" role="status">로그인 상태를 확인하고 있어요.</p> : (
          <form className="admin-login-form" onSubmit={submit} noValidate aria-busy={busy}>
            <label htmlFor="admin-email">이메일</label>
            <input id="admin-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} placeholder="관리자 이메일 주소" />
            <label htmlFor="admin-password">비밀번호</label>
            <div className="admin-login-password">
              <input id="admin-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 보기"} aria-pressed={showPassword}>{showPassword ? "숨기기" : "보기"}</button>
            </div>
            {error ? <p className="admin-alert" role="alert">{error}</p> : null}
            <button className="btn primary admin-login-submit" type="submit" disabled={busy}>{busy ? "로그인 중…" : "관리자 로그인"}</button>
          </form>
        )}
        <a className="admin-login-back" href="/">가게 화면으로</a>
      </section>
    </main>
  );
}

export function AdminLogoutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  async function logout() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await adminRequest("/api/auth/admin", { method: "DELETE" }, false);
      window.location.replace("/admin/login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "로그아웃하지 못했어요. 다시 시도해 주세요.");
      pending.current = false;
      setBusy(false);
    }
  }
  return <div className="admin-logout"><button className="btn" type="button" disabled={busy} onClick={() => void logout()}>{busy ? "로그아웃 중…" : "로그아웃"}</button>{error ? <p role="alert">{error}</p> : null}</div>;
}
