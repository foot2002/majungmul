import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { AdminSupport } from "@/site/admin-support";

const fetchMock = vi.fn();
const replace = vi.fn();
const originalLocation = window.location;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
beforeEach(() => {
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "location", { configurable: true, value: { ...originalLocation, replace } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
});

it.each(["inquiries", "partners", "notices", "faqs"] as const)("recovers an expired session in the real %s support view", async (initialTab) => {
  fetchMock.mockImplementation(async () => json({ ok: false, error: "로그인해 주세요." }, 401));
  render(<AdminSupport initialTab={initialTab} />);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin/login"));
  expect(fetchMock.mock.calls.some(([path]) => path === "/api/auth/admin")).toBe(true);
});

it("reports a server outage instead of treating support's legacy 401 response as an expired session", async () => {
  fetchMock.mockImplementation(async (path: string) => path === "/api/auth/admin"
    ? json({ ok: false, error: "관리자 권한을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." }, 503)
    : json({ ok: false, error: "로그인해 주세요." }, 401));
  render(<AdminSupport />);
  expect(await screen.findByText("관리자 권한을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.")).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});

it("keeps a support-only permission denial separate from authentication expiry", async () => {
  fetchMock.mockImplementation(async () => json({ ok: false, error: "관리자만 볼 수 있어요." }, 403));
  render(<AdminSupport />);
  expect(await screen.findByText("관리자만 볼 수 있어요.")).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.some(([path]) => path === "/api/auth/admin")).toBe(false);
});

it("asks for a retry if a transient support failure recovers during the session probe", async () => {
  fetchMock.mockImplementation(async (path: string) => path === "/api/auth/admin"
    ? json({ ok: true, access: "support" })
    : json({ ok: false, error: "로그인해 주세요." }, 401));
  render(<AdminSupport />);
  expect(await screen.findByText("요청을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.")).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});
