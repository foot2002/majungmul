import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/dom";
import { SHELL_HTML } from "@/majungmul/shell";

vi.mock("@/lib/ai/client", () => ({
  getAiConfiguration: vi.fn(async () => ({ environment: "dev", defaultProvider: "openai", providers: [] })),
  resolveAiProvider: () => "openai",
  createAiSample: () => null,
  saveAiPreference: vi.fn(),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let removeListeners = () => {};

beforeEach(() => {
  vi.resetModules();
  window.history.replaceState(null, "", "/");
  const docEvents = vi.spyOn(document, "addEventListener");
  const windowEvents = vi.spyOn(window, "addEventListener");
  removeListeners = () => {
    docEvents.mock.calls.forEach(([type, listener, options]) => document.removeEventListener(type, listener, options));
    windowEvents.mock.calls.forEach(([type, listener, options]) => window.removeEventListener(type, listener, options));
  };
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 30));
  removeListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

async function startAt(path: string, me: unknown = { ok: true, db: true, user: null }) {
  window.history.replaceState(null, "", path);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const target = String(url);
    if (target.includes("/api/health/db")) return json({ ok: true });
    if (target.includes("/api/auth/me")) return json(me);
    if (target.includes("/api/industries")) return json({ ok: true, industries: [] });
    return json({ ok: true });
  }));
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
}

it("opens the login screen from ?view=login and clears the query", async () => {
  await startAt("/?view=login");
  await waitFor(() => expect(document.body.textContent).toContain("가입한 이메일로 들어와 주세요"));
  expect(location.search).not.toContain("view=");
});

it("sends a signed-in visit to ?view=signup home and clears the query", async () => {
  localStorage.setItem("gk2-session", JSON.stringify({ id: "user-1", email: "boss@store.com", name: "사장님" }));
  await startAt("/?view=signup", { ok: true, db: true, user: { id: "user-1", email: "boss@store.com", name: "사장님" } });
  await waitFor(() => expect(document.body.textContent).toContain("오늘"));
  expect(document.body.textContent).not.toContain("가입하고 시작하기");
  expect(location.search).not.toContain("view=");
});

it("shows login and signup on the free-use sidebar and phone bar", async () => {
  await startAt("/?mode=guest");
  await waitFor(() => expect(document.querySelector('#sideNav a[href="/?view=login"]')).toBeTruthy());
  expect(document.querySelector('#sideNav a[href="/?view=signup"]')?.textContent).toBe("회원가입");
  expect(document.querySelector('.app-guest-auth a[href="/?view=login"]')?.textContent).toBe("로그인");
  expect(document.querySelector('.app-guest-auth a[href="/?view=signup"]')?.textContent).toBe("회원가입");
});

it("sends a free-use shorts attempt to the signup screen", async () => {
  const assign = vi.fn();
  const previous = window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...previous, search: "?mode=guest", assign },
  });
  try {
    const { handleMediaAction } = await import("@/majungmul/media-studio");
    const handled = await handleMediaAction("shortsGenerate", "", () => {}, () => {});
    expect(handled).toBe(true);
    expect(assign).toHaveBeenCalledWith("/?view=signup");
    expect(sessionStorage.getItem("mj_next")).toBe("/pricing");
  } finally {
    Object.defineProperty(window, "location", { configurable: true, value: previous });
  }
});
