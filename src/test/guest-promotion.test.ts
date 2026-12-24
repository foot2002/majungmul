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
  vi.spyOn(window, 'open').mockReturnValue(null);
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
  if (document.body.textContent?.includes("글 4개를 만들었어요")) return;
  if (!document.querySelector("[data-act=photoAlbum]")) {
    fireEvent.click(el("[data-act=homePhoto]"));
    await waitFor(() => expect(el("[data-act=photoAlbum]")).toBeInTheDocument());
  }
}

async function startMemberWithFacts(facts: unknown[] = [], banned: string[] = [], profileExtra:Record<string,unknown> = {}) {
  window.history.replaceState(null, "", "/");
  const user={id:'e7356bc6-2263-409b-b95a-64cb8d44c1f0',email:'member@example.invalid',name:'회원 검증'};
  const state={seenLanding:true,setupDone:true,accountEmail:user.email,profile:{industry:'cafe',industryPicked:true,name:'회원 카페',area:'테스트동',hours:'매일 10:00–21:00',menu:[{name:'유자 라떼',price:5800}],strengths:['창가 자리'],tone:'warm',banned,extra:{},fields:{},...profileExtra},posts:[]};
  const saved: typeof state[]=[];
  vi.mocked(fetch).mockImplementation(async(url,init)=>{
    const path=String(url);
    if(path.includes('/api/shop/state')&&init?.method==='PUT')saved.push(JSON.parse(String(init.body)).state);
    return Response.json(path.includes('/api/auth/me')?{ok:true,db:true,user}
      :path.includes('/api/shop/state')?{ok:true,state}
      :path.includes('/api/shop/materials')?{ok:true,materials:{}}
      :path.includes('/api/channels/credentials')?{ok:true,channels:{}}
      :path.includes('/api/post/quota')?{ok:true,quota:{status:'active',createLimit:10,remaining:10,created:0,period:'day'}}:{ok:true});
  });
  vi.mocked(requestAiJson).mockImplementation(async({data}) => data.task==='photoPreparation'
    ? {...prepReply(),json:JSON.stringify({...preparation,photos:[{...preparation.photos[0]!,facts}]})}
    : {...promotion(),json:JSON.stringify({topic:preparation.topic,photos:[{...preparation.photos[0]!,facts}],drafts})});
  document.body.innerHTML=SHELL_HTML;
  const {startMajungmul}=await import('@/majungmul/app');startMajungmul();
  await waitFor(()=>expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('/api/channels/credentials'))).toBe(true));
  fireEvent.click(el('[data-act=nav][data-v=create]'));
  await waitFor(()=>expect(el('[data-act=photoAlbum]')).toBeInTheDocument());
  return {state,saved};
}

it('keeps a cleared face warning resolved after generating with photo facts', async () => {
  mockGeneration(promotion(true));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el('[data-act=generate]'));
  await waitFor(() => expect(el('[data-act=clearFace]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=clearFace]'));
  await waitFor(() => expect(el('[data-act=noticeGenerate]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=noticeGenerate]'));
  await expectReview();
  const state = JSON.parse(localStorage.getItem(`gk2-free:${localStorage.getItem('mj_free_key')}:state`)!);
  expect(state.inbox.filter((item: {type: string}) => item.type === 'face')).toEqual([]);
});

it.each([false, true])('retries rejected copy instead of reusing it (previous draft: %s)', async previous => {
  await startMemberWithFacts([], ['최고']);
  await uploadPhoto();
  if (previous) {
    fireEvent.click(el('[data-act=generate]'));
    await expectReview();
    fireEvent.click(el('[data-act=backInput]'));
  }
  const bad = Object.fromEntries(Object.entries(drafts).map(([channel, draft]) => [channel, { ...draft, body: '최고\n최고\n최고' }]));
  vi.mocked(requestAiJson).mockImplementation(async ({data}) => ({...promotion(), json: JSON.stringify(data.task === 'drafts' ? bad : {topic: preparation.topic, photos: preparation.photos, drafts: bad})}));
  fireEvent.click(el(previous ? '[data-act=remakeDrafts]' : '[data-act=generate]'));
  await waitFor(() => expect(el('#mj-v2-notice-title')).toHaveTextContent('글을 만들지 못했어요'));
  const retried = {...drafts, blog: {...drafts['blog'], body: '재시도해서 완성한 음료 소개예요.\n편하게 문의해 주세요.'}};
  vi.mocked(requestAiJson).mockImplementation(async ({data}) => ({...promotion(), json: JSON.stringify(data.task === 'drafts' ? retried : {topic: preparation.topic, photos: preparation.photos, drafts: retried})}));
  fireEvent.click(el('[data-act=noticeRetryGenerate]'));
  await expectReview();
  expect(el<HTMLTextAreaElement>('#dBody').value).toContain('재시도해서 완성한 음료 소개예요.');
});

it('passes store facts and banned terms to generation and removes forbidden model output',async()=>{
  await startMemberWithFacts([],['최고','BEST']);
  await uploadPhoto();
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  const badDrafts=Object.fromEntries(Object.entries(drafts).map(([ch,d])=>[ch,{...d,title:'최 고 BEST 음료',body:d.body+'\n최 고 ＢＥＳＴ 음료예요.'}]));
  vi.mocked(requestAiJson).mockImplementation(async({data})=>({...promotion(),json:JSON.stringify(data.task==='drafts'?badDrafts:{topic:preparation.topic,photos:preparation.photos,drafts:badDrafts})}));
  fireEvent.click(el('[data-act=generate]'));
  await expectReview();
  const request=vi.mocked(requestAiJson).mock.calls.find(([r])=>r.data.task==='photoPromotion')![0].data;
  for(const fact of ['회원 카페','테스트동','10:00','유자 라떼','5,800','창가 자리','최고','BEST'])expect(request.prompt).toContain(fact);
  expect(el<HTMLTextAreaElement>('#dBody').value).not.toMatch(/최\s*고|best/iu);
  expect(el<HTMLTextAreaElement>('#dBody').value).toContain('잔에 담긴 음료예요.');
});

it('shows observed prices, new menu and separate events on Today and remembers rejected facts',async()=>{
  const facts=[{type:'price',item:'유자라떼',value:6000},{type:'price',item:'자몽 에이드',value:5500},
    {type:'event',title:'겨울 이벤트',ends:'2099-12-31'},{type:'event',title:'주말 이벤트',ends:''}];
  await startMemberWithFacts(facts);
  await uploadPhoto();
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  fireEvent.click(el('[data-act=nav][data-v=home]'));
  await waitFor(()=>expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(4));
  expect(document.body.textContent).toContain('6,000원');
  expect(document.body.textContent).toContain('자몽 에이드');
  expect(document.body.textContent).toContain('겨울 이벤트');
  expect(document.querySelector('input[type=date]')).toBeInTheDocument();
  const rejected=el('[data-act=inNo]').getAttribute('data-i');
  fireEvent.click(el('[data-act=inNo]'));
  await waitFor(()=>expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(3));
  fireEvent.click(el('[data-act=v2Resume][data-v=continue]'));
  await waitFor(()=>expect(el('[data-act=generate]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=generate]'));
  await expectReview();
  fireEvent.click(el('[data-act=nav][data-v=home]'));
  await waitFor(()=>expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(3));
  expect(document.querySelector(`[data-i="${rejected}"]`)).toBeNull();
});

it('requires an actual price and end date before accepting unknown photo facts',async()=>{
  const {saved}=await startMemberWithFacts([{type:'menu',item:'딸기 음료'},{type:'event',title:'방문 행사',ends:''}]);
  await uploadPhoto();
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  fireEvent.click(el('[data-act=nav][data-v=home]'));
  await waitFor(()=>expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(2));
  const menuRow=Array.from(document.querySelectorAll('.mj-v2-check')).find(row=>row.textContent?.includes('딸기 음료'))!;
  fireEvent.click(menuRow.querySelector('[data-act=inYes]')!);
  await waitFor(()=>expect(document.body.textContent).toContain('메뉴 가격을 확인해 입력해 주세요'));
  expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(2);
  fireEvent.input(menuRow.querySelector('input')!,{target:{value:'6,500'}});
  fireEvent.click(menuRow.querySelector('[data-act=inYes]')!);
  await waitFor(()=>expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(1));
  fireEvent.click(el('[data-act=inYes]'));
  await waitFor(()=>expect(document.body.textContent).toContain('이벤트가 끝나는 날짜를 오늘 이후로 입력해 주세요'));
  expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(1);
  fireEvent.input(el('input[type=date]'),{target:{value:'2099-12-31'}});
  fireEvent.click(el('[data-act=inYes]'));
  await waitFor(()=>expect(document.querySelectorAll('.mj-v2-check')).toHaveLength(0));
  await waitFor(()=>expect(saved.at(-1)?.profile.menu).toContainEqual({name:'딸기 음료',price:6500}));
});
async function uploadPhoto(count = 1, waitReady = true) {
  if (!document.querySelector("[data-act=photoAlbum]")) {
    const back = document.querySelector('[data-act=v2Prep][data-v=photo]');
    if (back) fireEvent.click(back);
    await waitFor(() => expect(el("[data-act=photoAlbum]")).toBeInTheDocument());
  }
  fireEvent.click(el("[data-act=photoAlbum]"));
  await waitFor(() => expect(el("#fileAlbum")).toBeInTheDocument());
  fireEvent.change(el("#fileAlbum"), {
    target: { files: Array.from({ length: count }, (_, i) => new File(["photo"], `photo-${i}.jpg`, { type: "image/jpeg" })) },
  });
  await waitFor(() => expect(document.querySelector(".mj-v2-tile.is-on")).toBeInTheDocument());
  await waitFor(() => expect(document.getElementById("photoBusyLayer")?.style.display).toBe("none"));
  fireEvent.click(el('[data-act=v2Prep][data-v=idea]'));
  await waitFor(() => expect(document.querySelector("#fTopic")).toBeInTheDocument());
  if (waitReady) await waitFor(() => expect(document.querySelector("[data-act=generate]")).not.toBeDisabled());
}
async function waitGenerateReady() {
  await waitFor(() => expect(document.querySelector("[data-act=generate]")).not.toBeDisabled());
}
async function chooseOptions() {
  fireEvent.click(el('[data-act=setFlowInd][data-v="restaurant"]'));
  await waitFor(() => expect(el('[data-act=setFlowInd][data-v="restaurant"]')).toHaveAttribute("aria-checked", "true"));
  fireEvent.input(el("#fNote"), { target: { value: "오늘 준비한 음료를 소개해요" } });
  await waitGenerateReady();
}
async function expectReview() {
  await waitFor(() => expect(document.body.textContent).toContain("글 4개를 만들었어요"));
  expect(document.querySelector("#naver-publish-panel")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain("어디에, 언제 올릴까요?");
}
async function openPublish() {
  fireEvent.click(el('[data-act=createStep][data-v="3"]'));
  await waitFor(() => expect(document.querySelector('[data-act=v2Shorts][data-v=image]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=v2Shorts][data-v=image]'));
  await waitFor(() => expect(el('[data-act=createStep][data-v="4"]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=createStep][data-v="4"]'));
  await waitFor(() => expect(document.body.textContent).toContain("어디에 올릴까요?"));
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
  expect(document.body.textContent).toContain("사진 속 음료");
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
  expect(document.body.textContent).toContain("오늘은 어떤 사진으로 올릴까요?");
  expect(document.querySelector("#promotionProvider")).not.toBeInTheDocument();
  expect(document.querySelector("[data-field=name]")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/PRIVATE_|사진과 함께 사용할 기본 정보/);
  await uploadPhoto();
  await chooseOptions();
  expect(document.querySelector("[data-act=generate]")).toBeInTheDocument();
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
  expect(document.body.textContent).toContain("잔에 담긴 음료예요.");
  fireEvent.click(el('[data-act=backInput]'));
  await waitFor(() => expect(document.querySelector('[data-act=resumeReview]')).toBeInTheDocument());
  expect(document.body.textContent).toContain("만든 글 보기");
  fireEvent.click(el('[data-act=resumeReview]'));
  await expectReview();
  expect(document.body.textContent).toContain("잔에 담긴 음료예요.");
  expect(promotionCalls()).toHaveLength(1);
  fireEvent.click(el('[data-act=createStep][data-v="3"]'));
  await waitFor(() => expect(document.querySelector('[data-act=v2Shorts][data-v=image]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=createStep][data-v="2"]'));
  await expectReview();
  expect(document.body.textContent).toContain("잔에 담긴 음료예요.");
  expect(promotionCalls()).toHaveLength(1);
  expect(localStorage.getItem("gk2-state")).toBe(savedState);
  expect(localStorage.getItem("gk2-mats")).toBe(savedMaterials);
  expect(Object.keys(JSON.parse(localStorage.getItem(`gk2-free:${localStorage.getItem("mj_free_key")}:mats`)!))).toHaveLength(1);
});

it("waits for AI configuration after a single click and prevents duplicate generation", async () => {
  const writing = deferred<ReturnType<typeof promotion>>();
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) => data.task === "photoPreparation" ? prepReply() : writing.promise);
  await startGuest();
  await uploadPhoto();
  await chooseOptions();
  const button = el("[data-act=generate]");
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() =>
    expect(document.querySelector("[data-act=cancelGeneration]")).toBeInTheDocument(),
  );
  await waitFor(() => expect(document.body).toHaveTextContent("글을 만들고 있어요"));
  await waitFor(() => expect(promotionCalls()).toHaveLength(1));
  writing.resolve(promotion());
  await expectReview();
  expect(promotionCalls()).toHaveLength(1);
});

it("does not start generation when a pending connection check is cancelled", async () => {
  const writing = deferred<ReturnType<typeof promotion>>();
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) => data.task === "photoPreparation" ? prepReply() : writing.promise);
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() =>
    expect(document.querySelector("[data-act=cancelGeneration]")).toBeInTheDocument(),
  );
  await waitFor(() => expect(promotionCalls()).toHaveLength(1));
  fireEvent.click(el("[data-act=cancelGeneration]"));
  await waitFor(() => expect(document.querySelector("#fTopic")).toBeInTheDocument());
  writing.resolve(promotion());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.body.textContent).not.toContain("글 4개를 만들었어요");
  expect(document.querySelector(".mj-v2-seen img")).toBeInTheDocument();
  vi.mocked(requestAiJson).mockImplementation(async ({ data }) => data.task === "photoPreparation" ? prepReply() : promotion());
  await waitGenerateReady();
  fireEvent.click(el("[data-act=generate]"));
  await expectReview();
  expect(promotionCalls().length).toBeGreaterThanOrEqual(1);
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
    expect(el("#mj-v2-notice-title")).toHaveTextContent("글을 만들지 못했어요"),
  );
  expect(el(".mj-v2-notice-body")).toHaveTextContent("AI 응답 시간이 길어지고 있어요");
  expect(document.querySelector("#fTopic")).toBeInTheDocument();
  expect(document.querySelector(".mj-v2-seen img")).toBeInTheDocument();
  expect(el<HTMLInputElement>("#fNote").value).toBe("오늘 준비한 음료를 소개해요");
  expect(el('[data-act=setFlowInd][data-v="restaurant"]')).toHaveAttribute("aria-checked", "true");
  expect(promotionCalls()).toHaveLength(1);
  fireEvent.click(el("[data-act=noticeRetryGenerate]"));
  await expectReview();
  expect(promotionCalls()).toHaveLength(2);
});

it("keeps a cleared topic empty and removes the hint when a topic is chosen", async () => {
  await startGuest();
  fireEvent.click(el('[data-act=v2Prep][data-v=idea]'));
  await waitFor(() => expect(document.querySelector("#fTopic")).toBeInTheDocument());
  fireEvent.click(el('[data-act=setFlowInd][data-v="cafe"]'));
  await waitFor(() => expect(el<HTMLInputElement>("#fTopic").value).not.toBe(""));
  fireEvent.input(el("#fTopic"), { target: { value: "" } });
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() => expect(el(".mj-v2-fieldhint")).toHaveTextContent("사진을 올리거나 주제를 적어 주세요"));
  expect(el<HTMLInputElement>("#fTopic").value).toBe("");
  expect(el("#fTopic")).toHaveAttribute("aria-invalid", "true");
  expect(el("#fTopic")).toHaveAttribute("aria-describedby", "mj-hint-topic");
  fireEvent.input(el("#fTopic"), { target: { value: "창가 자리 소개" } });
  expect(document.querySelector(".mj-v2-fieldhint")).toBeNull();
  expect(el("#fTopic")).not.toHaveAttribute("aria-invalid");
});

it("shows the consent action when photo analysis requires approval", async () => {
  mockGeneration(promotion(true));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() => expect(document.body.textContent).toContain("얼굴이 보여요"));
  expect(document.body.textContent).toContain("사진마다 이유를 보고 골라 주세요.");
  expect(document.querySelector("[data-act=approveFace]")).toBeInTheDocument();
  expect(document.querySelector("[data-act=clearFace]")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("글 4개를 만들었어요");
  expect(promotionCalls()).toHaveLength(1);
  fireEvent.click(el("[data-act=approveFace]"));
  await waitFor(() => expect(document.body.textContent).toContain("쓸 수 있어요"));
  expect(document.body.textContent).toContain("이대로 글을 만들 수 있어요.");
  expect(document.querySelector("[data-act=noticeUndo]")).toBeInTheDocument();
  fireEvent.click(el("[data-act=noticeUndo]"));
  await waitFor(() => expect(document.body.textContent).toContain("얼굴이 보여요"));
  fireEvent.click(el("[data-act=approveFace]"));
  await waitFor(() => expect(document.body.textContent).toContain("쓸 수 있어요"));
  fireEvent.click(el("[data-act=noticeGenerate]"));
  await expectReview();
});

it("keeps inputs and shows a retryable error instead of sample copy when AI is unavailable", async () => {
  vi.mocked(getAiConfiguration).mockRejectedValue(new Error("connection unavailable"));
  await startGuest();
  await uploadPhoto();
  fireEvent.click(el("[data-act=generate]"));
  await waitFor(() => expect(document.body.textContent).toContain("AI 설정을 불러오지 못했어요"));
  expect(document.querySelector('[data-act=tab][data-v=blog]')).toBeNull();
  expect(document.querySelector('#fTopic')).toBeInTheDocument();
  expect(requestAiJson).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.some(([url, init]) =>
    String(url).includes("/api/free/quota") && init?.method === "POST")).toBe(false);
});

it("does not disguise a provider configuration error as successful generation", async () => {
  await startGuest();
  await uploadPhoto();
  await waitFor(() => expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  vi.mocked(requestAiJson).mockResolvedValue({ok:false,error:{code:'not_configured',message:'AI 연결 설정이 필요해요.'}});
  fireEvent.click(el('[data-act=generate]'));
  await waitFor(() => expect(document.body.textContent).toContain('AI 연결 설정이 필요해요.'));
  expect(document.querySelector('[data-act=tab][data-v=blog]')).toBeNull();
  expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic);
});

it("keeps example review simulated and never connects to the local SNS publisher", async () => {
  window.history.replaceState(null, "", "/?mode=example");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  fireEvent.click(el('[data-act=nav][data-v=create]'));
  await waitFor(() => expect(el('[data-act=v2Prep][data-v=idea]')).toBeInTheDocument());
  fireEvent.click(el('[data-act=v2Prep][data-v=idea]'));
  await waitFor(() => expect(el("#fTopic")).toBeInTheDocument());
  fireEvent.input(el("#fTopic"), { target: { value: "예시 가게 소개" } });
  fireEvent.click(el('[data-act=generate]'));
  await waitFor(() => expect(document.body.textContent).toContain("글 4개를 만들었어요"), { timeout: 5000 });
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
  expect(el<HTMLInputElement>("#fNote").value).toBe(preparation.description);
  expect([...document.querySelectorAll('[data-act=setTopic]')].map(button=>button.textContent)).toEqual(expect.arrayContaining(preparation.topics.filter(topic=>topic!==preparation.topic)));
  fireEvent.click(el('[data-act=v2Detail]'));
  await waitFor(() => expect(document.querySelector('#pq0')).toBeInTheDocument());
  expect(document.body.textContent).toContain(preparation.questions[0]!);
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
  await uploadPhoto(1, false);
  await waitFor(()=>expect(requestAiJson).toHaveBeenCalled());
  fireEvent.input(el('#fTopic'),{target:{value:'내가 정한 주제'}});
  fireEvent.input(el('#fNote'),{target:{value:'직접 적은 설명'}});
  pending.resolve(prepReply());
  await waitFor(()=>expect(document.body.textContent).toContain(preparation.photos[0]!.summary));
  expect(el<HTMLInputElement>('#fTopic').value).toBe('내가 정한 주제');
  expect(el<HTMLInputElement>('#fNote').value).toBe('직접 적은 설명');
});

it("discards the old preparation when another upload starts", async () => {
  const old=deferred<ReturnType<typeof prepReply>>();
  let calls=0;
  const latest={...preparation,topic:'새 사진의 주제',description:'새 사진 설명'};
  vi.mocked(requestAiJson).mockImplementation(async({data})=>data.task==='photoPreparation'?(++calls===1?old.promise:prepReply(latest)):promotion());
  await startGuest();
  await uploadPhoto(1, false);
  await waitFor(()=>expect(calls).toBe(1));
  await uploadPhoto(1, false);
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(latest.topic));
  old.resolve(prepReply());
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(el<HTMLInputElement>('#fTopic').value).toBe(latest.topic);
  expect(el<HTMLInputElement>('#fNote').value).toBe(latest.description);
});

it("keeps the photo and permits preparation retry after a model failure", async () => {
  let retryPrep=false;
  vi.mocked(requestAiJson).mockImplementation(async({data})=>{
    if(data.task!=='photoPreparation')return promotion();
    if(!retryPrep)return {ok:false,error:{code:'timeout',message:'사진 분석 응답이 늦어지고 있어요.'}};
    return prepReply();
  });
  await startGuest();
  await uploadPhoto();
  await waitFor(()=>expect(el('#mj-v2-notice-title')).toHaveTextContent('사진 분석을 완료하지 못했어요'));
  expect(el('.mj-v2-notice-body')).toHaveTextContent('사진 분석 응답');
  expect(document.querySelector('[data-act=generate]')).toBeInTheDocument();
  expect(document.querySelector(".mj-v2-seen img")).toBeInTheDocument();
  retryPrep=true;
  fireEvent.click(el('[data-act=retryPhotoPreparation]'));
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  expect(document.querySelector('#mj-v2-notice-title')).toBeNull();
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
  await waitFor(()=>expect(el('[data-act=photoAlbum]')).toBeInTheDocument());
  await uploadPhoto();
  await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
  expect(el<HTMLInputElement>("#fNote").value).toBe(preparation.description);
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
  fireEvent.click(el('[data-act=v2Prep][data-v=photo]'));
  await waitFor(() => expect(document.querySelectorAll(".mj-v2-tile.is-on")).toHaveLength(2));
  const firstId = el(".mj-v2-tile-cover").closest(".mj-v2-tile")!.getAttribute("data-v");
  await uploadPhoto(4);
  fireEvent.click(el('[data-act=v2Prep][data-v=photo]'));
  await waitFor(() => expect(document.querySelectorAll(".mj-v2-tile.is-on")).toHaveLength(5));
  expect(el(".mj-v2-tile-cover").closest(".mj-v2-tile")).toHaveAttribute("data-v", firstId);
  await waitFor(() => expect(vi.mocked(requestAiJson).mock.calls.at(-1)?.[0].data.images).toHaveLength(5));
  fireEvent.click(document.querySelectorAll(".mj-v2-tile.is-on")[1]!);
  await waitFor(() => expect(document.querySelectorAll(".mj-v2-tile.is-on")).toHaveLength(4));
  await uploadPhoto();
  fireEvent.click(el('[data-act=v2Prep][data-v=photo]'));
  await waitFor(() => expect(document.querySelectorAll(".mj-v2-tile.is-on")).toHaveLength(5));
  expect(el(".mj-v2-tile-cover").closest(".mj-v2-tile")).toHaveAttribute("data-v", firstId);
  fireEvent.click(el('[data-act=v2Prep][data-v=idea]'));
  await waitFor(() => expect(document.querySelector("#fTopic")).toBeInTheDocument());
  const stored = JSON.parse(localStorage.getItem(`gk2-free:${localStorage.getItem("mj_free_key")}:state`)!);
  expect(stored.draftFlow.mats).toHaveLength(5);
  expect(stored.draftFlow.photoMat).toBe(firstId);
  fireEvent.click(el("[data-act=v2Detail]"));
  await waitFor(() => expect(el("[data-act=openPicker]")).toBeInTheDocument());
  fireEvent.click(el("[data-act=openPicker]"));
  await waitFor(() => expect(document.querySelectorAll(".pick[aria-pressed=false]:disabled")).toHaveLength(1));
  fireEvent.click(el("[data-act=pickDone]"));
  await waitGenerateReady();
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
    const publish = document.querySelector('[data-act=approve]') || document.querySelector('.mj-v2-bar [data-act]');
    fireEvent.click(publish!);
    await vi.advanceTimersByTimeAsync(5000);
    expect(document.querySelector('.upload-progress')).not.toBeInTheDocument();
  } finally { vi.useRealTimers(); }
  expect(document.body).not.toHaveTextContent('선택한 채널에 모두 올렸어요');
  expect(document.body.textContent).toContain('어디에 올릴까요?');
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
  fireEvent.click(el('[data-act=v2Channel][data-v=threads]'));
  await waitFor(() => expect(el('[data-official=mode][data-v=file]')).not.toBeDisabled());
  fireEvent.click(el('[data-official=mode][data-v=file]'));
  await waitFor(() => expect(el('[name=official-video]')).toBeInTheDocument());
  fireEvent.change(el('[name=official-video]'), { target:{files:[new File(['video'],'test.mp4',{type:'video/mp4'})]} });
  fireEvent.click(el('[data-act=v2SheetClose]'));
  await setChannel('threads',true);
  fireEvent.click(el('[data-act=approve]'));
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('action=media'))).toBe(true));
  vi.spyOn(window,'confirm').mockReturnValue(true);
  fireEvent.click(el('[data-act=v2Menu]'));
  fireEvent.click(el('[data-act=resetCreate]'));
  await waitFor(() => expect(document.querySelector('[data-act=photoAlbum]')).toBeInTheDocument());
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
  await waitFor(()=>expect(document.body.textContent).toContain('어디에 올릴까요?'));
  expect(location.search).toBe('');
  fireEvent.click(el('[data-act=createStep][data-v="3"]'));
  await waitFor(()=>expect(saves.length).toBe(1));
  const skipShorts=document.querySelector('[data-act=v2Shorts][data-v=image]');
  if(skipShorts) fireEvent.click(skipShorts);
  await waitFor(()=>expect(document.querySelector('[data-act=createStep][data-v="4"]')).toBeTruthy());
  fireEvent.click(el('[data-act=createStep][data-v="4"]'));
  await waitFor(()=>expect(document.body.textContent).toContain('어디에 올릴까요?'));
  fireEvent.click(el('[data-act=v2Channel][data-v=threads]'));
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

it.each(['available', 'missing', 'expired'])('restores the YouTube publishing screen with %s generated media after Google login', async availability => {
  const { webcrypto } = await import('node:crypto');
  const { Blob: NodeBlob } = await import('node:buffer');
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Blob', NodeBlob);
  const entries = new Map<string, Response>();
  const cacheRead = deferred<void>();
  if(availability !== "available") cacheRead.resolve();
  vi.stubGlobal('caches', { open: async () => ({
    put: async (key: string, response: Response) => { entries.set(key, response.clone()); },
    match: async (key: string | Request) => { await cacheRead.promise; return entries.get(typeof key === 'string' ? key : key.url)?.clone(); },
    delete: async (key: string | Request) => entries.delete(typeof key === 'string' ? key : key.url),
    keys: async () => [...entries.keys()].map(key => new Request(key)),
  }) });
  const images = await import('@/majungmul/promotion-images');
  vi.spyOn(images, 'promotionImageKey').mockReturnValue('saved-photo');
  const { cacheOfficialVideo } = await import('@/lib/sns/official-media-cache');
  const user = { id:'youtube-member', email:'youtube-member@example.invalid', name:'영상 회원' };
  const flowId = crypto.randomUUID();
  const entry = await cacheOfficialVideo(new Blob(['member generated mp4'], {type:'video/mp4'}),
    {account:user.email,flowId,sourceKey:'saved-photo'});
  if (availability === 'missing') entries.clear();
  if (availability === 'expired') entry.expiresAt = Date.now() - 1;
  const state = { seenLanding:true, setupDone:true, accountEmail:user.email,
    profile:{industry:'cafe',industryPicked:true,name:'영상 카페',area:'동네',hours:'',menu:[],strengths:[],tone:'warm',banned:[],extra:{},fields:{}}, posts:[],
    draftFlow:{stage:'review',createStep:4,topic:'보관한 영상',tab:'shorts',drafts,orig:drafts,mats:[],selected:['shorts'],
      officialMediaCache:{flowId,generated:entry,platforms:{youtube:{mode:'generated',madeForKids:'false',alteredContent:'true'}}}} };
  let channelConnected = true;
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.includes('/api/sns/official')) {
      const action = new URL(path, location.origin).searchParams.get('action');
      if (action === 'disconnect') channelConnected = false;
      if (action === 'media') return Response.json({ id:'member-video' });
      if (action === 'publish') return Response.json({id:'yt-job',platform:'youtube',requestId:JSON.parse(String(init?.body)).requestId,status:'done',message:'완료',url:'https://www.youtube.com/watch?v=test',createdAt:1,updatedAt:2});
      return Response.json({configured:true,connected:channelConnected,accounts:channelConnected?[{id:'own-channel',name:'내 가게 채널'}]:[],selectedAccountId:channelConnected?'own-channel':undefined,jobs:[]});
    }
    return Response.json(path.includes('/api/auth/me') ? {ok:true,db:true,user}
      :path.includes('/api/shop/state') && init?.method !== 'PUT' ? {ok:true,state}
      :path.includes('/api/shop/materials') ? {ok:true,materials:{}}
      :path.includes('/api/channels/credentials') ? {ok:true,channels:{}}
      :path.includes('/api/post/quota') ? {ok:true,quota:{status:'active',createLimit:10,remaining:10,created:0,period:'day'}} : {ok:true});
  });
  window.history.replaceState(null, '', '/?sns_connected=youtube');
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import('@/majungmul/app'); startMajungmul();
  if(availability === 'available') {
    try {
      await waitFor(() => expect(el('[data-act=toggleSel][data-v=shorts]')?.closest('.mj-v2-channel')?.textContent).toContain('영상을 불러오고 있어요'));
      expect(el('[data-act=toggleSel][data-v=shorts]')).toHaveAttribute('aria-checked','true');
    } finally {
      cacheRead.resolve();
    }
  }
  await waitFor(() => expect(document.body.textContent).toContain('내 가게 채널'));
  const posting = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('action=publish'));
  expect(posting()).toHaveLength(0);
  expect(document.querySelector('input[type=password]')).toBeNull();
  if (availability === 'available') {
    await waitFor(() => expect(el('[data-act=toggleSel][data-v=shorts]')).not.toBeDisabled());
    expect(el('[data-act=toggleSel][data-v=shorts]')).toHaveAttribute('aria-checked','true');
    fireEvent.click(el('[data-act=v2SheetClose]'));
    fireEvent.click(el('[data-act=createStep][data-v="3"]'));
    await waitFor(() => expect(el('[data-act=createStep][data-v="4"]')).toBeInTheDocument());
    fireEvent.click(el('[data-act=createStep][data-v="4"]'));
    await waitFor(() => expect(el('[data-act=toggleSel][data-v=shorts]')).not.toBeDisabled());
    expect(el('[data-act=toggleSel][data-v=shorts]')).toHaveAttribute('aria-checked','true');
    fireEvent.click(el('[data-act=approve]'));
    await waitFor(() => expect(posting()).toHaveLength(1));
    const post = JSON.parse(String(posting()[0]![1]?.body));
    expect(post).toMatchObject({title:drafts["shorts"]!.title,text:drafts["shorts"]!.body,mediaIds:['member-video'],madeForKids:false,alteredContent:true});
    expect(String(posting()[0]![0])).toContain('mode=member');
    expect(document.body.textContent).not.toContain('올릴 쇼츠가 없어요');
  } else {
    expect(el('[data-act=toggleSel][data-v=shorts]')).not.toBeDisabled();
    expect(el('[data-act=toggleSel][data-v=shorts]')).toHaveAttribute('aria-checked','true');
    expect(document.querySelector('[data-official=publish]')).toBeNull();
    expect(document.body.textContent).toContain('올릴 쇼츠가 없어요');
    expect(posting()).toHaveLength(0);
    fireEvent.click(el('[data-official=disconnect]'));
    await waitFor(() => expect(document.querySelector('[data-act=openChannelCred][data-v=shorts]')).toBeInTheDocument());
    fireEvent.click(el('[data-act=v2SheetClose]'));
    fireEvent.click(el('[data-act=openChannelCred][data-v=shorts]'));
    await waitFor(() => expect(document.querySelector('#official-publish-panel')).toBeInTheDocument());
    expect(document.querySelector('#official-account-panel')).toBeNull();
  }
  const {resetOfficialPublish} = await import('@/majungmul/official-publish'); resetOfficialPublish();
});

it('preserves the generated video when connecting YouTube from the publishing list', async () => {
  const {webcrypto} = await import('node:crypto');
  vi.stubGlobal('crypto',webcrypto);
  const shorts = await import('@/majungmul/shorts-studio');
  const video = new Blob(['ready mp4'],{type:'video/mp4'});
  vi.spyOn(shorts,'completedShorts').mockReturnValue({blob:video} as never);
  const mediaCache = await import('@/lib/sns/official-media-cache');
  const cache = vi.spyOn(mediaCache,'cacheOfficialVideo').mockImplementation(async (_blob,scope) => ({...scope,id:crypto.randomUUID(),expiresAt:Date.now()+7200000}));
  const assign = vi.fn();
  vi.spyOn(window,'location','get').mockReturnValue({...window.location,assign});
  const fallback = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url,init) => {
    if(String(url).includes('/api/sns/official')) return Response.json(String(url).includes('action=connect')
      ?{url:'https://accounts.google.com/o/oauth2/v2/auth?state=fixture'}
      :{configured:true,connected:false,accounts:[],jobs:[]});
    return fallback(url,init);
  });
  await startGuest(); await uploadPhoto();
  fireEvent.click(el('[data-act=generate]')); await expectReview(); await openPublish();
  await waitFor(()=>expect(el('[data-act=openChannelCred][data-v=shorts]')).not.toBeDisabled());
  fireEvent.click(el('[data-act=openChannelCred][data-v=shorts]'));
  await waitFor(()=>expect(el('[data-official=connect]')).not.toBeDisabled());
  fireEvent.click(el('[data-official=connect]'));
  await waitFor(()=>expect(assign).toHaveBeenCalled());
  expect(cache).toHaveBeenCalledWith(video,expect.objectContaining({account:'guest'}),'완성된 쇼츠.mp4');
  expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('action=publish'))).toBe(false);
  const {resetOfficialPublish}=await import('@/majungmul/official-publish');resetOfficialPublish();
});

it('loads all channel statuses when Google returns to account settings without a draft', async () => {
  const user={id:'no-draft-user',email:'no-draft@example.invalid',name:'회원'};
  const state={seenLanding:true,setupDone:true,accountEmail:user.email,profile:{industry:'cafe',industryPicked:true,name:'가게',area:'동네',hours:'',menu:[],strengths:[],tone:'warm',banned:[],extra:{},fields:{}},posts:[]};
  const statuses=new Set<string>();
  vi.mocked(fetch).mockImplementation(async (url,init) => {
    const path=String(url);
    if(path.includes('/api/sns/official')) {
      const query=new URL(path,location.origin).searchParams;
      if(query.get('action')==='status')statuses.add(query.get('platform')!);
      return Response.json({configured:true,connected:true,accounts:[{id:'own-channel',name:'내 채널'}],selectedAccountId:'own-channel',jobs:[]});
    }
    return Response.json(path.includes('/api/auth/me')?{ok:true,db:true,user}
      :path.includes('/api/shop/state')&&init?.method!=='PUT'?{ok:true,state}
      :path.includes('/api/shop/materials')?{ok:true,materials:{}}
      :path.includes('/api/channels/credentials')?{ok:true,channels:{}}
      :path.includes('/api/post/quota')?{ok:true,quota:{status:'active',remaining:10}}:{ok:true});
  });
  window.history.replaceState(null,'','/?sns_connected=youtube');
  document.body.innerHTML=SHELL_HTML;
  const {startMajungmul}=await import('@/majungmul/app');startMajungmul();
  await waitFor(()=>expect([...statuses].sort()).toEqual(['facebook','instagram','threads','youtube']));
  await waitFor(()=>expect(document.body.textContent).not.toContain('확인 중'));
});


// Use the real app, draft persistence and official client; all network responses are fixtures.
async function startSwitchDraft(mode: 'guest' | 'member', connected: boolean, receiptOnly = false, naver?: (url: string, init?: RequestInit) => Response, copy?: string) {
  const user = {id:'switch-member',email:'switch@example.invalid',name:'회원'};
  const state = {seenLanding:true,setupDone:true,accountEmail:user.email,
    profile:{industry:'cafe',industryPicked:true,name:'스위치 카페',area:'동네',hours:'',menu:[],strengths:[],tone:'warm',banned:[],extra:{},fields:{}},posts:[],
    draftFlow:{stage:'review',createStep:4,topic:'게시할 글',tab:'threads',drafts:copy?{...drafts,threads:{body:copy}}:drafts,orig:drafts,mats:[],selected:[],
      officialMediaCache:{flowId:'switch-draft',platforms:{threads:{mode:'text'},facebook:{mode:'text'}}},
      ...(receiptOnly?{officialReceipts:{threads:{requestId:'saved-request',jobId:'saved-job',job:{id:'saved-job',platform:'threads',requestId:'saved-request',status:'done',message:'완료',url:'https://example.test/saved',createdAt:1,updatedAt:2}}}}:{})}};
  const guestKey = '8ed744ce-f84f-4ec6-b09d-83ed8d4ca00c';
  const saved: typeof state[] = [];
  if (mode === 'guest') {
    localStorage.setItem('mj_free_key',guestKey);
    localStorage.setItem(`gk2-free:${guestKey}:state`,JSON.stringify(state));
  }
  const published: {platform:string;body:Record<string,unknown>}[] = [];
  const firstPost = deferred<void>();
  vi.mocked(fetch).mockImplementation(async (url,init) => {
    const path=String(url);
    if(path.includes('/api/sns/naver') && naver) return naver(path, init);
    if(path.includes('/api/sns/official')) {
      const query=new URL(path,location.origin).searchParams;
      if(query.get('action')==='publish') {
        const platform=query.get('platform')!; const body=JSON.parse(String(init?.body));
        published.push({platform,body});
        if(published.length===1) await firstPost.promise;
        return Response.json({id:`${platform}-job`,platform,requestId:body.requestId,status:'done',message:'완료',url:`https://example.test/${platform}`,createdAt:1,updatedAt:2});
      }
      if(query.get('action')==='lookup') return Response.json({error:'fixture unavailable'},{status:503});
      return Response.json({configured:true,connected,accounts:connected?[{id:'own-account',name:'내 계정'}]:[],selectedAccountId:connected?'own-account':undefined,jobs:[]});
    }
    if(path.includes('/api/shop/state') && init?.method==='PUT') saved.push(JSON.parse(String(init.body)).state);
    return Response.json(path.includes('/api/auth/me')?{ok:true,db:true,user:mode==='member'?user:null}
      :path.includes('/api/shop/state') && init?.method!=='PUT'?{ok:true,state}
      :path.includes('/api/shop/materials')?{ok:true,materials:{}}
      :path.includes('/api/channels/credentials')?{ok:true,channels:{}}
      :path.includes('/quota')?{ok:true,quota:{status:'active',createLimit:10,remaining:10,created:0,period:'day',used:0,limit:10}}:{ok:true});
  });
  window.history.replaceState(null,'',`/?${mode==='guest'?'mode=guest&':''}sns_connected=threads`);
  document.body.innerHTML=SHELL_HTML;
  const {startMajungmul}=await import('@/majungmul/app'); startMajungmul();
  await waitFor(()=>expect(document.querySelector('#official-publish-panel')).toBeInTheDocument());
  await waitFor(()=>expect(document.body.textContent).toContain(connected?'내 계정':'연결하기'));
  fireEvent.click(el('[data-act=v2SheetClose]'));
  await waitFor(()=>expect(document.querySelector('#official-publish-panel')).toBeNull());
  return {published,firstPost,selection:()=>mode==='guest'
    ?JSON.parse(localStorage.getItem(`gk2-free:${guestKey}:state`)!).draftFlow.selected
    :saved.at(-1)?.draftFlow.selected};
}
async function setChannel(id: string, on: boolean) {
  const selector=`[data-act=toggleSel][data-v=${id}]`;
  expect(el(selector)).not.toBeDisabled();
  if(el(selector)?.getAttribute('aria-checked')!==String(on)) fireEvent.click(el(selector));
  await waitFor(()=>expect(el(selector)).toHaveAttribute('aria-checked',String(on)));
}

it('rechecks stale store prices and hours before publication',async()=>{
  const fixture=await startSwitchDraft('member',true,false,undefined,'음료는 9,900원이에요. 23:00에 들러주세요.');
  try {
    await setChannel('threads',true);
    fireEvent.click(el('[data-act=approve]'));
    await waitFor(()=>expect(el('#dBody')).toBeInTheDocument());
    expect(fixture.published).toHaveLength(0);
    expect(document.body.textContent).toContain('가게 정보와 다른 가격·시간');
  } finally {fixture.firstPost.resolve();}
});

it.each(['guest','member'] as const)('lets %s select every disconnected channel, saves switches, and opens connection settings only on publish', async mode => {
  const fixture = await startSwitchDraft(mode,false);
  expect(document.querySelectorAll('[role=switch][data-act=toggleSel]')).toHaveLength(5);
  for(const [index,id] of ['blog','insta','shorts','threads','facebook'].entries()) {
    await setChannel(id,true);
    expect(el('[data-act=approve]')).toHaveTextContent(`${index+1}곳에 지금 올리기`);
  }
  await waitFor(()=>expect(fixture.selection()).toEqual(['blog','insta','shorts','threads','facebook']));
  for(const id of ['blog','insta','shorts','facebook']) await setChannel(id,false);
  await waitFor(()=>expect(fixture.selection()).toEqual(['threads']));
  expect(el('[data-act=approve]')).toHaveTextContent('1곳에 지금 올리기');
  expect(fixture.published).toHaveLength(0);
  fireEvent.click(el('[data-act=approve]'));
  await waitFor(()=>expect(el('#mj-v2-notice-title')).toHaveTextContent('채널 연결이 필요해요'));
  fireEvent.click(el('[data-act=noticeConnect]'));
  await waitFor(()=>expect(document.querySelector('[role=dialog][aria-label="스레드 세부"]')).toBeInTheDocument());
  await waitFor(()=>expect(el('[data-official=connect]')).not.toBeDisabled());
  expect(fixture.published).toHaveLength(0);
  const {resetOfficialPublish}=await import('@/majungmul/official-publish'); resetOfficialPublish();
});

it.each(['guest','member'] as const)('publishes only the %s switch selection and locks controls during the batch', async mode => {
  const fixture = await startSwitchDraft(mode,true);
  await setChannel('threads',true); await setChannel('facebook',true);
  fireEvent.click(el('[data-act=approve]'));
  await waitFor(()=>expect(fixture.published).toHaveLength(1));
  expect(el('[data-act=approve]')).toBeDisabled();
  expect(el('[data-act=approve]')).toHaveTextContent('게시 중');
  for(const button of document.querySelectorAll('[data-act=toggleSel]')) expect(button).toBeDisabled();
  fireEvent.click(el('[data-act=approve]'));
  fireEvent.click(el('[data-act=v2Channel][data-v=insta]'));
  await waitFor(()=>expect(document.querySelector('[role=dialog][aria-label="인스타그램 세부"]')).toBeInTheDocument());
  expect(document.querySelector('[data-official=publish]')).toBeNull();
  for(const button of document.querySelectorAll('[data-official=mode]')) expect(button).toBeDisabled();
  fireEvent.click(el('[data-act=v2SheetClose]'));
  fixture.firstPost.resolve();
  await waitFor(()=>expect(fixture.published).toHaveLength(2));
  expect(fixture.published.map(post=>post.platform)).toEqual(['threads','facebook']);
  expect(fixture.published.map(post=>post.body['text'])).toEqual([drafts['threads']!.body,drafts['facebook']!.body]);
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('action=publish')).every(([url])=>String(url).includes(`mode=${mode}`))).toBe(true);
  await waitFor(()=>expect(el('[data-act=approve]')).not.toBeDisabled());
  for(const id of ['threads','facebook']) {
    await waitFor(()=>expect(el(`[data-act=toggleSel][data-v=${id}]`).closest('.mj-v2-channel')).toHaveTextContent('게시 완료'));
  }
  const {resetOfficialPublish}=await import('@/majungmul/official-publish'); resetOfficialPublish();
});

it('starts a fresh guest publishing draft with every channel switch off', async () => {
  await startGuest(); await uploadPhoto();
  fireEvent.click(el('[data-act=generate]')); await expectReview(); await openPublish();
  expect(document.querySelectorAll('[data-act=toggleSel]')).toHaveLength(5);
  for(const button of document.querySelectorAll('[data-act=toggleSel]')) {
    expect(button).not.toBeDisabled(); expect(button).toHaveAttribute('aria-checked','false');
  }
});

it('keeps an unchecked channel settings sheet from publishing outside the switch selection', async () => {
  const fixture = await startSwitchDraft('guest',true);
  fireEvent.click(el('[data-act=v2Channel][data-v=threads]'));
  await waitFor(()=>expect(el('[data-official=mode][data-v=text]')).not.toBeDisabled());
  expect(el('[data-act=toggleSel][data-v=threads]')).toHaveAttribute('aria-checked','false');
  expect(document.querySelector('[data-official=publish]')).toBeNull();
  expect(fixture.published).toHaveLength(0);
  const {resetOfficialPublish}=await import('@/majungmul/official-publish'); resetOfficialPublish();
});

it('shows a saved receipt result on the list even without the secondary job copy', async () => {
  const fixture=await startSwitchDraft('member',true,true);
  expect(el('[data-act=toggleSel][data-v=threads]').closest('.mj-v2-channel')).toHaveTextContent('게시 완료');
  expect(fixture.published).toHaveLength(0);
  const {resetOfficialPublish}=await import('@/majungmul/official-publish'); resetOfficialPublish();
});


it.each(['guest','member'] as const)('connects Naver in one click for %s, waits for auth, then posts only via switch and common button', async mode => {
  let authenticated = false;
  let connected = false;
  let connection: Record<string, unknown> | undefined;
  let published: Record<string, unknown> | undefined;
  let connectCount = 0;
  const job = () => ({id:'naver-connect-job',requestId:connection?.['requestId'],kind:'connect',authStep:'manual_login',status:authenticated?'done':'needs_auth',message:authenticated?'연결 완료':'네이버 화면에서 로그인해 주세요.'});
  await startSwitchDraft(mode, false, false, (url, init) => {
    const query = new URL(url, location.origin).searchParams;
    if(query.get('op') === 'config') return Response.json({enabled:true});
    if(query.get('op') === 'connect') return Response.json({expires:Date.now()+7200000});
    const path = query.get('path');
    if(path === '/naver/status') return Response.json({connected,saved:connected&&mode==='member',username:connected?'my_blog':'',jobs:[]});
    if(path === '/naver/connections') { connectCount++; connection = JSON.parse(String(init?.body)); return Response.json(job()); }
    if(path?.endsWith('/screen')) return Response.json({id:'frame',image:'data:image/png;base64,AA==',width:400,height:600});
    if(path === '/naver/jobs/naver-connect-job') { connected = authenticated; return Response.json(job()); }
    if(path === '/naver/jobs') { published = JSON.parse(String(init?.body)); return Response.json({id:'published-job',kind:'publish',requestId:published?.['requestId'],status:'done',message:'게시 완료',url:'https://blog.naver.com/my_blog/12345'}); }
    return Response.json({error:'not found'},{status:404});
  });
  await waitFor(()=>expect(el('[data-act=openChannelCred][data-v=blog]')).toHaveTextContent('연결하기'));
  fireEvent.click(el('[data-act=openChannelCred][data-v=blog]'));
  await waitFor(()=>expect(connectCount).toBe(1));
  expect(connection).not.toHaveProperty('credentials');
  await waitFor(()=>expect(document.querySelector('[name=naver-auth-text]')).toBeInTheDocument());
  expect(document.querySelector('[name=naver-password]')).toBeNull();
  expect(document.querySelector('[data-act=v2BlogCopy]')).toBeNull();
  expect(published).toBeUndefined();
  authenticated = true;
  await waitFor(()=>expect(document.querySelector('#naver-channel-panel')).toBeNull(),{timeout:4000});
  expect(el('[data-channel-row=blog]')).toHaveTextContent('연결됨');
  expect(el('[data-act=toggleSel][data-v=blog]')).toHaveAttribute('aria-checked','false');
  expect(published).toBeUndefined();
  await setChannel('blog',true);
  fireEvent.click(el('[data-act=approve]'));
  await waitFor(()=>expect(published).toBeDefined());
  expect(published).toEqual(expect.objectContaining({title:drafts['blog']!.title,text:drafts['blog']!.body,visibility:'public'}));
  expect(published).not.toHaveProperty('credentials');
  expect(connectCount).toBe(1);
  await waitFor(()=>expect(el('[data-channel-row=blog]')).toHaveTextContent('게시 완료'));
  fireEvent.click(el('[data-act=v2Channel][data-v=blog]'));
  await waitFor(()=>expect(document.querySelector('a[href="https://blog.naver.com/my_blog/12345"]')).toBeInTheDocument());
  expect(document.querySelector('[data-act=v2BlogPosted]')).toBeNull();
});

it('reuses photo preparation on a new flow',async()=>{
 await startGuest();await uploadPhoto();
 await waitFor(()=>expect(el<HTMLInputElement>('#fTopic').value).toBe(preparation.topic));
 const calls=()=>vi.mocked(requestAiJson).mock.calls.filter(([r])=>r.data.task==='photoPreparation').length;
 expect(calls()).toBe(1);
 fireEvent.click(el('[data-act=nav][data-v=library]'));
 await waitFor(()=>expect(el('[data-act=editMat]')).toBeInTheDocument());
 fireEvent.click(el('[data-act=editMat]'));
 await waitFor(()=>expect(el('[data-act=useMat]')).toBeInTheDocument());
 fireEvent.click(el('[data-act=useMat]'));
 await waitFor(()=>expect(el<HTMLInputElement>('#fNote').value).toBe(preparation.description));
 expect(calls()).toBe(1);

});

it('replaces a saved price range with an explicitly approved photo price',async()=>{
 const {saved}=await startMemberWithFacts([{type:'price',item:'유자 라떼',value:9000}],[],{menu:[{name:'유자 라떼',price:8000,priceKind:'range',priceMax:12000}]});
 await uploadPhoto();fireEvent.click(el('[data-act=nav][data-v=home]'));
 await waitFor(()=>expect(el('[data-act=inYes]')).toBeInTheDocument());
 fireEvent.click(el('[data-act=inYes]'));
 await waitFor(()=>expect(saved.at(-1)?.profile.menu).toEqual([{name:'유자 라떼',price:9000}]));
});
it('includes only the member writing style and preserves server validation rules',async()=>{
 await startMemberWithFacts([],['과장'],{writingStyle:{examples:'짧은 문장으로 마음을 담아요.',instructions:'편안한 존댓말로 두 문단'}});
 await uploadPhoto();fireEvent.click(el('[data-act=generate]'));await expectReview();
 const request=vi.mocked(requestAiJson).mock.calls.find(([r])=>r.data.task==='photoPromotion')![0].data;
 expect(request.prompt).toContain('짧은 문장으로 마음을 담아요.');expect(request.prompt).toContain('편안한 존댓말로 두 문단');
 expect(request.postRules?.banned).toContain('과장');expect(request.postRules?.menu).toContainEqual({name:'유자 라떼',price:5800});
});

it('does not recreate a deleted library photo when its analysis rejects late',async()=>{
 let reject!: (error:Error)=>void;
 vi.mocked(requestAiJson).mockImplementation(()=>new Promise((_,fail)=>{reject=fail;}));
 await startGuest();fireEvent.click(el('[data-act=nav][data-v=library]'));
 await waitFor(()=>expect(el('[data-act=libAdd]')).toBeInTheDocument());
 fireEvent.click(el('[data-act=libAdd]'));
 await waitFor(()=>expect(el('[data-act=upload]')).toBeInTheDocument());fireEvent.click(el('[data-act=upload]'));
 fireEvent.change(el('#fileLib'),{target:{files:[new File(['photo'],'library.jpg',{type:'image/jpeg'})]}});
 await waitFor(()=>expect(requestAiJson).toHaveBeenCalled());
 await waitFor(()=>expect(el('[data-act=delMat]')).toBeInTheDocument());
 const id=el('[data-act=delMat]').getAttribute('data-v')!;
 fireEvent.click(el('[data-act=delMat]'));
 await waitFor(()=>expect(el('[data-act=confirmDelMat]')).toBeInTheDocument());fireEvent.click(el('[data-act=confirmDelMat]'));
 await waitFor(()=>expect(document.querySelector('[data-act=delMat]')).toBeNull());
 reject(new Error('late analysis failure'));
 await new Promise(resolve=>setTimeout(resolve,30));
 const key=`gk2-free:${localStorage.getItem('mj_free_key')}:mats`;
 expect(JSON.parse(localStorage.getItem(key)||'{}')).not.toHaveProperty(id);
});
