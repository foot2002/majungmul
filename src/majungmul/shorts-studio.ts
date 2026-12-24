import { backgroundShorts, CancellationUnconfirmed, forgetJob, savedJob, type BackgroundReceipt } from "./shorts-background";
import { SHORTS_CAPTIONS, shortsCaptionPreview, type ShortsCaptionPreset } from "./shorts-captions";
import { aiRequestHeaders, createAiSample, getAiConfiguration, resolveAiProvider } from "../lib/ai/client";
import { PROVIDER_LABELS, type AiProvider, type AiStatus } from "../lib/ai/contracts";
import {
  getShortsConfiguration,
  requestShortsImage,
  requestShortsSpeech,
  requestShortsVideo,
  checkShortsVideo,
  chargeFinishedShorts,
  beginShortsCompletion,
} from "../lib/ai/shorts-functions";
import {
  shortsScriptPrompt,
  shortsScriptSchema,
  SHORTS_SCRIPT_STYLES,
  SHORTS_SECONDS,
  SHORTS_SCENES,
  type ShortsMode,
  type ShortsScriptStyle,
  type ShortsConfiguration,
  type ShortsScript,
  type ShortsVoice,
} from "../lib/ai/shorts-contracts";
import { loadMediaImage, videoMimeType, type MediaBrief } from "./media";
import { MUSIC_LABELS, type VideoMusic } from "./video-music";
import { cacheShortsCompletion, readShortsCompletion, markShortsCompletionSettled, type ShortsCompletionScope } from "./shorts-completion-cache";
import { cacheShortsVideo, releaseShortsVideos } from "./shorts-video";
import { mediaAccount, uploadMemberFile } from "@/lib/member-media-client";
import { refreshMemberMediaLibrary } from "./member-media-library";
import {
  holdShortsScreen,
  paintShortsFrame,
  prepareShortsAudio,
  recordReferenceShorts,
  releaseShortsScreen,
  shortsScreenHeld,
  shortsTimeline,
  type ShortsAsset,
} from "./shorts-renderer";

const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const AI_SLOTS = [0, 1, 2];
const SHORTS_POINT_COST = 1;
const EXAMPLE_SHORTS_SAMPLE = "/media/demo/shorts-narration.mp4";
const EXAMPLE_SHORTS_NOTICE =
  "예시 화면에서는 쇼츠를 만들지 않아요. 회원가입하면 쇼츠 2편을 무료로 만들어 볼 수 있어요.";
type ShortsPoints = { balance: number; cost: number; after: number };
let guestShortsNote = "";
let shortsPoints: ShortsPoints | null = null;
let shortsPointsError = "";
let shortsPointsLoading = false;
let pointsRequest = 0;
let studioOwner = "";

function shortsOwner() {
  if (!guestShop()) return `member:${mediaAccount() || ""}`;
  return `guest:${localStorage.getItem("mj_free_key") || ""}`;
}

function exampleShop() {
  if (typeof location === "undefined") return false;
  return new URLSearchParams(location.search).get("mode") === "example";
}

function guestShop() {
  if (typeof location === "undefined") return false;
  return new URLSearchParams(location.search).get("mode") === "guest";
}

function pointsApply() {
  if (typeof location === "undefined") return false;
  return (Boolean(mediaAccount()) || guestShop()) && !exampleShop();
}

function shortsLeft(balance: number, cost: number) {
  return Math.floor(balance / cost);
}

async function refreshShortsPoints(render: () => void) {
  if (!pointsApply() || shortsPointsLoading) return;
  const request = ++pointsRequest;
  const owner = shortsOwner();
  shortsPointsLoading = true;
  shortsPointsError = "";
  try {
    const res = await fetch(guestShop() ? "/api/free/quota" : "/api/points", { credentials: "include" });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      points?: ShortsPoints;
      quota?: { shortsRemaining?: number; shortsUsed?: number; shortsLimit?: number; shortsDailyFull?: boolean };
    };
    if (request !== pointsRequest || owner !== shortsOwner()) return;
    if (guestShop()) {
      if (!res.ok || !data.ok || !data.quota) throw new Error(data.error || "무료 쇼츠 횟수를 불러오지 못했어요.");
      const left = Math.max(0, Number(data.quota.shortsRemaining || 0));
      shortsPoints = { balance: left * SHORTS_POINT_COST, cost: SHORTS_POINT_COST, after: Math.max(0, left - 1) * SHORTS_POINT_COST };
      guestShortsNote = data.quota.shortsDailyFull
        ? "오늘 무료 쇼츠가 모두 나갔어요 · 가입하면 바로 2편을 받아요"
        : left < 1
          ? "가입하면 쇼츠 2편을 더 받아요"
          : `무료 쇼츠 ${data.quota.shortsLimit || 2}편 중 ${left}편 남았어요`;
    } else {
      if (!res.ok || !data.ok || !data.points) throw new Error(data.error || "포인트를 불러오지 못했어요.");
      shortsPoints = data.points;
      guestShortsNote = "";
    }
  } catch (reason) {
    if (request !== pointsRequest || owner !== shortsOwner()) return;
    shortsPointsError = reason instanceof Error ? reason.message : "포인트를 불러오지 못했어요.";
  } finally {
    if (request === pointsRequest && owner === shortsOwner()) {
      shortsPointsLoading = false;
      render();
    }
  }
}

const MODE_LABELS = { narration: "내레이션 쇼츠", video: "영상 쇼츠" };
let mode: ShortsMode = "narration";
let brief: MediaBrief | null = null,
  key = "",
  version = 0;
let script: ShortsScript | null = null;
let captionPreset: ShortsCaptionPreset = "basic";
let background = false;
function flowKey() {
  return JSON.stringify([studioOwner, brief?.recoveryId || brief?.photos.map(p => p.id), mode]);
}
function loadCaptionPreset(): ShortsCaptionPreset {
  try {
    const saved = localStorage.getItem("mj-shorts-caption:" + flowKey());
    if (saved && Object.hasOwn(SHORTS_CAPTIONS, saved)) return saved as ShortsCaptionPreset;
  } catch { /* Storage is optional for settings. */ }
  return "basic";
}
let assets: (ShortsAsset | null)[] = [];
let provider: AiProvider | "off" = "off",
  voice: ShortsVoice = "marin",
  music: VideoMusic = "bright";
let useAiImages = true,
  narrated = true;
let scriptStyle: ShortsScriptStyle = "menu",
  editorOpen = false,
  settingsOpen = false;
let status: AiStatus | null = null,
  config: (ShortsConfiguration & { video?: boolean; serverRender?: boolean; videoResolution?: "480p" | "720p" }) | null =
    null,
  configLoading = false,
  configError = "";
let job: AbortController | null = null,
  stage = "",
  error = "",
  previewIndex = 0;
type ShortsResult = {
  url: string;
  extension: string;
  blob: Blob;
  accountId: string | null;
  requestId: string;
  title: string;
  mode: ShortsMode;
  sourceIds: string[];
  storage: "local" | "saving" | "saved" | "error";
  storageError?: string;
  completionPersisted?: boolean;
  sourceBriefKey?: string;
};
let result: ShortsResult | null = null;
let pendingResult: ShortsResult | null = null;
let settlingResult: ShortsResult | null = null;
let completionRequestId = "";
let acknowledgedError = "";
let discoverCompletionMode = true;
let restoredCompletionScope = "";
let completionRestoreError = "";
let restoringCompletion: { scope: string; promise: Promise<void> } | null = null;
const completionScope = (): ShortsCompletionScope => ({
  owner: shortsOwner(),
  // Signed download URLs change on reload; material IDs identify the same source photos.
  briefKey: brief ? shortsBriefKey({ ...brief, photos: brief.photos.map(photo => ({ ...photo, src: photo.id || photo.src })) }) : key,
  mode,
  ...(brief?.recoveryId ? { recoveryId: brief.recoveryId } : {}),
});
async function restoreCompletion(render: () => void) {
  if (!pointsApply() || !brief || result || pendingResult) return;
  let scope = completionScope();
  let tag = JSON.stringify(scope);
  if (restoredCompletionScope === tag && !completionRestoreError) return;
  if (restoringCompletion?.scope === tag) return restoringCompletion.promise;
  const token = version;
  const previousRecoveryError = completionRestoreError;
  completionRestoreError = "";
  const current = () => token === version && tag === JSON.stringify(completionScope()) && !job;
  const promise = (async () => {
    try {
      let recovered = await readShortsCompletion(scope);
      if (!current()) return;
      if (discoverCompletionMode) {
        const otherMode = scope.mode === "narration" ? "video" : "narration";
        const other = await readShortsCompletion({ ...scope, mode: otherMode });
        if (!current()) return;
        // Pending settlement takes priority. Otherwise retain an active job's mode,
        // or show the newest completed artifact in this same owner/flow.
        if (other && (!recovered || (!other.settled && recovered.settled) ||
          (other.settled === recovered.settled && other.createdAt > recovered.createdAt)) &&
          (!other.settled || !savedJob(scope))) {
          mode = other.mode;
          if (mode === "video") { provider = "openai"; narrated = true; }
          captionPreset = loadCaptionPreset();
          scope = completionScope();
          tag = JSON.stringify(scope);
          if (restoringCompletion) restoringCompletion.scope = tag;
          recovered = other;
        }
        discoverCompletionMode = false;
      }
      restoredCompletionScope = tag;
      if (error === previousRecoveryError) error = "";
      const remote = savedJob(scope);
      if (remote && (!recovered || (recovered.settled && recovered.requestId !== remote.id))) {
        completionRequestId = remote.id;
        queueMicrotask(() => {
          if (current()) void handleShortsAction("shortsResume", "", render, () => {});
        });
        return;
      }
      if (!recovered) return;
      if (remote?.id === recovered.requestId) forgetJob(scope, remote.id);
      const restored: ShortsResult = {
        ...recovered,
        url: URL.createObjectURL(recovered.blob),
        storage: "local",
        completionPersisted: true,
      };
      if (recovered.settled) result = restored;
      else {
        pendingResult = restored;
        completionRequestId = restored.requestId;
        error = "완성된 영상을 보관하고 있어요. 완료 확인을 다시 시도해 주세요.";
      }
    } catch (reason) {
      if (current()) {
        completionRestoreError = reason instanceof Error ? reason.message : "보관한 쇼츠를 확인하지 못했어요. 다시 시도해 주세요.";
        error = completionRestoreError;
      }
      throw reason;
    } finally {
      if (token === version && restoringCompletion?.scope === tag) {
        restoringCompletion = null;
        render();
      }
    }
  })();
  restoringCompletion = { scope: tag, promise };
  return promise;
}
async function saveShortsResult(value: ShortsResult, render: () => void) {
  if (!value.accountId || value.storage === "saving" || value.storage === "saved") return;
  value.storage = "saving";
  value.storageError = "";
  render();
  try {
    await uploadMemberFile(
      value.blob,
      {
        requestId: value.requestId,
        role: "video",
        title: value.title,
        mode: value.mode,
        sourceIds: value.sourceIds,
        duration: SHORTS_SECONDS,
      },
      value.accountId,
    );
    value.storage = "saved";
    refreshMemberMediaLibrary();
  } catch (e) {
    value.storage = "error";
    value.storageError = (e as Error).message;
  }
  if (mediaAccount() === value.accountId) render();
}
function shortsBriefKey(next: MediaBrief): string {
  return JSON.stringify({ name: next.name, area: next.area, hours: next.hours,
    topic: next.topic, menus: next.menus, storeInfo: next.storeInfo, photos: next.photos, recoveryId: next.recoveryId });
}
export function completedShorts(expected?: MediaBrief): { url: string; extension: string; blob: Blob } | null {
  if (!result || result.accountId !== (guestShop() ? null : mediaAccount()) || (expected && key !== shortsBriefKey(expected)) || (result.sourceBriefKey && result.sourceBriefKey !== completionScope().briefKey)) return null;
  return result;
}
const snapshot = () => ({
  script,
  assets,
  provider,
  voice,
  music,
  useAiImages,
  narrated,
  scriptStyle,
  captionPreset,
  editorOpen,
  error,
  previewIndex,
  result,
  pendingResult,
  completionRequestId,
});
const savedModes: Partial<Record<ShortsMode, ReturnType<typeof snapshot>>> = {};
function selectMode(next: ShortsMode) {
  discoverCompletionMode = false;
  acknowledgedError = "";
  restoringCompletion = null;
  restoredCompletionScope = "";
  completionRestoreError = "";
  savedModes[mode] = snapshot();
  mode = next;
  captionPreset = loadCaptionPreset();
  const saved = savedModes[next];
  if (saved) {
    ({
      script,
      assets,
      provider,
      voice,
      music,
      useAiImages,
      narrated,
      scriptStyle,
      captionPreset,
      editorOpen,
      error,
      previewIndex,
      result,
      pendingResult,
      completionRequestId,
    } = saved);
  } else {
    script = null;
    assets = [];
    result = null;
    pendingResult = null;
    completionRequestId = "";
    error = "";
    editorOpen = false;
    previewIndex = 0;
    provider = next === "video" ? "openai" : status ? resolveAiProvider(status) : "openai";
    useAiImages = next === "narration" && !!config?.image;
    narrated = next === "video" || !!config?.speech;
  }
  stage = "";
}

function clearResult() {
  if (result) URL.revokeObjectURL(result.url);
  if (pendingResult && pendingResult !== settlingResult) URL.revokeObjectURL(pendingResult.url);
  result = null;
  pendingResult = null;
  completionRequestId = "";
}
export function clearShortsStudio() {
  version++;
  job?.abort();
  releaseShortsScreen();
  background = false;
  job = null;
  pointsRequest++;
  restoringCompletion = null;
  restoredCompletionScope = "";
  completionRestoreError = "";
  shortsPoints = null;
  shortsPointsLoading = false;
  shortsPointsError = "";
  guestShortsNote = "";
  clearResult();
  acknowledgedError = "";
  discoverCompletionMode = true;
  releaseShortsVideos(assets);
  for (const saved of Object.values(savedModes)) {
    releaseShortsVideos(saved?.assets || []);
    if (saved?.result) URL.revokeObjectURL(saved.result.url);
    if (saved?.pendingResult && saved.pendingResult !== settlingResult) URL.revokeObjectURL(saved.pendingResult.url);
  }
  delete savedModes.narration;
  delete savedModes.video;
  mode = "narration";
  script = null;
  assets = [];
  brief = null;
  key = "";
  error = "";
  stage = "";
  editorOpen = false;
  settingsOpen = false;
}
function ready() {
  return (
    shortsScriptSchema.safeParse(script).success &&
    assets.length === SHORTS_SCENES &&
    assets.every((a) => a?.image && (!narrated || a.audio) && (mode !== "video" || a.video))
  );
}
function invalidateImage(i: number) {
  const old = assets[i];
  if (!old) return;
  releaseShortsVideos([old]);
  delete old.video;
  delete old.videoTicket;
  delete old.videoRequestId;
  delete old.videoFailed;
  old.image = "";
  old.ai = false;
}
function invalidateAudio(asset: ShortsAsset | null) {
  if (asset) {
    delete asset.audio;
    delete asset.transcript;
  }
  return asset;
}
const facts = (b: MediaBrief) => ({
  name: b.name,
  area: b.area,
  hours: b.hours,
  topic: b.topic,
  menus: b.menus || [],
});
function original(i: number) {
  return brief!.photos[Math.min(script!.scenes[i]!.photoIndex, brief!.photos.length - 1)]!;
}
function project() {
  return {
    name: brief!.name,
    area: brief!.area,
    script: script!,
    captionPreset,
    narrated,
    mode,
    assets: script!.scenes.map((_, i) => ({
      ai: false,
      ...assets[i],
      image: assets[i]?.image || original(i).src,
    })),
  };
}

/** Leave an error screen without discarding its job or completed billing artifact. */
export function acknowledgeShortsError() {
  if (!job) acknowledgedError = error;
}

export function shortsStudioSnapshot() {
  const pointCost = shortsPoints?.cost ?? SHORTS_POINT_COST;
  return {
    mode,
    busy: !!job,
    finalizing: !!job && pendingResult === settlingResult && settlingResult !== null,
    completionPending: !!pendingResult,
    restoringCompletion: !!restoringCompletion,
    recoveryError: !!completionRestoreError,
    stage,
    error,
    errorAcknowledged: !!error && acknowledgedError === error,
    serverRecoveryPending: !!brief && !!savedJob(completionScope()),
    resultUrl: result?.url || "",
    resultExtension: result?.extension || pendingResult?.extension || "mp4",
    resultStale: !!((result || pendingResult)?.sourceBriefKey && (result || pendingResult)!.sourceBriefKey !== completionScope().briefKey),
    style: scriptStyle,
    voice: (narrated ? voice : "none") as "marin" | "cedar" | "none",
    music,
    images: (useAiImages ? "ai" : "photos") as "ai" | "photos",
    provider: (provider === "anthropic" ? "anthropic" : "openai") as "openai" | "anthropic",
    shortsLeft: shortsPoints ? shortsLeft(shortsPoints.balance, pointCost) : null,
    guestNote: guestShortsNote,
    wakeLock: shortsScreenHeld(),
    captionPreset,
    background,
  };
}

export function shortsStudioHtml(next: MediaBrief) {
  const nextKey = shortsBriefKey(next);
  if (key !== nextKey || studioOwner !== shortsOwner()) {
    clearShortsStudio();
    studioOwner = shortsOwner();
    key = nextKey;
    brief = next;
    if (!exampleShop() && !savedJob(completionScope()) && savedJob({ ...completionScope(), mode: "video" })) mode = "video";
    captionPreset = loadCaptionPreset();
  }
  if (!next.photos.length && !pendingResult && !result && !restoringCompletion && !completionRestoreError && !savedJob(completionScope())) {
    return `<section class="shorts-studio shorts-layout stack" aria-label="쇼츠 사진 필요">
      <div class="mk-card"><div class="mk-body">
        <h2>사진을 1장 이상 골라 주세요</h2>
        <p class="small">쇼츠는 사진이 있어야 만들 수 있어요.</p>
        <button type="button" class="btn primary" data-act="addShortsPhoto">사진 추가</button>
      </div></div>
    </section>`;
  }
  const busy = !!job,
    selected = status?.providers.find((p) => p.id === provider);
  const incomplete = error === "쇼츠를 다 만들지 못했어요";
  const generateLabel = busy ? "쇼츠 생성 중…" : pendingResult ? "완료 확인 다시 시도" : incomplete ? "이어서 만들기" : error ? "이어서 쇼츠 생성" : result ? "선택한 설정으로 다시 생성" : `15초 ${MODE_LABELS[mode]} 생성`;
  const demo = exampleShop();
  const pointCost = shortsPoints?.cost ?? SHORTS_POINT_COST;
  const pointsShort = !pendingResult && pointsApply() && (!shortsPoints || shortsPoints.balance < pointCost);
  const generateDisabled = demo ? busy : busy || !!restoringCompletion || (!pendingResult && !savedJob(completionScope()) && (pointsShort || !selected?.configured || !config || (narrated && !config.speech) || (mode === "narration" && useAiImages && !config.image) || (mode === "video" && (!config.video || !config.speech)) || (!config.serverRender && !videoMimeType(true))));
  const generateButton = `<button class="create" data-act="shortsGenerate" ${generateDisabled ? "disabled" : ""}>${generateLabel}${pointsApply() ? "<small>1편</small>" : ""}</button>`;
  const option = (on: boolean, act: string, value: string, label: string, disabled = false) =>
    `<button class="option${on ? " on" : ""}" data-act="${act}" data-v="${value}" aria-pressed="${on}" ${disabled || busy ? "disabled" : ""}>${label}</button>`;
  const cover = next.photos[0];
  const modeHelp = mode === "video"
    ? "<b>영상 쇼츠</b> — 사진을 움직이는 영상으로 만들고 한국어 음성·자막·음악을 함께 넣어요."
    : "<b>내레이션 쇼츠</b> — 사진을 장면으로 구성하고 AI 목소리와 자막을 넣어 15초 쇼츠로 만들어요.";
  const settingsBody = `<div class="mk-body" id="shortSettingsBody">
    <div class="guide"><b>어려운 설정은 필요 없어요.</b> 선택된 항목 그대로 사용해도 됩니다.</div>
    <div class="setting-grid">
      ${mode === "narration" ? `<div class="setting-block"><label>대본을 만들 AI</label><div class="option-row">${["openai", "anthropic"].map((id) => option(provider === id, "shortsProvider", id, PROVIDER_LABELS[id as AiProvider], !status?.providers.some((p) => p.id === id && p.configured))).join("")}</div></div>
      <div class="setting-block"><label>장면 이미지</label><div class="option-row">${option(useAiImages, "shortsImages", "ai", "AI 연출 3장", !config?.image)}${option(!useAiImages, "shortsImages", "photos", "원본 사진만")}</div></div>` : ""}
      <div class="setting-block"><label>한국어 내레이션</label><div class="option-row">${([["marin", "부드러운 목소리"], ["cedar", "차분한 목소리"], ["none", "음성 없이"]] as const).filter(([id]) => mode !== "video" || id !== "none").map(([id, label]) => option(id === "none" ? !narrated : narrated && voice === id, "shortsVoice", id, label, id !== "none" && !config?.speech)).join("")}</div></div>
      <div class="setting-block"><label>배경음악</label><div class="option-row">${Object.entries(MUSIC_LABELS).map(([id, label]) => option(music === id, "shortsMusic", id, label)).join("")}</div></div>
      <div class="setting-block full"><label>자막 글꼴과 크기</label><div class="option-row">${Object.entries(SHORTS_CAPTIONS).map(([id, preset]) => option(captionPreset === id, "shortsCaption", id, preset.label)).join("")}</div>${shortsCaptionPreview(captionPreset)}</div>
      <div class="setting-block full"><label>대본 스타일</label><div class="option-row">${Object.entries(SHORTS_SCRIPT_STYLES).map(([id, label]) => option(scriptStyle === id, "shortsStyle", id, label)).join("")}</div></div>
    </div>
    ${mode === "video" ? '<div class="connection-note">영상 쇼츠는 사진을 움직이는 영상으로 만들고 한국어 음성·자막·음악을 함께 넣어요.</div>' : ""}
  </div>`;
  return `<section class="shorts-studio shorts-layout stack${settingsOpen ? "" : " is-collapsed"}" aria-labelledby="shortsTitle">
    <div class="mk-card">
      <div class="mk-head"><span class="num">1</span><h2 id="shortsTitle">어떤 쇼츠를 만들까요?</h2><small>하나만 선택</small></div>
      <div class="mk-body">
        <div class="short-type-tabs" role="group" aria-label="쇼츠 제작 방식">
          <button class="short-type${mode === "narration" ? " on" : ""}" data-act="shortsMode" data-v="narration" aria-pressed="${mode === "narration"}" aria-label="15초 ${MODE_LABELS.narration}" ${busy ? "disabled" : ""}><b>내레이션 쇼츠</b><span>사진 + AI 내레이션 + 자막</span></button>
          <button class="short-type${mode === "video" ? " on" : ""}" data-act="shortsMode" data-v="video" aria-pressed="${mode === "video"}" aria-label="15초 ${MODE_LABELS.video}" ${busy ? "disabled" : ""}><b>영상 쇼츠</b><span>사진을 움직이는 영상 + 음성 + 자막</span></button>
        </div>
        <div class="type-help">${modeHelp}</div>
      </div>
    </div>
    <div class="mk-card">
      <button type="button" class="mk-head settings-toggle" data-act="shortsSettings" aria-expanded="${settingsOpen}" aria-controls="shortSettingsBody" ${busy ? "disabled" : ""}><span class="num">2</span><span id="settingTitle">${mode === "video" ? "영상 쇼츠 설정" : "내레이션 쇼츠 설정"}</span><small>선택 · 기본 설정 그대로 사용 가능</small><span class="settings-arrow">${settingsOpen ? "접기 ▲" : "펼치기 ▼"}</span></button>
      ${settingsOpen ? settingsBody : ""}
    </div>
    <div class="mk-card">
      <div class="mk-head"><span class="num">3</span><h2>쇼츠에 쓸 내용 확인</h2><small>생성 전 확인</small></div>
      <div class="mk-body"><div class="mk-preview">${cover ? `<img class="mk-photo" src="${esc(cover.src)}" alt="${esc(cover.caption || "대표 사진")}">` : `<div class="mk-photo empty">사진</div>`}<div><h3>${esc(next.topic || "이번 글")}</h3><p>${esc(cover?.caption || "선택한 사진과 글 내용으로 15초 쇼츠를 만들어요.")}</p><div class="tags"><span class="tag">사진 ${next.photos.length}장</span><span class="tag">9:16</span><span class="tag">15초</span><span class="tag">이번 글에 쓴 자료</span></div></div></div></div>
    </div>
    <div class="mk-card">
      <div class="mk-head"><span class="num">4</span><h2>15초 쇼츠 만들기</h2><small>선택</small></div>
      <div class="mk-body">
        ${demo ? `<div class="guide"><b>예시 가게는 준비된 샘플만 보여요.</b></div>` : `<div class="guide"><b>쇼츠 생성 → 남은 쇼츠에서 1편 사용</b> 만들지 않으려면 아래 ‘쇼츠 건너뛰기’를 누르세요.</div>`}
        ${guestShop() && guestShortsNote ? `<p class="small" role="status">${esc(guestShortsNote)}</p>${shortsPoints && shortsPoints.balance < pointCost ? `<button class="btn sm" data-act="guestShortsSignup">가입하기</button>` : ""}` : ""}
        ${pointsApply() && !guestShop() ? `<div class="points points-equation" aria-label="남은 쇼츠">
          <div><span>남은 쇼츠</span><b>${shortsPoints ? `${shortsLeft(shortsPoints.balance, pointCost)}편` : "확인 중"}</b></div>
          <span class="points-op">−</span>
          <div><span>쇼츠 생성</span><b>1편</b></div>
          <span class="points-op">=</span>
          <div><span>생성 후 남은 쇼츠</span><b>${shortsPoints ? `${Math.max(0, shortsLeft(shortsPoints.balance - pointCost, pointCost))}편` : "확인 중"}</b></div>
        </div>${shortsPointsLoading ? '<p class="xs" role="status">남은 쇼츠를 확인하고 있어요.</p>' : ""}${shortsPointsError ? `<p class="small" role="alert">${esc(shortsPointsError)}</p>` : ""}${shortsPoints && shortsPoints.balance < pointCost ? '<p class="small" role="alert">남은 쇼츠가 없어요.</p>' : ""}` : `<div class="points points-equation" aria-label="남은 쇼츠">
          <div><span>남은 쇼츠</span><b>${demo ? "시연" : "확인 중"}</b></div>
          <span class="points-op">−</span>
          <div><span>쇼츠 생성</span><b>1편</b></div>
          <span class="points-op">=</span>
          <div><span>생성 후 남은 쇼츠</span><b>차감 없음</b></div>
        </div>`}
        ${demo ? "" : `<p class="xs muted">완성 영상에는 AI로 만든 영상·목소리라는 표시가 들어가요.</p>`}
        ${demo ? "" : configLoading ? '<p class="xs" role="status">AI 연결을 확인하고 있어요.</p>' : configError ? `<p class="small" role="alert">${esc(configError)}</p><button class="btn sm" data-act="shortsConfig">연결 다시 확인</button>` : mode === "narration" && (!config?.speech || !config?.image) ? '<p class="small">OpenAI 이미지·음성 연결이 필요해요. Claude만 연결된 경우 원본 사진·음성 없이 만들기를 선택할 수 있어요.</p>' : ""}
        ${demo ? "" : mode === "video" && config && (!config.video || !config.speech || !selected?.configured) ? '<p class="small" role="alert">영상과 한국어 음성을 만들 연결이 필요해요. 연결 설정을 확인해 주세요.</p><button class="btn sm" data-act="shortsConfig">연결 다시 확인</button>' : ""}
        ${result && !busy && !error ? `<!-- 다시 생성 버튼 숨김: ${generateButton} -->` : generateButton}
        ${demo && result && !busy ? `<video class="shorts-output" controls playsinline src="${result.url}" aria-label="예시 15초 쇼츠"></video>` : ""}
        ${!demo && !config?.serverRender && !videoMimeType(true) ? '<p class="small">영상 생성은 최신 Chrome 또는 Safari에서 이용해 주세요.</p>' : ""}
        ${busy ? `<div class="stack" role="status"><b id="shortsStage">${esc(stage)}</b><progress id="shortsProgress" max="15" value="0" ${stage.startsWith("영상 합성") ? "" : "hidden"}></progress>${pendingResult && pendingResult === settlingResult ? "" : '<button class="btn sm" data-act="shortsCancel">만들기 취소</button>'}${background ? '<p class="xs muted">화면을 꺼도 서버에서 계속 만들어요. 돌아오면 완성된 영상을 확인할 수 있어요.</p>' : shortsScreenHeld() ? `<p class="xs muted">만드는 동안 화면이 꺼지지 않게 유지하고 있어요.</p>` : `<p class="banner warn" role="status"><b>만드는 동안 화면을 켜 두세요</b></p>`}</div>` : ""}
        ${error ? `<p class="small" role="alert">${esc(error)}</p>${error === EXAMPLE_SHORTS_NOTICE ? '<button class="btn dark" type="button" data-act="nav" data-v="signup">회원가입</button>' : ""}` : ""}
      </div>
    </div>
    ${(script || result) && !incomplete ? `<div class="mk-card">
      <div class="mk-head"><span class="num">5</span><h2>생성된 쇼츠 확인</h2><small>확인 후 다음 단계</small></div>
      <div class="mk-body">
        <div class="guide">쇼츠가 준비됐어요. 미리 확인한 뒤 그대로 사용하거나 다시 만들 수 있어요.</div>
        <div class="shorts-preview-column">
          ${result ? `<video class="shorts-output" controls playsinline src="${result.url}" aria-label="완성된 15초 ${MODE_LABELS[mode]}"></video>` : '<canvas id="shortsPreview" width="720" height="1280" aria-label="내레이션 쇼츠 미리보기"></canvas>'}
          ${result ? `<a class="btn primary" href="${result.url}" download="${esc(next.name.trim() || "홍보")}-${mode === "video" ? "영상쇼츠" : "내레이션쇼츠"}-15초.${result.extension}">${result.extension.toUpperCase()} 다운로드 ↓</a>
          ${result.storage === "saved" ? '<p class="small" role="status">내 자료함에 저장했어요. 다시 로그인해도 볼 수 있어요.</p>' : result.storage === "saving" ? '<p class="small" role="status">내 자료함에 영상을 저장하고 있어요. 완료될 때까지 화면을 열어두세요.</p>' : result.storage === "error" ? `<p class="small" role="alert">${esc(result.storageError || "영상을 보관하지 못했어요.")} 영상은 생성되었으니 다운로드로도 보관할 수 있어요.</p><button class="btn" data-act="shortsSave">자료함 저장 다시 시도</button>` : '<p class="xs muted">내용을 확인하고 새로고침 전에 파일을 저장해 주세요.</p>'}` : ""}
          <p class="xs muted">720 × 1280 · 장면별 확대·이동 · 문장별 자막${narrated ? " · AI 내레이션" : ""}<br>${mode === "video" ? `AI 생성 영상 원본 ${config?.videoResolution || "480p"} · 움직이는 세 장면을 합성합니다.` : "편집한 이미지 중심의 쇼츠입니다."}</p>
        </div>
        ${script && !busy && settingsOpen ? `<details class="shorts-editor media-advanced" ${editorOpen ? "open" : ""}><summary>대본·장면 확인 및 수정 (선택)</summary><div class="stack">
          <div class="shorts-title-fields"><label class="stack"><span class="lbl">고정 제목</span><input class="inp" data-shorts-title="title" maxlength="18" value="${esc(script.title)}" ${busy ? "disabled" : ""}></label><label class="stack"><span class="lbl">강조 문구</span><input class="inp" data-shorts-title="accent" maxlength="18" value="${esc(script.accent)}" ${busy ? "disabled" : ""}></label></div>
          <p class="xs muted">대본과 가격·시간을 확인해 주세요. 문장은 장면마다 36자 이하로 적어주세요. 장면 길이는 실제 음성에 맞춰 배분해 총 15초가 됩니다.</p>
          <ol class="shorts-scene-list">${script.scenes.map((s, i) => `<li><button class="shorts-thumb" data-act="shortsPreview" data-v="${i}" aria-label="${i + 1}번 장면 미리보기"><img src="${esc(assets[i]?.image || original(i).src)}" alt="${i + 1}번 장면"><span>${i + 1} / ${SHORTS_SCENES}</span></button><div class="stack"><label class="stack"><span class="xs muted">기준 사진</span><select class="inp small" data-shorts-photo="${i}" ${busy ? "disabled" : ""}>${next.photos.map((p, n) => `<option value="${n}" ${s.photoIndex === n ? "selected" : ""}>${n + 1}. ${esc(p.caption.slice(0, 50) || "등록한 사진")}</option>`).join("")}</select></label><label class="stack"><span class="lbl">${i + 1}. 내레이션·자막</span><textarea class="inp" rows="2" maxlength="36" data-shorts-line="${i}" ${busy ? "disabled" : ""}>${esc(s.narration)}</textarea></label>${mode === "video" || (useAiImages && AI_SLOTS.includes(i)) ? `<label class="stack"><span class="xs muted">${mode === "video" ? "영상 움직임" : "AI 이미지 연출"}</span><textarea class="inp small" rows="2" maxlength="260" data-shorts-visual="${i}" ${busy ? "disabled" : ""}>${esc(s.visual)}</textarea></label>` : '<span class="xs muted">등록한 원본 사진 사용</span>'}<span class="xs muted">${mode === "video" ? (assets[i]?.video ? "영상 준비됨" : assets[i]?.videoTicket ? "영상 접수됨" : "영상 대기") : assets[i]?.image ? "이미지 준비됨" : "이미지 대기"}${narrated ? (assets[i]?.audio ? " · 음성 준비됨" : " · 음성 대기") : " · 음성 없이"}</span>${mode === "video" && assets[i]?.videoFailed ? `<button class="btn sm" data-act="shortsRetryVideo" data-v="${i}">영상 새로 요청</button>` : ""}${assets[i]?.video ? `<video controls playsinline preload="metadata" src="${esc(assets[i]!.video!)}" aria-label="${i + 1}번 AI 장면"></video>` : ""}${assets[i]?.audio && narrated ? `<audio controls preload="metadata" src="${assets[i]!.audio}" aria-label="${i + 1}번 AI 내레이션 듣기"></audio>` : ""}</div></li>`).join("")}</ol>
          <p class="xs muted">수정한 뒤 위의 쇼츠 생성 버튼을 누르면 변경한 부분을 반영해 완성해요.</p>
        </div></details>` : ""}
      </div>
    </div>` : ""}
  </section>`;
}

async function refreshConfig(render: () => void) {
  if (configLoading) return;
  configLoading = true;
  configError = "";
  try {
    [status, config] = await Promise.all([getAiConfiguration(), getShortsConfiguration()]);
    if (mode === "video") provider = "openai";
    else if (provider === "off") provider = resolveAiProvider(status);
    if (!config.image) useAiImages = false;
    if (!config.speech && mode === "narration") narrated = false;
  } catch {
    configError = "쇼츠 AI 연결을 확인하지 못했어요. 다시 확인해 주세요.";
  } finally {
    configLoading = false;
    render();
  }
}

export function mountShortsStudio(render: () => void) {
  if (!brief) return;
  if (!exampleShop() && !status && !configLoading && !configError) void refreshConfig(render);
  if (pointsApply() && !shortsPoints && !shortsPointsLoading && !shortsPointsError) void refreshShortsPoints(render);
  if (pointsApply() && !job && !result && !pendingResult && !restoringCompletion && !completionRestoreError && restoredCompletionScope !== JSON.stringify(completionScope()))
    void restoreCompletion(render).catch(() => {});
  const token = version;
  const editor = document.querySelector<HTMLDetailsElement>(".shorts-editor");
  if (editor)
    editor.ontoggle = () => {
      if (editor.isConnected) editorOpen = editor.open;
    };
  document
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      "[data-shorts-title], [data-shorts-line], [data-shorts-visual], [data-shorts-photo]",
    )
    .forEach((el) => {
      el.onchange = () => {
        if (!script || job || pendingResult || savedJob(completionScope())) return;
        const title = el.dataset["shortsTitle"];
        if (title === "title" || title === "accent") script[title] = el.value;
        else if (el.dataset["shortsLine"] !== undefined) {
          const i = Number(el.dataset["shortsLine"]);
          script.scenes[i]!.narration = el.value;
          const old = assets[i];
          invalidateAudio(old || null);
        } else if (el.dataset["shortsPhoto"] !== undefined) {
          const i = Number(el.dataset["shortsPhoto"]);
          script.scenes[i]!.photoIndex = Number(el.value);
          invalidateImage(i);
        } else {
          const i = Number(el.dataset["shortsVisual"]);
          script.scenes[i]!.visual = el.value;
          invalidateImage(i);
        }
        clearResult();
        error = "";
        editorOpen = true;
        render();
      };
    });
  if (!script || result || stage.startsWith("영상 합성")) return;
  const canvas = document.querySelector<HTMLCanvasElement>("#shortsPreview");
  if (!canvas) return;
  const p = project();
  void Promise.all(p.assets.map((a) => loadMediaImage(a.image)))
    .then((images) => {
      if (token !== version || !canvas.isConnected) return;
      const timeline = shortsTimeline(Array(SHORTS_SCENES).fill(0));
      paintShortsFrame(
        canvas,
        p,
        images,
        timeline,
        previewIndex * (SHORTS_SECONDS / SHORTS_SCENES) + 1,
      );
    })
    .catch(() => {});
}

async function sourceImage(src: string) {
  const image = await loadMediaImage(src),
    canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

function waitForVideo(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(new DOMException("영상 만들기를 취소했어요.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

async function playExampleShorts(render: () => void, toast: (message: string) => void) {
  const token = ++version;
  const controller = new AbortController();
  job = controller;
  error = "";
  acknowledgedError = "";
  editorOpen = false;
  const current = () => token === version && !controller.signal.aborted;
  try {
    stage = "예시 쇼츠를 불러오고 있어요…";
    render();
    const response = await fetch(EXAMPLE_SHORTS_SAMPLE);
    if (!response.ok) throw new Error("missing");
    const blob = await response.blob();
    if (!blob.size) throw new Error("missing");
    if (!current() || !brief) return true;
    const file = blob.type.startsWith("video/") ? blob : new Blob([blob], { type: "video/mp4" });
    result = {
      url: URL.createObjectURL(file),
      extension: "mp4",
      blob: file,
      accountId: null,
      requestId: crypto.randomUUID(),
      title: `${brief.topic || brief.name || "예시"} · 샘플 쇼츠`,
      mode,
      sourceIds: brief.photos.map((photo) => photo.id),
      storage: "local",
    };
    toast("예시 쇼츠를 보여 드려요.");
  } catch {
    console.error(`예시 쇼츠 샘플 파일이 없어요: ${EXAMPLE_SHORTS_SAMPLE}`);
    if (current()) error = EXAMPLE_SHORTS_NOTICE;
  } finally {
    if (token === version) {
      job = null;
      if (!error) stage = "";
      render();
    }
  }
  return true;
}

export async function handleShortsAction(
  action: string,
  value: string,
  render: () => void,
  toast: (message: string) => void,
): Promise<boolean> {
  if (!action.startsWith("shorts")) return false;
  if (action === "shortsSave") {
    if (result) await saveShortsResult(result, render);
    return true;
  }
  if (action === "shortsCancel") {
    if (!pendingResult || pendingResult !== settlingResult) {
      job?.abort("shortsCancel");
      releaseShortsScreen();
    }
    return true;
  }
  if (action === "shortsRestore") {
    if (!job && brief) {
      await restoreCompletion(render).catch(() => {});
      render();
    }
    return true;
  }
  if (action === "shortsConfig") {
    if (!exampleShop()) await refreshConfig(render);
    return true;
  }
  if (action === "shortsSettings") {
    if (!job) settingsOpen = !settingsOpen;
    render();
    return true;
  }
  if (!brief || job) return true;
  if (pendingResult && !["shortsGenerate", "shortsMode", "shortsPreview"].includes(action)) {
    toast("완성된 영상의 완료 확인을 먼저 다시 시도해 주세요.");
    return true;
  }
  if (savedJob(completionScope()) && ["shortsProvider", "shortsStyle", "shortsImages", "shortsVoice", "shortsCaption", "shortsMusic", "shortsRetryVideo"].includes(action)) {
    toast("기존 서버 작업의 상태를 먼저 확인해 주세요. 이어서 만들면 같은 작업을 확인해요.");
    render();
    return true;
  }
  if (action === "shortsMode") {
    if ((value === "narration" || value === "video") && value !== mode && (status || exampleShop())) selectMode(value);
    render();
    return true;
  }
  if (action === "shortsRetryVideo") {
    const asset = assets[Number(value)];
    if (asset?.videoFailed) {
      delete asset.videoTicket;
      delete asset.videoRequestId;
      delete asset.videoFailed;
      error = "";
    }
    render();
    return true;
  }
  if (action === "shortsPreview") {
    previewIndex = Math.max(0, Math.min(SHORTS_SCENES - 1, Number(value) || 0));
    render();
    return true;
  }
  if (action === "shortsProvider") {
    if (mode === "video") return true;
    if (provider !== value && (exampleShop() || status?.providers.some((p) => p.id === value && p.configured))) {
      provider = value as AiProvider;
      script = null;
      releaseShortsVideos(assets);
      assets = [];
      clearResult();
      error = "";
    }
    render();
    return true;
  }
  if (action === "shortsStyle") {
    if (scriptStyle !== value && Object.hasOwn(SHORTS_SCRIPT_STYLES, value)) {
      scriptStyle = value as ShortsScriptStyle;
      script = null;
      releaseShortsVideos(assets);
      assets = [];
      clearResult();
      error = "";
    }
    render();
    return true;
  }
  if (action === "shortsImages") {
    if (mode === "video") return true;
    if (useAiImages !== (value === "ai")) {
      useAiImages = value === "ai";
      AI_SLOTS.forEach(invalidateImage);
      clearResult();
    }
    render();
    return true;
  }
  if (action === "shortsVoice") {
    if (mode === "video" && value === "none") return true;
    narrated = value !== "none";
    if (value === "marin" || value === "cedar") {
      if (voice !== value) assets = assets.map(invalidateAudio);
      voice = value;
    }
    clearResult();
    render();
    return true;
  }
  if (action === "shortsCaption") {
    if (captionPreset !== value && Object.hasOwn(SHORTS_CAPTIONS, value)) {
      captionPreset = value as ShortsCaptionPreset;
      if (!exampleShop()) {
        try { localStorage.setItem("mj-shorts-caption:" + flowKey(), captionPreset); } catch { /* optional */ }
      }
      clearResult();
      render();
    }
    return true;
  }
  if (action === "shortsMusic") {
    if (Object.hasOwn(MUSIC_LABELS, value)) music = value as VideoMusic;
    clearResult();
    render();
    return true;
  }
  const resumeOnly = action === "shortsResume";
  if (action !== "shortsGenerate" && !resumeOnly) return false;
  if (exampleShop()) return playExampleShorts(render, toast);
  const requestedVersion = version;
  const requestedOwner = shortsOwner();
  const requestedBrief = key;
  const requestedMode = mode;
  const recoveryOnly = !!completionRestoreError;
  try {
    await restoreCompletion(render);
  } catch {
    render();
    return true;
  }
  if (recoveryOnly || !brief || job || version !== requestedVersion || key !== requestedBrief || mode !== requestedMode || shortsOwner() !== requestedOwner) return true;
  const previousJob = savedJob(completionScope());
  if (resumeOnly && !previousJob) return true;
  if (!brief.photos.length && !pendingResult && !previousJob) {
    toast("사진을 1장 이상 골라 주세요");
    render();
    return true;
  }
  const currentBrief = brief,
    token = ++version,
    controller = new AbortController();
  const generationAccount = guestShop() ? null : mediaAccount();
  const generationOwner = shortsOwner();
  const billingRequired = pointsApply();
  const requestHeaders = aiRequestHeaders();
  const durableScope = completionScope();
  job = controller;
  error = "";
  acknowledgedError = "";
  editorOpen = false;
  let audio: AudioContext | undefined;
  const closeAudio = () => {
    if (audio && audio.state !== "closed") void audio.close().catch(() => {});
  };
  controller.signal.addEventListener("abort", closeAudio, { once: true });
  const current = () => token === version && !controller.signal.aborted && generationOwner === shortsOwner();
  const update = (message: string) => {
    if (!current()) return;
    stage = message;
    render();
  };
  const finish = async (completed: ShortsResult) => {
    if (!current() || completed.accountId !== generationAccount) return;
    settlingResult = completed;
    update("영상이 완성됐어요. 완료를 확인하고 있어요…");
    try {
      if (billingRequired) {
        if (!completed.completionPersisted) {
          await cacheShortsCompletion(durableScope, completed);
          completed.completionPersisted = true;
          forgetJob(durableScope, completed.requestId);
        }
        if (!current()) return;
        const charged = await chargeFinishedShorts({ data: { requestId: completed.requestId }, headers: requestHeaders });
        if (!charged.ok) throw new Error(charged.error || "완료를 확인하지 못했어요. 다시 시도해 주세요.");
        // The original artifact remains recoverable even if marking the acknowledgement fails.
        await markShortsCompletionSettled(durableScope, completed.requestId).catch(() => {});
      }
      if (current()) {
        if (result && result !== completed) URL.revokeObjectURL(result.url);
        result = completed;
        pendingResult = null;
        completionRequestId = "";
        toast("15초 홍보 쇼츠가 완성됐어요.");
      }
      // The completed file is still saved if navigation changed while settlement was in flight.
      if (completed.accountId && completed.accountId === mediaAccount())
        void saveShortsResult(completed, render);
    } finally {
      if (settlingResult === completed) settlingResult = null;
      if (!current() && completed !== result && completed !== pendingResult) URL.revokeObjectURL(completed.url);
    }
  };
  const downloadServerJob = async (receipt: BackgroundReceipt, start = false) => {
    const photos = [];
    if (start) {
      update("서버로 보낼 사진을 준비하고 있어요…");
      for (const photo of currentBrief.photos) {
        photos.push({ image: await sourceImage(photo.src), caption: photo.caption });
        if (!current()) return;
      }
    }
    const recording = await backgroundShorts({
      signal: controller.signal, headers: requestHeaders, receipt, scope: durableScope, resumeOnly,
      ...(start && provider !== "off" ? { input: {
        facts: facts(currentBrief), photos, storeInfo: currentBrief.storeInfo || "",
        provider, mode, style: scriptStyle, voice: narrated ? voice : "none" as const,
        music, captionPreset, useAiImages, ...(script ? { script } : {}),
      } } : {}),
      update(message) {
        if (!current()) return;
        background = true;
        releaseShortsScreen();
        if (stage !== message) update(message);
      },
    });
    if (!current()) return;
    if (durableScope.briefKey === receipt.sourceBriefKey) {
      releaseShortsVideos(assets);
      script = recording.script;
      assets = script.scenes.map(() => null);
    }
    pendingResult = {
      blob: recording.blob, extension: "mp4", url: URL.createObjectURL(recording.blob),
      accountId: generationAccount, sourceBriefKey: receipt.sourceBriefKey,
      requestId: receipt.id, title: receipt.title, mode, sourceIds: receipt.sourceIds, storage: "local",
    };
    await finish(pendingResult);
  };
  try {
    if (pendingResult) {
      await finish(pendingResult);
      return true;
    }
    if (previousJob) {
      completionRequestId = previousJob.id;
      update("서버에 보관한 작업을 확인하고 있어요…");
      await downloadServerJob(previousJob);
      return true;
    }
    if (provider === "off" || !status?.providers.some((p) => p.id === provider && p.configured))
      throw new Error("대본을 만들 ChatGPT 또는 Claude를 선택해 주세요.");
    if ((mode === "narration" && useAiImages && !config?.image) || (narrated && !config?.speech))
      throw new Error("선택한 이미지·내레이션의 OpenAI 연결을 확인해 주세요.");
    if (mode === "video" && (!config?.video || provider !== "openai"))
      throw new Error("영상과 ChatGPT 연결을 확인해 주세요.");
    if (pointsApply() && (!shortsPoints || shortsPoints.balance < (shortsPoints.cost || SHORTS_POINT_COST)))
      throw new Error("남은 쇼츠가 없어요.");
    // Preserve browser audio permission from this click across all AI requests.
    const serverRender = billingRequired && config?.serverRender;
    const preparingAudio = serverRender ? undefined : prepareShortsAudio();
    void holdShortsScreen(() => { if (current()) render(); });
    update("쇼츠 생성을 시작하고 있어요…");
    audio = await preparingAudio;
    if (!current()) return true;
    if (billingRequired) {
      completionRequestId ||= crypto.randomUUID();
      const started = await beginShortsCompletion({
            headers: requestHeaders,
        data: { requestId: completionRequestId, accountId: generationAccount },
        signal: controller.signal,
      });
      if (!current()) return true;
      if (!started.ok) throw new Error(started.error);
    }
    if (serverRender) {
      await downloadServerJob({
        id: completionRequestId, sourceBriefKey: durableScope.briefKey,
        title: `${currentBrief.topic || currentBrief.name || "홍보"} · ${MODE_LABELS[mode]}`,
        sourceIds: currentBrief.photos.map(photo => photo.id),
      }, true);
      return true;
    }
    if (!script) {
      update(`${PROVIDER_LABELS[provider]}로 대본과 세 장면을 구성하고 있어요…`);
      const result = await createAiSample(provider).json(
        shortsScriptPrompt(
          facts(currentBrief),
          currentBrief.photos.map((p) => p.caption),
          scriptStyle,
          mode,
          currentBrief.storeInfo,
        ),
        { task: "shortsScript", signal: controller.signal },
      );
      if (!current()) return true;
      const parsed = shortsScriptSchema.parse(result);
      if (parsed.scenes.some((s) => s.photoIndex >= currentBrief.photos.length))
        throw new Error("AI가 사진 순서를 잘못 골랐어요. 대본을 다시 구성해 주세요.");
      script = parsed;
      assets = Array.from({ length: SHORTS_SCENES }, () => null);
      previewIndex = 0;
    }
    if (!shortsScriptSchema.safeParse(script).success) {
      editorOpen = true;
      throw new Error("제목은 18자, 내레이션은 5~36자, 이미지 연출은 5~260자로 적어주세요.");
    }
    for (let i = 0; i < SHORTS_SCENES; i++) {
      controller.signal.throwIfAborted();
      const scene = script.scenes[i]!;
      if (!assets[i]?.image) {
        let image = original(i).src,
          ai = false;
        if (mode === "narration" && useAiImages && AI_SLOTS.includes(i)) {
          update(`${i + 1}/${SHORTS_SCENES} 장면 · AI 연출 이미지를 만들고 있어요…`);
          const reference = await sourceImage(image);
          controller.signal.throwIfAborted();
          const response = await requestShortsImage({
            headers: requestHeaders,
            data: { facts: facts(currentBrief), visual: scene.visual, image: reference },
            signal: controller.signal,
          });
          if (!current()) return true;
          if (!response.ok) throw new Error("쇼츠를 다 만들지 못했어요");
          image = response.value.image;
          ai = true;
        }
        assets[i] = { ...assets[i], image, ai };
      }
      if (mode === "video" && !assets[i]!.video) {
        const asset = assets[i]!;
        if (asset.videoFailed) throw new Error(`${i + 1}번 장면의 ‘영상 새로 요청’을 눌러주세요.`);
        if (!asset.videoTicket) {
          update(`${i + 1}/${SHORTS_SCENES} 장면 · 사진으로 움직이는 영상을 요청하고 있어요…`);
          const image = await sourceImage(asset.image);
          controller.signal.throwIfAborted();
          asset.videoRequestId ||= crypto.randomUUID();
          // Keep the receipt even if the user cancels while submission is in flight.
          const response = await requestShortsVideo({
            headers: requestHeaders,
            data: {
              requestId: asset.videoRequestId,
              facts: facts(currentBrief),
              visual: scene.visual,
              image,
            },
          });
          if (token !== version) return true;
          if (!response.ok) throw new Error(`${i + 1}번 영상: ${response.error}`);
          asset.videoTicket = response.value.ticket;
          controller.signal.throwIfAborted();
        }
        const deadline = Date.now() + 10 * 60_000;
        while (!asset.video && Date.now() < deadline) {
          controller.signal.throwIfAborted();
          const response = await checkShortsVideo({
            headers: requestHeaders,
            data: { ticket: asset.videoTicket },
            signal: controller.signal,
          });
          if (!current()) return true;
          if (!response.ok) throw new Error(`${i + 1}번 영상: ${response.error}`);
          if (response.value.state === "failed") {
            asset.videoFailed = true;
            editorOpen = true;
            throw new Error(`${i + 1}번 영상: ${response.value.error}`);
          }
          if (response.value.state === "ready") {
            update(`${i + 1}/${SHORTS_SCENES} 장면 · 완성된 영상을 가져오고 있어요…`);
            const video = await cacheShortsVideo(response.value.url, controller.signal);
            if (!current()) {
              URL.revokeObjectURL(video);
              return true;
            }
            asset.video = video;
            break;
          }
          update(
            `${i + 1}/${SHORTS_SCENES} 장면 · ${response.value.state === "queued" ? "영상 생성 대기 중" : "사진 속 움직임을 만들고 있어요"}…`,
          );
          await waitForVideo(4000, controller.signal);
        }
        if (!asset.video)
          throw new Error("영상 생성이 계속 진행 중이에요. 이어서 생성하면 기존 작업을 확인해요.");
      }
      if (narrated && !assets[i]!.audio) {
        update(`${i + 1}/${SHORTS_SCENES} 장면 · 한국어 내레이션을 만들고 있어요…`);
        const response = await requestShortsSpeech({
            headers: requestHeaders,
          data: { text: scene.narration, voice },
          signal: controller.signal,
        });
        if (!current()) return true;
        if (!response.ok) throw new Error(`${i + 1}번 음성: ${response.error}`);
        assets[i] = {
          ...assets[i]!,
          audio: response.value.audio,
          transcript: response.value.transcript,
        };
      }
      previewIndex = i;
      update(`${i + 1}/${SHORTS_SCENES} 장면 준비 완료`);
    }
    if (!ready()) throw new Error("일부 장면을 준비하지 못했어요. 다시 생성해 주세요.");
    update("영상 합성 중 · 0 / 15초");
    const recording = await recordReferenceShorts(project(), {
      signal: controller.signal,
      music,
      ...(audio ? { audioContext: audio } : {}),
      onProgress: (seconds, canvas) => {
        if (!current()) return;
        const preview = document.querySelector<HTMLCanvasElement>("#shortsPreview");
        preview?.getContext("2d")?.drawImage(canvas, 0, 0, 720, 1280);
        const label = document.getElementById("shortsStage");
        if (label) label.textContent = `영상 합성 중 · ${Math.floor(seconds)} / 15초`;
        const bar = document.querySelector<HTMLProgressElement>("#shortsProgress");
        if (bar) bar.value = seconds;
      },
    });
    if (!current()) return true;
    if (!recording.blob.size) throw new Error("영상 파일이 비어 있어요. 다시 만들어 주세요.");
    pendingResult = {
      url: URL.createObjectURL(recording.blob),
      extension: recording.extension,
      blob: recording.blob.type
        ? recording.blob
        : new Blob([recording.blob], {
            type: recording.extension === "mp4" ? "video/mp4" : "video/webm",
          }),
      accountId: generationAccount,
      sourceBriefKey: durableScope.briefKey,
      requestId: completionRequestId || crypto.randomUUID(),
      title: `${currentBrief.topic || currentBrief.name || "홍보"} · ${MODE_LABELS[mode]}`,
      mode,
      sourceIds: currentBrief.photos.map((photo) => photo.id),
      storage: "local",
    };
    await finish(pendingResult);
  } catch (e) {
    if (token === version)
      error = e instanceof CancellationUnconfirmed ? e.message : controller.signal.aborted
        ? "취소했어요. 준비된 자료는 그대로 두었어요."
        : e instanceof Error
          ? e.message
          : "쇼츠를 만들지 못했어요. 다시 시도해 주세요.";
  } finally {
    controller.signal.removeEventListener("abort", closeAudio);
    closeAudio();
    if (token === version) {
      releaseShortsScreen();
      background = false;
      job = null;
      if (!error) stage = "";
      render();
      if (pointsApply()) void refreshShortsPoints(render);
    }
  }
  return true;
}
