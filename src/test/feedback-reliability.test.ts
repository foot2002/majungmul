import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { SHELL_HTML } from "@/majungmul/shell";
const ai = vi.hoisted(() => ({ json: vi.fn() }));
vi.mock("@/lib/ai/client", () => ({
  getAiConfiguration: vi.fn(async () => ({
    environment: "dev",
    defaultProvider: "openai",
    providers: [{ id: "openai", configured: true }],
  })),
  resolveAiProvider: () => "openai",
  createAiSample: () => ai,
  saveAiPreference: vi.fn(),
}));
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
const freeKey = "8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c";
let removeListeners = () => {};
beforeEach(() => {
  vi.resetModules();
  ai.json.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  const doc = vi.spyOn(document, "addEventListener"),
    win = vi.spyOn(window, "addEventListener");
  removeListeners = () => {
    doc.mock.calls.forEach(([t, l, o]) => document.removeEventListener(t, l, o));
    win.mock.calls.forEach(([t, l, o]) => window.removeEventListener(t, l, o));
  };
});
afterEach(async () => {
  vi.useRealTimers();
  await new Promise((r) => setTimeout(r, 40));
  removeListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
});
const material = (id: string, extra = {}) => ({
  id,
  src: "photo",
  kind: "메뉴",
  summary: `사진 ${id}`,
  thumb: "data:image/jpeg;base64,YWJj",
  menu: [],
  tags: [],
  facts: [],
  status: "ready",
  rep: true,
  used: 0,
  at: Date.now(),
  storePhoto: true,
  ...extra,
});
const state = (extra = {}) => ({
  v: 2,
  example: false,
  seenLanding: true,
  setupDone: true,
  profile: {
    industry: "restaurant",
    industryPicked: true,
    name: "테스트 가게",
    area: "테스트 동네",
    hours: "매일 10:00–20:00",
    menu: [],
    strengths: [],
    tone: "warm",
    banned: [],
    fields: {},
    extra: {},
    sns: {},
  },
  stories: [],
  posts: [],
  inbox: [],
  conn: { blog: false, insta: false, shorts: false, threads: false, facebook: false, place: false },
  placeStats: [],
  ...extra,
});
async function click(selector: string) {
  await waitFor(() => expect(document.querySelector(selector)).not.toBeNull());
  fireEvent.click(document.querySelector(selector)!);
  await new Promise((r) => setTimeout(r, 5));
}
async function boot(materials: Record<string, unknown> = {}, flow: any = null, member = false) {
  const user = { id: "member-a", email: "a@example.test", name: "A 사장님" };
  const cloud = state({ accountEmail: member ? user.email : "", draftFlow: flow });
  if (member) localStorage.setItem("gk2-session", JSON.stringify(user));
  else {
    localStorage.setItem("mj_free_key", freeKey);
    localStorage.setItem(`gk2-free:${freeKey}:state`, JSON.stringify(cloud));
    localStorage.setItem(`gk2-free:${freeKey}:mats`, JSON.stringify(materials));
  }
  let loggedIn = member;
  const fetcher = vi.fn(async (url: any, init?: RequestInit) => {
    const path = String(url);
    if (path.includes("/api/auth/logout")) {
      loggedIn = false;
      return json({ ok: true });
    }
    if (path.includes("/api/auth/me"))
      return json({ ok: true, db: true, user: loggedIn ? user : null });
    if (path.includes("/api/health/db")) return json({ ok: true });
    if (path.includes("/api/shop/state")) {
      if (init?.method === "PUT") Object.assign(cloud, JSON.parse(String(init.body)).state);
      return json({ ok: true, state: cloud });
    }
    if (path.includes("/api/shop/materials")) return json({ ok: true, materials });
    if (path.includes("/api/channels/credentials")) return json({ ok: true, channels: {} });
    if (path.includes("/api/free/quota"))
      return json({ ok: true, quota: { limit: 10, remaining: 10, used: 0 } });
    if (path.includes("/api/post/quota"))
      return json({
        ok: true,
        quota: { status: "active", createLimit: 10, remaining: 10, created: 0, period: "day" },
      });
    if (path.includes("/api/industries")) return json({ ok: true, industries: [] });
    return json({ ok: true });
  });
  vi.stubGlobal("fetch", fetcher);
  window.history.replaceState(null, "", member ? "/" : "/?mode=guest");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await waitFor(() =>
    expect(
      document.querySelector(
        member ? "[data-act=v2Account]" : "[data-act=generate], [data-act=backInput]",
      ),
    ).not.toBeNull(),
  );
  await new Promise((r) => setTimeout(r, 40));
  return { fetcher };
}
const flow = (ids: string[]) => ({
  stage: "input",
  topic: "테스트 주제",
  note: "",
  mats: ids,
  photoMat: ids[0],
  drafts: null,
  orig: null,
  tab: "blog",
  selected: [],
  aud: [],
  why: [],
});
it.each([
  [false, false],
  [false, true],
  [true, true],
])(
  "Regression #2: upload reveal settles within four seconds (complete %s, decode rejects %s)",
  async (complete, rejects) => {
    const source = readFileSync("src/majungmul/app.ts", "utf8");
    const when = source.slice(
      source.indexOf("function whenShown(img"),
      source.indexOf("function mountCover(){"),
    );
    const reveal = source
      .slice(
        source.indexOf("async function revealUploaded(srcs, ids){"),
        source.indexOf("function preparationPhotoKey(f){"),
      )
      .replace("import.meta.env.MODE==='test'", "false");
    document.body.innerHTML = '<main id="main"><img data-mid="pending" src="/stalled.jpg"></main>';
    const img = document.querySelector("img")!;
    Object.defineProperty(img, "complete", { get: () => complete });
    Object.defineProperty(img, "naturalWidth", { get: () => 0 });
    Object.defineProperty(img, "decode", {
      value: () => (rejects ? Promise.reject(new Error("decode failed")) : new Promise(() => {})),
    });
    vi.useFakeTimers();
    const runFake = new Function(
      "document",
      "setTimeout",
      "clearTimeout",
      `${when}\n${reveal}\nconst paintSoon=()=>Promise.resolve();return revealUploaded;`,
    )(document, setTimeout, clearTimeout);
    let settled = false;
    const pending = runFake([], ["pending"]).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(4001);
    expect(settled).toBe(true);
    await pending;
  },
);
it("Regression #22: usable-photo generation proceeds with only permitted photos", async () => {
  await boot(
    { one: material("one"), two: material("two", { storePhoto: false }) },
    flow(["one", "two"]),
  );
  await click("[data-act=generate]");
  expect(document.querySelector("[role=dialog]")?.textContent).toContain("가게와 관련 없는 사진");
  const button = document.querySelector<HTMLButtonElement>("[data-act=noticeGenerate]")!;
  expect(button.textContent).toBe("1장으로 글 만들기");
  expect(button.disabled).toBe(false);
  await click("[data-act=noticeGenerate]");
  await waitFor(() => expect(ai.json).toHaveBeenCalled());
  const request = ai.json.mock.calls.find(([, options]) => options?.task === "photoPromotion");
  expect(request?.[1].images).toHaveLength(1);
});
it("Regression #22: undo restores only the requested photo", async () => {
  await boot(
    { one: material("one", { storePhoto: false }), two: material("two", { storePhoto: false }) },
    flow(["one", "two"]),
  );
  await click("[data-act=generate]");
  await click("[data-act=noticeDrop][data-v=one]");
  await click("[data-act=noticeDrop][data-v=two]");
  expect(JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:state`)!).draftFlow.mats).toEqual([]);
  await click("[data-act=noticeUndo][data-v=one]");
  expect(JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:state`)!).draftFlow.mats).toEqual([
    "one",
  ]);
  const row = document
    .querySelector("[data-act=noticeUndo][data-v=two]")!
    .closest(".mj-v2-notice-photo");
  expect(row?.textContent).toContain("뺐어요");
});
it("Regression #6: a late topic request cannot recreate private state after logout", async () => {
  let resolve: any;
  ai.json.mockImplementation(() => new Promise((r) => (resolve = r)));
  await boot({}, null, true);
  await click("[data-act=aiTopics]");
  await waitFor(() => expect(ai.json).toHaveBeenCalledTimes(1));
  await click("[data-act=v2Account]");
  await click("[data-act=logout]");
  expect(localStorage.getItem("gk2-state")).toBeNull();
  resolve({
    topics: [
      {
        title: "회원 A의 비공개 신메뉴",
        why: "다음 주 비공개 행사",
        tag: "메뉴",
        kind: "메뉴",
        matIds: [],
        basis: [],
      },
    ],
  });
  await new Promise((r) => setTimeout(r, 80));
  expect(localStorage.getItem("gk2-state")).toBeNull();
  expect(localStorage.getItem("gk2-session")).toBeNull();
});
it("Regression #6: a late photo decode cannot recreate cache after logout", async () => {
  let decode: any;
  vi.stubGlobal(
    "Image",
    class {
      width = 120;
      height = 80;
      onload: any;
      set src(_v: string) {
        decode = () => this.onload?.();
      }
    },
  );
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:audit" });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    getImageData: (x: number, y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
  } as any);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
    "data:image/jpeg;base64,UFJJVkFURV9BX1BIT1RP",
  );
  ai.json.mockResolvedValue({
    kind: "메뉴",
    menu: [],
    summary: "회원 A 업로드",
    tags: [],
    faces: false,
    storePhoto: true,
    facts: [],
  });
  await boot({}, null, true);
  await click("[data-act=nav][data-v=library]");
  fireEvent.change(document.querySelector("#fileLib")!, {
    target: { files: [new File(["private-a"], "a.jpg", { type: "image/jpeg" })] },
  });
  await waitFor(() => expect(decode).toBeTypeOf("function"));
  await click("[data-act=v2Account]");
  await click("[data-act=logout]");
  expect(localStorage.getItem("gk2-mats")).toBeNull();
  decode();
  await new Promise((r) => setTimeout(r, 80));
  expect(localStorage.getItem("gk2-mats")).toBeNull();
  expect(localStorage.getItem("gk2-session")).toBeNull();
});

it("Preserved #5: return from input to existing review does not invoke AI or change saved text", async () => {
  const drafts = Object.fromEntries(
    ["blog", "insta", "shorts", "threads", "facebook"].map((c) => [
      c,
      { title: "기존 제목", body: `기존 ${c} 본문` },
    ]),
  );
  await boot({}, { ...flow([]), stage: "review", drafts, orig: drafts, createStep: 2 });
  await click("[data-act=backInput]");
  expect(document.querySelector("[data-act=resumeReview]")?.textContent).toBe("만든 글 보기");
  expect(document.querySelector("[data-act=remakeDrafts]")).not.toBeNull();
  await click("[data-act=resumeReview]");
  expect(document.body.textContent).toContain("기존 blog 본문");
  expect(ai.json).not.toHaveBeenCalled();
});
it("Preserved #10 #11 #13: individual face/store corrections survive reanalysis and generation is disabled while pending", async () => {
  const prep = {
    topic: "사진 주제",
    topics: ["사진 주제"],
    description: "사진 설명",
    audiences: [],
    reasons: [],
    questions: ["질문1", "질문2"],
    photos: [
      {
        index: 0,
        summary: "사진 one",
        kind: "메뉴",
        storePhoto: true,
        faces: true,
        menu: [],
        facts: [],
      },
      {
        index: 1,
        summary: "사진 two",
        kind: "공간",
        storePhoto: false,
        faces: false,
        menu: [],
        facts: [],
      },
    ],
  };
  await boot(
    {
      one: material("one", { faces: true, excluded: true }),
      two: material("two", { storePhoto: false }),
    },
    flow(["one", "two"]),
  );
  await click("[data-act=generate]");
  await click("[data-act=clearFace][data-v=one]");
  await click("[data-act=noticeStoreOk][data-v=two]");
  const mats = () => JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:mats`)!);
  expect(mats().one).toMatchObject({ faceCleared: true, excluded: false });
  expect(mats().two).toMatchObject({ storePhotoAck: true });
  await click("#modal [data-act=closeModal]");
  let resolve: any;
  ai.json.mockImplementation(() => new Promise((r) => (resolve = r)));
  await click("[data-act=suggestTopic]");
  await waitFor(() => expect(ai.json).toHaveBeenCalledTimes(1));
  expect(document.querySelector<HTMLButtonElement>("[data-act=generate]")!.disabled).toBe(true);
  expect(document.body.textContent).toContain("사진 읽는 중…");
  resolve(prep);
  await waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>("[data-act=generate]")!.disabled).toBe(false),
  );
  expect(mats().one).toMatchObject({ faces: true, faceCleared: true, excluded: false });
  expect(mats().two).toMatchObject({ storePhoto: false, storePhotoAck: true });
  expect(document.querySelector("[data-act=clearFace]")).toBeNull();
});
it.each([
  [false, false, false],
  [true, false, false],
  [true, true, false],
  [true, false, true],
])(
  "account resume preserves data and retries safely (collision %s, material failure %s, state failure %s)",
  async (collision, failMaterial, failState) => {
    const user = { id: "member-a", email: "a@example.test", name: "A 사장님" };
    const cloud = state({
      accountEmail: user.email,
      profile: { ...state().profile, name: "기존 회원가게" },
      stories: [{ q: "소개", a: "보존할 회원 소개" }],
      posts: [
        {
          id: "existing-post",
          topic: "보존할 게시물",
          status: { blog: { state: "done" } },
          channels: ["blog"],
          drafts: { blog: { title: "회원 게시글", body: "보존할 본문" } },
        },
      ],
    });
    const guestId = collision ? "original" : "guest-photo";
    const guest = state({
      profile: { ...state().profile, name: "체험 가게" },
      draftFlow: { ...flow([guestId]), topic: "체험 글" },
      stories: [],
      posts: [],
    });
    sessionStorage.setItem("mj_next", "create");
    sessionStorage.setItem("mj_guest_resume_state", JSON.stringify(guest));
    sessionStorage.setItem(
      "mj_guest_resume_mats",
      JSON.stringify({
        [guestId]: material(guestId, { summary: "가져올 비회원 사진" }),
        unused: material("unused"),
      }),
    );
    const saved: any[] = [],
      savedMaterials: any[] = [];
    let loggedIn = false,
      materialFailures = failMaterial ? 1 : 0,
      stateFailures = failState ? 1 : 0;
    const cloudMaterials: Record<string, unknown> = { original: material("original") };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: any, init?: RequestInit) => {
        const path = String(url);
        if (path.includes("/api/health/db")) return json({ ok: true });
        if (path.includes("/api/auth/me"))
          return json({ ok: true, db: true, user: loggedIn ? user : null });
        if (path.includes("/api/auth/login")) {
          loggedIn = true;
          return json({ ok: true, user });
        }
        if (path.includes("/api/shop/state")) {
          if (init?.method === "PUT") {
            saved.push(JSON.parse(String(init.body)));
            if (stateFailures-- > 0)
              return Response.json({ ok: false, error: "fixture save failure" }, { status: 500 });
          }
          return json({ ok: true, state: cloud });
        }
        if (path.includes("/api/shop/materials")) {
          if (init?.method === "PUT") {
            const body = JSON.parse(String(init.body));
            savedMaterials.push(body);
            if (materialFailures-- > 0)
              return Response.json({ ok: false, error: "fixture photo failure" }, { status: 500 });
            cloudMaterials[body.id] = body.data;
          }
          return json({ ok: true, materials: cloudMaterials });
        }
        if (path.includes("/api/post/quota"))
          return json({
            ok: true,
            quota: { status: "active", createLimit: 10, remaining: 10, created: 0, period: "day" },
          });
        if (path.includes("/api/channels/credentials")) return json({ ok: true, channels: {} });
        if (path.includes("/api/industries")) return json({ ok: true, industries: [] });
        return json({ ok: true });
      }),
    );
    window.history.replaceState(null, "", "/?view=login");
    document.body.innerHTML = SHELL_HTML;
    const { startMajungmul } = await import("@/majungmul/app");
    startMajungmul();
    await new Promise((r) => setTimeout(r, 40));
    fireEvent.input(document.querySelector("#authEmail")!, { target: { value: user.email } });
    fireEvent.input(document.querySelector("#authPass")!, {
      target: { value: "mock-only-password" },
    });
    await click("[data-act=doLogin]");
    if (failMaterial || failState) {
      await waitFor(() =>
        expect(document.querySelector("[data-act=noticeResumeGuest]")).not.toBeNull(),
      );
      expect(sessionStorage.getItem("mj_guest_resume_state")).toContain("체험 글");
      expect(sessionStorage.getItem("mj_guest_resume_mats")).toContain("가져올 비회원 사진");
      if (failMaterial) expect(saved).toHaveLength(0);
      await click("[data-act=noticeResumeGuest]");
    }
    await waitFor(() => expect(saved.length).toBeGreaterThan(0));
    await waitFor(() => expect(sessionStorage.getItem("mj_guest_resume_state")).toBeNull());
    expect(saved[0].state.profile).toMatchObject(cloud.profile);
    expect(saved[0].state.posts).toEqual(cloud.posts);
    expect(saved[0].state.stories).toEqual(cloud.stories);
    expect(saved[0].state.draftFlow.topic).toBe("체험 글");
    const importedId = saved[0].state.draftFlow.photoMat;
    expect(importedId).not.toBe("original");
    expect(saved[0].state.draftFlow.mats).toEqual([importedId]);
    const mats = JSON.parse(localStorage.getItem("gk2-mats")!);
    expect(mats.original.summary).toBe("사진 original");
    expect(mats[importedId].summary).toBe("가져올 비회원 사진");
    expect(mats.unused).toBeUndefined();
    expect(savedMaterials).toHaveLength(failMaterial || failState ? 2 : 1);
    expect(new Set(savedMaterials.map((m) => m.id)).size).toBe(1);
    expect(savedMaterials[0].id).toBe(importedId);
    expect(saved[0].expectedUserId).toBe(user.id);
  },
);

it("Preserved #12: deletion from a selected photo tile requires confirmation and removes cached material", async () => {
  await boot({ one: material("one") }, flow(["one"]));
  await click("[data-act=v2Prep][data-v=photo]");
  await click("[data-act=delMat][data-v=one]");
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
  expect(JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:mats`)!).one).toBeDefined();
  await click("[data-act=confirmDelMat]");
  expect(JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:mats`)!).one).toBeUndefined();
  expect(document.querySelector("[data-act=togglePick][data-v=one]")).toBeNull();
});
it("Preserved #13: leaving preparation then accepting a late result does not restore stale photo text", async () => {
  await boot({ one: material("one") }, flow(["one"]));
  let resolve: any;
  ai.json.mockImplementation(() => new Promise((r) => (resolve = r)));
  await click("[data-act=suggestTopic]");
  await waitFor(() => expect(ai.json).toHaveBeenCalled());
  await click("[data-act=nav][data-v=library]");
  resolve({
    topic: "늦은 제목",
    topics: ["늦은 제목"],
    description: "늦은 설명",
    audiences: [],
    reasons: [],
    questions: ["1", "2"],
    photos: [
      {
        index: 0,
        summary: "늦은 사진 설명",
        kind: "메뉴",
        storePhoto: true,
        faces: false,
        menu: [],
        facts: [],
      },
    ],
  });
  await new Promise((r) => setTimeout(r, 30));
  expect(document.body.textContent).toContain("자료함");
  expect(localStorage.getItem(`gk2-free:${freeKey}:mats`)).not.toContain("늦은 사진 설명");
});
it("Preserved #14: fresh signup enters shop setup rather than the create flow", async () => {
  const user = { id: "new-member", email: "new@example.test", name: "새 사장님" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: any) => {
      const path = String(url);
      if (path.includes("/api/health/db")) return json({ ok: true });
      if (path.includes("/api/auth/me")) return json({ ok: true, db: true, user: null });
      if (path.includes("/api/auth/signup")) return json({ ok: true, user });
      if (path.includes("/api/shop/state")) return json({ ok: true, state: null });
      if (path.includes("/api/shop/materials")) return json({ ok: true, materials: {} });
      if (path.includes("/api/post/quota"))
        return json({
          ok: true,
          quota: { status: "active", createLimit: 10, remaining: 10, created: 0, period: "day" },
        });
      if (path.includes("/api/channels/credentials")) return json({ ok: true, channels: {} });
      if (path.includes("/api/industries")) return json({ ok: true, industries: [] });
      return json({ ok: true });
    }),
  );
  window.history.replaceState(null, "", "/?view=signup");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await new Promise((r) => setTimeout(r, 40));
  for (const [id, value] of [
    ["authName", user.name],
    ["authEmail", user.email],
    ["authPass", "mock-only-password"],
    ["authPass2", "mock-only-password"],
  ])
    fireEvent.input(document.querySelector("#" + id)!, { target: { value } });
  fireEvent.click(document.querySelector("#authTerms")!);
  await click("[data-act=doSignup]");
  await waitFor(() => expect(document.querySelector("[data-act=v2FillNext]")).not.toBeNull());
  expect(document.querySelector("[data-act=generate]")).toBeNull();
  expect(document.body.textContent).toContain("이름과 동네");
});
it("keeps the other signup fields when the name is missing", async () => {
  window.history.replaceState(null, "", "/?view=signup");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await new Promise((r) => setTimeout(r, 40));
  expect(document.activeElement).toBe(document.querySelector("#authName"));
  fireEvent.input(document.querySelector("#authEmail")!, { target: { value: "boss@store.com" } });
  fireEvent.input(document.querySelector("#authPass")!, { target: { value: "password1" } });
  fireEvent.input(document.querySelector("#authPass2")!, { target: { value: "password1" } });
  fireEvent.click(document.querySelector("#authTerms")!);
  await click("[data-act=doSignup]");
  expect(document.body.textContent).toContain("이름을 입력해 주세요");
  expect((document.querySelector("#authName") as HTMLInputElement).value).toBe("");
  expect((document.querySelector("#authEmail") as HTMLInputElement).value).toBe("boss@store.com");
  expect((document.querySelector("#authPass") as HTMLInputElement).value).toBe("password1");
  expect((document.querySelector("#authPass2") as HTMLInputElement).value).toBe("password1");
  expect((document.querySelector("#authTerms") as HTMLInputElement).checked).toBe(true);
});
it("shows a warning when signup is submitted with empty fields", async () => {
  window.history.replaceState(null, "", "/?view=signup");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await new Promise((r) => setTimeout(r, 40));
  await click("[data-act=doSignup]");
  expect(document.body.textContent).toContain("이름을 입력해 주세요");
  expect(document.querySelector(".banner.warn")).not.toBeNull();
  await new Promise((r) => setTimeout(r, 20));
  expect(document.activeElement).toBe(document.querySelector("#authName"));
});
it("focuses the signup field that matches the warning", async () => {
  window.history.replaceState(null, "", "/?view=signup");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await new Promise((r) => setTimeout(r, 40));
  fireEvent.input(document.querySelector("#authName")!, { target: { value: "사장님" } });
  fireEvent.input(document.querySelector("#authEmail")!, { target: { value: "bad-email" } });
  await click("[data-act=doSignup]");
  expect(document.body.textContent).toContain("이메일 형식을 확인해 주세요");
  await new Promise((r) => setTimeout(r, 20));
  expect(document.activeElement).toBe(document.querySelector("#authEmail"));
  fireEvent.input(document.querySelector("#authEmail")!, { target: { value: "boss@store.com" } });
  fireEvent.input(document.querySelector("#authPass")!, { target: { value: "short" } });
  await click("[data-act=doSignup]");
  expect(document.body.textContent).toContain("비밀번호는 8자 이상으로 해주세요");
  await new Promise((r) => setTimeout(r, 20));
  expect(document.activeElement).toBe(document.querySelector("#authPass"));
  fireEvent.input(document.querySelector("#authPass")!, { target: { value: "password1" } });
  fireEvent.input(document.querySelector("#authPass2")!, { target: { value: "password2" } });
  await click("[data-act=doSignup]");
  expect(document.body.textContent).toContain("비밀번호 확인이 같지 않아요");
  await new Promise((r) => setTimeout(r, 20));
  expect(document.activeElement).toBe(document.querySelector("#authPass2"));
  fireEvent.input(document.querySelector("#authPass2")!, { target: { value: "password1" } });
  await click("[data-act=doSignup]");
  expect(document.body.textContent).toContain("약관에 동의해 주세요");
  await new Promise((r) => setTimeout(r, 20));
  expect(document.activeElement).toBe(document.querySelector("#authTerms"));
});
it("Preserved #9 #10: notice identifies each photo reason and consent updates only that photo", async () => {
  await boot(
    {
      face: material("face", { faces: true, excluded: true }),
      archive: material("archive", { archived: true }),
      excluded: material("excluded", { excluded: true }),
      store: material("store", { storePhoto: false }),
    },
    flow(["face", "archive", "excluded", "store"]),
  );
  await click("[data-act=generate]");
  const dialog = document.querySelector("[role=dialog]")!;
  expect(dialog.textContent).toContain("사진 4장은 지금 쓸 수 없어요");
  for (const reason of [
    "얼굴이 보여요",
    "보관함에 넣어 둔 사진",
    "쓰지 않음",
    "가게와 관련 없는 사진",
  ])
    expect(dialog.textContent).toContain(reason);
  expect([...dialog.querySelectorAll(".mj-v2-notice-n")].map((n) => n.textContent)).toEqual([
    "1",
    "2",
    "3",
    "4",
  ]);
  await click("#modal [data-act=approveFace][data-v=face]");
  const mats = JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:mats`)!);
  expect(mats.face).toMatchObject({ faceApproved: true, faceCleared: false, excluded: false });
  expect(mats.excluded.excluded).toBe(true);
  expect(mats.archive.archived).toBe(true);
  expect(mats.store.storePhotoAck).not.toBe(true);
  expect(document.querySelector("[role=dialog]")?.textContent).toContain(
    "사진 3장은 지금 쓸 수 없어요",
  );
});

it("late text file reads cannot save into a logged-out workspace", async () => {
  await boot({}, null, true);
  await click("[data-act=nav][data-v=library]");
  let finish!: (text: string) => void;
  const file = new File(["private"], "notes.txt", { type: "text/plain" });
  Object.defineProperty(file, "text", { value: () => new Promise<string>((r) => (finish = r)) });
  fireEvent.change(document.querySelector("#fileLib")!, { target: { files: [file] } });
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  await click("[data-act=v2Account]");
  await click("[data-act=logout]");
  finish("회원 A 비공개 문서");
  await new Promise((r) => setTimeout(r, 80));
  expect(localStorage.getItem("gk2-mats")).toBeNull();
  expect(localStorage.getItem("gk2-state")).toBeNull();
});
it("topic results still persist for the same active member", async () => {
  ai.json.mockResolvedValue({
    topics: [
      { title: "오늘의 메뉴", why: "소개", tag: "메뉴", kind: "메뉴", matIds: [], basis: [] },
    ],
  });
  const { fetcher } = await boot({}, null, true);
  await click("[data-act=aiTopics]");
  await waitFor(() => expect(localStorage.getItem("gk2-state")).toContain("오늘의 메뉴"));
  expect(
    fetcher.mock.calls.some(
      ([url, init]) => String(url).includes("/api/shop/state") && init?.method === "PUT",
    ),
  ).toBe(true);
});
it("undoing separate removals keeps the original photo order", async () => {
  await boot(
    { one: material("one", { storePhoto: false }), two: material("two", { storePhoto: false }) },
    flow(["one", "two"]),
  );
  await click("[data-act=generate]");
  await click("[data-act=noticeDrop][data-v=one]");
  await click("[data-act=noticeDrop][data-v=two]");
  await click("[data-act=noticeUndo][data-v=one]");
  await click("[data-act=noticeUndo][data-v=two]");
  expect(JSON.parse(localStorage.getItem(`gk2-free:${freeKey}:state`)!).draftFlow.mats).toEqual([
    "one",
    "two",
  ]);
});

it.each([false, true])(
  "already signed-in members resume guest drafts without substituting a photo (missing %s)",
  async (missing) => {
    const guest = state({
      draftFlow: { ...flow(missing ? ["missing-photo"] : []), topic: "회원에게 가져올 글" },
    });
    sessionStorage.setItem("mj_next", "create");
    sessionStorage.setItem("mj_guest_resume_state", JSON.stringify(guest));
    sessionStorage.setItem("mj_guest_resume_mats", "{}");
    await boot({ memberCover: material("memberCover") }, null, true);
    await waitFor(() => expect(sessionStorage.getItem("mj_guest_resume_state")).toBeNull());
    const saved = JSON.parse(localStorage.getItem("gk2-state")!);
    expect(saved.draftFlow.topic).toBe("회원에게 가져올 글");
    expect(saved.draftFlow.mats).toEqual([]);
    expect(saved.draftFlow.photoMat).toBeNull();
    if (missing) expect(saved.draftFlow.generateError).toContain("사진을 다시 골라");
    removeListeners();
    vi.resetModules();
    document.body.innerHTML = SHELL_HTML;
    const { startMajungmul } = await import("@/majungmul/app");
    startMajungmul();
    await new Promise((r) => setTimeout(r, 80));
    const after = JSON.parse(localStorage.getItem("gk2-state")!);
    expect(after.draftFlow.mats).toEqual([]);
    expect(after.draftFlow.photoMat).toBeNull();
  },
);
