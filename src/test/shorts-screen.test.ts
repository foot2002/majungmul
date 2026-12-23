import { afterEach, expect, it, vi } from "vitest";
import {
  holdShortsScreen,
  releaseShortsScreen,
  shortsScreenHeld,
} from "../majungmul/shorts-renderer";

const sentinel = () =>
  Object.assign(new EventTarget(), { release: vi.fn(async () => {}), released: false });
afterEach(() => {
  releaseShortsScreen();
  vi.unstubAllGlobals();
});

it("reports rejection, coalesces requests and observes system release and reacquisition", async () => {
  const one = sentinel(),
    two = sentinel();
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("denied"))
    .mockResolvedValueOnce(one)
    .mockResolvedValue(two);
  vi.stubGlobal("navigator", { wakeLock: { request } });
  expect(await holdShortsScreen()).toBe(false);
  expect(shortsScreenHeld()).toBe(false);
  await Promise.all([holdShortsScreen(), holdShortsScreen()]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(shortsScreenHeld()).toBe(true);
  one.dispatchEvent(new Event("release"));
  expect(shortsScreenHeld()).toBe(false);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(shortsScreenHeld()).toBe(true));
  releaseShortsScreen();
  releaseShortsScreen();
  expect(two.release).toHaveBeenCalledOnce();
});

it("releases late arrivals without disturbing a newer job", async () => {
  const late = sentinel(),
    current = sentinel();
  let resolve!: (value: typeof late) => void;
  const request = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    )
    .mockResolvedValue(current);
  vi.stubGlobal("navigator", { wakeLock: { request } });
  const pending = holdShortsScreen();
  releaseShortsScreen();
  expect(await holdShortsScreen()).toBe(true);
  resolve(late);
  expect(await pending).toBe(false);
  expect(late.release).toHaveBeenCalledOnce();
  expect(shortsScreenHeld()).toBe(true);
  releaseShortsScreen();
  expect(current.release).toHaveBeenCalledOnce();
});
