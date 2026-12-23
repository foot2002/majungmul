import {
  OfficialClient,
  OfficialError,
  type OfficialPlatform,
  type OfficialJob,
  type OfficialPost,
  type OfficialStatus,
} from "@/lib/sns/official-client";
import { awaitOfficialPopup, reserveOfficialPopup } from "@/lib/sns/official-oauth-popup";
import { completedShorts } from "./shorts-studio";
import { threadsTextLength } from "@/lib/sns/text-length";
import { isOfficialVideo } from "@/lib/sns/official-video";
import {
  cacheOfficialVideo,
  readOfficialVideo,
  type OfficialMediaEntry,
  type OfficialMediaScope,
} from "@/lib/sns/official-media-cache";
import "./naver-publish.css";
export type OfficialContext = {
  account: string;
  expectedUserId?: string;
  isCurrent?: () => boolean;
  flow: object;
  getDraft: (platform: OfficialPlatform) => {
    title: string;
    text: string;
    photos: string[];
    mediaError?: string;
  };
  getVideo?: () => Blob | null;
  validateDraft?: (platform: OfficialPlatform, draft: { title: string; text: string }) => boolean;
  videoSourceKey?: () => string;
  persist: () => Promise<unknown> | void;
  mediaLabel?: () => string;
  onJob?: (platform: OfficialPlatform, job: OfficialJob) => void;
  onSelect?: (platform: OfficialPlatform) => void;
  onConnection?: (platform: OfficialPlatform, status: OfficialStatus) => void;
  onConnectionUnknown?: (platform: OfficialPlatform) => void;
  onMediaReady?: () => void;
  manageOnly?: boolean;
  example?: boolean;
};
type Receipt = {
  requestId: string;
  jobId?: string;
  job?: OfficialJob;
  draft?: { title: string; text: string };
};
type MediaChoice = {
  mode: "photos" | "generated" | "file" | "text";
  madeForKids: string;
  alteredContent: string;
  file?: OfficialMediaEntry;
};
type MediaCache = {
  flowId: string;
  generated?: OfficialMediaEntry;
  platforms: Partial<Record<OfficialPlatform, MediaChoice>>;
};
type Flow = {
  officialReceipts?: Partial<Record<OfficialPlatform, Receipt>>;
  officialMediaCache?: MediaCache;
  officialSubmitting?: boolean;
};
type Prepared = {
  title: string;
  text: string;
  blobs: Blob[];
  madeForKids?: boolean;
  alteredContent?: boolean;
};
const LABELS = {
  instagram: "인스타그램",
  threads: "스레드",
  facebook: "페이스북 페이지",
  youtube: "유튜브",
};
const LIMITS = { instagram: 2200, threads: 500, facebook: 5000, youtube: 5000 };
const textLength = (platform: OfficialPlatform, text: string) =>
  platform === "threads" ? threadsTextLength(text.trim()) : [...text.trim()].length;
const STATE = {
  queued: "게시 대기",
  publishing: "게시 중",
  done: "게시 완료",
  failed: "게시 실패",
  uncertain: "게시 결과 확인 필요",
};
const esc = (value: string) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const safeUrl = (value?: string) => {
  try {
    const url = new URL(value || "");
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
};
let current: OfficialContext | null = null;
let flowActive = false;
const panels = new Map<OfficialPlatform, OfficialPanel>();
let batch: symbol | null = null;
export function resetOfficialPublish() {
  for (const panel of panels.values()) panel.invalidate();
  panels.clear();
  current = null;
  flowActive = false;
  batch = null;
  linkCache = null;
}
export type OfficialVideoAvailability = "pending" | "ready" | "unavailable";
/** Keep a saved selection while restoring; never reuse a different owner's/draft's panel. */
export function officialVideoAvailability(platform: OfficialPlatform, account: string, flow: Flow): OfficialVideoAvailability {
  const panel = panels.get(platform);
  if (current?.account === account && current.flow === flow && !current.manageOnly && panel)
    return panel.videoAvailability();
  const state = flow.officialMediaCache;
  const entry = state?.platforms[platform]?.mode === "file" ? state.platforms[platform]?.file : state?.generated;
  return entry ? "pending" : "unavailable";
}
export function preferOfficialMedia(platform: OfficialPlatform, mode: "photos" | "generated" | "file" | "text") {
  panels.get(platform)?.chooseMode(mode);
}
function getPanel(platform: OfficialPlatform) {
  if (!current || !flowActive) throw new Error("게시할 글을 먼저 열어 주세요.");
  let panel = panels.get(platform);
  if (!panel) {
    panel = new OfficialPanel(current, platform);
    panels.set(platform, panel);
  } else panel.updateContext(current);
  panel.beginPolling();
  return panel;
}
export function mountOfficialPublish(
  context: OfficialContext | null,
  platform: OfficialPlatform | null,
  hostId = "official-publish-panel",
) {
  for (const panel of panels.values()) panel.detach();
  flowActive = !!context;
  if (!context) return;
  if (current?.account !== context.account || current?.flow !== context.flow) {
    for (const panel of panels.values()) panel.invalidate();
    panels.clear();
  }
  current = context;
  if (!context.manageOnly) {
    for (const name of Object.keys((context.flow as Flow).officialReceipts || {}))
      if (Object.hasOwn(LABELS, name)) getPanel(name as OfficialPlatform);
  }
  for (const panel of panels.values()) {
    panel.updateContext(context);
    panel.beginPolling();
  }
  if (platform) {
    const host = document.getElementById(hostId);
    if (host) getPanel(platform).mount(host);
  }
  if (!context.manageOnly && !context.example)
    void getPanel("youtube").restoreVideoAvailability();
}
const answered = (value?: string) => value === "true" || value === "false";

/** YouTube cannot publish until both required answers are stored on the flow. */
export function youtubeAnswered(flow: {
  officialMediaCache?: { platforms?: { youtube?: { madeForKids?: string; alteredContent?: string } } };
} | null | undefined) {
  const choice = flow?.officialMediaCache?.platforms?.youtube;
  return answered(choice?.madeForKids) && answered(choice?.alteredContent);
}

export function savedOfficialMode(
  flow: { officialMediaCache?: { platforms?: Partial<Record<OfficialPlatform, { mode?: string }>> } } | null | undefined,
  platform: OfficialPlatform,
) {
  return flow?.officialMediaCache?.platforms?.[platform]?.mode || "";
}

const OFFICIAL_NAMES: OfficialPlatform[] = ["instagram", "threads", "facebook", "youtube"];
let linkCache: { account: string; at: number; links: Record<string, { configured: boolean; connected: boolean; error?: boolean }> } | null = null;

/** Live official-connection snapshot. Example mode does not call this. */
export async function officialLinkMap(member: boolean, account: string) {
  if (linkCache && linkCache.account === account && Date.now() - linkCache.at < 15000) return linkCache.links;
  const links: Record<string, { configured: boolean; connected: boolean; error?: boolean }> = {};
  await Promise.all(OFFICIAL_NAMES.map(async (platform) => {
    try {
      const info = await new OfficialClient(member, platform).status();
      links[platform] = { configured: !!info.configured, connected: !!info.connected };
    } catch {
      links[platform] = { configured: false, connected: false, error: true };
    }
  }));
  linkCache = { account, at: Date.now(), links };
  return links;
}

export async function publishOfficialSelected(platforms: OfficialPlatform[], beforePublish?: () => Promise<void>): Promise<void> {
  if (batch) throw new Error("선택한 SNS 게시를 확인하고 있어요.");
  const token = Symbol("official publish");
  batch = token;
  try {
    const selected = [...new Set(platforms)].map(getPanel);
    const prepared: Prepared[] = [];
    for (const panel of selected) prepared.push(await panel.prepare());
    await beforePublish?.();
    for (let index = 0; index < selected.length; index++)
      await selected[index]!.publish(prepared[index]);
  } finally {
    if (batch === token) batch = null;
  }
}

async function jpeg(source: string, platform: OfficialPlatform): Promise<Blob> {
  const url = new URL(source, window.location.href);
  if (!(
    url.protocol === "blob:" ||
    /^data:image\/(png|jpe?g|webp|gif);/i.test(source) ||
    (url.origin === window.location.origin && ["http:", "https:"].includes(url.protocol))
  ))
    throw new Error(
      "사진을 이 화면에 다시 불러온 뒤 게시해 주세요. 외부 사진 주소는 직접 전송하지 않아요.",
    );
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const value = new Image();
    value.onload = () => resolve(value);
    value.onerror = () =>
      reject(new Error("게시할 사진을 불러오지 못했어요. 사진을 다시 선택해 주세요."));
    value.src = source;
  });
  if (!image.naturalWidth || !image.naturalHeight)
    throw new Error("사진 크기를 확인하지 못했어요.");
  const width =
    platform === "instagram"
      ? Math.max(image.naturalWidth, image.naturalHeight * 0.8)
      : image.naturalWidth;
  const height =
    platform === "instagram"
      ? Math.max(image.naturalHeight, image.naturalWidth / 1.91)
      : image.naturalHeight;
  const scale = Math.min(1, 1440 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const paint = canvas.getContext("2d");
  if (!paint) throw new Error("사진 변환을 지원하지 않는 브라우저예요.");
  paint.fillStyle = "#fff";
  paint.fillRect(0, 0, canvas.width, canvas.height);
  const drawWidth = Math.round(image.naturalWidth * scale),
    drawHeight = Math.round(image.naturalHeight * scale);
  paint.drawImage(
    image,
    (canvas.width - drawWidth) / 2,
    (canvas.height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("사진을 JPEG로 변환하지 못했어요."))),
      "image/jpeg",
      0.9,
    ),
  );
}

export class OfficialPanel {
  private client: OfficialClient;
  private host: HTMLElement | null = null;
  private info: OfficialStatus | null = null;
  private receipt: Receipt | null;
  private job: OfficialJob | null;
  private loading = false;
  private sending = false;
  private disposed = false;
  private login: AbortController | null = null;
  private loadPromise: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private polling = false;
  private error = "";
  private mediaMode: "photos" | "generated" | "file" | "text";
  private file: File | null = null;
  private fileSourceKey = "";
  private fileExpiresAt = Infinity;
  private generated: Blob | null = null;
  private generatedSourceKey = "";
  private generatedExpiresAt = 0;
  private restoring: Promise<void> | null = null;
  private restoredKey = "";
  private settledMediaKey = "";
  private madeForKids = "";
  private alteredContent = "";
  private mediaReady: OfficialVideoAvailability | undefined;
  constructor(
    private context: OfficialContext,
    readonly platform: OfficialPlatform,
    client?: OfficialClient,
  ) {
    this.client = client || new OfficialClient(context.account !== "guest", platform, context.expectedUserId);
    this.receipt = (context.flow as Flow).officialReceipts?.[platform] || null;
    this.job = this.receipt?.job || null;
    this.mediaMode = platform === "youtube" ? "generated" : "photos";
    const choice = (context.flow as Flow).officialMediaCache?.platforms[platform];
    if (
      choice &&
      ["photos", "generated", "file", "text"].includes(choice.mode) &&
      !(platform === "youtube" && (choice.mode === "photos" || choice.mode === "text")) &&
      !(platform === "instagram" && choice.mode === "text")
    )
      this.mediaMode = choice.mode;
    this.madeForKids = ["true", "false"].includes(choice?.madeForKids || "")
      ? choice!.madeForKids
      : "";
    this.alteredContent = ["true", "false"].includes(choice?.alteredContent || "")
      ? choice!.alteredContent
      : "";
  }
  updateContext(context: OfficialContext) {
    this.context = context;
  }
  chooseMode(mode: "photos" | "generated" | "file" | "text") {
    if (this.platform === "youtube" && (mode === "photos" || mode === "text")) return;
    if (this.platform === "instagram" && mode === "text") return;
    this.mediaMode = mode;
    this.savePreferences();
    if (this.host) this.draw();
  }
  invalidate() {
    this.disposed = true;
    this.login?.abort();
    this.detach();
  }
  private previewOnly() {
    return !!this.context.example;
  }
  mount(host: HTMLElement) {
    this.host = host;
    this.draw();
    if (this.previewOnly()) return;
    this.polling = true;
    if (!this.info || (this.receipt && !this.job)) void this.load();
    else this.schedule();
  }
  detach() {
    if (this.host) this.host.onclick = null;
    this.host = null;
    this.polling = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  beginPolling() {
    if (this.disposed || this.previewOnly()) return;
    this.polling = true;
    if (this.receipt && !this.job) void this.load();
    else this.schedule();
  }
  private active() {
    if (this.disposed || this.context.isCurrent?.() === false)
      throw new Error("계정이나 글이 바뀌었어요. 현재 화면에서 다시 확인해 주세요.");
  }
  private sourceKey() {
    if (this.context.videoSourceKey) return this.context.videoSourceKey();
    const draft = this.context.getDraft("youtube");
    return JSON.stringify({ title: draft.title, photos: draft.photos });
  }
  private mediaCache(): MediaCache {
    const flow = this.context.flow as Flow;
    return (flow.officialMediaCache ||= { flowId: crypto.randomUUID(), platforms: {} });
  }
  private scope(): OfficialMediaScope {
    return {
      account: this.context.account,
      flowId: this.mediaCache().flowId,
      sourceKey: this.sourceKey(),
    };
  }
  private video() {
    return (
      (this.context.getVideo ? this.context.getVideo() : completedShorts()?.blob) ||
      (this.generatedSourceKey === this.sourceKey() && this.generatedExpiresAt > Date.now()
        ? this.generated
        : null)
    );
  }
  private localFile() {
    return this.fileSourceKey === this.sourceKey() && this.fileExpiresAt > Date.now()
      ? this.file
      : null;
  }
  videoAvailable() {
    if (this.disposed) return false;
    const blob = this.mediaMode === "generated" ? this.video() : this.mediaMode === "file" ? this.localFile() : null;
    return isOfficialVideo(blob);
  }
  videoAvailability(): OfficialVideoAvailability {
    if (this.disposed) return "unavailable";
    if (this.videoAvailable()) return "ready";
    const state = (this.context.flow as Flow).officialMediaCache;
    const entry = this.mediaMode === "file" ? state?.platforms[this.platform]?.file : this.mediaMode === "generated" ? state?.generated : null;
    return entry && this.settledMediaKey !== JSON.stringify(this.scope()) ? "pending" : "unavailable";
  }
  private notifyVideoAvailability() {
    const ready = this.videoAvailability();
    if (this.mediaReady !== ready) {
      this.mediaReady = ready;
      this.context.onMediaReady?.();
    }
  }
  async restoreVideoAvailability() {
    try {
      await this.restoreMedia();
      this.active();
    } catch (error) {
      if (this.disposed) return;
      this.error = (error as Error).message;
    }
    this.draw();
    this.notifyVideoAvailability();
  }
  private setInfo(info: OfficialStatus) {
    this.info = info;
    linkCache = null;
    this.context.onConnection?.(this.platform, info);
  }
  private savePreferences() {
    if (this.context.manageOnly) return;
    const state = this.mediaCache();
    state.platforms[this.platform] = {
      ...state.platforms[this.platform],
      mode: this.mediaMode,
      madeForKids: this.madeForKids,
      alteredContent: this.alteredContent,
    };
    this.notifyVideoAvailability();
  }
  private async restoreMedia() {
    const state = (this.context.flow as Flow).officialMediaCache;
    if (!state || this.context.manageOnly) return;
    const scope = this.scope(),
      key = JSON.stringify(scope);
    if (this.restoredKey === key) return this.restoring;
    this.restoredKey = key;
    this.restoring = (async () => {
      if (state.generated) {
        const blob = await readOfficialVideo(state.generated, scope);
        this.active();
        if (this.sourceKey() === scope.sourceKey) {
          this.generated = blob;
          this.generatedSourceKey = scope.sourceKey;
          this.generatedExpiresAt = state.generated.expiresAt;
        }
      }
      const entry = state.platforms[this.platform]?.file;
      if (entry && !this.localFile()) {
        const blob = await readOfficialVideo(entry, scope);
        this.active();
        if (blob && this.sourceKey() === scope.sourceKey && !this.localFile()) {
          this.file = new File([blob], entry.name || "보관한 영상.mp4", { type: blob.type });
          this.fileSourceKey = scope.sourceKey;
          this.fileExpiresAt = entry.expiresAt;
        }
      }
    })();
    try {
      await this.restoring;
    } catch (error) {
      this.restoredKey = "";
      throw error;
    } finally {
      // Older asynchronous reads must not change the readiness of a newer source.
      if (this.sourceKey() === scope.sourceKey) this.settledMediaKey = key;
    }
  }
  private async preserveMedia() {
    if (this.context.manageOnly) return;
    const related = [...new Set([this, ...panels.values()])].filter(
      (panel) =>
        !panel.disposed &&
        panel.context.account === this.context.account &&
        panel.context.flow === this.context.flow &&
        !panel.context.manageOnly,
    );
    for (const panel of related) {
      await panel.restoreMedia();
      panel.savePreferences();
    }
    const state = this.mediaCache(),
      scope = this.scope(),
      generated = this.video();
    const files = new Map<
      OfficialPlatform,
      { blob: Blob; name: string; scope: OfficialMediaScope }
    >();
    for (const panel of related) {
      const file = panel.localFile();
      if (file) files.set(panel.platform, { blob: file, name: file.name, scope: panel.scope() });
    }
    // Read all retained files before bounded cache cleanup can evict an older entry during a write.
    for (const name of Object.keys(state.platforms)) {
      const platform = name as OfficialPlatform,
        entry = state.platforms[platform]?.file;
      if (Object.hasOwn(LABELS, name) && entry && !files.has(platform)) {
        const blob = await readOfficialVideo(entry, scope);
        this.active();
        if (blob) files.set(platform, { blob, name: entry.name || "보관한 영상.mp4", scope });
      }
    }
    if (isOfficialVideo(generated)) {
      const entry = await cacheOfficialVideo(generated, scope, "완성된 쇼츠.mp4");
      this.active();
      state.generated = entry;
    }
    for (const [platform, file] of files) {
      const entry = await cacheOfficialVideo(file.blob, file.scope, file.name);
      this.active();
      state.platforms[platform]!.file = entry;
    }
  }
  private fail(error: unknown): never {
    const failure = error instanceof Error ? error : new Error("게시 상태를 확인해 주세요.");
    if (!this.disposed) {
      this.error = failure.message;
      this.draw();
      this.context.onSelect?.(this.platform);
    }
    throw failure;
  }
  private async persist() {
    this.active();
    if ((await this.context.persist()) === false)
      throw new Error("게시 기록을 저장하지 못했어요. 저장 상태를 확인한 뒤 다시 시도해 주세요.");
    this.active();
  }
  private writeReceipt() {
    this.active();
    const flow = this.context.flow as Flow;
    flow.officialReceipts ||= {};
    if (this.receipt) flow.officialReceipts[this.platform] = this.receipt;
    else delete flow.officialReceipts[this.platform];
  }
  private async accept(job: OfficialJob) {
    this.active();
    if (!job?.id || !Object.hasOwn(STATE, job.status))
      throw new Error("게시 응답을 확인하지 못했어요. 상태를 다시 확인해 주세요.");
    this.job =
      job.status === "done" && !safeUrl(job.url)
        ? {
            ...job,
            status: "uncertain",
            message: "게시물 링크를 확인하지 못했어요. SNS에서 게시 여부를 확인해 주세요.",
          }
        : job;
    this.receipt = {
      ...this.receipt,
      requestId: this.receipt?.requestId || job.requestId,
      jobId: job.id,
      job: this.job,
    };
    this.writeReceipt();
    await this.persist();
    this.context.onJob?.(this.platform, this.job);
    this.draw();
    this.schedule();
  }
  private async load() {
    if (this.loadPromise) return this.loadPromise;
    this.loading = true;
    this.error = "";
    this.draw();
    this.loadPromise = (async () => {
      try {
        await this.restoreMedia();
        const info = await this.client.status();
        this.active();
        this.setInfo(info);
        if (this.receipt) await this.accept(await this.client.lookup(this.receipt.requestId));
      } catch (error) {
        if (!this.disposed)
          this.error =
            this.receipt && error instanceof OfficialError && error.status === 404
              ? "이전 게시 기록을 찾지 못했어요. SNS에서 게시 여부를 확인해 주세요. 같은 요청은 자동으로 다시 보내지 않아요."
              : (error as Error).message;
      } finally {
        this.loading = false;
        this.loadPromise = null;
        this.draw();
        this.schedule();
      }
    })();
    return this.loadPromise;
  }
  async prepare(): Promise<Prepared> {
    try {
      this.active();
      if (this.context.manageOnly) throw new Error("게시할 글을 먼저 열어 주세요.");
      if (this.receipt) throw new Error("기존 게시 요청이 있어요. 먼저 게시 상태를 확인해 주세요.");
      await this.loadPromise;
      await this.restoreMedia();
      const info = await this.client.status();
      this.active();
      this.setInfo(info);
      if (!info.configured) throw new Error("지금은 이 채널 연결을 준비 중이에요.");
      if (!info.connected) throw new Error(`${LABELS[this.platform]} 계정을 먼저 연결해 주세요.`);
      if (
        !info.selectedAccountId ||
        !info.accounts.some((item) => item.id === info.selectedAccountId)
      )
        throw new Error("게시할 계정·페이지·채널을 선택해 주세요.");
      const draft = this.context.getDraft(this.platform);
      if (!draft.text.trim() || textLength(this.platform, draft.text) > LIMITS[this.platform])
        throw new Error(`본문을 1~${LIMITS[this.platform]}자로 조정해 주세요.`);
      if (
        this.platform === "youtube" &&
        (!draft.title.trim() || [...draft.title.trim()].length > 100)
      )
        throw new Error("유튜브 제목을 1~100자로 조정해 주세요.");
      let blobs: Blob[];
      if (this.mediaMode === "text") {
        if (this.platform === "instagram" || this.platform === "youtube")
          throw new Error("이 채널은 사진이나 영상이 필요해요.");
        blobs = [];
      } else if (this.mediaMode === "photos") {
        if (draft.mediaError) throw new Error(draft.mediaError);
        if (draft.photos.length > 5) throw new Error("게시할 사진을 5장 이하로 선택해 주세요.");
        if (this.platform === "instagram" && !draft.photos.length)
          throw new Error("인스타그램에 게시할 사진이나 영상을 선택해 주세요.");
        blobs = await Promise.all(draft.photos.map((source) => jpeg(source, this.platform)));
      } else {
        const blob = this.mediaMode === "generated" ? this.video() : this.localFile();
        if (!blob) throw new Error("완성된 영상 또는 업로드할 MP4 영상 파일을 선택해 주세요.");
        if (!isOfficialVideo(blob))
          throw new Error("100MB 이하 MP4 영상을 선택해 주세요.");
        blobs = [blob];
      }
      if (this.platform === "youtube" && (!this.madeForKids || !this.alteredContent))
        throw new Error("아동용 여부와 AI 생성·변경 콘텐츠 여부를 모두 선택해 주세요.");
      this.active();
      this.error = "";
      this.draw();
      return {
        title: draft.title,
        text: draft.text,
        blobs,
        ...(this.platform === "youtube"
          ? {
              madeForKids: this.madeForKids === "true",
              alteredContent: this.alteredContent === "true",
            }
          : {}),
      };
    } catch (error) {
      return this.fail(error);
    }
  }
  async publish(prepared?: Prepared): Promise<void> {
    if (this.sending) throw new Error("게시 요청을 처리하고 있어요.");
    this.sending = true;
    this.draw();
    let submitted = false,
      createdReceipt = false;
    try {
      this.active();
      if (this.receipt) throw new Error("기존 게시 요청이 있어요. 먼저 게시 상태를 확인해 주세요.");
      const draft = prepared || (await this.prepare());
      if (this.context.validateDraft?.(this.platform, draft) === false)
        throw new Error("글을 확인한 뒤 다시 올려주세요.");
      const mediaIds: string[] = [];
      for (const blob of draft.blobs) {
        this.active();
        mediaIds.push((await this.client.upload(blob)).id);
      }
      this.active();
      const post: OfficialPost = {
        requestId: crypto.randomUUID(),
        title: draft.title,
        text: draft.text,
        mediaIds,
        ...(this.platform === "youtube"
          ? { madeForKids: draft.madeForKids!, alteredContent: draft.alteredContent! }
          : {}),
      };
      this.receipt = { requestId: post.requestId, draft: { title: post.title, text: post.text } };
      createdReceipt = true;
      this.writeReceipt();
      await this.persist();
      submitted = true;
      await this.accept(await this.client.publish(post));
    } catch (error) {
      if (this.disposed) throw error;
      // Once submitted, even a malformed/rejected response keeps the receipt. A status lookup is safe; repeating the write is not.
      if (submitted && this.receipt) {
        this.error =
          "게시 요청의 결과를 확인하지 못했어요. 상태를 다시 확인해 주세요. 같은 요청은 자동으로 다시 보내지 않아요.";
        try {
          await this.accept(await this.client.lookup(this.receipt.requestId));
        } catch {
          /* Keep the saved request for an explicit status check. */
        }
        if (!this.job) throw new Error(this.error);
      } else {
        if (createdReceipt && this.receipt && !this.job) {
          this.receipt = null;
          this.writeReceipt();
        }
        this.fail(error);
      }
    } finally {
      this.sending = false;
      this.draw();
      this.schedule();
    }
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (
      !this.polling ||
      this.disposed ||
      !this.job ||
      !["queued", "publishing"].includes(this.job.status)
    )
      return;
    this.timer = setTimeout(() => void this.poll(), 2000);
  }
  private async poll() {
    if (!this.job || !this.polling || this.disposed) return;
    try {
      await this.accept(await this.client.job(this.job.id));
      this.error = "";
    } catch (error) {
      if (!this.disposed) this.error = (error as Error).message;
    }
    this.draw();
    this.schedule();
  }
  private async connectAccount() {
    const popup = reserveOfficialPopup();
    const login = new AbortController();
    const close = () => popup?.close();
    this.login = login;
    login.signal.addEventListener("abort", close, { once: true });
    this.loading = true;
    this.error = "";
    try {
      this.draw();
      await this.preserveMedia();
      await this.persist();
      if (popup?.closed) throw new Error("공식 로그인 창을 닫았어요. 다시 연결해 주세요.");
      const { url, attempt } = await this.client.connect(!!popup);
      this.active();
      if (!safeUrl(url)) throw new Error("공식 로그인 주소를 확인하지 못했어요.");
      if (!popup || (await awaitOfficialPopup(popup, url, this.platform, attempt || "", login.signal)) === "redirect") {
        window.location.assign(url);
        return;
      }
      this.active();
      let info: OfficialStatus;
      try {
        info = await this.client.status(attempt);
      } catch (error) {
        this.active();
        this.info = null;
        linkCache = null;
        this.context.onConnectionUnknown?.(this.platform);
        throw error;
      }
      this.active();
      this.setInfo(info);
      if (!info.connected) throw new Error("계정 연결을 확인하지 못했어요. 연결 상태를 다시 확인해 주세요.");
    } finally {
      login.signal.removeEventListener("abort", close);
      close();
      this.login = null;
    }
  }
  private async action(action: string) {
    if (this.previewOnly()) {
      this.error = "예시 가게에서는 실제로 올라가지 않아요.";
      this.draw();
      return;
    }
    try {
      if (action === "publish") return await this.publish();
      if (action === "check") return await this.load();
      if (this.sending || this.loading) return;
      if (action === "connect") await this.connectAccount();
      if (action === "disconnect" && !this.receipt) {
        this.loading = true;
        this.draw();
        const info = await this.client.disconnect();
        this.active();
        this.setInfo(info);
      }
      if (action === "new" && ["done", "failed"].includes(this.job?.status || "")) {
        this.receipt = null;
        this.job = null;
        this.writeReceipt();
        await this.persist();
        this.error = "";
      }
    } catch (error) {
      if (!this.disposed) this.error = (error as Error).message;
    } finally {
      this.loading = false;
      this.draw();
    }
  }
  private drawSheet(host: HTMLElement) {
    const p = this.platform;
    const draft = this.context.getDraft(p);
    const locked = this.sending || this.loading || !!this.receipt || !!batch || !!(this.context.flow as Flow).officialSubmitting;
    const disabled = locked ? "disabled" : "";
    const info = this.info;
    const account = info?.accounts.find((item) => item.id === info.selectedAccountId);
    const mediaLabel = this.context.mediaLabel?.() || `사진 ${draft.photos.length}장`;
    const radio = (mode: "photos" | "generated" | "file" | "text", label: string, extra = "") => {
      const on = this.mediaMode === mode;
      return `<button type="button" role="radio" aria-checked="${on}" class="${on ? "is-on" : ""}" data-official="mode" data-v="${mode}" ${disabled}><i aria-hidden="true"></i><span>${label}</span>${extra}</button>`;
    };
    const thumbs =
      this.mediaMode === "photos" && draft.photos.length
        ? `<span class="mj-v2-choice-thumbs">${draft.photos
            .slice(0, 5)
            .map((src, index) => `<img src="${esc(src)}" alt="게시 사진 ${index + 1}">`)
            .join("")}</span>`
        : "";
    const photos = radio("photos", mediaLabel, thumbs);
    const generated = radio("generated", p === "youtube" ? "완성된 쇼츠" : "완성된 쇼츠 영상", p === "youtube" ? `<span class="mj-v2-hint">15초</span>` : "");
    const file = radio("file", "다른 MP4 영상 파일");
    const textOnly = p === "threads" || p === "facebook" ? radio("text", "사진 없이 글만") : "";
    const choices = p === "youtube" ? `${generated}${file}` : `${photos}${generated}${file}${textOnly}`;
    const yesNo = (name: "kids" | "altered", current: string) =>
      ["false", "true"]
        .map((value) => {
          const label = name === "kids" ? (value === "false" ? "아니요" : "예") : value === "true" ? "예" : "아니요";
          const on = current === value;
          return `<button type="button" role="radio" aria-checked="${on}" class="${on ? "is-on" : ""}" data-official="${name}" data-v="${value}" ${disabled}>${label}</button>`;
        })
        .join("");
    const link = this.job?.status === "done" ? safeUrl(this.job.url) : "";
    host.innerHTML = `<div class="mj-v2-sheet-body">
      ${
        this.previewOnly()
          ? `<p class="mj-v2-account"><b>예시 가게</b> <span>연결됨</span></p><p class="mj-v2-hint">예시 가게에서는 실제로 올라가지 않아요.</p>`
          : info?.connected
            ? `${p === "youtube"
              ? `<p class="mj-v2-account"><b>${esc(account?.name || "유튜브 채널")}</b> · 연결됨</p>`
              : `<label class="mj-v2-account">게시할 계정<select name="official-account" aria-label="게시할 계정" ${disabled}><option value="">선택해 주세요</option>${info.accounts.map((item) => `<option value="${esc(item.id)}" ${item.id === info.selectedAccountId ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select></label>`}
              <div class="row"><button type="button" class="mj-v2-quiet" data-official="connect" ${disabled}>${p === "youtube" ? "Google에서 채널 변경" : "다른 계정 연결"}</button><button type="button" class="mj-v2-quiet" data-official="disconnect" ${disabled}>연결 해제</button></div>`
            : `<button type="button" class="mj-v2-connect" data-official="connect" ${!info?.configured || locked ? "disabled" : ""}>${p === "youtube" ? "YouTube 연결" : "계정 연결"}</button>`
      }
      ${this.loading ? `<p class="mj-v2-hint" role="status">연결 상태를 확인하고 있어요…</p>` : ""}
      ${p === "youtube" ? `<p class="mj-v2-hint">처음 연결할 때 Google 공식 화면에서 권한을 승인해 주세요. 이곳에서 만든 영상을 연결한 내 채널에 올려요.</p>` : ""}
      ${this.context.account === "guest" && !this.previewOnly() ? `<p class="mj-v2-hint">무료 사용 연결은 이 브라우저에서 2시간 동안 유지돼요.</p>` : ""}
      ${info && !info.configured ? `<p class="mj-v2-hint">지금은 이 채널 연결을 준비 중이에요.</p>` : ""}
      <div class="mj-v2-card"><span class="mj-v2-card-head"><span>${p === "youtube" ? "올릴 영상" : "올릴 것"}</span></span>
        <div class="mj-v2-radio" role="radiogroup" aria-label="${p === "youtube" ? "올릴 영상" : "올릴 것"}">${choices}</div>
        ${this.mediaMode === "file" ? `<label class="mj-v2-label">MP4 · 100MB 이하<input class="mj-v2-input" type="file" name="official-video" accept="video/mp4,.mp4" ${disabled}></label><p class="mj-v2-hint">${this.file ? esc(this.file.name) : "영상 파일을 선택해 주세요."}</p>` : ""}
        ${p === "youtube" && !this.videoAvailable() ? `<p class="mj-v2-hint">${this.videoAvailability() === "pending" ? "영상을 불러오고 있어요." : "쇼츠를 완성하거나 100MB 이하 MP4 영상을 선택해 주세요."}</p>` : ""}
        ${this.mediaMode === "photos" && draft.mediaError ? `<p class="mj-v2-hint">${esc(draft.mediaError)}</p>` : ""}
      </div>
      ${
        p === "youtube"
          ? `<label class="mj-v2-label">제목<input class="mj-v2-input" data-draft="title" value="${esc(draft.title)}" maxlength="100" ${disabled}></label>
            <label class="mj-v2-label"><span>설명 <span data-count data-max="${LIMITS[p]}">${textLength(p, draft.text)} / ${LIMITS[p].toLocaleString("ko-KR")}자</span></span><textarea class="mj-v2-input" data-draft="body" rows="3" ${disabled}>${esc(draft.text)}</textarea></label>
            <div class="mj-v2-card" id="yt-questions">
              <p class="mj-v2-hint">유튜브가 올릴 때마다 꼭 묻는 질문이에요</p>
              <div role="radiogroup" aria-label="아동용 콘텐츠인가요?"><span>아동용 콘텐츠인가요?${this.madeForKids ? "" : ` <b class="is-warn">답해 주세요</b>`}</span><div class="mj-v2-yn">${yesNo("kids", this.madeForKids)}</div></div>
              <div role="radiogroup" aria-label="사실적으로 보이는 AI 생성·변경 콘텐츠인가요?"><span>사실적으로 보이는 AI 생성·변경 콘텐츠인가요?${this.alteredContent ? "" : ` <b class="is-warn">답해 주세요</b>`}</span><div class="mj-v2-yn">${yesNo("altered", this.alteredContent)}</div></div>
            </div>`
          : `<div class="mj-v2-card"><div class="mj-v2-card-head"><span>올릴 글</span><span>${textLength(p, draft.text).toLocaleString("ko-KR")} / ${LIMITS[p].toLocaleString("ko-KR")}자</span></div><p class="mj-v2-copy">${esc(draft.text)}</p></div>`
      }
      ${this.error ? `<p class="mj-v2-hint" role="alert">${esc(this.error)}</p>` : ""}
      ${this.job ? `<p role="status"><b>${STATE[this.job.status]}</b> ${esc(this.job.message)}</p>` : ""}
      ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">게시된 콘텐츠 보기</a>` : ""}
      <button type="button" class="mj-v2-quiet" data-act="v2SheetClose">채널 선택으로 돌아가기</button>
    </div>`;
    const accountSelect = host.querySelector<HTMLSelectElement>('[name="official-account"]');
    if (accountSelect)
      accountSelect.onchange = () => {
        if (!accountSelect.value || locked) return;
        this.loading = true;
        this.draw();
        void this.client
          .select(accountSelect.value)
          .then((next) => {
            this.active();
            this.setInfo(next);
            this.error = "";
          })
          .catch((error: Error) => {
            if (!this.disposed) this.error = error.message;
          })
          .finally(() => {
            this.loading = false;
            this.draw();
          });
      };
    const video = host.querySelector<HTMLInputElement>('[name="official-video"]');
    if (video)
      video.onchange = () => {
        this.file = video.files?.[0] || null;
        this.fileSourceKey = this.sourceKey();
        this.fileExpiresAt = Infinity;
        this.savePreferences();
        if (!this.file) delete this.mediaCache().platforms[this.platform]!.file;
        this.draw();
      };
    host.onclick = (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("[data-official]");
      if (!button || button.disabled) return;
      const kind = button.dataset["official"] || "";
      if (kind === "mode" && button.dataset["v"]) {
        const next = button.dataset["v"];
        if (next === "photos" || next === "generated" || next === "file" || next === "text") {
          this.mediaMode = next;
          this.savePreferences();
          this.draw();
        }
        return;
      }
      if ((kind === "kids" || kind === "altered") && button.dataset["v"]) {
        if (kind === "kids") this.madeForKids = button.dataset["v"];
        else this.alteredContent = button.dataset["v"];
        this.savePreferences();
        this.draw();
        return;
      }
      event.preventDefault();
      void this.action(kind);
    };
  }
  private draw() {
    const host = this.host;
    if (!host?.isConnected || this.disposed) return;
    if (host.dataset["sheet"] === "v2") {
      this.drawSheet(host);
      return;
    }
    const p = this.platform,
      draft = this.context.getDraft(p),
      locked = this.sending || this.loading || !!this.receipt;
    const disabled = locked ? "disabled" : "",
      info = this.info,
      management = this.context.manageOnly;
    const link = this.job?.status === "done" ? safeUrl(this.job.url) : "";
    host.innerHTML = `<div class="stack naver-publish">
      <h2>${LABELS[p]} ${management ? "공식 연결" : "게시"}</h2>
      <p class="small muted">공식 로그인으로 계정을 연결하고 선택한 계정에 공개 게시해요.</p>
      ${this.loading ? '<p role="status">SNS 연결을 확인하고 있어요…</p>' : ""}
      ${this.previewOnly() ? '<p class="banner info" role="status">예시 가게에서는 실제로 올라가지 않아요.</p>' : ""}
      ${info && !info.configured ? '<p class="banner info" role="status">지금은 이 채널 연결을 준비 중이에요.</p>' : ""}
      ${info?.message && info.configured ? `<p class="small muted">${esc(info.message)}</p>` : ""}
      ${
        info?.connected
          ? `<div class="row between"><span class="chip good">공식 계정 연결됨</span><button type="button" class="btn sm" data-official="connect" ${disabled}>${p === "youtube" ? "Google에서 채널 변경" : "다른 계정 연결"}</button><button type="button" class="btn sm" data-official="disconnect" ${disabled}>연결 해제</button></div>
        <label class="stack small">게시할 ${p === "facebook" ? "페이스북 페이지" : p === "youtube" ? "유튜브 채널" : "계정"}<select class="inp" name="official-account" ${disabled}><option value="">선택해 주세요</option>${info.accounts.map((item) => `<option value="${esc(item.id)}" ${item.id === info.selectedAccountId ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select></label>`
          : `<button type="button" class="btn primary" data-official="connect" ${this.previewOnly() ? "" : !info?.configured || locked ? "disabled" : ""}>${LABELS[p]} 공식 계정 연결</button>`
      }
      ${this.context.account === "guest" && !this.context.example ? '<p class="xs muted">무료 사용 연결은 이 브라우저에서 2시간 동안 유효해요.</p>' : ""}
      ${
        !management
          ? `${
              this.mediaMode === "photos" && draft.photos.length
                ? `<div class="sns-photo-preview" aria-label="SNS에 첨부할 이미지">${draft.photos
                    .slice(0, 5)
                    .map((src, index) => `<img src="${esc(src)}" alt="게시 사진 ${index + 1}">`)
                    .join("")}</div>`
                : ""
            }
        ${this.mediaMode === "photos" && draft.mediaError ? `<p class="banner warn">${esc(draft.mediaError)}</p>` : ""}
        <label class="stack small">게시할 사진·영상<select class="inp" name="official-mode" ${disabled}>
          ${p !== "youtube" ? `<option value="photos" ${this.mediaMode === "photos" ? "selected" : ""}>선택한 사진 ${draft.photos.length}장${p !== "instagram" ? " · 사진 없이 글만 가능" : ""}</option>` : ""}
          <option value="generated" ${this.mediaMode === "generated" ? "selected" : ""}>완성된 쇼츠 영상</option>
          <option value="file" ${this.mediaMode === "file" ? "selected" : ""}>다른 MP4 영상 파일</option></select></label>
        ${this.mediaMode === "file" ? `<label class="stack small">MP4 · 100MB 이하<input class="inp" type="file" name="official-video" accept="video/mp4,.mp4" ${disabled}></label><p class="xs muted">${this.file ? esc(this.file.name) : "영상 파일을 선택해 주세요."}</p>` : ""}
        ${this.mediaMode === "generated" ? `<p class="small muted">${this.video() ? "완성된 영상을 게시할 때 가져와요." : "쇼츠 탭에서 영상을 완성하거나 MP4 파일을 선택해 주세요."}</p>` : ""}
        ${p === "youtube" ? `<label class="stack small">아동용 콘텐츠인가요?<select class="inp" name="official-kids" ${disabled}><option value="">선택해 주세요</option><option value="false" ${this.madeForKids === "false" ? "selected" : ""}>아니요</option><option value="true" ${this.madeForKids === "true" ? "selected" : ""}>예</option></select></label><label class="stack small">사실적으로 보이는 AI 생성·변경 콘텐츠인가요?<select class="inp" name="official-altered" ${disabled}><option value="">선택해 주세요</option><option value="true" ${this.alteredContent === "true" ? "selected" : ""}>예</option><option value="false" ${this.alteredContent === "false" ? "selected" : ""}>아니요</option></select></label>` : ""}
        <p class="xs muted">본문 ${textLength(p, draft.text)}/${LIMITS[p]}자${p === "youtube" ? ` · 제목: ${esc(draft.title)}` : ""}</p>`
          : ""
      }
      ${this.error ? `<p class="banner warn" role="alert">${esc(this.error)}</p>` : ""}
      ${this.job ? `<div class="banner ${link ? "good" : "info"}" data-official-status data-status="${this.job.status}" role="status"><strong>${STATE[this.job.status]}</strong><p>${esc(this.job.message)}</p></div>` : ""}
      ${link ? `<a class="btn primary" data-official-link href="${esc(link)}" target="_blank" rel="noopener noreferrer">게시된 콘텐츠 보기</a>` : ""}
      ${this.receipt || this.error ? '<button type="button" class="btn" data-official="check">연결·게시 상태 다시 확인</button>' : ""}
      ${!management && !this.receipt ? `<button type="button" class="btn primary lg block" data-official="publish" ${this.previewOnly() ? "" : locked || !info?.configured || !info.connected || !info.selectedAccountId || (p === "youtube" && !this.videoAvailable()) ? "disabled" : ""}>${LABELS[p]}에 공개 게시</button>` : ""}
      ${!management && ["done", "failed"].includes(this.job?.status || "") ? `<button type="button" class="btn" data-official="new" ${this.sending ? "disabled" : ""}>게시 결과 확인 후 새 게시 준비</button>` : ""}
    </div>`;
    const bind = (name: string, callback: (element: HTMLInputElement) => void) => {
      const element = host.querySelector<HTMLInputElement>(`[name="official-${name}"]`);
      if (element) element.onchange = () => callback(element);
    };
    bind("account", (element) => {
      if (!element.value || locked) return;
      this.loading = true;
      this.draw();
      void this.client
        .select(element.value)
        .then((info) => {
          this.active();
          this.setInfo(info);
          this.error = "";
        })
        .catch((error: Error) => {
          if (!this.disposed) this.error = error.message;
        })
        .finally(() => {
          this.loading = false;
          this.draw();
        });
    });
    bind("mode", (element) => {
      this.mediaMode = element.value as "photos" | "generated" | "file";
      this.savePreferences();
      this.draw();
    });
    bind("kids", (element) => {
      this.madeForKids = element.value;
      this.savePreferences();
    });
    bind("altered", (element) => {
      this.alteredContent = element.value;
      this.savePreferences();
    });
    bind("video", (element) => {
      this.file = element.files?.[0] || null;
      this.fileSourceKey = this.sourceKey();
      this.fileExpiresAt = Infinity;
      this.savePreferences();
      if (!this.file) delete this.mediaCache().platforms[this.platform]!.file;
      this.draw();
    });
    host.onclick = (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("[data-official]");
      if (button && !button.disabled) {
        event.preventDefault();
        void this.action(button.dataset["official"]!);
      }
    };
  }
}
