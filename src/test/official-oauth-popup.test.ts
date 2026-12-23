import { afterEach, expect, it, vi } from "vitest";
import { awaitOfficialPopup, reserveOfficialPopup } from "@/lib/sns/official-oauth-popup";

const attempt = "a".repeat(64);
function login() {
  vi.useFakeTimers();
  const closeChannel = vi.fn();
  let channel!: EventTarget;
  vi.stubGlobal(
    "BroadcastChannel",
    class extends EventTarget {
      constructor() {
        super();
        channel = this;
      }
      close = closeChannel;
      postMessage = vi.fn();
    },
  );
  const popup = { closed: false, location: { replace: vi.fn() } };
  const controller = new AbortController();
  const result = awaitOfficialPopup(
    popup as unknown as Window,
    "https://accounts.google.com/",
    "youtube",
    attempt,
    controller.signal,
  );
  return { result, popup, channel, closeChannel, controller };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("releases resources on a closed popup after the editor regains focus", async () => {
  const { result, popup, closeChannel } = login();
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  popup.closed = true;
  vi.advanceTimersByTime(1000);
  expect(closeChannel).not.toHaveBeenCalled();
  focus.mockReturnValue(true);
  vi.advanceTimersByTime(1000);
  await expect(result).rejects.toThrow("창을 닫");
  expect(closeChannel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
it("expires an unanswered official login and releases timers and channel", async () => {
  const { result, closeChannel } = login();
  vi.advanceTimersByTime(10 * 60_000);
  await expect(result).rejects.toThrow("시간이 지났");
  expect(closeChannel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
it("releases the channel when the account or draft changes", async () => {
  const { result, closeChannel, controller } = login();
  controller.abort();
  await expect(result).rejects.toThrow();
  expect(closeChannel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
it("reports provider denial from an authenticated callback", async () => {
  const { result, channel } = login();
  channel.dispatchEvent(
    new MessageEvent("message", {
      origin: location.origin,
      data: {
        type: "official-oauth-result",
        attempt,
        platform: "youtube",
        error: "access_denied",
      },
    }),
  );
  await expect(result).rejects.toThrow("권한을 허용하지");
});
it("uses redirect mode when isolated popup messaging is unavailable", () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const open = vi.spyOn(window, "open");
  expect(reserveOfficialPopup()).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

it("preserves the editor when a mobile webview returns the current window as the popup", () => {
  document.body.innerHTML = "<textarea>my draft</textarea>";
  vi.stubGlobal("BroadcastChannel", class {});
  vi.spyOn(window, "open").mockReturnValue(window);
  const result = reserveOfficialPopup();
  expect(result === null).toBe(true);
  expect(document.querySelector("textarea")?.textContent).toBe("my draft");
});

it("requests the saved redirect flow when the browser denies channel construction", async () => {
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      constructor() {
        throw new Error("Storage unavailable");
      }
    },
  );
  const popup = { closed: false, location: { replace: vi.fn() } };
  await expect(
    awaitOfficialPopup(
      popup as unknown as Window,
      "https://accounts.google.com/",
      "youtube",
      attempt,
      new AbortController().signal,
    ),
  ).resolves.toBe("redirect");
  expect(popup.location.replace).not.toHaveBeenCalled();
});
