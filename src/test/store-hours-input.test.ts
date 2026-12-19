import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { SHELL_HTML } from "@/majungmul/shell";

vi.mock("@/lib/ai/client", () => ({
  getAiConfiguration: vi.fn(async () => ({ environment: "dev", defaultProvider: "openai", providers: [] })),
  resolveAiProvider: () => "openai",
  createAiSample: () => null,
  saveAiPreference: vi.fn(),
}));

const freeKey = "8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c";
const stateKey = `gk2-free:${freeKey}:state`;
const savedHours = "매일 10:00–21:00";
const el = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
let removeListeners = () => {};

beforeEach(() => {
  vi.resetModules();
  window.history.replaceState(null, "", "/?mode=guest&view=store");
  localStorage.setItem("mj_free_key", freeKey);
  localStorage.setItem(stateKey, JSON.stringify({ profile: {
    industry: "cafe", industryPicked: true, name: "테스트 가게", area: "동네", hours: savedHours,
    menu: [], strengths: [], tone: "warm", banned: [], extra: {}, fields: {},
  } }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    ok: true, quota: { used: 0, limit: 10, remaining: 10 },
  })));
  const docEvents = vi.spyOn(document, "addEventListener");
  const windowEvents = vi.spyOn(window, "addEventListener");
  removeListeners = () => {
    docEvents.mock.calls.forEach(([type, listener, options]) => document.removeEventListener(type, listener, options));
    windowEvents.mock.calls.forEach(([type, listener, options]) => window.removeEventListener(type, listener, options));
  };
});

afterEach(() => {
  removeListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

async function openHours() {
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/free/quota", expect.anything()));
  fireEvent.click(el('[data-act=v2Edit][data-v="2"]'));
  await waitFor(() => expect(el('[data-act=v2Edit][data-v="3"]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=v2Edit][data-v="3"]'));
  await waitFor(() => expect(el('[data-v2hour=open]')).toBeInTheDocument());
}

async function enableBreak() {
  fireEvent.click(el('[data-act=v2Break]'));
  await waitFor(() => expect(el('[data-v2hour=breakStart]')).toBeInTheDocument());
}

it.each(["open", "close", "breakStart", "breakEnd"])(
  "keeps the %s input and its focus through consecutive native time changes", async (field) => {
    await openHours();
    if (field.startsWith("break")) await enableBreak();
    const input = el<HTMLInputElement>(`[data-v2hour=${field}]`);
    input.focus();
    for (const value of ["13:00", "13:30", "01:30"]) {
      fireEvent.input(input, { target: { value } });
      fireEvent.change(input, { target: { value } });
      expect(el(`[data-v2hour=${field}]`)).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(el('.mj-v2-preview b').textContent).toContain(value);
    }
  },
);

it("updates the preview and custom chip during input and saves both times on the first click", async () => {
  await openHours();
  fireEvent.input(el('[data-v2hour=open]'), { target: { value: "13:15" } });
  fireEvent.input(el('[data-v2hour=close]'), { target: { value: "22:45" } });
  expect(el('.mj-v2-preview b').textContent).toBe("매일 13:15–22:45");
  expect(el('[data-act=v2HourCustom]')).toHaveAttribute("aria-pressed", "true");
  expect(el('[data-act=v2HourPreset]')).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(el('[data-act=v2FillNext]'));
  await waitFor(() => expect(document.querySelector('[data-v2hour=open]')).toBeNull());
  expect(JSON.parse(localStorage.getItem(stateKey)!).profile.hours).toBe("매일 13:15–22:45");
  fireEvent.click(el('[data-act=v2Edit][data-v="2"]'));
  await waitFor(() => expect(el('[data-act=v2Edit][data-v="3"]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=v2Edit][data-v="3"]'));
  await waitFor(() => expect(el('[data-v2hour=open]')).toBeInTheDocument());
  expect(el<HTMLInputElement>('[data-v2hour=open]').value).toBe("13:15");
  expect(el<HTMLInputElement>('[data-v2hour=close]').value).toBe("22:45");
});

it("does not change the opening-hours preset when editing a break time", async () => {
  await openHours();
  await enableBreak();
  fireEvent.change(el('[data-v2hour=breakStart]'), { target: { value: "14:30" } });
  expect(el('[data-act=v2HourPreset][data-v="10:00|21:00"]')).toHaveAttribute("aria-pressed", "true");
  expect(el('[data-act=v2HourCustom]')).toHaveAttribute("aria-pressed", "false");
  expect(el('.mj-v2-preview b').textContent).toContain("브레이크 14:30–17:00");
});

it.each(["open", "breakEnd"])("keeps an incomplete %s edit editable and prevents saving old hours", async (field) => {
  await openHours();
  if (field.startsWith("break")) await enableBreak();
  const input = el<HTMLInputElement>(`[data-v2hour=${field}]`);
  input.focus();
  fireEvent.input(input, { target: { value: "" } });
  fireEvent.change(input, { target: { value: "" } });
  expect(document.activeElement).toBe(input);
  expect(el('.mj-v2-preview b').textContent).not.toContain(savedHours);
  fireEvent.click(el('[data-act=v2FillNext]'));
  await waitFor(() => expect(el('#toast').textContent).toContain("여는 날과 시간"));
  expect(input).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(stateKey)!).profile.hours).toBe(savedHours);
});
