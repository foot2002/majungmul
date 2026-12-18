import { photoDraftQuality } from "@/lib/ai/photo-promotion";
import { eulReul } from "@/majungmul/korean";

const UI_KEY = "mj_ui";

export function syncUiVersion(
  search = typeof location === "undefined" ? "" : location.search,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage,
): boolean {
  const asked = new URLSearchParams(search).get("ui");
  if ((asked === "v1" || asked === "v2") && storage) {
    try { storage.setItem(UI_KEY, asked); } catch { /* ignore quota */ }
  }
  let stored = "v1";
  if (storage) {
    try { stored = storage.getItem(UI_KEY) || "v1"; } catch { stored = "v1"; }
  }
  const mode = asked === "v1" || asked === "v2" ? asked : stored;
  return mode === "v2";
}

function esc(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const LABELS: Record<string, string> = {
  blog: "블로그",
  insta: "인스타그램",
  threads: "스레드",
  facebook: "페이스북",
};

export function issuesForChannel(
  drafts: Record<string, { title?: string; body?: string }>,
  channel: string,
) {
  const label = LABELS[channel];
  if (!label) return [];
  return photoDraftQuality(drafts).filter((line) => line.startsWith(`${label}:`));
}

export function createV2Making(input: {
  topic: string;
  channels: { id: string; name: string }[];
  menuOpen: boolean;
  note?: string;
}): string {
  const rows = input.channels.map((ch) => `<li class="mj-v2-make">
    <span class="mj-v2-spin" aria-hidden="true"></span>
    <span class="mj-v2-make-name">${esc(ch.name)}</span>
    <span class="mj-v2-make-state">쓰는 중</span>
  </li>`).join("");
  return `<section class="mj-v2" aria-label="글 생성">
    ${head("글을 만들고 있어요", input.menuOpen, "cancelGeneration", 2)}
    <div class="mj-v2-body">
      <p class="mj-v2-lead">${esc(input.topic || "이번 글")} 글을 채널에 맞게 쓰고 있어요. 글이 다 모이면 함께 보여 드려요.</p>
      <ul class="mj-v2-makes">${rows}</ul>
    </div>
    ${bar("취소하고 사진 확인", "cancelGeneration", "", input.note || "", true)}
  </section>`;
}

export function createV2Review(input: {
  channels: { id: string; name: string; title: boolean }[];
  tab: string;
  drafts: Record<string, { title?: string; body?: string }>;
  photos: string[];
  materials: string[];
  rewriteLeft: number;
  editing: boolean;
  menuOpen: boolean;
  saveLabel: string;
  saveFailed: boolean;
  example: boolean;
  note?: string;
}): string {
  const tab = input.channels.some((c) => c.id === input.tab) ? input.tab : input.channels[0]?.id || "blog";
  const draft = input.drafts[tab] || { title: "", body: "" };
  const channel = input.channels.find((c) => c.id === tab);
  const issues = issuesForChannel(input.drafts, tab);
  const issueLine = issues[0] || "";
  const tabs = input.channels.map((c) => {
    const on = c.id === tab;
    const dot = issuesForChannel(input.drafts, c.id).length ? `<span class="mj-v2-dot" aria-hidden="true"></span>` : "";
    return `<button type="button" class="mj-v2-tab${on ? " is-on" : ""}" role="tab" aria-selected="${on}" data-act="tab" data-v="${esc(c.id)}">${esc(LABELS[c.id] || c.name)}${dot}</button>`;
  }).join("");
  const photos = input.photos.slice(0, 4).map((src) => `<img src="${esc(src)}" alt="">`).join("");
  const titleField = channel?.title
    ? `<label class="mj-v2-label" for="dTitle">제목<input id="dTitle" class="mj-v2-input" data-draft="title" value="${esc(draft.title || "")}"></label>`
    : "";
  const materials = input.materials.length
    ? input.materials.map((name) => `<li>${esc(name)}</li>`).join("")
    : `<li>이번 글에 고른 자료가 없어요.</li>`;
  const left = Math.max(0, input.rewriteLeft);
  const disabled = left <= 0 ? " disabled" : "";
  const save = input.example ? "" : input.saveLabel;
  return `<section class="mj-v2" aria-label="글 확인">
    ${head("글 4개를 만들었어요", input.menuOpen, "backInput", 2)}
    <div class="mj-v2-tabs" role="tablist" aria-label="채널">${tabs}</div>
    <div class="mj-v2-split${input.editing ? " is-editing" : ""}">
      <button type="button" class="mj-v2-dim" data-act="v2Close" aria-label="편집 닫기"></button>
      <div class="mj-v2-main">
        ${issueLine ? `<p class="mj-v2-issue"><span class="mj-v2-dot" aria-hidden="true"></span><span>${esc(issueLine)}</span></p>` : ""}
        <div class="mj-v2-card">
          <div class="mj-v2-card-head"><span>이렇게 보여요</span><span id="mj-v2-save">${esc(save)}</span></div>
          ${photos ? `<div class="mj-v2-photos">${photos}</div>` : ""}
          ${draft.title ? `<p class="mj-v2-title">${esc(draft.title)}</p>` : ""}
          <p class="mj-v2-copy">${esc(draft.body || "")}</p>
          <div class="mj-v2-row">
            <button type="button" class="mj-v2-chip mj-v2-edit-open" data-act="v2Edit">본문 직접 고치기</button>
            <button type="button" class="mj-v2-chip" data-act="copyDraft">홍보 글 복사</button>
          </div>
        </div>
        <div class="mj-v2-card">
          <div class="mj-v2-card-head"><span>AI로 고치기 · ${left}번 남음</span><button type="button" class="mj-v2-link" data-act="restore">처음 글로</button></div>
          <div class="mj-v2-row">
            <button type="button" class="mj-v2-chip" data-act="rw" data-v="short"${disabled}>더 짧게</button>
            <button type="button" class="mj-v2-chip" data-act="rw" data-v="friendly"${disabled}>더 친근하게</button>
            <button type="button" class="mj-v2-chip" data-act="rw" data-v="detail"${disabled}>가게 이야기 더 넣기</button>
          </div>
        </div>
        <div class="mj-v2-card">
          <div class="mj-v2-card-head"><span>이번 글에 쓴 자료</span><button type="button" class="mj-v2-link" data-act="openPicker">바꾸고 다시 쓰기</button></div>
          <ul class="mj-v2-mats">${materials}</ul>
        </div>
      </div>
      <div class="mj-v2-editor" role="dialog" aria-label="직접 고치기">
        <div class="mj-v2-card-head"><span>직접 고치기</span><button type="button" class="mj-v2-close" data-act="v2Close">닫기</button></div>
        ${titleField}
        <label class="mj-v2-label" for="dBody">본문<textarea id="dBody" class="mj-v2-input" data-draft="body" rows="${tab === "blog" ? 12 : 7}">${esc(draft.body || "")}</textarea></label>
        <button type="button" class="mj-v2-retry" id="mj-v2-retry" data-act="saveDraft"${input.saveFailed ? "" : " hidden"}>다시 시도</button>
      </div>
    </div>
    ${bar("다음: 쇼츠", "createStep", "3", input.note || "", false, save)}
  </section>`;
}

function head(title: string, menuOpen: boolean, backAct: string, step: number, backValue = "") {
  return `<div class="mj-v2-head">${topBar(title, menuOpen, backAct, backValue)}${progress(step)}</div>`;
}

function topBar(title: string, menuOpen: boolean, backAct: string, backValue = "") {
  const backData = backValue ? ` data-v="${esc(backValue)}"` : "";
  return `<header class="mj-v2-top">
    <button type="button" class="mj-v2-icon" data-act="${esc(backAct)}"${backData} aria-label="뒤로">←</button>
    <h1>${esc(title)}</h1>
    <button type="button" class="mj-v2-icon" data-act="v2Menu" aria-label="더보기: 처음부터 다시하기, 나가기" aria-expanded="${menuOpen}">···</button>
    <div class="mj-v2-menu"${menuOpen ? "" : " hidden"}>
      <button type="button" data-act="resetCreate">처음부터 다시하기</button>
      <button type="button" data-act="goLanding">나가기</button>
    </div>
  </header>`;
}

const STEP_LABEL: Record<number, string> = { 1: "준비", 2: "글 생성", 3: "쇼츠", 4: "올리기" };

function progress(step: number) {
  const bars = [1, 2, 3, 4].map((n) => `<i class="${n <= step ? "is-on" : ""}"></i>`).join("");
  return `<div class="mj-v2-progress"><div class="mj-v2-bars" aria-hidden="true">${bars}</div><span>${step}/4 ${STEP_LABEL[step] || ""}</span></div>`;
}

function bar(label: string, act: string, value: string, note: string, quiet = false, save = "") {
  const data = value ? ` data-v="${esc(value)}"` : "";
  const line = note ? `<p class="mj-v2-note">${esc(note)}</p>` : "";
  const status = save ? `<p class="mj-v2-bar-save" id="mj-v2-save-bar">${esc(save)}</p>` : "";
  const tone = quiet ? " mj-v2-go-quiet" : "";
  return `<div class="mj-v2-bar"><div class="mj-v2-bar-meta">${status}${line}</div><button type="button" class="mj-v2-go${tone}" data-act="${esc(act)}"${data}>${esc(label)}</button></div>`;
}

const DEV_V2_STATES = ["shortsMaking", "shortsDone", "shortsFailed", "promoImage", "publishDone"] as const;

/** Failure and finished screens that example mode cannot reach. Dev and local only. */
export function devV2State(search = "", host = "") {
  const name = host.toLowerCase().split(":")[0];
  const dev = name === "localhost" || name === "127.0.0.1" || name === "dev.maonai.co.kr";
  if (!dev) return "";
  const value = new URLSearchParams(search).get("v2state") || "";
  return (DEV_V2_STATES as readonly string[]).includes(value) ? value : "";
}

const PERIOD_WORD: Record<string, string> = { day: "오늘", week: "이번 주", month: "이번 달", year: "올해" };

/** Home and status copy. Free post sets are a lifetime total, so a year label is not shown. */
export function formatMemberQuota(quota: {
  lifetime?: boolean;
  period?: string;
  createLimit?: number;
  created?: number;
  shortsLimit?: number;
  status?: string;
  serviceGrants?: { serviceName?: string; status?: string; createLimit?: number; created?: number }[];
}) {
  const created = quota.created || 0;
  const limit = quota.createLimit || 0;
  const shorts = quota.shortsLimit || 2;
  const freeTotal = !!quota.lifetime || (quota.period === "year" && limit > 0 && limit <= 5);
  const shortsText = `쇼츠 ${shorts}편`;
  if (freeTotal) return `글 세트 ${created}/${limit}회 · ${shortsText}`;
  const label = PERIOD_WORD[quota.period || ""] || "이 기간";
  const extras = (quota.serviceGrants || []).filter((grant) => {
    if (grant.status !== "active" || !(grant.createLimit && grant.createLimit > 0)) return false;
    if (grant.serviceName === "체험") return false;
    return true;
  });
  const extra = extras.map((grant) => `${grant.serviceName || "서비스"} ${grant.created || 0}/${grant.createLimit}`).join(" · ");
  const off = quota.status && quota.status !== "active" ? " 기본 권한이 꺼져 있어요." : "";
  return `${label} 글 세트 ${created}/${limit}회 · ${shortsText}${off}${extra ? ` · ${extra}` : ""}`;
}

export type V2ShortsScreen = "type" | "settings" | "making" | "done" | "failed" | "image";

export function shortsMakingSteps(stage = "") {
  const labels = ["대본", "장면", "목소리", "합치기"];
  let current = -1;
  if (/합성/.test(stage)) current = 3;
  else if (/내레이션|음성|목소리/.test(stage)) current = 2;
  else if (/대본/.test(stage)) current = 0;
  else if (/장면|이미지|영상/.test(stage)) current = 1;
  else if (stage) current = 0;
  return labels.map((label, index) => ({
    label,
    state: current < 0 ? "wait" : index < current ? "done" : index === current ? "now" : "wait",
  }));
}

export function devV2PreviewPlace(state: string): { step: 3 | 4; screen: V2ShortsScreen | "publish" } | null {
  if (state === "publishDone") return { step: 4, screen: "publish" };
  if (state === "shortsMaking") return { step: 3, screen: "making" };
  if (state === "shortsDone") return { step: 3, screen: "done" };
  if (state === "shortsFailed") return { step: 3, screen: "failed" };
  if (state === "promoImage") return { step: 3, screen: "image" };
  return null;
}

export function shortsSetupLine(input: { mode: "narration" | "video"; voice: string; music: string; images: string }) {
  const voice = input.voice === "none" ? "음성 없이" : input.voice === "cedar" ? "차분한 목소리" : "부드러운 목소리";
  const music = input.music === "none" ? "음악 없이" : input.music === "calm" ? "차분한 멜로디" : "밝은 리듬";
  const pictures = input.mode === "video" ? "영상 쇼츠" : input.images === "photos" ? "원본 사진만" : "AI 연출 3장";
  return `15초 · ${pictures} · ${voice} · ${music}`;
}

export function createV2Shorts(input: {
  screen: V2ShortsScreen;
  mode: "narration" | "video";
  topic: string;
  caption: string;
  photo: string;
  photoCount: number;
  menuOpen: boolean;
  example: boolean;
  note: string;
  allowance: string;
  style: "menu" | "story" | "visit";
  voice: "marin" | "cedar" | "none";
  music: "bright" | "calm" | "none";
  images: "ai" | "photos";
  provider: "openai" | "anthropic";
  failedStage: string;
  videoUrl: string;
  promoMode: "original" | "ai";
  originals?: string[];
  aiPhoto?: string;
  stage?: string;
}): string {
  const screen = input.screen;
  const back = screen === "type" ? "createStep" : "v2Shorts";
  const backValue = screen === "type" ? "2" : screen === "settings" || screen === "image" ? "type" : "settings";
  const title = screen === "image" ? "홍보 이미지" : screen === "making" ? "쇼츠를 만들고 있어요" : screen === "done" ? "쇼츠가 준비됐어요" : screen === "failed" ? "쇼츠를 다 만들지 못했어요" : screen === "settings" ? "쇼츠 설정" : "쇼츠도 만들까요?";
  const frame = input.videoUrl
    ? `<video class="mj-v2-frame" controls playsinline src="${esc(input.videoUrl)}" aria-label="완성된 쇼츠"></video>`
    : `<div class="mj-v2-frame mj-v2-frame-photo">${input.photo ? `<img src="${esc(input.photo)}" alt="쇼츠에 쓸 대표 사진">` : ""}<span>9:16 · 15초</span></div>`;
  let body = "";
  let action = bar("다음: 쇼츠 설정", "v2Shorts", "settings", input.note);
  if (screen === "type") {
    const card = (mode: "narration" | "video", name: string, copy: string) => {
      const on = input.mode === mode;
      return `<button type="button" class="mj-v2-choice${on ? " is-on" : ""}" data-act="shortsMode" data-v="${mode}" aria-pressed="${on}">
        <span class="mj-v2-choice-shot">${input.photo ? `<img src="${esc(input.photo)}" alt="">` : ""}</span>
        <span><b>${name}</b><span>${copy}</span></span>
        <i aria-hidden="true"></i>
      </button>`;
    };
    body = `<h2>쇼츠도 만들까요?</h2>
      <p class="mj-v2-lead">15초 세로 영상이에요. 고른 사진과 방금 만든 글로 만들어요.</p>
      <div class="mj-v2-choices" role="radiogroup" aria-label="쇼츠 종류">
        ${card("narration", "내레이션 쇼츠", "사진 + AI 목소리 + 자막. 메뉴 소개에 잘 맞아요.")}
        ${card("video", "영상 쇼츠", "사진이 움직이는 영상 + 음성 + 자막. 공간 소개에 잘 맞아요.")}
      </div>
      <p class="mj-v2-allow"><b>${esc(input.allowance)}</b><span>${input.example ? "예시 가게는 샘플만 보여요. 횟수는 빠지지 않아요." : "다 만들어졌을 때만 빠져요. 실패하면 빠지지 않아요."}</span></p>
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="image">이번엔 쇼츠 없이 넘어가기</button>`;
  } else if (screen === "settings") {
    const pick = (act: string, value: string, on: boolean, label: string, hint = "") =>
      `<button type="button" class="mj-v2-chip${on ? " is-on" : ""}" data-act="${act}" data-v="${value}" aria-pressed="${on}">${label}${hint ? `<small>${hint}</small>` : ""}</button>`;
    const narration = input.mode === "narration";
    body = `<div class="mj-v2-card"><div class="mj-v2-brief">
        ${input.photo ? `<img src="${esc(input.photo)}" alt="">` : ""}
        <b>${esc(input.topic || "이번 글")}</b>
      </div></div>
      <div class="mj-v2-card"><div class="mj-v2-card-head"><span>대본 스타일</span></div><div class="mj-v2-row">
        ${pick("shortsStyle", "menu", input.style === "menu", "메뉴·상품 강조")}
        ${pick("shortsStyle", "story", input.style === "story", "가게 소개")}
        ${pick("shortsStyle", "visit", input.style === "visit", "방문 유도")}
      </div></div>
      ${narration ? `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>장면 이미지</span></div><div class="mj-v2-row">
        ${pick("shortsImages", "ai", input.images === "ai", "AI 연출 3장")}
        ${pick("shortsImages", "photos", input.images === "photos", "원본 사진만")}
      </div></div>` : ""}
      <div class="mj-v2-card"><div class="mj-v2-card-head"><span>목소리</span></div><div class="mj-v2-row">
        ${pick("shortsVoice", "marin", input.voice === "marin", "부드러운")}
        ${pick("shortsVoice", "cedar", input.voice === "cedar", "차분한")}
        ${narration ? pick("shortsVoice", "none", input.voice === "none", "음성 없이") : ""}
      </div></div>
      <div class="mj-v2-card"><div class="mj-v2-card-head"><span>배경음악</span></div><div class="mj-v2-row">
        ${pick("shortsMusic", "bright", input.music === "bright", "밝은 리듬")}
        ${pick("shortsMusic", "calm", input.music === "calm", "차분한 멜로디")}
        ${pick("shortsMusic", "none", input.music === "none", "음악 없이")}
      </div></div>
      ${narration ? `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>대본 느낌</span></div><div class="mj-v2-row">
        ${pick("shortsProvider", "openai", input.provider === "openai", "재치 있게", "ChatGPT")}
        ${pick("shortsProvider", "anthropic", input.provider === "anthropic", "깔끔하게", "Claude")}
      </div>
      <p class="mj-v2-hint">재치 있게: “오늘 한 잔, 이 메뉴면 충분해요.”</p>
      <p class="mj-v2-hint">깔끔하게: “직접 준비한 메뉴를 차분히 소개해요.”</p></div>` : ""}`;
    action = input.example
      ? bar("샘플 쇼츠 보기", "v2Shorts", "making", input.note)
      : bar("이 설정으로 쇼츠 만들기", "shortsGenerate", "", input.note);
  } else if (screen === "making") {
    const steps = shortsMakingSteps(input.stage).map((step) => `<li class="${step.state === "now" ? "is-now" : step.state === "done" ? "is-done" : ""}">${step.state === "done" ? "완료" : step.state === "now" ? "하는 중" : "대기"} · ${step.label}</li>`).join("");
    body = `<p class="mj-v2-lead">${esc(input.topic || "이번 글")} 쇼츠를 준비하고 있어요.</p>
      <div class="mj-v2-frame mj-v2-frame-photo">${input.photo ? `<img src="${esc(input.photo)}" alt="">` : ""}<span class="mj-v2-spin" aria-hidden="true"></span></div>
      <ol class="mj-v2-stages" aria-label="쇼츠 만드는 단계">${steps}</ol>
      <p class="mj-v2-allow"><b>쇼츠 1편은 영상이 다 만들어진 뒤에 빠져요</b><span>${input.example ? "예시 가게는 대표 사진으로 자리만 보여요." : input.stage || "장면이 끝나면 완성 화면으로 넘어가요."}</span></p>`;
    action = bar(input.example ? "샘플 완성 보기" : "만들기 취소", input.example ? "v2Shorts" : "shortsCancel", input.example ? "done" : "", input.note, !input.example);
  } else if (screen === "done") {
    body = `<p class="mj-v2-lead">${input.videoUrl ? "만든 쇼츠를 재생해 볼 수 있어요." : input.example ? "예시 가게는 쇼츠 대신 대표 사진을 보여 드려요." : "쇼츠 영상을 아직 불러오지 못했어요."}</p>
      ${frame}
      <p class="mj-v2-hint">${esc(shortsSetupLine(input))}</p>
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="settings">설정 바꿔서 다시 만들기</button>
      <p class="mj-v2-hint">${input.example ? "예시에서는 다시 만들어도 횟수가 빠지지 않아요." : "다시 만들어 영상이 완성되면 1편이 더 빠져요."}</p>`;
    action = bar("이 쇼츠 쓰기", "v2Shorts", "image", input.note);
  } else if (screen === "failed") {
    body = `<p class="mj-v2-issue"><span class="mj-v2-dot" aria-hidden="true"></span><span>${esc(input.failedStage || "쇼츠를 만들지 못했어요")}</span></p>
      <p class="mj-v2-allow"><b>쇼츠 횟수는 빠지지 않았어요</b></p>
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="image">쇼츠 없이 넘어가기</button>`;
    action = bar("이어서 만들기", input.example ? "v2Shorts" : "shortsGenerate", input.example ? "settings" : "", input.note);
  } else {
    const originalOn = input.promoMode !== "ai";
    const originals = input.originals?.length ? input.originals : input.photo ? [input.photo] : [];
    const thumbs = (sources: string[]) => sources.length ? `<span class="mj-v2-choice-thumbs">${sources.map((src) => `<img src="${esc(src)}" alt="">`).join("")}</span>` : "";
    body = `<h2>어떤 사진을 올릴까요?</h2>
      <p class="mj-v2-lead">만들지 못하면 원본 사진을 그대로 써요.</p>
      <div class="mj-v2-choices">
        <button type="button" class="mj-v2-choice${originalOn ? " is-on" : ""}" data-act="promoMode" data-v="original" aria-pressed="${originalOn}"><span><b>원본 사진 그대로</b><span>고른 사진 ${input.photoCount}장</span></span>${thumbs(originals)}<i aria-hidden="true"></i></button>
        <button type="button" class="mj-v2-choice${originalOn ? "" : " is-on"}" data-act="promoMode" data-v="ai" aria-pressed="${!originalOn}"><span><b>AI 홍보 이미지 1장</b><span>${input.example ? "예시에서는 준비된 샘플만 보여요." : "사진을 바탕으로 1장만 만들어요."}</span></span>${input.aiPhoto ? thumbs([input.aiPhoto]) : ""}<i aria-hidden="true"></i></button>
      </div>
      ${input.example ? `<button type="button" class="mj-v2-chip" data-act="promoGenerate">샘플 홍보 이미지 보기</button>` : `<button type="button" class="mj-v2-chip" data-act="promoGenerate">AI 홍보 이미지 1장 만들기</button>`}`;
    action = bar("다음: 올리기", "createStep", "4", input.note);
  }
  return `<section class="mj-v2" aria-label="${esc(title)}">
    ${head(title, input.menuOpen, back, 3, backValue)}
    <div class="mj-v2-body">${body}</div>
    ${action}
  </section>`;
}

export type V2PublishChannel = {
  id: string;
  name: string;
  on: boolean;
  enabled: boolean;
  summary: string;
  warn: boolean;
  connectLabel: string;
  guideHref: string;
};

export function createV2Publish(input: {
  channels: V2PublishChannel[];
  menuOpen: boolean;
  example: boolean;
  guest: boolean;
  note: string;
  sheet: null | { id: string; name: string; official: boolean; title: string; text: string; photos: string[]; notice: string };
}): string {
  const selected = input.channels.filter((channel) => channel.on).length;
  const rows = input.channels.map((channel) => {
    const guide = channel.guideHref ? `<a class="mj-v2-link" href="${esc(channel.guideHref)}">연결 방법</a>` : "";
    const connect = channel.connectLabel
      ? `<button type="button" class="mj-v2-connect" data-act="openChannelCred" data-v="${esc(channel.id)}">${esc(channel.connectLabel)}</button>`
      : `<button type="button" class="mj-v2-switch${channel.on ? " is-on" : ""}" role="switch" aria-checked="${channel.on}" data-act="toggleSel" data-v="${esc(channel.id)}" ${channel.enabled ? "" : "disabled"} aria-label="${esc(channel.name)} 올리기"></button>`;
    return `<div class="mj-v2-channel">
      <button type="button" class="mj-v2-channel-main" data-act="v2Channel" data-v="${esc(channel.id)}"><b>${esc(channel.name)}</b><span class="${channel.warn ? "is-warn" : ""}">${esc(channel.summary)}</span></button>
      ${guide}${connect}
    </div>`;
  }).join("");
  const sheet = input.sheet ? `<button type="button" class="mj-v2-dim" data-act="v2SheetClose" aria-label="시트 닫기"></button>
    <div class="mj-v2-sheet" role="dialog" aria-modal="true" aria-label="${esc(input.sheet.name)} 세부" data-stop="1">
      <div class="mj-v2-card-head"><span>${esc(input.sheet.name)}</span><button type="button" class="mj-v2-close" data-act="v2SheetClose">닫기</button></div>
      ${input.sheet.official ? `<section id="official-publish-panel" data-sheet="v2" class="mj-v2-official" aria-label="채널 게시 설정"></section>` : `
      ${input.sheet.notice ? `<p class="mj-v2-hint">${esc(input.sheet.notice)}</p>` : ""}
      ${input.sheet.photos.length ? `<div class="mj-v2-photos">${input.sheet.photos.map((src) => `<img src="${esc(src)}" alt="">`).join("")}</div>` : ""}
      ${input.sheet.title ? `<p class="mj-v2-title">${esc(input.sheet.title)}</p>` : ""}
      ${input.sheet.text ? `<p class="mj-v2-copy">${esc(input.sheet.text)}</p>` : ""}
      <button type="button" class="mj-v2-quiet" data-act="v2PublishOne" data-v="${esc(input.sheet.id)}">이 채널에만 지금 올리기</button>`}
    </div>` : "";
  return `<section class="mj-v2${input.sheet ? " has-sheet" : ""}" aria-label="올리기">
    ${head("어디에 올릴까요?", input.menuOpen, "createStep", 4, "3")}
    <div class="mj-v2-body">
      <p class="mj-v2-lead">채널 이름을 누르면 올릴 사진·영상과 글을 볼 수 있어요.</p>
      ${input.example ? `<p class="mj-v2-hint">예시 가게에서는 실제로 올라가지 않아요.</p>` : ""}
      <div class="mj-v2-channels">${rows}</div>
      <div class="mj-v2-channel mj-v2-when"><b>지금 바로 공개로 올려요</b><span>예약은 아직 안 돼요.</span></div>
      ${input.guest ? `<p class="mj-v2-hint">계정 연결은 이 브라우저에서 2시간 동안 유지돼요.</p>` : ""}
    </div>
    ${bar(`${selected}곳에 지금 올리기`, "approve", "", input.note)}
    ${sheet}
  </section>`;
}

export function createV2Done(input: {
  topic: string;
  channels: { name: string; url: string }[];
  ideas: string[];
  menuOpen: boolean;
  example: boolean;
}): string {
  const rows = input.channels.map((channel) => `<li><b>${esc(channel.name)}</b>${channel.url ? `<a href="${esc(channel.url)}" target="_blank" rel="noopener noreferrer">올린 글 보기</a>` : ""}</li>`).join("");
  const ideas = input.ideas.map((idea, index) => `<button type="button" class="mj-v2-chip" data-act="pickTopic" data-i="${index}">${esc(idea)}</button>`).join("");
  return `<section class="mj-v2" aria-label="올리기 끝">
    ${head("올리기를 마쳤어요", input.menuOpen, "nav", 4, "home")}
    <div class="mj-v2-body">
      <p class="mj-v2-lead">${esc(input.topic || "이번 글")}${eulReul(input.topic || "이번 글")} ${input.example ? "고른 곳에 보내는 화면이에요." : "고른 곳에 보냈어요."}</p>
      ${input.example ? `<p class="mj-v2-hint">예시 가게에서는 실제로 올라가지 않아요.</p>` : ""}
      <ul class="mj-v2-done">${rows || "<li>선택한 채널이 없어요.</li>"}</ul>
      ${ideas ? `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>다음 글 아이디어</span></div><div class="mj-v2-row">${ideas}</div></div>` : ""}
    </div>
    ${bar("오늘로 가기", "nav", "home", "")}
  </section>`;
}
