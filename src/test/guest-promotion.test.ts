import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { getAiConfiguration, requestAiJson } from "@/lib/ai/functions";
import type { AiStatus } from "@/lib/ai/contracts";
import { SHELL_HTML } from "@/majungmul/shell";

vi.mock("@/lib/ai/functions", () => ({ getAiConfiguration: vi.fn(), requestAiJson: vi.fn() }));
vi.mock("@/lib/member-media-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/member-media-client")>(),
  uploadMemberFile: vi.fn(async () => ({ id: "fixture-file" })),
}));
vi.mock("@/majungmul/media-studio", () => ({
  clearMediaStudio: vi.fn(),
  handleMediaAction: async () => false,
  mediaStudioHtml: () => "",
  mountMediaCards: vi.fn(),
  promotionBrief: () => ({ photos: [] }),
}));

const aiStatus: AiStatus = {
  environment: "dev",
  defaultProvider: "openai",
  providers: [
    { id: "openai", label: "ChatGPT", model: "test", quickModel: "test", configured: true },
  ],
};
const drafts = Object.fromEntries(
  ["blog", "insta", "shorts", "threads", "facebook", "daangn"].map((channel) => [
    channel,
    {
      title: "사진 속 음료",
      body:
        channel === "shorts"
          ? "잔에 담긴 음료\n테이블 위 한 잔\n편하게 문의해요"
          : "잔에 담긴 음료예요.\n편하게 문의해 주세요.",
    },
  ]),
);
const promotion = (faces = false) => ({
  ok: true as const,
  provider: "openai" as const,
  model: "test",
  json: JSON.stringify({
    topic: "사진 속 음료",
    photos: [
      {
        index: 0,
        summary: "테이블 위 음료 한 잔",
        kind: "메뉴",
        storePhoto: true,
        faces,
        menu: [],
      },
    ],
    drafts,
  }),
});
const preparation = {
  topic: "테이블 위 음료 한 잔",
  topics: ["테이블 위 음료 한 잔", "유리잔에 담긴 한 잔", "사진으로 보는 오늘의 음료"],
  description: "테이블 위 유리잔에 음료가 담겨 있어요. 잔의 색과 테이블 배치를 소개해요.",
  audiences: ["음료가 궁금한 분", "동네 이웃", "처음 방문할 분"],
  reasons: ["음료 사진 소개", "한 잔의 모습", "오늘의 한 장"],
  questions: ["이 음료의 이름은 무엇인가요?", "이 음료에 관해 더 알릴 내용이 있나요?"],
  photos: [{ index: 0, summary: "테이블 위 음료 한 잔", kind: "메뉴", storePhoto: true, faces: false, menu: [] }],
};
const prepReply = (result = preparation) => ({ ok: true as const, provider: "openai" as const, model: "test", json: JSON.stringify(result) });
const promotionCalls = () => vi.mocked(requestAiJson).mock.calls.filter(([request]) => request.data.task !== "photoPreparation");
function mockGeneration(...replies: ReturnType<typeof promotion>[]) {
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) => data.task === "photoPreparation" ? prepReply() : replies.length > 1 ? replies.shift()! : replies[0]!);
}
const el = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
let removeListeners = () => {};

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/?mode=guest");
  vi.mocked(getAiConfiguration).mockResolvedValue(aiStatus);
  mockGeneration(promotion());
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(
    JSON.stringify(String(url).includes("/api/free/quota")
      ? { ok: true, quota: { used: 0, limit: 10, remaining: 10 } }
      : { ok: false }),
    { status: String(url).includes("/api/free/quota") ? 200 : 503,
      headers: { "content-type": "application/json" } },
  )));
  vi.stubGlobal(
    "Image",
    class {
      width = 1200;
      height = 900;
      onload: (() => void) | undefined;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:guest-photo"),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    fillRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillText: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4).fill(128),
    }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,YWJj");
  const docEvents = vi.spyOn(document, "addEventListener");
  const windowEvents = vi.spyOn(window, "addEventListener");
  removeListeners = () => {
    docEvents.mock.calls.forEach(([type, listener, options]) =>
      document.removeEventListener(type, listener, options),
    );
    windowEvents.mock.calls.forEach(([type, listener, options]) =>
      window.removeEventListener(type, listener, options),
    );
  };
});

afterEach(() => {
  removeListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  document.body.innerHTML = "";
});

async function startGuest() {
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await waitFor(() => expect(getAiConfiguration).toHaveBeenCalled());
}
async function uploadPhoto(count = 1) {
  fireEvent.click(el("[data-act=openPhotoSrc]"));
  await waitFor(() => expect(el("[data-act=photoAlbum]")).toBeInTheDocument());
  fireEvent.click(el("[data-act=photoAlbum]"));
  await waitFor(() => expect(document.querySelector(".modal")).not.toBeInTheDocument());
  fireEvent.change(el("#fileLib"), {
    target: { files: Array.from({ length: count }, (_, i) => new File(["photo"], `photo-${i}.jpg`, { type: "image/jpeg" })) },
  });
  await waitFor(() => expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument());
  await waitFor(() => expect(el<HTMLButtonElement>('[data-act=generate]').disabled).toBe(false));
}
async function chooseOptions() {
  fireEvent.click(el('[data-act=setFlowInd][data-v="restaurant"]'));
  await waitFor(() => expect(el('[data-act=setFlowInd][data-v="restaurant"]')).toHaveAttribute("aria-pressed", "true"));
  fireEvent.input(el("#fNote"), { target: { value: "오늘 준비한 음료를 소개해요" } });
}
async function expectReview() {
  await waitFor(() => expect(document.querySelector("#dBody")).toBeInTheDocument());
  expect(el(".prep-step.on")).toHaveTextContent("글 생성");
  expect(el("h1")).toHaveTextContent("2. 글 생성");
  expect(document.querySelector("#naver-publish-panel")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain("어디에, 언제 올릴까요?");
}
async function openPublish() {
  fireEvent.click(el('[data-act=createStep][data-v="3"]'));
  await waitFor(() => expect(el("h1")).toHaveTextContent("3. 쇼츠 생성"));
  fireEvent.click(el('[data-act=createStep][data-v="4"]'));
  await waitFor(() => expect(el("h1")).toHaveTextContent("4. 올리기"));
}

it("restores a guest draft with the hidden Daangn tab to blog without restoring member data", async () => {
  localStorage.setItem("mj_free_key", "8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c");
  localStorage.setItem("gk2-state", JSON.stringify({ profile: { name: "PRIVATE_MEMBER_STORE" } }));
  localStorage.setItem(
    "gk2-free:8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c:state",
    JSON.stringify({
      profile: { industry: "", name: "", area: "", hours: "", menu: [], strengths: [], tone: "warm", banned: [], extra: {}, fields: {} },
      draftFlow: {
        stage: "review",
        tab: "daangn",
        topic: "보관한 홍보 글",
        drafts,
        orig: drafts,
        mats: [],
        selected: ["blog", "daangn"],
        generatedBy: "ChatGPT",
      },
    }),
  );
  await startGuest();
  await expectReview();
  expect(el<HTMLInputElement>("#dTitle").value).toBe("사진 속 음료");
  await openPublish();
  expect(document.querySelector("#naver-publish-panel")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain("네이버 블로그에 공개 발행");
  expect(document.body.textContent).not.toContain("PRIVATE_MEMBER_STORE");
  expect(document.querySelector('[data-act=tab][data-v=daangn]')).toBeNull();
  expect(document.body.textContent).not.toContain("당근");
  expect(requestAiJson).not.toHaveBeenCalled();
});

it("creates guest promotion with one click and keeps saved store data private", async () => {
  const savedState = JSON.stringify({
    setupDone: true,
    example: false,
    seenLanding: true,
    profile: {
      industry: "academy",
      name: "PRIVATE_STORE_NAME",
      area: "PRIVATE_AREA",
      hours: "09:00–22:00",
      menu: [{ name: "PRIVATE_MENU", price: 77777 }],
      strengths: ["PRIVATE_STRENGTH"],
      tone: "warm",
      banned: [],
      extra: {},
      fields: {},
    },
    stories: [{ q: "PRIVATE_QUESTION", a: "PRIVATE_STORY" }],
  });
  const savedMaterials = JSON.stringify({ private: { summary: "PRIVATE_MATERIAL" } });
  localStorage.setItem("gk2-state", savedState);
  localStorage.setItem("gk2-mats", savedMaterials);
  localStorage.setItem("majungmul-ai-provider", "off");
  await startGuest();
  expect(el("h1")).toHaveTextContent("1. 준비");
  expect(document.querySelector("#promotionProvider")).not.toBeInTheDocument();
  expect(document.querySelector("[data-field=name]")).not.toBeInTheDocument();
  expect(document.querySelector("[data-act=nav][data-v=store]")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/PRIVATE_|사진과 함께 사용할 기본 정보/);
  expect(el<HTMLButtonElement>("[data-act=generate]").disabled).toBe(true);
  await uploadPhoto();
  await chooseOptions();
  expect(el<HTMLButtonElement>("[data-act=generate]").disabled).toBe(false);
  expect(promotionCalls()).toHaveLength(0);
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(promotionCalls()).toHaveLength(1);
  const request = promotionCalls()[0]![0].data;
  expect(request.task).toBe("photoPromotion");
  expect(request.provider).toBe("openai");
  expect(request.images).toEqual(["data:image/jpeg;base64,YWJj"]);
  expect(request.prompt).toContain("오늘 준비한 음료를 소개해요");
  expect(request.prompt).not.toMatch(/PRIVATE_|77777|09:00|22:00/);
  for(const [call] of vi.mocked(requestAiJson).mock.calls)expect(call.data.prompt).not.toMatch(/PRIVATE_|77777|09:00|22:00/);
  expect(el<HTMLTextAreaElement>("#dBody").value).toContain("잔에 담긴 음료예요.");
  expect(localStorage.getItem("gk2-state")).toBe(savedState);
  expect(localStorage.getItem("gk2-mats")).toBe(savedMaterials);
  expect(Object.keys(JSON.parse(localStorage.getItem(`gk2-free:${localStorage.getItem("mj_free_key")}:mats`)!))).toHaveLength(1);
});

it("waits for AI configuration after a single click and prevents duplicate generation", async () => {
  const connection = deferred<AiStatus>();
  vi.mocked(getAiConfiguration).mockReturnValue(connection.promise);
  await startGuest();
  await uploadPhoto();
  await chooseOptions();
  const button = el("[data-act=generate]");
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() =>
    expect(document.querySelector("[data-act=cancelGeneration]")).toBeInTheDocument(),
  );
  await waitFor(() => expect(document.body).toHaveTextContent("AI 연결을 확인하고 있어요"));
  expect(requestAiJson).not.toHaveBeenCalled();
  connection.resolve(aiStatus);
  await expectReview();
  expect(getAiConfiguration).toHaveBeenCalledTimes(1);
  expect(promotionCalls()).toHaveLength(1);
});

it("does not start generation when a pending connection check is cancelled", async () => {
  const connection = deferred<AiStatus>();
  vi.mocked(getAiConfiguration).mockReturnValue(connection.promise);
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() =>
    expect(document.querySelector("[data-act=cancelGeneration]")).toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=cancelGeneration]"));
  await waitFor(() => expect(el("h1")).toHaveTextContent("1. 준비"));
  connection.resolve(aiStatus);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(document.querySelector("#dBody")).not.toBeInTheDocument();
  expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument();
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(promotionCalls()).toHaveLength(1);
});

it("shows generation errors, preserves the photo and choices, and allows an explicit retry", async () => {
  let failed = false;
  vi.mocked(requestAiJson).mockImplementation(async ({data}) => {
    if(data.task === "photoPreparation")return prepReply();
    if(!failed){failed=true;return {ok:false,error:{code:"timeout",message:"AI 응답 시간이 길어지고 있어요. 다시 시도해 주세요."}};}
    return promotion();
  });
  await startGuest();
  await uploadPhoto();
  await chooseOptions();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() =>
    expect(el("[role=alert]")).toHaveTextContent("AI 응답 시간이 길어지고 있어요"),
  );
  expect(el("h1")).toHaveTextContent("1. 준비");
  expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument();
  expect(el<HTMLInputElement>("#fNote").value).toBe("오늘 준비한 음료를 소개해요");
  expect(el('[data-act=setFlowInd][data-v="restaurant"]')).toHaveAttribute("aria-pressed", "true");
  expect(promotionCalls()).toHaveLength(1);
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(promotionCalls()).toHaveLength(2);
});

it("shows the consent action when photo analysis requires approval", async () => {
  mockGeneration(promotion(true));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() => expect(el("[role=alert]")).toHaveTextContent("얼굴 사용 동의"));
  expect(document.querySelector("#dBody")).not.toBeInTheDocument();
  expect(promotionCalls()).toHaveLength(1);
  fireEvent.click(el("[data-act=approvePhotoFaces]"));
  await waitFor(() =>
    expect(document.querySelector("[data-act=approvePhotoFaces]")).not.toBeInTheDocument(),
  );
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
});

it("keeps the DB branch sample review when AI is unavailable without consuming quota", async () => {
  vi.mocked(getAiConfiguration).mockRejectedValueOnce(new Error("connection unavailable"));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.some(([url, init]) =>
    String(url).includes("/api/free/quota") && init?.method === "POST")).toBe(false);
});

it("keeps example review simulated and never connects to the local SNS publisher", async () => {
  window.history.replaceState(null, "", "/?mode=example");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  fireEvent.click(el('[data-act=nav][data-v=create]'));
  await waitFor(() => expect(el("#fTopic")).toBeInTheDocument());
  fireEvent.input(el("#fTopic"), { target: { value: "예시 가게 소개" } });
  fireEvent.click(el('[data-act=generate]'));
  await waitFor(() => expect(el("#dBody")).toBeInTheDocument(), { timeout: 5000 });
  expect(el("#dTitle")).toBeInTheDocument();
  expect(document.querySelector("#naver-publish-panel")).not.toBeInTheDocument();
  await openPublish();
  expect(document.querySelector("#naver-publish-panel")).not.toBeInTheDocument();
  expect(document.body).toHaveTextContent("예시 가게에서는 실제로 올라가지 않아요.");
  expect(document.body.textContent).not.toContain("승인하고");
  expect(document.body.textContent).not.toContain("하루 뒤");
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(localStorage.getItem("gk2-state")).toBeNull();
});

it("analyzes an uploaded photo before generation and fills editable preparation suggestions without using a free post", async () => {
  await startGuest();
  await uploadPhoto();
  await waitFor(() => expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  expect(el<HTMLTextAreaElement>('#fNote').value).toBe(preparation.description);
  expect([...document.querySelectorAll('[data-act=setTopic]')].map(button=>button.textContent)).toEqual(preparation.topics);
  expect(el('#prepMore')).toHaveTextContent(preparation.questions[0]!);
  expect(el<HTMLInputElement>('#pq0').value).toBe('');
  expect(el<HTMLInputElement>('#pq1').value).toBe('');
  expect([...document.querySelectorAll('[data-act=tglAud]')].map(button=>button.textContent)).toEqual(preparation.audiences);
  expect([...document.querySelectorAll('[data-act=tglWhy]')].map(button=>button.textContent)).toEqual(preparation.reasons);
  expect(promotionCalls()).toHaveLength(0);
  expect(vi.mocked(fetch).mock.calls.some(([url,init])=>String(url).includes('/api/free/quota')&&init?.method==='POST')).toBe(false);
  fireEvent.click(el('[data-act=tglAud]'));
  fireEvent.click(el('[data-act=tglWhy]'));
  fireEvent.input(el('#pq0'),{target:{value:'직접 확인한 음료 이름'}});
  fireEvent.click(el('[data-act=generate]'));
  await expectReview();
  const request=promotionCalls()[0]![0].data;
  expect(request.prompt).toContain(preparation.description);
  expect(request.prompt).toContain('직접 확인한 음료 이름');
  expect(request.prompt).toContain(preparation.audiences[0]);
  expect(request.prompt).toContain(preparation.reasons[0]);
});

it("keeps manual topic and description edits when photo preparation finishes late", async () => {
  const pending=deferred<ReturnType<typeof prepReply>>();
  vi.mocked(requestAiJson).mockImplementation(async({data})=>data.task==='photoPreparation'?pending.promise:promotion());
  await startGuest();
  await uploadPhoto();
  await waitFor(()=>expect(requestAiJson).toHaveBeenCalled());
  fireEvent.input(el('#fTopic'),{target:{value:'내가 정한 주제'}});
  fireEvent.input(el('#fNote'),{target:{value:'직접 적은 설명'}});
  pending.resolve(prepReply());
  await waitFor(()=>expect(document.querySelector('#prepMore')).toBeInTheDocument());
  expect(el<HTMLInputElement>('#fTopic').value).toBe('내가 정한 주제');
  expect(el<HTMLTextAreaElement>('#fNote').value).toBe('직접 적은 설명');
});

it("discards the old preparation when another upload starts", async () => {
  const old=deferred<ReturnType<typeof prepReply>>();
  let calls=0;
  const latest={...preparation,topic:'새 사진의 주제',description:'새 사진 설명'};
  vi.mocked(requestAiJson).mockImplementation(async({data})=>data.task==='photoPreparation'?(++calls===1?old.promise:prepReply(latest)):promotion());
  await startGuest();
  await uploadPhoto();
  await waitFor(()=>expect(calls).toBe(1));
  await uploadPhoto();
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(latest.topic));
  old.resolve(prepReply());
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(el<HTMLInputElement>('#fTopic').value).toBe(latest.topic);
  expect(el<HTMLTextAreaElement>('#fNote').value).toBe(latest.description);
});

it("keeps the photo and permits preparation retry after a model failure", async () => {
  let calls=0;
  vi.mocked(requestAiJson).mockImplementation(async({data})=>{
    if(data.task!=='photoPreparation')return promotion();
    if(++calls===1)return {ok:false,error:{code:'timeout',message:'사진 분석 응답이 늦어지고 있어요.'}};
    return prepReply();
  });
  await startGuest();
  await uploadPhoto();
  await waitFor(()=>expect(el('[data-prep-error]')).toHaveTextContent('사진 분석 응답'));
  expect(el<HTMLButtonElement>('[data-act=generate]').disabled).toBe(false);
  expect(document.querySelector('#coverSlot canvas, img[alt="대표 사진"]')).toBeInTheDocument();
  fireEvent.click(el('[data-act=retryPhotoPreparation]'));
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  expect(document.querySelector('[data-prep-error]')).toBeNull();
  expect(calls).toBe(2);
});


it("fills the member preparation form using that member's store information", async () => {
  window.history.replaceState(null, "", "/");
  const user={id:"e7356bc6-2263-409b-b95a-64cb8d44c1f0",email:"member@example.invalid",name:"회원 검증"};
  const state={seenLanding:true,setupDone:true,accountEmail:user.email,profile:{industry:"cafe",industryPicked:true,name:"회원 카페",area:"테스트동",hours:"",menu:[],strengths:[],tone:"warm",banned:[],extra:{},fields:{}},posts:[]};
  vi.mocked(fetch).mockImplementation(async(url)=>{
    const path=String(url);
    const body=path.includes('/api/auth/me')?{ok:true,db:true,user}
      :path.includes('/api/shop/state')?{ok:true,state}
      :path.includes('/api/shop/materials')?{ok:true,materials:{}}
      :path.includes('/api/channels/credentials')?{ok:true,channels:{}}
      :path.includes('/api/post/quota')?{ok:true,quota:{status:'active',createLimit:10,remaining:10,created:0,period:'day'}}
      :{ok:true};
    return Response.json(body);
  });
  document.body.innerHTML=SHELL_HTML;
  const {startMajungmul}=await import('@/majungmul/app');startMajungmul();
  await waitFor(()=>expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('/api/channels/credentials'))).toBe(true));
  fireEvent.click(el('[data-act=nav][data-v=create]'));
  await waitFor(()=>expect(el('h1')).toHaveTextContent('1. 준비'));
  await uploadPhoto();
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  expect(el<HTMLTextAreaElement>('#prepMore #fNote').value).toBe(preparation.description);
  const request=vi.mocked(requestAiJson).mock.calls.find(([call])=>call.data.task==='photoPreparation')![0].data;
  expect(request.prompt).toContain('회원 카페');expect(request.prompt).toContain('테스트동');
});


it("appends representative photos up to five, removes one, and sends the full set to AI", async () => {
  let imageIndex = 0;
  // Distinct bytes with deliberately identical perceptual hashes: similar photos remain selectable.
  vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockImplementation(() => `data:image/jpeg;base64,${btoa(`photo-${++imageIndex}`)}`);
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) => {
    const photos = (data.images ?? []).map((_, index) => ({ ...preparation.photos[0]!, index }));
    return data.task === "photoPreparation" ? prepReply({ ...preparation, photos })
      : { ...promotion(), json: JSON.stringify({ topic: preparation.topic, photos, drafts }) };
  });
  await startGuest();
  await uploadPhoto(2);
  await waitFor(() => expect(document.querySelectorAll(".prep-photo-item")).toHaveLength(2));
  const firstId = el(".prep-photo-item").getAttribute("data-photo-id");
  await uploadPhoto(4);
  await waitFor(() => expect(document.querySelectorAll(".prep-photo-item")).toHaveLength(5));
  expect(el(".prep-photo-item")).toHaveAttribute("data-photo-id", firstId);
  expect(el("[data-act=openPhotoSrc]")).toBeDisabled();
  await waitFor(() => expect(vi.mocked(requestAiJson).mock.calls.at(-1)?.[0].data.images).toHaveLength(5));
  fireEvent.click(document.querySelectorAll(".prep-photo-item [data-act=unuse]")[1]!);
  await waitFor(() => expect(document.querySelectorAll(".prep-photo-item")).toHaveLength(4));
  expect(el("[data-act=openPhotoSrc]")).not.toBeDisabled();
  await uploadPhoto();
  await waitFor(() => expect(document.querySelectorAll(".prep-photo-item")).toHaveLength(5));
  expect(el(".prep-photo-item")).toHaveAttribute("data-photo-id", firstId);
  const stored = JSON.parse(localStorage.getItem(`gk2-free:${localStorage.getItem("mj_free_key")}:state`)!);
  expect(stored.draftFlow.mats).toHaveLength(5);
  expect(stored.draftFlow.photoMat).toBe(firstId);
  fireEvent.click(el("[data-act=openPicker]"));
  await waitFor(() => expect(document.querySelectorAll(".pick[aria-pressed=false]:disabled")).toHaveLength(1));
  fireEvent.click(el("[data-act=pickDone]"));
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(promotionCalls().at(-1)?.[0].data.images).toHaveLength(5);
});

it('does not show simulated upload success for a real guest when official connections are unavailable', async () => {
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el('[data-act=generate]'));
  await expectReview();
  await openPublish();
  vi.useFakeTimers();
  try {
    fireEvent.click(el('[data-act=approve]'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(document.querySelector('.upload-progress')).not.toBeInTheDocument();
  } finally { vi.useRealTimers(); }
  expect(document.body).not.toHaveTextContent('선택한 채널에 모두 올렸어요');
  expect(el('h1')).toHaveTextContent('4. 올리기');
});

it('stops an old media upload from publishing when the owner starts a new draft', async () => {
  const upload = deferred<Response>();
  const originalFetch = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.includes('/api/sns/official')) {
      const action = new URL(path, location.origin).searchParams.get('action');
      if (action === 'media') return upload.promise;
      if (action === 'status') return Response.json({ configured:true, connected:true, accounts:[{id:'page',name:'test'}], selectedAccountId:'page', jobs:[] });
      return Response.json({error:'unexpected publish'}, {status:400});
    }
    return originalFetch(url, init);
  });
  await startGuest(); await uploadPhoto();
  fireEvent.click(el('[data-act=generate]')); await expectReview(); await openPublish();
  fireEvent.click(el('[data-act=tab][data-v=threads]'));
  await waitFor(() => expect(el('[data-official=publish]')).not.toBeDisabled());
  fireEvent.change(el('[name=official-mode]'), { target:{value:'file'} });
  fireEvent.change(el('[name=official-video]'), { target:{files:[new File(['video'],'test.mp4',{type:'video/mp4'})]} });
  fireEvent.click(el('[data-official=publish]'));
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('action=media'))).toBe(true));
  vi.spyOn(window,'confirm').mockReturnValue(true);
  fireEvent.click(el('[data-act=resetCreate]'));
  await waitFor(() => expect(el('h1')).toHaveTextContent('1. 준비'));
  upload.resolve(Response.json({id:'staged-file'}));
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('action=publish'))).toBe(false);
});

it('returns members to their saved publishing draft after OAuth and waits for queued saves before reconnecting', async () => {
  window.history.replaceState(null, '', '/?sns_connected=threads');
  const user={id:'e7356bc6-2263-409b-b95a-64cb8d44c1f0',email:'member@example.invalid',name:'회원 검증'};
  const state={seenLanding:true,setupDone:true,accountEmail:user.email,profile:{industry:'cafe',industryPicked:true,name:'회원 카페',area:'테스트동',hours:'',menu:[],strengths:[],tone:'warm',banned:[],extra:{},fields:{}},posts:[],draftFlow:{stage:'review',createStep:2,topic:'보관한 글',tab:'blog',drafts,orig:drafts,mats:[],selected:['threads'],officialSubmitting:true}};
  const saves: ReturnType<typeof deferred<Response>>[] = [];
  const written: {state:{draftFlow:{createStep:number;officialSubmitting?:boolean}}}[]=[];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const path=String(url);
    if(path.includes('/api/shop/state')&&init?.method==='PUT') {
      written.push(JSON.parse(String(init.body)));const next=deferred<Response>();saves.push(next);return next.promise;
    }
    if(path.includes('/api/sns/official')) return Response.json(path.includes('action=connect')?{url:''}:{configured:true,connected:false,accounts:[],jobs:[]});
    return Response.json(path.includes('/api/auth/me')?{ok:true,db:true,user}
      :path.includes('/api/shop/state')?{ok:true,state}
      :path.includes('/api/shop/materials')?{ok:true,materials:{}}
      :path.includes('/api/channels/credentials')?{ok:true,channels:{}}
      :path.includes('/api/post/quota')?{ok:true,quota:{status:'active',createLimit:10,remaining:10,created:0,period:'day'}}:{ok:true});
  });
  document.body.innerHTML=SHELL_HTML;
  const {startMajungmul}=await import('@/majungmul/app'); startMajungmul();
  await waitFor(()=>expect(el('h1')).toHaveTextContent('4. 올리기'));
  expect(location.search).toBe('');
  fireEvent.click(el('[data-act=createStep][data-v="3"]'));
  await waitFor(()=>expect(saves.length).toBe(1));
  fireEvent.click(el('[data-act=createStep][data-v="4"]'));
  await waitFor(()=>expect(el('h1')).toHaveTextContent('4. 올리기'));
  fireEvent.click(el('[data-act=tab][data-v=threads]'));
  await waitFor(()=>expect(el('[data-official=connect]')).not.toBeDisabled());
  fireEvent.click(el('[data-official=connect]'));
  await new Promise(resolve=>setTimeout(resolve,20));
  const connects=()=>vi.mocked(fetch).mock.calls.filter(([u])=>String(u).includes('action=connect'));
  expect(connects()).toHaveLength(0);
  saves[0]!.resolve(Response.json({ok:true}));
  await waitFor(()=>expect(saves.length).toBe(2));
  expect(connects()).toHaveLength(0);
  expect(written[1]!.state.draftFlow.createStep).toBe(4);
  expect(written[1]!.state.draftFlow).not.toHaveProperty('officialSubmitting');
  saves[1]!.resolve(Response.json({ok:true}));
  await waitFor(()=>expect(connects()).toHaveLength(1));
});
