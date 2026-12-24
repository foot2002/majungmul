import { SHORTS_CAPTIONS, shortsCaptionPreview, type ShortsCaptionPreset } from './shorts-captions';
import { photoDraftQuality } from "@/lib/ai/photo-promotion";
import { v2Icon } from "./v2-icons";

/** The new screens are the only screens. Old ?ui= and mj_ui values are ignored. */
export function syncUiVersion(
  _search = "",
  _storage: Pick<Storage, "getItem" | "setItem"> | null = null,
  _host = "",
): boolean {
  return true;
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
        ${input.example ? "" : `<button type="button" class="mj-v2-skip" data-act="remakeDrafts">다시 만들기</button>`}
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

function head(title: string, menuOpen: boolean, backAct: string, step: number, backValue = "", guest = false) {
  return `<div class="mj-v2-head">${topBar(title, menuOpen, backAct, backValue, guest)}${progress(step)}</div>`;
}

function topBar(title: string, menuOpen: boolean, backAct: string, backValue = "", guest = false) {
  const backData = backValue ? ` data-v="${esc(backValue)}"` : "";
  const login = guest ? `<button type="button" class="mj-v2-link" data-act="nav" data-v="login">로그인</button>` : "";
  return `<header class="mj-v2-top">
    <button type="button" class="mj-v2-icon" data-act="${esc(backAct)}"${backData} aria-label="뒤로">←</button>
    <h1>${esc(title)}</h1>
    ${login}
    <button type="button" class="mj-v2-icon" data-act="v2Menu" aria-label="더보기: 처음부터 다시하기, 나가기" aria-expanded="${menuOpen}">···</button>
    <div class="mj-v2-menu"${menuOpen ? "" : " hidden"}>
      <button type="button" data-act="resetCreate">처음부터 다시하기</button>
      <button type="button" data-act="v2Leave">나가기</button>
    </div>
  </header>`;
}

const STEP_LABEL: Record<number, string> = { 1: "기본 입력", 2: "글 생성", 3: "쇼츠", 4: "올리기" };

function progress(step: number) {
  const bars = [1, 2, 3, 4].map((n) => `<i class="${n <= step ? "is-on" : ""}"></i>`).join("");
  return `<div class="mj-v2-progress"><div class="mj-v2-bars" aria-hidden="true">${bars}</div><span>${step}/4 ${STEP_LABEL[step] || ""}</span></div>`;
}

function bar(label: string, act: string, value: string, note: string, quiet = false, save = "", disabled = false) {
  const data = value ? ` data-v="${esc(value)}"` : "";
  const line = note ? `<p class="mj-v2-note">${esc(note)}</p>` : "";
  const status = save ? `<p class="mj-v2-bar-save" id="mj-v2-save-bar">${esc(save)}</p>` : "";
  const tone = quiet ? " mj-v2-go-quiet" : "";
  return `<div class="mj-v2-bar"><div class="mj-v2-bar-meta">${status}${line}</div><button type="button" class="mj-v2-go${tone}" data-act="${esc(act)}"${data}${disabled ? " disabled" : ""}>${esc(label)}</button></div>`;
}

function phoneCamera() {
  try { return !!window.matchMedia?.("(pointer: coarse)")?.matches; } catch { return false; }
}

const DEV_V2_STATES = ["shortsMaking", "shortsDone", "shortsFailed", "promoImage", "publishDone", "publishList", "handDone"] as const;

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
  shortsRemaining?: number;
  status?: string;
  serviceStopped?: boolean;
  storageLabel?: string | null;
  makePriority?: string;
  serviceGrants?: { serviceName?: string; status?: string; createLimit?: number; created?: number }[];
}) {
  if (quota.serviceStopped) return "이용 중인 서비스가 중지되어 글을 만들 수 없어요.";
  const created = quota.created || 0;
  const limit = quota.createLimit || 0;
  const shorts = typeof quota.shortsRemaining === "number" ? quota.shortsRemaining : (quota.shortsLimit || 2);
  const freeTotal = !!quota.lifetime || ((quota.period === "year" || quota.period === "none") && limit > 0 && limit <= 5);
  const shortsText = typeof quota.shortsRemaining === "number" ? `쇼츠 ${shorts}편 남음` : `쇼츠 ${shorts}편`;
  const keep = quota.storageLabel ? ` · 보관 ${quota.storageLabel}` : "";
  const turn = quota.makePriority === "first" ? " · 만들기 먼저" : "";
  if (freeTotal) return `글 세트 ${created}/${limit}회 · ${shortsText}${keep}${turn}`;
  const label = PERIOD_WORD[quota.period || ""] || "이 기간";
  const extras = (quota.serviceGrants || []).filter((grant) => {
    if (grant.status !== "active" || !(grant.createLimit && grant.createLimit > 0)) return false;
    if (grant.serviceName === "체험") return false;
    return true;
  });
  const extra = extras.map((grant) => `${grant.serviceName || "서비스"} ${grant.created || 0}/${grant.createLimit}`).join(" · ");
  const off = quota.status && quota.status !== "active" ? " 기본 권한이 꺼져 있어요." : "";
  return `${label} 글 세트 ${created}/${limit}회 · ${shortsText}${off}${extra ? ` · ${extra}` : ""}${keep}${turn}`;
}

export type V2ShortsScreen = "type" | "settings" | "making" | "done" | "failed" | "image";

export function shortsMakingSteps(stage = "") {
  const labels = ["대본", "장면", "목소리", "합치기"];
  let current = -1;
  if (/합성/.test(stage) && /완료/.test(stage)) current = 4;
  else if (/합성/.test(stage)) current = 3;
  else if (/내레이션|음성|목소리/.test(stage)) current = 2;
  else if (/대본/.test(stage)) current = 0;
  else if (/장면|이미지|영상/.test(stage)) current = 1;
  else if (stage) current = 0;
  return labels.map((label, index) => ({
    label,
    state: current < 0 ? "wait" : index < current ? "done" : index === current ? "now" : "wait",
  }));
}

/** Stopped step for the failure screen. An unknown stage stops on 장면. */
export function shortsFailMarks(stage = "") {
  const steps = shortsMakingSteps(stage);
  let index = steps.findIndex((step) => step.state === "now");
  if (index < 0) index = 1;
  return steps.map((step, i) => ({
    label: step.label,
    mark: i < index ? "done" as const : i === index ? "fail" as const : "wait" as const,
  }));
}

const APPROVE_ORDER = ["blog", "insta", "shorts", "threads", "facebook"];
const APPROVE_OFFICIAL: Record<string, string> = {
  insta: "instagram",
  threads: "threads",
  facebook: "facebook",
  shorts: "youtube",
};

/** Selection is the user's intent. Connection/media readiness is checked on publish. */
export function v2ListChannel(input: {
  id: string;
  selected: boolean;
  gate: "ready" | "example" | "local" | "loading" | "preparing" | "connect" | "error";
  needsMedia: boolean;
  summary: string;
  blocked?: string;
  mediaPending?: boolean;
}): { on: boolean; enabled: boolean; summary: string; connectLabel: string; drop: boolean } {
  const usable = input.gate === "ready" || input.gate === "example" || input.gate === "local";
  const row = { on: input.selected, enabled: true, summary: input.summary, connectLabel: "", drop: false };
  if (input.gate === "loading") return { ...row, summary: "연결 상태를 확인하고 있어요" };
  if (input.gate === "error") return { ...row, summary: "연결 상태를 확인하지 못했어요" };
  if (input.gate === "preparing") return { ...row, summary: "연결 준비 중이에요" };
  if (input.gate === "connect") return { ...row, summary: "연결이 필요해요", connectLabel: "연결하기" };
  if (usable && input.mediaPending) return { ...row, summary: "영상을 불러오고 있어요" };
  if (usable && input.blocked) return { ...row, summary: input.blocked };
  if (input.needsMedia) return { ...row, summary: "사진이나 영상이 필요해요" };
  return row;
}

export function approveChannelList(selected: string[] = []) {
  const channels = APPROVE_ORDER.filter((id) => selected.includes(id));
  return {
    channels,
    blog: channels.includes("blog"),
    official: channels.map((id) => APPROVE_OFFICIAL[id]).filter(Boolean),
  };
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
  videoExtension?: string;
  resultStale?: boolean;
  promoMode: "original" | "ai";
  guestSignup?: boolean;
  originals?: string[];
  aiPhoto?: string;
  stage?: string;
  wakeLock?: boolean;
  background?: boolean;
  captionPreset?: ShortsCaptionPreset;
  finalizing?: boolean;
  restoring?: boolean;
  recoveryError?: boolean;
  completionPending?: boolean;
  serverRecoveryPending?: boolean;
}): string {
  if (!input.photoCount && !input.restoring && !input.finalizing && !input.completionPending && !input.serverRecoveryPending && (input.screen === "type" || input.screen === "settings" || input.screen === "making")) {
    return `<section class="mj-v2" aria-label="쇼츠도 만들까요?">
    ${head("쇼츠도 만들까요?", input.menuOpen, "createStep", 3, "2")}
    <div class="mj-v2-body">
      <h2>사진을 1장 이상 골라 주세요</h2>
      <p class="mj-v2-lead">쇼츠는 사진이 있어야 만들 수 있어요.</p>
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="image">이번엔 쇼츠 없이 넘어가기</button>
    </div>
    ${bar("사진 추가", "addShortsPhoto", "", input.note)}
  </section>`;
  }
  const screen = input.screen;
  const back = screen === "type" ? "createStep" : "v2Shorts";
  const backValue = screen === "type" ? "2" : screen === "settings" || screen === "image" ? "type" : "settings";
  const title = input.restoring ? "보관한 쇼츠를 불러오고 있어요" : input.recoveryError ? "보관한 쇼츠를 확인해 주세요" : input.finalizing ? "쇼츠 완료를 확인하고 있어요" : screen === "failed" && input.completionPending ? "쇼츠 완료 확인이 필요해요" : screen === "image" ? "홍보 이미지" : screen === "making" ? "쇼츠를 만들고 있어요" : screen === "done" ? "쇼츠가 준비됐어요" : screen === "failed" ? "쇼츠를 다 만들지 못했어요" : screen === "settings" ? "쇼츠 설정" : "쇼츠도 만들까요?";
  const frame = input.videoUrl
    ? `<video class="mj-v2-frame" controls playsinline src="${esc(input.videoUrl)}" aria-label="완성된 쇼츠"></video>`
    : `<div class="mj-v2-frame mj-v2-frame-photo">${input.photo ? `<img src="${esc(input.photo)}" alt="쇼츠에 쓸 대표 사진">` : `<span class="mj-v2-frame-empty" aria-hidden="true">${v2Icon("image", 28)}</span>`}<span>9:16 · 15초</span></div>`;
  let body = "";
  let action = bar("다음: 쇼츠 설정", "v2Shorts", "settings", input.note);
  if (screen === "type") {
    const card = (mode: "narration" | "video", name: string, copy: string) => {
      const on = input.mode === mode;
      return `<button type="button" class="mj-v2-choice${on ? " is-on" : ""}" data-act="shortsMode" data-v="${mode}" aria-pressed="${on}">
        <span class="mj-v2-choice-shot">${input.photo ? `<img src="${esc(input.photo)}" alt="">` : `<span class="mj-v2-frame-empty" aria-hidden="true">${v2Icon("image", 22)}</span>`}</span>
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
      <p class="mj-v2-allow"><b>${esc(input.allowance)}</b><span>${input.example ? "예시 가게는 샘플만 보여요. 쇼츠 생성 횟수는 차감되지 않아요." : "다 만들어졌을 때만 차감돼요. 실패하면 차감되지 않아요."}</span></p>
      ${input.guestSignup ? `<button type="button" class="mj-v2-skip" data-act="guestShortsSignup">가입하기</button>` : ""}
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="image">이번엔 쇼츠 없이 넘어가기</button>`;
  } else if (screen === "settings") {
    const locked = !!input.serverRecoveryPending || !!input.completionPending;
    const pick = (act: string, value: string, on: boolean, label: string, hint = "") =>
      `<button type="button" class="mj-v2-chip${on ? " is-on" : ""}" data-act="${act}" data-v="${value}" aria-pressed="${on}" ${locked ? "disabled" : ""}>${label}${hint ? `<small>${hint}</small>` : ""}</button>`;
    const narration = input.mode === "narration";
    body = `${locked ? `<p class="mj-v2-hint" role="status">${input.completionPending ? "만들어 둔 영상의 완료 확인을 먼저 마쳐 주세요." : "기존 서버 작업이 남아 있어요. 이어서 확인하면 같은 작업을 사용해요."}</p>` : ""}<div class="mj-v2-card"><div class="mj-v2-brief">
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
      <div class="mj-v2-card"><div class="mj-v2-card-head"><span>자막 스타일</span></div><div class="mj-v2-row">
        ${Object.entries(SHORTS_CAPTIONS).map(([id,preset])=>pick("shortsCaption",id,(input.captionPreset||"basic")===id,preset.label)).join("")}
      </div>${shortsCaptionPreview(input.captionPreset||"basic")}</div>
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
      : bar(input.completionPending ? "완료 확인 다시 시도" : input.serverRecoveryPending ? "기존 작업 이어서 확인" : "이 설정으로 쇼츠 만들기", "shortsGenerate", "", input.note);
  } else if (screen === "making" && input.restoring) {
    body = `<p class="mj-v2-lead">이 글에 만들어 둔 영상과 완료 상태를 확인하고 있어요.</p>`;
    action = bar("보관한 쇼츠를 불러오고 있어요", "", "", input.note, true, "", true);
  } else if (screen === "making") {
    const word: Record<string, string> = { done: "완료", now: "진행 중", wait: "대기" };
    const steps = shortsMakingSteps(input.stage).map((step) => `<li class="${step.state === "now" ? "is-now" : step.state === "done" ? "is-done" : ""}">${stageMark(step.state === "now" ? "now" : step.state === "done" ? "done" : "wait")}<b>${esc(step.label)}</b><span>${word[step.state]}</span></li>`).join("");
    body = `<p class="mj-v2-lead">${esc(input.topic || "이번 글")} 쇼츠를 준비하고 있어요.</p>
      <div class="mj-v2-frame mj-v2-frame-photo">${input.photo ? `<img src="${esc(input.photo)}" alt="">` : ""}<span class="mj-v2-spin" aria-hidden="true"></span></div>
      <ol class="mj-v2-stages" aria-label="쇼츠 만드는 단계">${steps}</ol>
      <p class="mj-v2-allow"><b>쇼츠 1편은 영상이 다 만들어진 뒤에 빠져요</b><span>${input.example ? "예시 가게는 대표 사진으로 자리만 보여요." : input.stage || "장면이 끝나면 완성 화면으로 넘어가요."}</span></p>
      ${input.example ? "" : input.background ? `<p class="mj-v2-hint" role="status">화면을 꺼도 서버에서 계속 만들어요. 돌아오면 완성된 영상을 확인할 수 있어요.</p>` : input.wakeLock ? `<p class="mj-v2-hint">만드는 동안 화면이 꺼지지 않게 유지하고 있어요.</p>` : `<p class="mj-v2-keep" role="status">만드는 동안 화면을 켜 두세요</p>`}`;
    action = input.finalizing ? bar("완료를 확인하고 있어요", "", "", input.note, true, "", true)
      : bar(input.example ? "샘플 완성 보기" : "만들기 취소", input.example ? "v2Shorts" : "shortsCancel", input.example ? "done" : "", input.note, !input.example);
  } else if (screen === "done") {
    body = `<p class="mj-v2-lead">${input.videoUrl ? "만든 쇼츠를 재생해 볼 수 있어요." : input.example ? "예시 가게는 쇼츠 대신 대표 사진을 보여 드려요." : "쇼츠 영상을 아직 불러오지 못했어요."}</p>
      ${frame}
      ${input.resultStale ? `<p class="mj-v2-hint">가게 정보나 글이 바뀌기 전에 만든 영상이에요. 다운로드로 보관할 수 있고, 현재 글에 사용하려면 새로 만들어 주세요.</p>` : ""}
      ${input.videoUrl && !input.example ? `<a class="mj-v2-outline" href="${esc(input.videoUrl)}" download="홍보쇼츠-15초.${input.videoExtension === "webm" ? "webm" : "mp4"}">영상 다운로드</a>` : ""}
      <p class="mj-v2-hint">${esc(shortsSetupLine(input))}</p>
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="settings">설정 바꿔서 다시 만들기</button>
      <p class="mj-v2-hint">${input.example ? "예시에서는 다시 만들어도 쇼츠 생성 횟수는 차감되지 않아요." : "다시 만들어 영상이 완성되면 1편이 더 차감돼요."}</p>`;
    action = bar("이 쇼츠 쓰기", "v2Shorts", "use", input.note, false, "", !!input.resultStale);
  } else if (screen === "failed" && input.recoveryError) {
    body = `<p class="mj-v2-lead">보관한 영상과 완료 상태를 확인하지 못했어요.</p>
      <p class="mj-v2-hint">${esc(input.failedStage)}</p>
      <p class="mj-v2-helptext">저장 상태를 확인한 뒤 이어서 진행할 수 있어요.</p>`;
    action = bar("저장 상태 다시 확인", "shortsRestore", "", input.note);
  } else if (screen === "failed" && input.completionPending) {
    body = `<p class="mj-v2-lead">영상은 완성됐어요. 완료 처리 결과를 다시 확인해 주세요.</p>
      <p class="mj-v2-hint">${esc(input.failedStage)}</p>
      <p class="mj-v2-allow"><b>같은 영상은 한 번만 차감해요</b><span>다시 시도하면 만든 영상으로 완료만 확인해요.</span></p>`;
    action = bar("완료 확인 다시 시도", "shortsGenerate", "", input.note);
  } else if (screen === "failed") {
    const marks = shortsFailMarks(input.stage || input.failedStage || "");
    const stopped = marks.find((step) => step.mark === "fail")?.label || "장면";
    const rows = marks.map((step) => `<li class="${step.mark === "fail" ? "is-fail" : step.mark === "done" ? "is-done" : ""}">${stageMark(step.mark)}<b>${esc(step.label)}</b><span>${step.mark === "done" ? "완료" : step.mark === "fail" ? "멈춤" : "대기"}</span></li>`).join("");
    body = `<p class="mj-v2-lead">${esc(stopped)}에서 멈췄어요 · 잠시 뒤 다시 해 보세요</p>
      <ol class="mj-v2-stages" aria-label="멈춘 단계">${rows}</ol>
      ${input.failedStage ? `<p class="mj-v2-hint" role="alert">${esc(input.failedStage)}</p>` : ""}
      <p class="mj-v2-allow"><b>쇼츠 생성 횟수는 차감되지 않았어요</b></p>
      <button type="button" class="mj-v2-skip" data-act="v2Shorts" data-v="image">쇼츠 없이 넘어가기</button>`;
    action = bar("이어서 만들기", input.example ? "v2Shorts" : "shortsGenerate", input.example ? "settings" : "", input.note);
  } else {
    const originalOn = input.promoMode !== "ai";
    const originals = input.originals?.length ? input.originals : input.photo ? [input.photo] : [];
    const thumbs = (sources: string[]) => sources.length ? `<span class="mj-v2-choice-thumbs">${sources.map((src) => `<img src="${esc(src)}" alt="">`).join("")}</span>` : "";
    body = `<h2>어떤 사진을 올릴까요?</h2>
      <p class="mj-v2-lead">만들지 못하면 원본 사진을 그대로 써요.</p>
      <div class="mj-v2-choices">
        <button type="button" class="mj-v2-choice is-stack${originalOn ? " is-on" : ""}" data-act="promoMode" data-v="original" aria-pressed="${originalOn}"><span class="mj-v2-choice-line"><span><b>원본 사진 그대로</b><span>고른 사진 ${input.photoCount}장</span></span><i aria-hidden="true"></i></span>${thumbs(originals)}</button>
        <button type="button" class="mj-v2-choice${originalOn ? "" : " is-on"}" data-act="promoMode" data-v="ai" aria-pressed="${!originalOn}" ${input.photoCount ? "" : "disabled"}><span><b>AI 홍보 이미지</b><span>${input.photoCount ? (input.example ? "예시에서는 준비된 샘플만 보여요." : "사진을 바탕으로 1장만 만들어요.") : "사진을 고르면 만들 수 있어요"}</span></span>${input.aiPhoto ? thumbs([input.aiPhoto]) : ""}<i aria-hidden="true"></i></button>
      </div>
      ${input.photoCount ? (input.example ? `<button type="button" class="mj-v2-chip" data-act="promoGenerate">샘플 홍보 이미지 보기</button>` : `<button type="button" class="mj-v2-chip" data-act="promoGenerate">AI 홍보 이미지 만들기</button>`) : `<p class="mj-v2-hint">사진을 고르면 만들 수 있어요</p>`}`;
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
  filePick?: boolean;
};

function v2SheetFrame(input: { label: string; title: string; closeAct: string; body: string; foot?: string }) {
  return `<button type="button" class="mj-v2-dim" data-act="${esc(input.closeAct)}" aria-label="시트 닫기"></button>
    <div class="mj-v2-sheet" role="dialog" aria-modal="true" aria-label="${esc(input.label)}" data-stop="1">
      <div class="mj-v2-sheet-head"><div class="mj-v2-card-head"><span>${esc(input.title)}</span><button type="button" class="mj-v2-close" data-act="${esc(input.closeAct)}">닫기</button></div></div>
      <div class="mj-v2-sheet-scroll">${input.body}</div>
      ${input.foot ? `<div class="mj-v2-sheet-foot">${input.foot}</div>` : ""}
    </div>`;
}

export function createV2Publish(input: {
  channels: V2PublishChannel[];
  submitting?: boolean;
  menuOpen: boolean;
  example: boolean;
  guest: boolean;
  note: string;
  fieldHint?: string;
  sheet: null | { id: string; name: string; official: boolean; title: string; text: string; photos: string[]; photoNotice?: string; notice: string };
}): string {
  const selected = input.channels.filter((channel) => channel.on).length;
  const rows = input.channels.map((channel) => {
    const guide = channel.guideHref ? `<a class="mj-v2-link" href="${esc(channel.guideHref)}" target="_blank" rel="noopener noreferrer">연결 방법</a>` : "";
    const connect = channel.connectLabel ? `<button type="button" class="mj-v2-connect" data-act="openChannelCred" data-v="${esc(channel.id)}"${input.submitting ? " disabled" : ""}>${esc(channel.connectLabel)}</button>` : "";
    const trailing = `<button type="button" class="mj-v2-switch${channel.on ? " is-on" : ""}" role="switch" aria-checked="${channel.on}" data-act="toggleSel" data-v="${esc(channel.id)}" ${channel.enabled && !input.submitting ? "" : "disabled"} aria-label="${esc(channel.name)} 올리기"></button>`;
    const fileMark = "MP4 파일 고르기";
    const filePick = !!(channel.filePick && channel.summary.includes(fileMark));
    const summary = filePick
      ? `${esc(channel.summary.replace(` · ${fileMark}`, ""))} · <button type="button" class="mj-v2-inline" data-act="v2PickFile" data-v="${esc(channel.id)}">${fileMark}</button>`
      : esc(channel.summary);
    const main = filePick
      ? `<div class="mj-v2-channel-copy"><button type="button" class="mj-v2-channel-main" data-act="v2Channel" data-v="${esc(channel.id)}"><b>${esc(channel.name)}</b></button><span class="${channel.warn ? "is-warn" : ""}">${summary}</span></div>`
      : `<button type="button" class="mj-v2-channel-main" data-act="v2Channel" data-v="${esc(channel.id)}"><b>${esc(channel.name)}</b><span class="${channel.warn ? "is-warn" : ""}">${summary}</span></button>`;
    return `<div class="mj-v2-channel" data-channel-row="${esc(channel.id)}">
      <div class="mj-v2-channel-details">${main}${connect || guide ? `<div class="mj-v2-channel-links">${connect}${guide}</div>` : ""}</div>
      ${trailing}
    </div>`;
  }).join("");
  const sheet = input.sheet ? v2SheetFrame({
    label: `${input.sheet.name} 세부`,
    title: input.sheet.name,
    closeAct: "v2SheetClose",
    body: input.sheet.official
      ? `<section id="official-publish-panel" data-sheet="v2" class="mj-v2-official" aria-label="채널 게시 설정"></section>`
      : input.sheet.id === "blog" ? naverConnectedSheetBody()
      : `${input.sheet.notice ? `<p class="mj-v2-hint">${esc(input.sheet.notice)}</p>` : ""}
      ${input.sheet.photos.length ? `<div class="mj-v2-photos">${input.sheet.photos.map((src) => `<img src="${esc(src)}" alt="">`).join("")}</div>` : ""}
      ${input.sheet.title ? `<p class="mj-v2-title">${esc(input.sheet.title)}</p>` : ""}
      ${input.sheet.text ? `<p class="mj-v2-copy">${esc(input.sheet.text)}</p>` : ""}
      <button type="button" class="mj-v2-quiet" data-act="v2PublishOne" data-v="${esc(input.sheet.id)}">이 채널에만 지금 올리기</button>`,
  }) : "";
  return `<section class="mj-v2${input.sheet ? " has-sheet" : ""}" aria-label="올리기">
    ${head("어디에 올릴까요?", input.menuOpen, "createStep", 4, "3")}
    <div class="mj-v2-body">
      <p class="mj-v2-lead">스위치로 채널을 고른 뒤 아래 올리기 버튼을 눌러 주세요. 채널 이름을 누르면 올릴 사진·영상과 글을 볼 수 있어요.</p>
      ${input.example ? `<p class="mj-v2-hint">예시 가게에서는 실제로 올라가지 않아요.</p>` : ""}
      <div class="mj-v2-channels"${fieldInvalid(!!input.fieldHint, "mj-hint-channels")}>${rows}</div>
      ${v2FieldHint(input.fieldHint, "mj-hint-channels")}
      <div class="mj-v2-channel mj-v2-when"><b>지금 바로 공개로 올려요</b><span>예약은 아직 안 돼요.</span></div>
      ${input.guest ? `<p class="mj-v2-hint">계정 연결은 이 브라우저에서 2시간 동안 유지돼요.</p>` : ""}
    </div>
    ${bar(input.submitting ? "게시 중…" : `${selected}곳에 지금 올리기`, "approve", "", input.note, false, "", !!input.submitting)}
    ${sheet}
  </section>`;
}

function naverConnectedSheetBody() {
  return `<section id="naver-channel-panel" aria-label="네이버 연결과 게시"></section>`;
}

function stageMark(kind: "done" | "now" | "fail" | "wait") {
  if (kind === "done") return `<svg class="mj-v2-mark is-done" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M7.5 12.5l3 3 6-6"></path></svg>`;
  if (kind === "fail") return `<svg class="mj-v2-mark is-fail" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M9 9l6 6M15 9l-6 6"></path></svg>`;
  if (kind === "now") return `<span class="mj-v2-spin" aria-hidden="true"></span>`;
  return `<svg class="mj-v2-mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle></svg>`;
}

export function createV2Done(input: {
  posted: { id: string; name: string; mark: string; color: string; status: "done" | "sched" | "failed" | "pending"; url?: string }[];
  pending: { id: string; name: string; mark: string; color: string }[];
  ideas: string[];
  menuOpen: boolean;
  example: boolean;
  sheet?: { title: string; text: string; photos: string[]; photoNotice?: string } | null;
}): string {
  const statusText = { done: "올렸어요", sched: "예약됨", failed: "", pending: "게시 상태 확인" };
  const rows = input.posted.map((channel) => {
    const icon = `<i class="mj-v2-ch" style="background:${esc(channel.color)}">${esc(channel.mark)}</i>`;
    const state = channel.status === "pending" || (channel.id === "blog" && channel.status === "failed")
      ? `<button type="button" class="mj-v2-link" data-act="v2Channel" data-v="${esc(channel.id)}">게시 상태 확인</button>`
      : channel.status === "failed"
      ? `<button type="button" class="mj-v2-link" data-act="v2Retry" data-v="${esc(channel.id)}">다시 올리기</button>`

      : `<span>${statusText[channel.status]}</span>`;
    const view = channel.url ? `<a href="${esc(channel.url)}" target="_blank" rel="noopener noreferrer">보기</a>` : "";
    return `<li>${icon}<b>${esc(channel.name)}</b>${state}${view}</li>`;
  }).join("");
  const pending = input.pending.map((channel) => `<li class="is-pending"><i class="mj-v2-ch" style="background:${esc(channel.color)}">${esc(channel.mark)}</i><span><b>${esc(channel.name)}</b><span>연결 후 스위치를 켜서 선택해 주세요</span></span><button type="button" class="mj-v2-connect" data-act="openChannelCred" data-v="${esc(channel.id)}">연결하기</button></li>`).join("");
  const ideas = input.ideas.map((idea, index) => `<button type="button" class="mj-v2-chip" data-act="pickTopic" data-i="${index}">${esc(idea)}</button>`).join("");
  const sent = input.posted.filter((channel) => channel.status === "done" || channel.status === "sched").length;
  const title = sent ? `${sent}곳에 올렸어요` : input.posted.some((channel) => channel.status === "pending" || channel.status === "failed") ? "게시 상태를 확인해 주세요" : "게시할 채널을 선택해 주세요";
  const sheet = input.sheet ? v2SheetFrame({label:"네이버 게시 상태",title:"네이버 블로그",closeAct:"v2SheetClose",body:naverConnectedSheetBody()}) : "";
  return `<section class="mj-v2${input.sheet ? " has-sheet" : ""}" aria-label="올리기 끝">
    ${head(title, input.menuOpen, "nav", 4, "home")}
    <div class="mj-v2-body">
      <h2>${title}</h2>
      ${input.example ? `<p class="mj-v2-hint">예시 가게라 실제로 올리지는 않았어요</p>` : ""}
      <ul class="mj-v2-done">${rows}${pending}</ul>
      ${ideas ? `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>다음 글 아이디어</span></div><div class="mj-v2-row">${ideas}</div></div>` : ""}
    </div>
    ${bar("오늘로 가기", "nav", "home", "")}
    ${sheet}
  </section>`;
}

export function v2ResumeSummary(input: { title: string; step: string; photo: string }) {
  const photo = input.photo ? `<img src="${esc(input.photo)}" alt="">` : "";
  return `<p class="v2-resume">${photo}<b>${esc(input.title || "제목 없는 글")}</b><span>${esc(input.step)}</span></p>`;
}

export type V2Photo = { id: string; src: string; order: number; face: boolean };

export type V2NoticeAction = { act: string; label: string; value?: string };
export type V2NoticePhoto = {
  id: string;
  src: string;
  order: number;
  reason: string;
  state?: "" | "ok" | "removed";
  actions?: V2NoticeAction[];
};

function noticeAct(action: V2NoticeAction, cls: string) {
  const value = action.value ? ` data-v="${esc(action.value)}"` : "";
  return `<button type="button" class="${cls}" data-act="${esc(action.act)}"${value}>${esc(action.label)}</button>`;
}

/** Shared notice: phone bottom sheet, PC centered window. Does not auto-close. */
export function v2NoticeDialog(input: {
  title: string;
  body: string;
  note?: string;
  /** Trusted markup produced by local UI renderers only. */
  contentHtml?: string;
  photos?: V2NoticePhoto[];
  primary: V2NoticeAction;
  secondary?: V2NoticeAction;
}): string {
  const photos = (input.photos || []).map((photo) => {
    const done = photo.state === "ok" ? "쓸 수 있어요 ✓" : photo.state === "removed" ? "뺐어요" : "";
    const actions = !done && photo.actions?.length
      ? `<div class="mj-v2-row">${photo.actions.map((action) => noticeAct(action, "mj-v2-notice-act")).join("")}</div>`
      : "";
    const undo = done ? ` <button type="button" class="mj-v2-notice-undo" data-act="noticeUndo" data-v="${esc(photo.id)}">되돌리기</button>` : "";
    return `<div class="mj-v2-notice-photo">
      <span class="mj-v2-notice-n">${photo.order}</span>
      ${photo.src ? `<img src="${esc(photo.src)}" alt="">` : ""}
      <div>
        <p><span>${esc(done || photo.reason)}</span>${undo}</p>
        ${actions}
      </div>
    </div>`;
  }).join("");
  return `<div class="mj-v2-sheetbg mj-v2-noticebg" data-act="closeModal" role="dialog" aria-modal="true" aria-labelledby="mj-v2-notice-title">
    <div class="mj-v2-sheet mj-v2-notice" data-stop="1">
      <div class="mj-v2-sheethead">
        <h2 id="mj-v2-notice-title" tabindex="-1">${esc(input.title)}</h2>
        <button type="button" class="mj-v2-notice-x" data-act="closeModal" aria-label="닫기">×</button>
      </div>
      <p class="mj-v2-notice-body">${esc(input.body)}</p>
      ${input.note ? `<p class="mj-v2-notice-note">${esc(input.note)}</p>` : ""}
      ${input.contentHtml || ""}
      ${photos ? `<div class="mj-v2-notice-photos">${photos}</div>` : ""}
      <div class="mj-v2-notice-foot">
        ${noticeAct(input.primary, "mj-v2-go")}
        ${input.secondary ? noticeAct(input.secondary, "mj-v2-skip") : ""}
      </div>
    </div>
  </div>`;
}

export function v2FieldHint(text?: string, id = "mj-hint") {
  return text ? `<p class="mj-v2-fieldhint" id="${esc(id)}" role="alert">${esc(text)}</p>` : "";
}

function fieldInvalid(on: boolean, hintId: string) {
  return on ? ` aria-invalid="true" aria-describedby="${esc(hintId)}"` : "";
}

export function v2FaceNotices(faces: { id: string; order: number }[]) {
  return faces.map((photo) => `<div class="mj-v2-face"><span>${photo.order}번 사진에 얼굴이 보여요. 손님 동의를 받았다면 써도 돼요.</span><div class="mj-v2-row"><button type="button" class="mj-v2-chip is-on" data-act="approveFace" data-v="${esc(photo.id)}">동의받았어요</button><button type="button" class="mj-v2-chip" data-act="clearFace" data-v="${esc(photo.id)}">얼굴이 없어요</button><button type="button" class="mj-v2-connect" data-act="unuse" data-v="${esc(photo.id)}">빼기</button></div></div>`).join("");
}

export function createV2Photo(input: {
  selected: V2Photo[];
  recent: V2Photo[];
  menuOpen: boolean;
  guest: boolean;
  note: string;
  max?: number;
}): string {
  const title = input.guest ? "무료로 써 보기" : "새 글";
  const max = input.max || 5;
  const full = input.selected.length >= max;
  const count = `${input.selected.length}/${max}장`;
  const tiles = input.recent.map((photo) => `<div class="mj-v2-tilewrap">
      <button type="button" class="mj-v2-tile${photo.order ? " is-on" : ""}" data-act="togglePick" data-v="${esc(photo.id)}" aria-pressed="${photo.order ? "true" : "false"}"${!photo.order && full ? " disabled" : ""}>
      <img src="${esc(photo.src)}" alt="" data-mid="${esc(photo.id)}">
      ${photo.order ? `<span class="mj-v2-tile-n">${photo.order}</span>` : `<span class="mj-v2-tile-n is-empty"></span>`}
      ${photo.order === 1 ? `<span class="mj-v2-tile-cover">대표</span>` : ""}
      ${photo.face ? `<span class="mj-v2-tile-face" aria-label="얼굴">얼굴</span>` : ""}
    </button>
      <button type="button" class="mj-v2-tile-del" data-act="delMat" data-v="${esc(photo.id)}" aria-label="사진 지우기">지우기</button>
    </div>`).join("");
  const faces = input.selected.filter((photo) => photo.face);
  const emptyHint = phoneCamera()
    ? "자료함에 사진이 없어요. 찍거나 앨범에서 골라 주세요."
    : "자료함에 사진이 없어요. 앨범에서 골라 주세요.";
  return `<section class="mj-v2" aria-label="사진 고르기">
    ${head(title, input.menuOpen, "nav", 1, "home", input.guest)}
    <div class="mj-v2-body">
      <h2>오늘은 어떤 사진으로 올릴까요?</h2>
      <p class="mj-v2-lead">사진을 고르면 먼저 글감을 찾아 드려요.</p>
      <p class="mj-v2-hint">얼굴이 나온 사진은 손님 동의가 필요해요 · 가게와 관련된 사진만 써요 · 최대 5장</p>
      <div class="mj-v2-sources">
        ${phoneCamera() ? `<button type="button" data-act="photoShoot"${full ? " disabled" : ""}><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#0B6E8A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle></svg>사진 찍기</button>` : ""}
        <button type="button" data-act="photoAlbum"${full ? " disabled" : ""}><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#0B6E8A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><circle cx="9" cy="10" r="1.6"></circle><path d="M20.5 16l-5-5-8 8.5"></path></svg>앨범에서 고르기</button>
      </div>
      <div class="mj-v2-card-head"><span>최근에 올린 사진 · ${count}</span><button type="button" class="mj-v2-link" data-act="openPicker">자료함 전체</button></div>
      <div class="mj-v2-tiles">${tiles || `<p class="mj-v2-hint mj-v2-empty">${emptyHint}</p>`}</div>
      <p class="mj-v2-hint">먼저 고른 사진이 대표가 돼요</p>
      ${v2FaceNotices(faces)}
      <button type="button" class="mj-v2-skip" data-act="v2Prep" data-v="idea">사진 없이 글부터 쓰기</button>
    </div>
    ${bar("다음", "v2Prep", "idea", input.selected.length ? count : input.note)}
  </section>`;
}

export function createV2Idea(input: {
  guest: boolean;
  menuOpen: boolean;
  detailOpen: boolean;
  noteEdit: boolean;
  shopGap: string;
  photo: string;
  photoCount: number;
  seen: string;
  topic: string;
  others: string[];
  frequent: string[];
  note: string;
  industries: { id: string; label: string; on: boolean }[];
  questions: { q: string; a: string }[];
  audiences: { label: string; on: boolean }[];
  reasons: { label: string; on: boolean }[];
  allowance: string;
  hasDrafts?: boolean;
  preparing?: boolean;
  faces?: { id: string; order: number }[];
  fieldHint?: string;
}): string {
  const title = input.guest ? "무료로 써 보기" : "새 글";
  const chips = (items: { label: string; on: boolean }[], act: string) => items.map((item) => `<button type="button" class="mj-v2-chip${item.on ? " is-on" : ""}" data-act="${act}" data-v="${esc(item.label)}" aria-pressed="${item.on}">${esc(item.label)}</button>`).join("");
  const topics = (items: string[]) => items.map((item) => `<button type="button" class="mj-v2-chip${item === input.topic ? " is-on" : ""}" data-act="setTopic" data-v="${esc(item)}">${esc(item)}</button>`).join("");
  const industries = input.industries.map((item) => `<button type="button" class="mj-v2-chip${item.on ? " is-on" : ""}" role="radio" aria-checked="${item.on}" data-act="setFlowInd" data-v="${esc(item.id)}">${esc(item.label)}</button>`).join("");
  const sheet = input.detailOpen ? v2SheetFrame({
    label: "자세히 쓰기",
    title: "자세히 쓰기",
    closeAct: "v2Detail",
    body: `<p class="mj-v2-hint">안 채워도 글은 만들 수 있어요.</p>
      ${input.questions.map((item, index) => `<label class="mj-v2-label">${esc(item.q)}<input class="mj-v2-input" id="pq${index}" data-pq="${index}" value="${esc(item.a)}" placeholder="짧게, 말하듯"></label>`).join("")}
      ${input.audiences.length ? `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>누구에게</span></div><div class="mj-v2-row">${chips(input.audiences, "tglAud")}</div></div>` : ""}
      ${input.reasons.length ? `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>왜 지금</span></div><div class="mj-v2-row">${chips(input.reasons, "tglWhy")}</div></div>` : ""}
      <button type="button" class="mj-v2-connect" data-act="openPicker">참고 자료 넣기</button>
      <button type="button" class="mj-v2-quiet" data-act="${input.hasDrafts ? "resumeReview" : "generate"}"${input.preparing && !input.hasDrafts ? " disabled" : ""}>${input.hasDrafts ? "만든 글 보기" : input.preparing ? "사진 읽는 중…" : "이대로 글 만들기"}</button>`,
  }) : "";
  return `<section class="mj-v2${input.detailOpen ? " has-sheet" : ""}" aria-label="한 줄 확인">
    ${head(title, input.menuOpen, "v2Prep", 1, "photo", input.guest)}
    <div class="mj-v2-body">
      ${input.shopGap ? `<button type="button" class="mj-v2-gap" data-act="openSetup"><span>${esc(input.shopGap)}</span><span>채우기</span></button>` : ""}
      ${input.industries.length ? `<div class="mj-v2-card" id="mj-field-industry"><div class="mj-v2-card-head"><span>어떤 가게인가요?</span></div><div class="mj-v2-row" role="radiogroup" aria-label="업종"${fieldInvalid(input.fieldHint === "industry", "mj-hint-industry")}>${industries}</div><p class="mj-v2-hint">고르면 주제와 누구에게·왜 지금 추천이 업종에 맞게 바뀌어요</p>${input.fieldHint === "industry" ? v2FieldHint("업종을 먼저 골라 주세요", "mj-hint-industry") : ""}</div>` : ""}
      ${input.preparing ? `<p class="mj-v2-reading" role="status">사진 읽는 중…</p>` : ""}
      ${v2FaceNotices(input.faces || [])}
      ${input.photo || input.seen ? `<div class="mj-v2-seen">${input.photo ? `<img src="${esc(input.photo)}" alt="">` : ""}<span><b>AI가 사진에서 본 것${input.photoCount ? ` · 사진 ${input.photoCount}장` : ""}</b><span>${esc(input.preparing ? "사진 읽는 중…" : (input.seen || "사진을 고르면 여기에 보여요"))}</span></span><button type="button" class="mj-v2-connect" data-act="v2Note">${input.noteEdit ? "닫기" : "고치기"}</button></div>` : ""}
      ${input.noteEdit ? `<label class="mj-v2-label" for="v2Seen">사진에서 본 것 고치기<textarea id="v2Seen" class="mj-v2-input" rows="3">${esc(input.seen)}</textarea></label>` : ""}
      <h2>이렇게 소개해 볼까요?</h2>
      <div class="mj-v2-card mj-v2-proposal">
        <div class="mj-v2-card-head"><span>AI 제안</span></div>
        <input id="fTopic" class="mj-v2-input" aria-label="AI 제안" value="${esc(input.topic)}" placeholder="소개할 문장을 적어 주세요"${fieldInvalid(input.fieldHint === "topic", "mj-hint-topic")}>
        ${input.fieldHint === "topic" ? v2FieldHint("사진을 올리거나 주제를 적어 주세요", "mj-hint-topic") : ""}
      </div>
      <div class="mj-v2-card" aria-label="다른 주제"><div class="mj-v2-card-head"><span>다른 주제</span><button type="button" class="mj-v2-link" data-act="suggestTopic">사진으로 다시 추천</button></div>
      <div class="mj-v2-row">${topics(input.others) || `<p class="mj-v2-hint">다른 제안이 아직 없어요.</p>`}</div></div>
      <div class="mj-v2-card"><div class="mj-v2-card-head"><span>자주 쓰는 주제</span></div><div class="mj-v2-row">${topics(input.frequent) || `<p class="mj-v2-hint">자주 쓰는 주제가 아직 없어요.</p>`}</div></div>
      <label class="mj-v2-label" for="fNote">한 줄 덧붙이기<span class="mj-v2-hint">안 써도 돼요. 가격·행사처럼 아직 모르는 것만</span><input id="fNote" class="mj-v2-input" value="${esc(input.note)}" placeholder="예: 이번 주만 포장하면 500원 할인"></label>
      <button type="button" class="mj-v2-more" data-act="v2Detail"><span><b>자세히 쓰기</b><span>AI 질문 ${input.questions.length}개 · 누구에게 · 왜 지금 · 참고 자료</span></span><span>›</span></button>
    </div>
    ${input.hasDrafts ? `<button type="button" class="mj-v2-skip" data-act="remakeDrafts">다시 만들기</button>` : ""}
    ${bar(input.hasDrafts ? "만든 글 보기" : input.preparing ? "사진 읽는 중…" : "글 만들기", input.hasDrafts ? "resumeReview" : "generate", "", input.hasDrafts ? "" : input.allowance, false, "", !input.hasDrafts && !!input.preparing)}
    ${sheet}
  </section>`;
}
