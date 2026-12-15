import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaBrief, MediaPhoto } from "../majungmul/media";

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
  generated: [] as MediaPhoto[],
  connection: "missing",
}));
vi.mock("../majungmul/media", async (original) => ({
  ...(await original<typeof import("../majungmul/media")>()),
  recordVideo: mocks.record,
  videoMimeType: () => "video/mp4",
}));
vi.mock("../majungmul/ai-scenes", () => ({
  aiScenePhotos: () => mocks.generated,
  aiScenesHtml: () => '<section class="ai-scenes"></section>',
  aiVideoConnection: () => mocks.connection,
  handleAiSceneAction: async () => false,
  mountAiScenes: () => {},
}));

const brief: MediaBrief = {
  name: "제육가게",
  area: "목동",
  hours: "10–20",
  topic: "제육볶음",
  captions: "",
  photos: [{ id: "store", src: "/store.jpg", caption: "빈 매장", example: false }],
};
const staged: MediaPhoto = {
  id: "staged",
  src: "/stew.jpg",
  caption: "제육볶음",
  example: false,
  aiStaged: true,
};

beforeEach(() => {
  vi.resetModules();
  mocks.generated = [];
  mocks.connection = "missing";
  mocks.record
    .mockReset()
    .mockResolvedValue({ blob: new Blob(["video"], { type: "video/mp4" }), extension: "mp4" });
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL() {
        return "blob:test-video";
      }
      static override revokeObjectURL() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const studio = await import("../majungmul/media-studio");
  const toast = vi.fn();
  const render = () => {
    document.body.innerHTML = studio.mediaStudioHtml(brief);
  };
  render();
  return {
    act: (name: string) => studio.handleMediaAction(name, "", render, toast),
    toast,
    studio,
    render,
  };
}

describe("15-second video creation regression", () => {
  it("keeps legacy video controls hidden and still blocks composition without a completed clip", async () => {
    const { act } = await setup();
    expect(document.querySelector(".media-video-column, .media-scenes, .ai-scenes")).toBeNull();
    expect(document.querySelector('[data-act="makeMediaVideo"]')).toBeNull();
    expect(document.querySelector('[data-act="makePhotoVideo"]')).toBeNull();
    expect(document.querySelector('[data-act="saveMediaCard"]')).not.toBeNull();
    expect(document.querySelector('[data-act="shortsGenerate"]')).not.toBeNull();
    await act("makeMediaVideo");
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("does not count a generated still image as a moving AI clip even with a configured provider", async () => {
    mocks.generated = [staged];
    mocks.connection = "ready";
    const { act } = await setup();
    await act("makeMediaVideo");
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("retains the existing completed-clip composition handler while its panel is hidden", async () => {
    mocks.generated = [{ ...staged, clip: "https://v3b.fal.media/clip.mp4" }];
    const { act, toast } = await setup();
    await act("makeMediaVideo");
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record.mock.calls[0]![0].generated[0].clip).toBe("https://v3b.fal.media/clip.mp4");
    expect(toast).toHaveBeenCalledWith("AI 장면을 포함한 15초 영상을 만들었어요.");
    expect(document.querySelector(".media-video-column, a[download]")).toBeNull();
  });
  it("creates a photo-only video only via its explicit action and labels the result accurately", async () => {
    mocks.generated = [{ ...staged, clip: "https://v3b.fal.media/clip.mp4" }];
    const { act, toast } = await setup();
    await act("makePhotoVideo");
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record.mock.calls[0]![0].generated[0].clip).toBeUndefined();
    expect(toast).toHaveBeenCalledWith("사진 편집 영상을 만들었어요. AI 동영상은 포함되지 않았어요.");
    await act("resetMediaVideo");
    expect(document.querySelector("a[download]")).toBeNull();
    expect(document.querySelector('[data-act="makeMediaVideo"]')).toBeNull();
  });
});


it("keeps five source photos in selection order for media and SNS publishing", async () => {
  const { promotionBrief } = await import("../majungmul/media-studio");
  const ids = ["a", "b", "c", "d", "e", "f"];
  const materials = Object.fromEntries(ids.map(id => [id, { id, src: "photo", thumb: `/${id}.jpg`, status: "ready" }]));
  const result = promotionBrief({ photoMat: "a", photo: "/a.jpg", mats: ids, topic: "소개", drafts: {} }, materials,
    { name: "가게", area: "동네", hours: "" });
  expect(result.photos.map(photo => photo.id)).toEqual(ids.slice(0, 5));
});
