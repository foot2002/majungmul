import { describe, expect, it } from "vitest";
import { approveChannelList, createV2Done, createV2Idea, createV2Making, createV2Photo, createV2Publish, createV2Review, createV2Shorts, devV2PreviewPlace, devV2State, formatMemberQuota, issuesForChannel, shortsFailMarks, shortsMakingSteps, shortsSetupLine, syncUiVersion, v2ListChannel, v2ResumeSummary } from "@/majungmul/create-v2";
import { youtubeAnswered } from "@/majungmul/official-publish";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe("create v2 switch", () => {
  it("ignores a stored v1 choice and an old ?ui=v1 address", () => {
    const storage = memory();
    storage.setItem("mj_ui", "v1");
    expect(syncUiVersion("?ui=v1", storage, "localhost")).toBe(true);
    expect(syncUiVersion("", storage, "maonai.co.kr")).toBe(true);
    expect(syncUiVersion("?ui=v2", storage, "dev.maonai.co.kr")).toBe(true);
  });
});

describe("create v2 step 2", () => {
  const channels = [
    { id: "blog", name: "네이버 블로그", title: true },
    { id: "insta", name: "인스타그램", title: false },
    { id: "threads", name: "스레드", title: false },
    { id: "facebook", name: "페이스북 페이지", title: false },
  ];
  const drafts = {
    blog: { title: "유자 라떼", body: "첫 문장이 너무 길어서 검색 결과에서 잘리는 문장입니다. 매장에서 직접 담근 유자청으로 만들어요." },
    insta: { title: "", body: "유자 라떼를 준비했어요. 편하게 들러주세요." },
    threads: { title: "", body: "유자 라떼를 준비했어요. 편하게 들러주세요." },
    facebook: { title: "", body: "유자 라떼를 준비했어요. 편하게 들러주세요." },
  };

  it("shows every channel still writing and does not claim work continues off screen", () => {
    const html = createV2Making({ topic: "유자 라떼", channels, menuOpen: false });
    expect(html.match(/쓰는 중/g)).toHaveLength(4);
    expect(html).not.toContain("화면을 나가도");
    expect(html).not.toContain("다 된 글 먼저 보기");
    expect(html).toContain("mj-v2-head");
    expect(html).toContain("mj-v2-go-quiet");
    expect(html).toContain('data-act="cancelGeneration"');
  });

  it("keeps the current review actions and the blog title field", () => {
    const html = createV2Review({
      channels,
      tab: "blog",
      drafts,
      photos: [],
      materials: ["유자청"],
      rewriteLeft: 3,
      editing: true,
      menuOpen: true,
      saveLabel: "자동 저장됨",
      saveFailed: false,
      example: false,
    });
    expect(html).toContain('data-act="tab" data-v="blog"');
    expect(html).toContain('data-draft="title"');
    expect(html).toContain('data-draft="body"');
    expect(html).toContain('data-act="rw" data-v="short"');
    expect(html).toContain('data-act="rw" data-v="friendly"');
    expect(html).toContain('data-act="rw" data-v="detail"');
    expect(html).toContain("3번 남음");
    expect(html).toContain('data-act="restore"');
    expect(html).toContain('data-act="v2Edit"');
    expect(html).toContain('data-act="v2Close"');
    expect(html).toContain('data-act="copyDraft"');
    expect(html).toContain('data-act="openPicker"');
    expect(html).toContain('data-act="createStep" data-v="3"');
    expect(html).toContain("다음: 쇼츠");
    expect(html).toContain("이번 글에 쓴 자료");
    expect(html).toContain("바꾸고 다시 쓰기");
    expect(html).toContain("다시 만들기");
    expect(html).toContain("이렇게 보여요");
    expect(html).toContain("자동 저장됨");
    expect(html).toContain("처음부터 다시하기");
    expect(html).toContain("mj-v2-dot");
    expect(issuesForChannel(drafts, "blog").length).toBeGreaterThan(0);
    expect(html).not.toContain("콘텐츠");
    expect(html).not.toContain("화면을 나가도");
  });

  it("says example shops are not saved", () => {
    const html = createV2Review({
      channels,
      tab: "insta",
      drafts,
      photos: [],
      materials: [],
      rewriteLeft: 0,
      editing: false,
      menuOpen: false,
      saveLabel: "자동 저장됨",
      saveFailed: true,
      example: true,
      note: "예시 가게는 저장하지 않고, AI를 부르지 않아요.",
    });
    expect(html).toContain("예시 가게는 저장하지 않고, AI를 부르지 않아요.");
    expect(html).not.toContain("예시 가게는 저장하지 않아요");
    expect(html).toContain("0번 남음");
    expect(html).toContain("disabled");
  });
});

const shortsBase = {
  mode: "narration" as const,
  topic: "유자 라떼",
  caption: "유자 라떼 한 잔",
  photo: "/media/demo/yuja-latte.png",
  photoCount: 2,
  menuOpen: false,
  example: true,
  note: "예시 가게는 저장하지 않고, AI를 부르지 않아요.",
  allowance: "쇼츠 1편을 써요 · 남은 2편 → 1편",
  style: "menu" as const,
  voice: "marin" as const,
  music: "bright" as const,
  images: "ai" as const,
  provider: "openai" as const,
  failedStage: "",
  videoUrl: "",
  promoMode: "original" as const,
};

describe("create v2 steps 3 and 4", () => {
  it("opens the shorts choice without starting a generator", () => {
    const html = createV2Shorts({ ...shortsBase, screen: "type" });
    expect(html).toContain("내레이션 쇼츠");
    expect(html).toContain("영상 쇼츠");
    expect(html).toContain("이번엔 쇼츠 없이 넘어가기");
    expect(html).toContain('data-act="shortsMode"');
    expect(html).not.toContain('data-act="shortsGenerate"');
    expect(html).toContain("3/4 쇼츠");
  });

  it("keeps the current shorts settings and renames the script engines", () => {
    const html = createV2Shorts({ ...shortsBase, screen: "settings" });
    expect(html).toContain("메뉴·상품 강조");
    expect(html).toContain("가게 소개");
    expect(html).toContain("방문 유도");
    expect(html).toContain("AI 연출 3장");
    expect(html).toContain("원본 사진만");
    expect(html).toContain("부드러운");
    expect(html).toContain("차분한");
    expect(html).toContain("음성 없이");
    expect(html).toContain("밝은 리듬");
    expect(html).toContain("재치 있게");
    expect(html).toContain("ChatGPT");
    expect(html).toContain("깔끔하게");
    expect(html).toContain("Claude");
    expect(html).toContain("샘플 쇼츠 보기");
    expect(html).toContain("유자 라떼");
    expect(html).toContain('data-act="v2Shorts" data-v="making"');
  });

  it("uses the cover photo when a sample video is missing", () => {
    const html = createV2Shorts({ ...shortsBase, screen: "done" });
    expect(html).toContain("예시 가게는 쇼츠 대신 대표 사진을 보여 드려요");
    expect(html).toContain(shortsSetupLine({ mode: "narration", voice: "marin", music: "bright", images: "ai" }));
    expect(html).toContain("/media/demo/yuja-latte.png");
    expect(html).not.toContain("<video");
    expect(html).toContain("이 쇼츠 쓰기");
    expect(html).toContain("설정 바꿔서 다시 만들기");
  });

  it("shows the failed shorts actions", () => {
    const html = createV2Shorts({ ...shortsBase, screen: "failed", failedStage: "장면 이미지에서 멈췄어요" });
    expect(html).toContain("장면에서 멈췄어요 · 잠시 뒤 다시 해 보세요");
    expect(html).toContain("쇼츠 생성 횟수는 차감되지 않았어요");
    expect(html).toContain("이어서 만들기");
    expect(html).toContain("쇼츠 없이 넘어가기");
  });

  it("dims the page behind a channel sheet and closes from that dim", () => {
    const html = createV2Publish({
      channels: [{ id: "insta", name: "인스타그램", on: true, enabled: true, summary: "사진 2장 · 74/2,200자", warn: false, connectLabel: "", guideHref: "" }],
      menuOpen: false,
      example: true,
      guest: false,
      note: "",
      sheet: { id: "insta", name: "인스타그램", official: true, title: "", text: "본문", photos: [], notice: "" },
    });
    expect(html).toContain("mj-v2-dim");
    expect(html).toContain('data-act="v2SheetClose"');
    expect(html).toContain("official-publish-panel");
    expect(html).toContain("지금 바로 공개로 올려요");
    expect(html).toContain("1곳에 지금 올리기");
    expect(html).not.toContain("계정 연결은 이 브라우저에서 2시간");
  });

  it("uses the right particle and does not say an example post was sent", () => {
    const html = createV2Done({
      posted: [
        { id: "blog", name: "네이버 블로그", mark: "N", color: "#2B8A00", status: "copy" },
        { id: "insta", name: "인스타그램", mark: "IG", color: "#C13584", status: "done", url: "https://example.test/p" },
      ],
      pending: [{ id: "facebook", name: "페이스북 페이지", mark: "f", color: "#1877F2" }],
      ideas: [],
      menuOpen: false,
      example: true,
    });
    expect(html).toContain("1곳에 올렸어요");
    expect(html).toContain("직접 올리기 남음");
    expect(html).toContain("복사하기");
    expect(html).not.toContain("예약발행 등록됨");
    expect(html).toContain("올렸어요");
    expect(html).toContain("보기");
    expect(html).toContain("연결하면 다음부터 같이 올라가요");
    expect(html).toContain("연결하기");
    expect(html).toContain("예시 가게라 실제로 올리지는 않았어요");
    expect(html).not.toContain("보내는 화면이에요");
  });

  it("hands v1 and v2 the same channel list, including the blog", () => {
    const selected = ["blog", "insta", "shorts", "threads"];
    const v1 = approveChannelList(selected);
    const v2 = approveChannelList(selected);
    expect(v2).toEqual(v1);
    expect(v1.channels).toEqual(["blog", "insta", "shorts", "threads"]);
    expect(v1.blog).toBe(true);
    expect(v1.official).toEqual(["instagram", "youtube", "threads"]);
  });

  it("keeps a dev-only preview address off the production host", () => {
    expect(devV2State("?ui=v2&v2state=shortsFailed", "dev.maonai.co.kr")).toBe("shortsFailed");
    expect(devV2State("?v2state=publishList", "dev.maonai.co.kr")).toBe("publishList");
    expect(devV2State("?v2state=handDone", "dev.maonai.co.kr")).toBe("handDone");
    expect(devV2State("?v2state=shortsFailed", "localhost")).toBe("shortsFailed");
    expect(devV2State("?v2state=shortsFailed", "maonai.co.kr")).toBe("");
    expect(devV2State("?v2state=nope", "dev.maonai.co.kr")).toBe("");
    expect(devV2PreviewPlace("shortsFailed")).toEqual({ step: 3, screen: "failed" });
    expect(devV2PreviewPlace("publishDone")).toEqual({ step: 4, screen: "publish" });
  });

  it("keeps the blog as a copy row outside the publish count", () => {
    const html = createV2Publish({
      channels: [
        { id: "blog", name: "네이버 블로그", on: false, enabled: false, summary: "복사해서 직접 올려요", warn: false, connectLabel: "", guideHref: "", manual: true },
        { id: "insta", name: "인스타그램", on: true, enabled: true, summary: "AI 홍보 이미지 1장 · 74/2200자", warn: false, connectLabel: "", guideHref: "" },
      ],
      menuOpen: false,
      example: true,
      guest: false,
      note: "",
      sheet: { id: "blog", name: "네이버 블로그", official: false, copy: true, posted: false, title: "제목", text: "본문", photos: ["/media/demo/yuja-latte.png"], notice: "" },
    });
    expect(html).toContain("1곳에 지금 올리기");
    expect(html).toContain("복사해서 직접 올려요");
    expect(html).toContain("열기 ›");
    expect(html).toContain("제목 복사");
    expect(html).toContain("본문 복사");
    expect(html).toContain("사진 저장");
    expect(html).toContain("네이버 블로그 열기");
    expect(html).toContain("네이버에 올렸어요");
    expect(html).toContain("mj-v2-sheet-head");
    expect(html).toContain("mj-v2-sheet-foot");
    const fileRow = createV2Publish({
      channels: [{ id: "shorts", name: "유튜브 쇼츠", on: false, enabled: false, summary: "올릴 쇼츠가 없어요 · MP4 파일 고르기", warn: false, connectLabel: "", guideHref: "", filePick: true }],
      menuOpen: false, example: true, guest: false, note: "", sheet: null,
    });
    expect(fileRow).toContain('data-act="v2PickFile"');
    expect(fileRow).toContain("MP4 파일 고르기");
    expect(html).not.toContain("예약발행");
    expect(html).not.toContain('data-act="v2PublishOne"');
    const alone = createV2Publish({
      channels: [{ id: "blog", name: "네이버 블로그", on: false, enabled: false, summary: "복사해서 직접 올려요", warn: false, connectLabel: "", guideHref: "", manual: true }],
      menuOpen: false, example: false, guest: true, note: "", sheet: null,
    });
    expect(alone).toContain("블로그 글 복사하러 가기");
    expect(alone).not.toContain("곳에 지금 올리기");
  });

  it("names the shorts stages the generator already reports", () => {
    expect(shortsMakingSteps("ChatGPT로 대본과 세 장면을 구성하고 있어요…").find((step) => step.state === "now")?.label).toBe("대본");
    expect(shortsMakingSteps("2/3 장면 · 한국어 내레이션을 만들고 있어요…").find((step) => step.state === "now")?.label).toBe("목소리");
    expect(shortsMakingSteps("영상 합성 중 · 0 / 15초").find((step) => step.state === "now")?.label).toBe("합치기");
    expect(youtubeAnswered({ officialMediaCache: { platforms: { youtube: { madeForKids: "false", alteredContent: "true" } } } })).toBe(true);
    expect(youtubeAnswered({})).toBe(false);
    expect(shortsFailMarks("").find((step) => step.mark === "fail")?.label).toBe("장면");
    expect(shortsFailMarks("").filter((step) => step.mark === "done").map((step) => step.label)).toEqual(["대본"]);
    const failed = createV2Shorts({
      screen: "failed", mode: "narration", topic: "유자", caption: "", photo: "", photoCount: 0, menuOpen: false, example: true, note: "", allowance: "",
      style: "menu", voice: "marin", music: "bright", images: "ai", provider: "openai", failedStage: "", videoUrl: "", promoMode: "original", stage: "",
    });
    expect(failed).toContain("장면에서 멈췄어요 · 잠시 뒤 다시 해 보세요");
    expect(failed).toContain("쇼츠 생성 횟수는 차감되지 않았어요");
    expect(failed).toContain("이어서 만들기");
    expect(failed).toContain("쇼츠 없이 넘어가기");
  });
});

describe("create v2 step 1", () => {
  it("offers a photo start and a one-line check, including the free-use industry", () => {
    const photo = createV2Photo({
      selected: [{ id: "a", src: "/a.png", order: 1, face: false }],
      recent: [{ id: "a", src: "/a.png", order: 1, face: false }],
      menuOpen: false,
      guest: false,
      note: "",
    });
    expect(photo).not.toContain("사진 찍기");
    expect(photo).toContain("앨범에서 고르기");
    expect(photo).toContain('data-act="delMat"');
    expect(photo).toContain('data-mid="a"');
    expect(photo).toContain("자료함 전체");
    expect(photo).toContain("사진 없이 글부터 쓰기");
    expect(photo).toContain("1/4 기본 입력");
    const guest = createV2Idea({
      guest: true, menuOpen: false, detailOpen: true, noteEdit: false, shopGap: "", photo: "", photoCount: 0, seen: "",
      topic: "유자 라떼", others: ["창가"], frequent: ["시즌 음료"], note: "",
      industries: [{ id: "cafe", label: "카페", on: true }],
      questions: [{ q: "직접 담그나요?", a: "" }],
      audiences: [{ label: "혼자 오는 손님", on: false }],
      reasons: [{ label: "오늘의 메뉴", on: true }],
      allowance: "무료 0/5회",
    });
    expect(guest).toContain("어떤 가게인가요?");
    expect(guest).toContain("로그인");
    expect(guest).toContain("무료 0/5회");
    expect(guest).toContain("자세히 쓰기");
    expect(guest).toContain("이대로 글 만들기");
    expect(guest).not.toContain(">한 줄<");
    expect(guest).toContain('aria-label="다른 주제"');
    expect(guest).toContain('aria-label="AI 제안"');
    const kept = createV2Idea({
      guest: true, menuOpen: false, detailOpen: false, noteEdit: false, shopGap: "", photo: "", photoCount: 0, seen: "",
      topic: "유자 라떼", others: ["창가"], frequent: ["시즌 음료"], note: "",
      industries: [], questions: [], audiences: [], reasons: [], allowance: "무료 0/5회", hasDrafts: true,
    });
    expect(kept).toContain("만든 글 보기");
    expect(kept).toContain('data-act="resumeReview"');
    expect(kept).toContain("다시 만들기");
    expect(kept).not.toContain('data-act="generate"');
  });
});

describe("publish list gates", () => {
  it("keeps an unready channel out of the count and asks for a photo when instagram has none", () => {
    expect(v2ListChannel({ id: "insta", selected: true, gate: "preparing", needsMedia: false, summary: "사진 0장" })).toMatchObject({ on: false, enabled: false, summary: "연결 준비 중이에요", drop: true });
    expect(v2ListChannel({ id: "facebook", selected: true, gate: "connect", needsMedia: false, summary: "사진 0장" })).toMatchObject({ on: false, summary: "연결이 필요해요", connectLabel: "연결하기", drop: true });
    expect(v2ListChannel({ id: "insta", selected: true, gate: "ready", needsMedia: true, summary: "사진 0장" })).toMatchObject({ on: false, summary: "사진이나 영상이 필요해요", drop: true });
    expect(v2ListChannel({ id: "blog", selected: true, gate: "local", needsMedia: false, summary: "네이버 예약발행으로 올려요" })).toMatchObject({ on: true, enabled: true, drop: false });
    expect(v2ListChannel({ id: "shorts", selected: true, gate: "example", needsMedia: false, blocked: "올릴 쇼츠가 없어요 · MP4 파일 고르기", summary: "완성된 쇼츠 · 답할 것 2개" })).toMatchObject({ on: false, enabled: false, drop: true, summary: "올릴 쇼츠가 없어요 · MP4 파일 고르기" });
    expect(v2ListChannel({ id: "shorts", selected: true, gate: "preparing", needsMedia: false, blocked: "올릴 쇼츠가 없어요 · MP4 파일 고르기", summary: "완성된 쇼츠 · 답할 것 2개" })).toMatchObject({ summary: "연결 준비 중이에요", drop: true });
    expect(v2ResumeSummary({ title: "유자 라떼", step: "4/4 올리기", photo: "/media/demo/yuja-latte.png" })).toContain("4/4 올리기");
  });
});

describe("member quota copy", () => {
  it("says a free total without a year label and without the duplicate trial count", () => {
    const line = formatMemberQuota({
      lifetime: false,
      period: "year",
      createLimit: 5,
      created: 1,
      shortsLimit: 2,
      status: "active",
      serviceGrants: [{ serviceName: "체험", status: "active", createLimit: 5, created: 0 }],
    });
    expect(line).toBe("글 세트 1/5회 · 쇼츠 2편");
    expect(line).not.toContain("올해");
    expect(line).not.toContain("체험");
    expect(line).not.toContain("고칠 수 있어요");
    expect(formatMemberQuota({ period: "none", createLimit: 5, created: 2, shortsLimit: 2, status: "active" })).toBe("글 세트 2/5회 · 쇼츠 2편");
  });

  it("keeps a period word for a paid plan", () => {
    expect(formatMemberQuota({ period: "month", createLimit: 30, created: 2, shortsLimit: 10, status: "active" })).toBe("이번 달 글 세트 2/30회 · 쇼츠 10편");
  });

  it("shows remaining shorts, storage, and a stopped service", () => {
    expect(formatMemberQuota({
      lifetime: true,
      createLimit: 5,
      created: 1,
      shortsLimit: 2,
      shortsRemaining: 2,
      storageLabel: "7일",
      status: "active",
    })).toBe("글 세트 1/5회 · 쇼츠 2편 남음 · 보관 7일");
    expect(formatMemberQuota({ serviceStopped: true, createLimit: 5, created: 1 })).toBe("이용 중인 서비스가 중지되어 글을 만들 수 없어요.");
  });
});
