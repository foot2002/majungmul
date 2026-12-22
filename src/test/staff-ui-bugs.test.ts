import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { SHELL_HTML } from "@/majungmul/shell";
import { viewV2Status } from "@/majungmul/status-v2";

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
    if (target.includes("/api/auth/logout")) return json({ ok: true });
    if (target.includes("/api/industries")) return json({ ok: true, industries: [] });
    if (target.includes("/api/shop/state")) return json({ ok: true, state: null });
    if (target.includes("/api/shop/materials")) return json({ ok: true, materials: {} });
    if (target.includes("/api/channels/credentials")) return json({ ok: true, channels: {} });
    if (target.includes("/api/post/quota")) return json({ ok: true, quota: { status: "active", createLimit: 10, remaining: 10, created: 0, period: "day" } });
    return json({ ok: true });
  }));
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
}

it("clears this account browser data on logout and keeps the free-use key", async () => {
  const user = { id: "user-1", email: "boss@store.com", name: "사장님" };
  localStorage.setItem("gk2-session", JSON.stringify(user));
  localStorage.setItem("gk2-state", JSON.stringify({ profile: { name: "회원카페" }, accountEmail: user.email, seenLanding: true, setupDone: true }));
  localStorage.setItem("gk2-mats", JSON.stringify({ photo: { summary: "회원 사진" } }));
  localStorage.setItem("mj_free_key", "8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c");
  localStorage.setItem("gk2-free:8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c:state", JSON.stringify({ profile: { name: "무료가게" } }));
  sessionStorage.setItem("mj_help_context", "회원 화면");
  await startAt("/", { ok: true, db: true, user });
  await waitFor(() => expect(document.body.textContent).toContain("오늘"));
  fireEvent.click(document.querySelector('[data-act=v2Account]')!);
  fireEvent.click(document.querySelector('[data-act=logout]')!);
  await waitFor(() => expect(document.body.textContent).toContain("로그아웃했어요"));
  expect(localStorage.getItem("gk2-session")).toBeNull();
  expect(localStorage.getItem("gk2-state")).toBeNull();
  expect(localStorage.getItem("gk2-mats")).toBeNull();
  expect(sessionStorage.getItem("mj_help_context")).toBeNull();
  expect(localStorage.getItem("mj_free_key")).toBe("8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c");
  expect(localStorage.getItem("gk2-free:8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c:state")).toContain("무료가게");
});

it("keeps the place number sheet open when the input is tapped", async () => {
  await startAt("/?mode=guest");
  await waitFor(() => expect(document.querySelector('[data-act=nav][data-v=status]')).toBeTruthy());
  fireEvent.click(document.querySelector('[data-act=nav][data-v=status]')!);
  await waitFor(() => expect(document.querySelector('[data-act=v2PlaceSheet]')).toBeTruthy());
  fireEvent.click(document.querySelector('[data-act=v2PlaceSheet]')!);
  await waitFor(() => expect(document.querySelector("#psDir")).toBeTruthy());
  fireEvent.click(document.querySelector("#psDir")!);
  fireEvent.input(document.querySelector("#psDir")!, { target: { value: "12" } });
  expect(document.querySelector("#psDir")).toBeTruthy();
  expect(document.body.textContent).toContain("플레이스 숫자 적기");
  expect((document.querySelector("#psDir") as HTMLInputElement).value).toBe("12");
});

it("sends camera capture and album picks to different file inputs", async () => {
  const clicks: string[] = [];
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function click(this: HTMLInputElement) {
    clicks.push(`${this.id}:${this.getAttribute("capture") || ""}:${this.accept}`);
  });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("pointer: coarse"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
  await startAt("/?mode=guest");
  await waitFor(() => expect(document.querySelector('[data-act=nav][data-v=create], [data-act=homePhoto], [data-act=photoAlbum]')).toBeTruthy());
  const start = document.querySelector("[data-act=homePhoto]") || document.querySelector('[data-act=nav][data-v=create]');
  if (!document.querySelector("[data-act=photoAlbum]") && start) fireEvent.click(start);
  await waitFor(() => expect(document.querySelector("[data-act=photoAlbum]")).toBeTruthy());
  fireEvent.click(document.querySelector("[data-act=photoShoot]")!);
  await waitFor(() => expect(clicks).toHaveLength(1));
  fireEvent.click(document.querySelector("[data-act=photoAlbum]")!);
  await waitFor(() => expect(clicks).toHaveLength(2));
  expect(clicks).toEqual([
    "fileCam:environment:image/*",
    "fileAlbum::image/*",
  ]);
  expect(SHELL_HTML).toContain('id="fileCam" accept="image/*" capture="environment"');
  expect(SHELL_HTML).toContain('id="fileAlbum" accept="image/*" multiple');
  expect(SHELL_HTML).not.toContain('id="fileAlbum" accept="image/*" capture');
});

it("locks the app to a light color scheme", () => {
  const root = readFileSync("src/routes/__root.tsx", "utf8");
  const css = readFileSync("src/majungmul/mobile.css", "utf8");
  expect(root).toContain('data-theme="light"');
  expect(root).toContain('name: "color-scheme", content: "light"');
  expect(css).toContain("color-scheme: only light");
  expect(css).toContain("--ink: #16181D");
});

it("keeps typed place numbers on the sheet markup", () => {
  const html = viewV2Status({
    quota: "", range: "12월 1일 – 12월 7일", todos: [], days: [], stats: [], posts: [], scores: [],
    placeNote: "직접 적어요", placeOpen: true, placeLogs: "", placeDir: "8", placeCall: "3",
  });
  expect(html).toContain('id="psDir"');
  expect(html).toContain('value="8"');
  expect(html).toContain('value="3"');
  expect(html).toContain('data-stop="1"');
});
