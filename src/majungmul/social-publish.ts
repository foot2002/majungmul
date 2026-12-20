import {
  ConnectorError,
  isNaverTerminal,
  type NaverJob,
  type NaverStatus,
} from "@/lib/sns/naver-client";
import { SocialClient, type SocialPlatform, type SocialPost } from "@/lib/sns/social-client";
import { NaverRemoteAuth } from "./naver-remote-auth";
import { completedShorts } from "./shorts-studio";
import "./naver-publish.css";

const LABELS = {
  instagram: "인스타그램",
  threads: "스레드",
  facebook: "페이스북 가게 페이지",
  youtube: "유튜브 쇼츠",
};
const LIMITS = { instagram: 2200, threads: 500, facebook: 5000, youtube: 5000 };
const esc = (v: string) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
type Draft = { title: string; text: string; photos: string[]; mediaError?: string };
type Context = { platform: SocialPlatform; account: string; flow: object; getDraft: () => Draft };
type Receipt = { requestId: string; jobId?: string };
let panels = new Map<SocialPlatform, SocialPanel>();
let account = "",
  flow: object | null = null;
export function mountSocialPublish(context: Context | null) {
  for (const panel of panels.values()) panel.detach();
  if (!context) return;
  if (account !== context.account || flow !== context.flow) {
    panels.clear();
    account = context.account;
    flow = context.flow;
  }
  let panel = panels.get(context.platform);
  if (!panel) {
    panel = new SocialPanel(context);
    panels.set(context.platform, panel);
  }
  const host = document.getElementById("social-publish-panel");
  if (host) panel.mount(host);
}
export class SocialPanel {
  private client: SocialClient;
  private auth: NaverRemoteAuth | null = null;
  private host: HTMLElement | null = null;
  private info: NaverStatus | null = null;
  private job: NaverJob | null = null;
  private receipt: Receipt | null = null;
  private target = "";
  private remember = true;
  private publicAccount = false;
  private publicConfirmationMissing = false;
  private madeForKids = "";
  private alteredContent = "";
  private mediaMode: "photos" | "generated" | "file";
  private file: File | null = null;
  private loading = false;
  private sending = false;
  private loaded = false;
  private error = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private context: Context,
    client?: SocialClient,
  ) {
    this.client = client || new SocialClient(this.member, context.platform);
    this.mediaMode = context.platform === "youtube" ? "generated" : "photos";
    try {
      this.receipt = JSON.parse(sessionStorage.getItem(this.key) || "null");
    } catch {
      /* optional storage */
    }
  }
  private get member() {
    return this.context.account !== "guest";
  }
  private get platform() {
    return this.context.platform;
  }
  private get key() {
    return `mj-social-receipt:${this.context.account}:${this.platform}`;
  }
  private get busy() {
    return this.sending || Boolean(this.job && !isNaverTerminal(this.job.status));
  }
  mount(host: HTMLElement) {
    this.host = host;
    this.draw();
    if (!this.loaded) {
      this.loaded = true;
      void this.load();
    } else this.schedule();
  }
  detach() {
    this.host = null;
    this.auth?.stop();
    this.auth = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private saveReceipt() {
    try {
      if (this.receipt) sessionStorage.setItem(this.key, JSON.stringify(this.receipt));
      else sessionStorage.removeItem(this.key);
    } catch {
      /* Connector has a durable receipt. */
    }
  }
  private async load() {
    this.loading = true;
    this.error = "";
    this.draw();
    try {
      this.info = await this.client.status();
      if (this.info.saved) this.target = this.info.username;
      if (this.receipt) this.job = await this.client.lookup(this.receipt.requestId);
      else this.job = this.info.jobs.find((j) => !isNaverTerminal(j.status)) || null;
      this.schedule();
    } catch (e) {
      this.error =
        e instanceof ConnectorError && e.status === 404 && this.receipt
          ? "이전 게시 기록을 찾지 못했어요. 해당 SNS에서 게시 여부를 확인한 뒤 새 게시를 준비해 주세요."
          : (e as Error).message;
    } finally {
      this.loading = false;
      this.draw();
    }
  }
  private draw() {
    const host = this.host;
    if (!host?.isConnected) return;
    const p = this.platform,
      draft = this.context.getDraft(),
      locked = this.busy || Boolean(this.receipt);
    const targetLabel =
      p === "facebook"
        ? "게시할 가게 페이스북 페이지 주소"
        : p === "youtube"
          ? "게시할 YouTube Studio 채널 주소"
          : "게시할 계정 사용자 이름";
    const placeholder =
      p === "facebook"
        ? "https://www.facebook.com/가게페이지"
        : p === "youtube"
          ? "https://studio.youtube.com/channel/UC…"
          : "@가게아이디";
    const disabled = locked ? "disabled" : "";
    host.innerHTML = `<div class="stack naver-publish">
      <h2>${LABELS[p]}에 게시</h2>
      <p class="small muted">위 글과 사진·영상을 서버에서 게시해요. 로그인·추가 인증이 필요하면 이 페이지에 SNS 화면이 나타나요.</p>
      ${this.mediaMode === "photos" && draft.mediaError ? `<p class="banner info small" role="status">${esc(draft.mediaError)}</p>` : ""}
      ${this.mediaMode === "photos" && draft.photos.length ? `<div class="sns-photo-preview" aria-label="SNS에 첨부할 이미지">${draft.photos.map((src, i) => `<img src="${esc(src)}" alt="발행 이미지 ${i + 1}">`).join("")}</div>` : ""}
      ${this.info?.saved ? `<div class="row between"><span class="chip good">서버에 로그인 상태 저장됨</span><button class="btn sm" type="button" data-social="forget" ${disabled}>연결 해제</button></div>` : ""}
      <label class="stack small">${targetLabel}<input class="inp" name="social-target" value="${esc(this.target)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" ${this.info?.saved ? "disabled" : disabled}></label>
      ${p === "facebook" ? '<p class="xs muted">가게 페이지 주소를 입력해 주세요. 로그인한 개인 계정에 페이지 관리 권한이 있어야 하며, 가게 페이지로 전환된 상태를 확인한 뒤 게시해요.</p>' : ""}
      ${p === "youtube" ? '<p class="xs muted">YouTube Studio에 접속한 뒤 주소창의 /channel/UC… 주소를 복사해 주세요. 쇼츠 제목은 위 글의 제목 또는 주제를 사용해요.</p>' : ""}
      ${this.member ? `<label class="row small"><input type="checkbox" name="social-remember" ${this.remember ? "checked" : ""} ${disabled}> 서버에 로그인 상태 저장</label>` : '<p class="xs muted">무료 사용자는 이번 작업에만 로그인해요. 작업이 끝나면 서버의 로그인 상태를 지워요.</p>'}
      <details${p === "youtube" ? " open" : ""}><summary>${p === "youtube" ? "게시할 쇼츠 영상" : this.mediaMode === "photos" ? `위 글과 선택한 사진 ${draft.photos.length}장으로 게시 · 변경` : "영상으로 게시 · 변경"}</summary><label class="stack small">게시할 사진·영상<select class="inp" name="social-mode" ${disabled}>
        ${p !== "youtube" ? `<option value="photos" ${this.mediaMode === "photos" ? "selected" : ""}>선택한 사진 ${draft.photos.length}장${p === "threads" || p === "facebook" ? " (사진 없이 글만 가능)" : ""}</option>` : ""}
        <option value="generated" ${this.mediaMode === "generated" ? "selected" : ""}>현재 선택된 모드의 완성된 15초 영상</option>
        <option value="file" ${this.mediaMode === "file" ? "selected" : ""}>다른 영상 파일</option></select></label>
      ${this.mediaMode === "file" ? `<label class="stack small">MP4 / WebM · 100MB 이하 · 3분 이하<input class="inp" type="file" name="social-video" accept="video/mp4,video/webm" ${disabled}></label><p class="xs muted">${this.file ? esc(this.file.name) : "영상 파일을 선택해 주세요."}</p>` : ""}
      ${this.mediaMode === "generated" ? `<p class="small ${completedShorts() ? "muted" : ""}">${completedShorts() ? "완성된 15초 영상을 게시할 때 자동으로 가져와요." : "먼저 쇼츠 탭에서 15초 영상을 완성해 주세요. 또는 다른 영상 파일을 선택해 주세요."}</p>` : ""}
      </details>
      ${p === "youtube" ? `<div class="naver-login-fields"><label class="stack small">아동용 콘텐츠인가요?<select class="inp" name="social-kids" ${disabled}><option value="">선택해 주세요</option><option value="false" ${this.madeForKids === "false" ? "selected" : ""}>아니요</option><option value="true" ${this.madeForKids === "true" ? "selected" : ""}>예</option></select></label><label class="stack small">사실적으로 보이는 AI 생성·변경 콘텐츠인가요?<select class="inp" name="social-altered" ${disabled}><option value="">선택해 주세요</option><option value="true" ${this.alteredContent === "true" ? "selected" : ""}>예</option><option value="false" ${this.alteredContent === "false" ? "selected" : ""}>아니요</option></select></label></div>` : ""}
      <p class="xs muted">본문 ${[...draft.text.trim()].length}/${LIMITS[p]}자${p === "youtube" ? ` · 제목: ${esc(draft.title)}` : ""}</p>
      ${this.info?.capacity?.busy && !this.busy ? '<p class="small" role="status">서버가 다른 SNS 게시를 처리하고 있어요. 완료되면 게시 버튼이 활성화돼요.</p>' : ""}
      ${this.loading ? '<p role="status">서버 SNS 연결을 확인하고 있어요…</p>' : ""}
      ${this.error ? `<div class="banner warn" role="alert">${esc(this.error)}</div><button type="button" class="btn sm" data-social="check">연결·게시 상태 다시 확인</button>` : ""}
      ${this.job ? `<div data-social-status class="banner ${this.job.status === "done" ? "good" : "info"}" role="status">${esc(this.job.message)}</div>${this.job.url ? `<a class="btn primary" href="${esc(this.job.url)}" target="_blank" rel="noopener noreferrer">게시된 콘텐츠 보기</a>` : ""}` : ""}
      <div data-social-auth></div>
      ${
        p === "instagram" || p === "threads"
          ? `<div class="social-public-confirmation ${this.publicConfirmationMissing ? "banner warn" : ""}">
        <label class="small"><input type="checkbox" name="social-public" aria-describedby="social-public-help-${p}${this.publicConfirmationMissing ? ` social-public-error-${p}` : ""}" ${this.publicConfirmationMissing ? 'aria-invalid="true"' : ""} ${this.publicAccount ? "checked" : ""} ${disabled}> 게시할 계정이 공개 계정입니다</label>
        <p class="xs muted" id="social-public-help-${p}">이미 공개 계정이면 체크만 해 주세요. 계정 설정을 다시 바꿀 필요는 없어요.</p>
        ${this.publicConfirmationMissing ? `<p class="small" id="social-public-error-${p}" role="alert">위의 ‘게시할 계정이 공개 계정입니다’에 체크해 주세요.</p>` : ""}
      </div>`
          : ""
      }
      ${!locked ? `<button type="button" class="btn primary lg block" data-social="publish" ${this.loading || this.info?.capacity?.busy || (this.mediaMode === "photos" && draft.mediaError) ? "disabled" : ""}>${LABELS[p]}에 공개 게시</button>` : ""}
      ${this.job?.status === "needs_attention" ? '<button type="button" class="btn primary" data-social="retry">다시 확인하고 게시</button>' : ""}
      ${this.busy && this.job && this.job.status !== "publishing" ? '<button type="button" class="btn" data-social="cancel">게시 취소</button>' : ""}
      ${!this.busy && (this.receipt || this.job) ? '<button type="button" class="btn" data-social="new">게시 여부 확인 후 새 게시 준비</button>' : ""}
      <p class="xs muted">게시 작업은 서버에서 진행해요. 이 기기에 별도 프로그램을 실행할 필요가 없어요.</p>
    </div>`;
    if (this.job?.status === "needs_auth" && !this.job.cancelRequestedAt && this.client.isRemote) {
      if (!this.auth || this.auth.jobId !== this.job.id) {
        this.auth?.stop();
        this.auth = new NaverRemoteAuth(this.client, this.job.id, LABELS[p]);
      }
      this.auth.showConnectionError(this.error);
      host.querySelector("[data-social-auth]")!.append(this.auth.element);
    } else {
      this.auth?.stop();
      this.auth = null;
    }
    const bind = (name: string, onChange: (el: HTMLInputElement) => void) => {
      const el = host.querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (el) el.onchange = () => onChange(el);
    };
    const target = host.querySelector<HTMLInputElement>('[name="social-target"]');
    if (target)
      target.oninput = () => {
        this.target = target.value;
      };
    bind("social-remember", (el) => {
      this.remember = el.checked;
    });
    bind("social-public", (el) => {
      this.publicAccount = el.checked;
      if (this.publicConfirmationMissing && el.checked) {
        this.publicConfirmationMissing = false;
        this.draw();
        this.host?.querySelector<HTMLInputElement>('[name="social-public"]')?.focus();
      }
    });
    bind("social-kids", (el) => {
      this.madeForKids = el.value;
    });
    bind("social-altered", (el) => {
      this.alteredContent = el.value;
    });
    bind("social-mode", (el) => {
      this.mediaMode = el.value as "photos" | "generated" | "file";
      this.draw();
    });
    bind("social-video", (el) => {
      this.file = el.files?.[0] || null;
      this.draw();
    });
    host.onclick = (event) => {
      const b = (event.target as Element).closest<HTMLButtonElement>("[data-social]");
      if (b && !b.disabled) {
        event.preventDefault();
        void this.action(b.dataset["social"]!);
      }
    };
  }
  private async action(action: string) {
    try {
      if (action === "publish") return await this.publish();
      if (action === "check") return await this.load();
      if (action === "cancel" && this.job) {
        this.job = await this.client.cancel(this.job.id);
        this.schedule();
      }
      if (action === "retry" && this.job) {
        this.job = await this.client.retry(this.job.id);
        this.schedule();
      }
      if (action === "forget") {
        await this.client.forget();
        this.target = "";
        await this.load();
      }
      if (action === "new" && !this.busy) {
        this.job = null;
        this.receipt = null;
        this.saveReceipt();
        this.error = "";
        await this.load();
      }
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.draw();
  }
  private async publish() {
    if (this.busy || this.receipt) return;
    this.sending = true;
    this.error = "";
    this.publicConfirmationMissing = false;
    this.draw();
    let sent = false,
      mediaId: string | undefined;
    try {
      const draft = this.context.getDraft();
      if (this.mediaMode === "photos" && draft.mediaError) throw new Error(draft.mediaError);
      if (!this.target.trim()) throw new Error("게시할 계정·페이지·채널을 입력해 주세요.");
      if (!draft.text.trim() || [...draft.text.trim()].length > LIMITS[this.platform])
        throw new Error(`본문을 1~${LIMITS[this.platform]}자로 조정해 주세요.`);
      if (["instagram", "threads"].includes(this.platform) && !this.publicAccount) {
        this.publicConfirmationMissing = true;
        return;
      }
      if (this.platform === "youtube" && (!this.madeForKids || !this.alteredContent))
        throw new Error("아동용 여부와 AI 생성·변경 콘텐츠 여부를 선택해 주세요.");
      const blob =
        this.mediaMode === "generated"
          ? completedShorts()?.blob
          : this.mediaMode === "file"
            ? this.file
            : null;
      if (this.mediaMode !== "photos" && !blob)
        throw new Error("완성된 영상 또는 업로드할 영상 파일을 선택해 주세요.");
      if (blob && (blob.size > 100 * 1024 * 1024 || !/^video\/(mp4|webm)(;|$)/.test(blob.type)))
        throw new Error("100MB 이하 MP4 / WebM 영상을 선택해 주세요.");
      this.info = await this.client.status();
      if (this.info.capacity?.busy)
        throw new ConnectorError(
          "서버가 다른 SNS 게시를 처리하고 있어요. 완료되면 다시 게시해 주세요.",
          429,
        );
      if (blob) mediaId = (await this.client.upload(blob)).id;
      const post: SocialPost = {
        ...draft,
        photos: blob ? [] : draft.photos,
        requestId: crypto.randomUUID(),
        target: this.target.trim(),
        ...(mediaId ? { mediaId } : {}),
        visibility: "public",
        remember: this.member && this.remember,
        publicAccount: this.publicAccount,
        ...(this.platform === "youtube"
          ? {
              madeForKids: this.madeForKids === "true",
              alteredContent: this.alteredContent === "true",
            }
          : {}),
      };
      this.receipt = { requestId: post.requestId };
      this.saveReceipt();
      sent = true;
      this.job = await this.client.publish(post);
      this.receipt.jobId = this.job.id;
      this.saveReceipt();
      this.schedule();
    } catch (e) {
      this.error = (e as Error).message;
      if (
        sent &&
        this.receipt &&
        (!(e instanceof ConnectorError) || e.status === 0 || e.status >= 500)
      ) {
        try {
          this.job = await this.client.lookup(this.receipt.requestId);
          this.schedule();
        } catch {
          this.error =
            "게시 요청의 응답을 받지 못했어요. 연결·게시 상태를 다시 확인해 주세요. 같은 요청은 자동으로 다시 보내지 않아요.";
        }
      } else {
        this.receipt = null;
        this.saveReceipt();
        if (mediaId) await this.client.removeMedia(mediaId).catch(() => {});
      }
    } finally {
      this.sending = false;
      this.draw();
      if (this.publicConfirmationMissing)
        this.host?.querySelector<HTMLInputElement>('[name="social-public"]')?.focus();
      this.schedule();
    }
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    if (!this.host) return;
    if (!this.job || isNaverTerminal(this.job.status)) {
      if (this.info?.capacity?.busy) this.timer = setTimeout(() => void this.load(), 3000);
      return;
    }
    this.timer = setTimeout(() => {
      void this.poll();
    }, 1500);
  }
  private async poll() {
    if (!this.job) return;
    let retryRead = false;
    try {
      this.job = await this.client.job(this.job.id);
      this.error = "";
      if (isNaverTerminal(this.job.status)) this.info = await this.client.status();
    } catch (e) {
      this.error = (e as Error).message;
      retryRead = e instanceof ConnectorError && (e.status === 0 || e.status >= 500);
    }
    // Keep the same connected input element while polling so mobile keyboards,
    // partial passwords/OTP and screenshot gestures are not interrupted.
    if (
      (!this.error || retryRead) &&
      this.job.status === "needs_auth" &&
      !this.job.cancelRequestedAt &&
      this.auth?.jobId === this.job.id &&
      this.auth.element.isConnected
    ) {
      this.auth.showConnectionError(this.error);
      const message = this.host?.querySelector("[data-social-status]");
      if (message) message.textContent = this.job.message;
    } else this.draw();
    if (!this.error || retryRead) this.schedule();
  }
}
