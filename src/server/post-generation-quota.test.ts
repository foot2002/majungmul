import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSchema, type AiResult } from "../lib/ai/contracts";
import { requestAiJson } from "../lib/ai/functions";
import { generateJson } from "../lib/ai/service.server";
import { createMemoryUsageStore, readGuestQuota } from "./ai-usage";
import { issueGuestToken } from "./ai-access";

const setup = vi.hoisted(() => ({
  request: new Request("https://example.com/api"),
  store: null as unknown,
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn() {
    return {
      validator() {
        return this;
      },
      handler(fn: unknown) {
        return fn;
      },
    };
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => setup.request,
  setResponseStatus: vi.fn(),
}));
vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getUserFromRequest: async () => null,
  isBlockedSession: async () => false,
}));
vi.mock("./ai-usage", async (original) => ({
  ...(await original<typeof import("./ai-usage")>()),
  createPostgresUsageStore: () => setup.store,
}));
vi.mock("../lib/ai/service.server", () => ({ generateJson: vi.fn() }));

const photo = {
  index: 0,
  summary: "메뉴 사진",
  kind: "메뉴",
  storePhoto: true,
  faces: false,
  menu: [],
};
const drafts = Object.fromEntries(
  ["blog", "insta", "shorts", "threads", "facebook", "daangn"].map((channel) => [
    channel,
    { body: channel === "shorts" ? "첫 줄\n둘째 줄\n마지막 줄" : "오늘도 편하게 들러주세요." },
  ]),
);
const rules = {
  banned: ["금지어"],
  menu: [],
  hours: "",
  ownerNotes: "",
  photoPermissions: [{ face: false, store: false }],
};
const photoInput = {
  provider: "openai" as const,
  prompt: "사진 설명",
  task: "photoPromotion" as const,
  images: ["data:image/jpeg;base64,YQ=="],
  postRules: rules,
  modelTier: "default" as const,
};
const success = (value: unknown): AiResult => ({
  ok: true,
  json: JSON.stringify(value),
  provider: "openai",
  model: "test",
});
let key: string;
let store: ReturnType<typeof createMemoryUsageStore>;
beforeEach(() => {
  process.env["SESSION_SECRET"] = "test-session-secret-value";
  const issued = issueGuestToken();
  key = issued.key;
  setup.request = new Request("https://example.com/api", {
    headers: { cookie: `mj_guest=${issued.value}` },
  });
  setup.store = store = createMemoryUsageStore({ limit: 1 });
  vi.mocked(generateJson).mockReset();
});

describe("generated post quota", () => {
  it("accepts bounded shop rules and rejects oversized input", () => {
    expect(generateSchema.safeParse(photoInput).success).toBe(true);
    expect(
      generateSchema.safeParse({
        ...photoInput,
        postRules: { ...rules, banned: ["word".repeat(5000)] },
      }).success,
    ).toBe(false);
  });
  it("returns photo findings for consent while withholding the drafts and releasing the allowance", async () => {
    vi.mocked(generateJson).mockResolvedValueOnce(
      success({ topic: "주제", photos: [{ ...photo, faces: true }], drafts }),
    );
    const result = await requestAiJson({ data: photoInput });
    expect(result.ok && JSON.parse(result.json)).toMatchObject({
      photos: [{ faces: true }],
      drafts: null,
    });
    expect(await readGuestQuota(store, key)).toMatchObject({ used: 0, remaining: 1 });
  });
  it("includes one quality revision within the original photo post and respects the owner's face consent", async () => {
    const original = { ...drafts, shorts: { body: "한 줄만 있어요" } };
    vi.mocked(generateJson)
      .mockResolvedValueOnce(
        success({ topic: "주제", photos: [{ ...photo, faces: true }], drafts: original }),
      )
      .mockResolvedValueOnce(success(drafts));
    const result = await requestAiJson({
      data: {
        ...photoInput,
        postRules: { ...rules, photoPermissions: [{ face: true, store: false }] },
      },
    });
    expect(result.ok && JSON.parse(result.json).drafts.shorts).toEqual(drafts["shorts"]);
    expect(vi.mocked(generateJson).mock.calls.map(([input]) => input.task)).toEqual([
      "photoPromotion",
      "drafts",
    ]);
    expect(await readGuestQuota(store, key)).toMatchObject({ used: 1, remaining: 0 });
    expect((await requestAiJson({ data: { ...photoInput, task: "drafts", images: [] } })).ok).toBe(
      false,
    );
    expect(generateJson).toHaveBeenCalledTimes(2);
  });
  it.each(["금 지 어", "399,000원.", "13:00."])(
    "refunds a set when a body becomes empty after validation: %s",
    async (body) => {
      vi.mocked(generateJson).mockResolvedValueOnce(success({ ...drafts, blog: { body } }));
      const result = await requestAiJson({ data: { ...photoInput, task: "drafts", images: [] } });
      expect(result.ok).toBe(false);
      expect(await readGuestQuota(store, key)).toMatchObject({ used: 0, remaining: 1 });
    },
  );
});
