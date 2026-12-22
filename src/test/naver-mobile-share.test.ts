import { afterEach, describe, expect, it, vi } from "vitest";
import {
  prepareNaverPhotos,
  naverMobilePhotos,
  missingNaverPhoto,
} from "@/majungmul/naver-mobile-share";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Naver photo preparation", () => {
  it("prepares all five ordered photos and rejects partial downloads", async () => {
    const fetchPhoto = vi.fn(async (src: string) => ({
      ok: true,
      blob: async () => new Blob([src], { type: "image/png" }),
    }));
    vi.stubGlobal("fetch", fetchPhoto);
    const files = await prepareNaverPhotos(
      ["/1.png", "/2.png", "/3.png", "/4.png", "/5.png"],
      new AbortController().signal,
    );
    expect(files.map((f) => f.name)).toEqual([
      "blog-photo-1.png",
      "blog-photo-2.png",
      "blog-photo-3.png",
      "blog-photo-4.png",
      "blog-photo-5.png",
    ]);
    fetchPhoto.mockResolvedValueOnce({ ok: false, blob: async () => new Blob() });
    await expect(prepareNaverPhotos(["/bad.png"], new AbortController().signal)).rejects.toThrow(
      /사진/,
    );
  });
  it("rejects invalid sources and cancelled requests before fetching", async () => {
    const fetchPhoto = vi.fn();
    vi.stubGlobal("fetch", fetchPhoto);
    await expect(
      prepareNaverPhotos(["javascript:alert(1)"], new AbortController().signal),
    ).rejects.toThrow();
    const controller = new AbortController();
    controller.abort();
    await expect(prepareNaverPhotos(["/photo.png"], controller.signal)).rejects.toThrow();
    expect(fetchPhoto).not.toHaveBeenCalled();
  });
});

describe("saved blog image selection", () => {
  it.each([undefined, "/ready.png"])(
    "never substitutes originals or a subset when one selected image is missing (%s)",
    (src) => {
      const media = naverMobilePhotos(["/original.jpg"], {
        key: "saved",
        mode: "ai",
        phase: "ready",
        count: 2,
        cards: [
          {
            id: "a",
            title: "첫 사진",
            selected: true,
            slot: 0,
            mediaId: "a",
            ...(src ? { src } : {}),
          },
          { id: "b", title: "두번째 사진", selected: true, slot: 1, mediaId: "b" },
        ],
      });
      expect(media.photos).toEqual([]);
      expect(media.photoNotice).toContain("홍보사진");
    },
  );
  it("uses all restored selections in slot order and preserves explicit original mode", () => {
    const state = {
      key: "saved",
      mode: "ai" as const,
      phase: "ready" as const,
      count: 2 as const,
      cards: [
        { id: "b", title: "둘", selected: true, slot: 1, src: "/b.png" },
        { id: "c", title: "제외", selected: false, slot: 2 },
        { id: "a", title: "하나", selected: true, slot: 0, src: "/a.png" },
      ],
    };
    expect(naverMobilePhotos(["/original.jpg"], state)).toEqual({ photos: ["/a.png", "/b.png"] });
    expect(naverMobilePhotos(["/original.jpg"], { ...state, mode: "original" })).toEqual({
      photos: ["/original.jpg"],
    });
  });
});

it("blocks missing/filtered selected photos without requiring non-photo references as attachments", () => {
  const materials = { ready: { src: "photo" }, hidden: { src: "photo" }, notes: { src: "text" } };
  expect(missingNaverPhoto(["ready", "notes"], materials, ["ready"])).toBe(false);
  expect(missingNaverPhoto(["ready", "missing"], materials, ["ready"])).toBe(true);
  expect(missingNaverPhoto(["ready", "hidden"], materials, ["ready"])).toBe(true);
});
