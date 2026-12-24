import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { AdminLoginPage, AdminLogoutButton } from "@/site/admin-auth";
import { Route } from "@/routes/admin";

const AdminPage = Route.options.component as ComponentType;

vi.mock("@/site/admin-support", () => ({ AdminSupport: () => <div>고객지원 관리 화면</div> }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn();
const replace = vi.fn();
const originalLocation = window.location;
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(json({ ok: false }, 401));
  replace.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "location", { configurable: true, value: { ...originalLocation, replace } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
});

async function form() {
  render(<AdminLoginPage />);
  return screen.findByRole("button", { name: "관리자 로그인" });
}
function credentials() {
  fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "admin@example.test" } });
  fireEvent.change(screen.getByLabelText("비밀번호", { exact: true }), { target: { value: "fixture-only" } });
}

describe("administrator login form", () => {
  it("has labeled fields and a password visibility control", async () => {
    await form();
    expect(screen.getByRole("heading", { name: "관리자 로그인" })).toBeInTheDocument();
    expect(screen.getByLabelText("이메일")).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("비밀번호", { exact: true })).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 보기" }));
    expect(screen.getByLabelText("비밀번호", { exact: true })).toHaveAttribute("type", "text");
    expect(screen.getByRole("link", { name: "가게 화면으로" })).toHaveAttribute("href", "/");
  });
  it("validates empty credentials before contacting the server", async () => {
    fireEvent.click(await form());
    expect(await screen.findByRole("alert")).toHaveTextContent("이메일과 비밀번호");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each(["admin", "support"])("uses the dedicated login endpoint and returns a %s to administration", async (access) => {
    const submit = await form();
    credentials();
    fetchMock.mockResolvedValue(json({ ok: true, access }));
    fireEvent.click(submit);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/auth/admin");
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: "POST", credentials: "include", body: JSON.stringify({ email: "admin@example.test", password: "fixture-only" }) });
  });
  it("redirects an already authenticated administrator without showing a login form", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, access: "admin" }));
    render(<AdminLoginPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
    expect(screen.queryByRole("button", { name: "관리자 로그인" })).not.toBeInTheDocument();
  });
  it("lets an ordinary signed-in member enter different administrator credentials", async () => {
    fetchMock.mockResolvedValue(json({ ok: false, error: "관리자 계정으로 로그인해 주세요." }, 403));
    await form();
    expect(screen.getByRole("alert")).toHaveTextContent("관리자 계정");
    expect(replace).not.toHaveBeenCalled();
  });
  it.each([401, 403, 429, 503])("shows a server error (%s) without navigating", async (status) => {
    const submit = await form();
    credentials();
    fetchMock.mockResolvedValue(json({ ok: false, error: "로그인할 수 없어요. 다시 확인해 주세요." }, status));
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("로그인할 수 없어요");
    expect(submit).toBeEnabled();
    expect(replace).not.toHaveBeenCalled();
  });
  it("keeps the form retryable after a network failure", async () => {
    const submit = await form();
    credentials();
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("연결");
    expect(submit).toBeEnabled();
  });
  it("does not treat malformed success JSON as an authenticated session", async () => {
    const submit = await form();
    credentials();
    fetchMock.mockResolvedValue(json({ ok: true }));
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("확인");
    expect(replace).not.toHaveBeenCalled();
  });
  it("prevents duplicate submissions while the first login is pending", async () => {
    const submit = await form();
    credentials();
    let resolve!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((done) => { resolve = done; }));
    fireEvent.click(submit);
    fireEvent.submit(submit.closest("form")!);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(submit).toBeDisabled();
    await act(async () => resolve(json({ ok: true, access: "admin" })));
  });
});

describe("administrator entry", () => {
  it("redirects unauthenticated /admin visitors to the dedicated login", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin/login"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("navigation", { name: "관리 메뉴" })).not.toBeInTheDocument();
  });
  it("shows a denied message and a way to switch accounts for ordinary members", async () => {
    fetchMock.mockResolvedValue(json({ ok: false, error: "관리자 권한이 필요해요." }, 403));
    render(<AdminPage />);
    expect(await screen.findByRole("link", { name: "관리자 계정으로 로그인" })).toHaveAttribute("href", "/admin/login");
    expect(replace).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("retries a server failure instead of misreporting permission denial", async () => {
    fetchMock.mockResolvedValue(json({ ok: false, error: "서버 연결을 확인해 주세요." }, 503));
    render(<AdminPage />);
    const retry = await screen.findByRole("button", { name: "다시 확인" });
    expect(replace).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(json({ ok: true, access: "support" }));
    fireEvent.click(retry);
    expect(await screen.findByText("고객지원 관리 화면")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "관리 메뉴" })).not.toBeInTheDocument();
  });
  it("loads the dashboard only after validating an administrator session", async () => {
    fetchMock.mockImplementation(async (url: string) => url === "/api/auth/admin"
      ? json({ ok: true, access: "admin" })
      : json({ ok: true, overview: { members: 3, posts: 2, services: 1, recent: [] } }));
    render(<AdminPage />);
    expect(await screen.findByRole("navigation", { name: "관리 메뉴" })).toBeInTheDocument();
    expect(await screen.findByText("최근 가입")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  });
  it("returns to login when an administrator API reports session expiry", async () => {
    fetchMock.mockImplementation(async (url: string) => url === "/api/auth/admin" ? json({ ok: true, access: "admin" }) : json({ ok: false }, 401));
    render(<AdminPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin/login"));
  });
});

describe("administrator logout", () => {
  it("clears the session and returns to the dedicated login", async () => {
    fetchMock.mockResolvedValue(json({ ok: true }));
    render(<AdminLogoutButton />);
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin/login"));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/admin", expect.objectContaining({ method: "DELETE", credentials: "include" }));
  });
  it("keeps failures visible rather than claiming logout succeeded", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    render(<AdminLogoutButton />);
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("연결");
    expect(replace).not.toHaveBeenCalled();
  });
});
