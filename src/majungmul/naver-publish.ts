import { ConnectorError, isNaverTerminal, NaverClient } from "@/lib/sns/naver-client";
import type { NaverJob, NaverPost, NaverStatus } from "@/lib/sns/naver-client";
import "./naver-publish.css";
import { NaverRemoteAuth } from "./naver-remote-auth";

type Draft = { title: string; text: string; photos: string[]; mediaError?: string };
type Context = { account: string; flow: object; getDraft: () => Draft };
type Receipt = { requestId: string; jobId?: string; signature: string };
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const storageKey = (account: string) => `mj-naver-receipt:${account}`;
function readReceipt(account: string): Receipt | null {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(account)) || "null");
  } catch {
    return null;
  }
}
async function signature(draft: Draft) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(draft)),
  );
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}
let current: NaverPanel | null = null;
export function mountNaverPublish(context: Context | null) {
  if (!context) {
    current?.detach();
    return;
  }
  if (!current || current.account !== context.account || current.flow !== context.flow) {
    current?.detach();
    current = new NaverPanel(context);
  }
  const host = document.getElementById("naver-publish-panel");
  if (host) current.mount(host);
}
export class NaverPanel {
  readonly account: string;
  readonly flow: object;
  private member: boolean;
  private client: NaverClient;
  private host: HTMLElement | null = null;
  private info: NaverStatus | null = null;
  private error = "";
  private username = "";
  private password = "";
  private remember = true;
  private loading = false;
  private sending = false;
  private resuming = false;
  private job: NaverJob | null = null;
  private receipt: Receipt | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private capacityTimer: ReturnType<typeof setTimeout> | null = null;
  private loaded = false;
  private authView: NaverRemoteAuth | null = null;
  constructor(
    private context: Context,
    client?: NaverClient,
  ) {
    this.account = context.account;
    this.flow = context.flow;
    this.member = context.account !== "guest";
    this.client = client || new NaverClient(this.member);
    this.receipt = readReceipt(this.account);
  }
  mount(host: HTMLElement) {
    this.host = host;
    this.draw();
    if (!this.loaded) {
      this.loaded = true;
      void this.load();
    } else if (this.job && !isNaverTerminal(this.job.status)) this.schedule();
  }
  detach() {
    this.authView?.stop();
    this.authView = null;
    this.host = null;
    this.password = "";
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.capacityTimer) clearTimeout(this.capacityTimer);
    this.capacityTimer = null;
  }
  private saveReceipt() {
    try {
      if (this.receipt)
        sessionStorage.setItem(storageKey(this.account), JSON.stringify(this.receipt));
      else sessionStorage.removeItem(storageKey(this.account));
    } catch {
      /* The connector still keeps its durable receipt. */
    }
  }
  private async load() {
    this.loading = true;
    this.error = "";
    this.draw();
    try {
      this.info = await this.client.status();
      if (this.receipt) {
        try {
          const job = await this.client.lookup(this.receipt.requestId);
          if (
            !isNaverTerminal(job.status) ||
            ["uncertain", "interrupted"].includes(job.status) ||
            this.receipt.signature === (await signature(this.context.getDraft()))
          ) {
            this.job = job;
            this.receipt.jobId = job.id;
            this.saveReceipt();
          } else {
            this.receipt = null;
            this.saveReceipt();
          }
        } catch (e) {
          // Losing a receipt must not silently enable a duplicate publication.
          this.error =
            e instanceof ConnectorError && e.status === 404
              ? "이전 발행 기록을 찾지 못했어요. 네이버에서 발행 여부를 확인한 후 ‘새 발행 준비’를 누르세요."
              : String((e as Error).message);
        }
      } else {
        this.job = this.info.jobs.find((j) => !isNaverTerminal(j.status)) || null;
      }
      if (this.job && !isNaverTerminal(this.job.status)) this.schedule();
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.loading = false;
      this.draw();
    }
  }
  private draw() {
    const host = this.host;
    if (!host || !host.isConnected) return;
    const remoteAuth =
      this.client.isRemote && this.job?.status === "needs_auth" && !this.job.cancelRequestedAt;
    if (!remoteAuth || this.authView?.jobId !== this.job?.id) {
      this.authView?.stop();
      this.authView = null;
    }
    const busy = this.sending || Boolean(this.job && !isNaverTerminal(this.job.status));
    const locked = busy || Boolean(this.receipt);
    const serverBusy = this.client.isRemote && this.info?.capacity?.busy && !busy;
    const draft = this.context.getDraft();
    const canStart =
      !this.loading &&
      !locked &&
      !serverBusy &&
      !draft.mediaError &&
      draft.title.trim() &&
      draft.text.trim();
    host.innerHTML = `<div class="stack naver-publish">
      <h2>네이버 블로그에 공개 발행</h2>
      <p class="small muted">블로그 제목·본문과 사진 ${draft.photos.length}장을 전체 공개로 올려요. 글 입력·사진 첨부·발행은 창 없이 백그라운드에서 진행해요.</p>
      ${draft.mediaError ? `<p class="banner info small" role="status">${escape(draft.mediaError)}</p>` : ""}
      ${draft.photos.length ? `<div class="sns-photo-preview" aria-label="네이버에 첨부할 이미지">${draft.photos.map((src, i) => `<img src="${escape(src)}" alt="발행 이미지 ${i + 1}">`).join("")}</div>` : ""}
      ${
        this.info?.saved
          ? `<div class="row between"><span class="chip good">저장된 네이버 계정: ${escape(this.info.username)}</span><button type="button" class="btn sm" data-naver="forget" ${busy ? "disabled" : ""}>연결 해제</button></div>`
          : `
        <div class="naver-login-fields">
          <label class="stack small">네이버 아이디<input class="inp" name="naver-username" autocomplete="off" autocapitalize="none" spellcheck="false" ${busy ? "disabled" : ""}></label>
          <label class="stack small">네이버 비밀번호<input class="inp" name="naver-password" type="password" autocomplete="off" ${busy ? "disabled" : ""}></label>
        </div>
        ${this.member ? `<label class="row small"><input name="naver-remember" type="checkbox" ${this.remember ? "checked" : ""} ${busy ? "disabled" : ""}> ${this.client.isRemote ? "서버" : "이 PC"}에 로그인 정보 암호화 저장</label>` : '<p class="xs muted">무료 사용자의 로그인 정보는 이번 발행에만 사용하고, 작업이 끝나면 로그인 창과 정보를 지워요.</p>'}
      `
      }
      ${this.loading ? '<p class="small" role="status">네이버 발행 연결을 확인하고 있어요…</p>' : ""}
      ${serverBusy ? '<div class="banner info" role="status">서버가 발행 작업을 처리하거나 정리하고 있어요. 완료되면 발행 버튼이 자동으로 활성화돼요.</div>' : ""}
      ${this.error ? `<div class="banner warn" role="alert">${escape(this.error)}</div><button type="button" class="btn sm" data-naver="check">연결·발행 상태 다시 확인</button>` : ""}
      ${this.job ? `<div data-naver-status class="banner ${this.job.status === "done" ? "good" : "info"}" role="status">${escape(this.job.message)}</div>${this.job.url ? `<a class="btn primary" href="${escape(this.job.url)}" target="_blank" rel="noopener noreferrer">발행된 글 보기</a>` : ""}${this.job.blogUrl && ["uncertain", "interrupted"].includes(this.job.status) ? `<a class="btn" href="${escape(this.job.blogUrl)}" target="_blank" rel="noopener noreferrer">블로그에서 발행 여부 확인</a>` : ""}` : ""}
      ${remoteAuth ? "<div data-naver-auth></div>" : ""}
      ${remoteAuth ? `<p class="small muted" data-naver-deadline>${this.authRemaining()}</p>` : ""}
      ${!locked ? `<button type="button" class="btn primary lg block" data-naver="publish" ${canStart ? "" : "disabled"}>네이버 블로그에 공개 발행</button>` : ""}
      ${this.job?.status === "needs_attention" ? `<button type="button" class="btn primary" data-naver="retry" ${this.resuming ? "disabled" : ""}>다시 확인하고 발행</button>` : ""}
      ${busy && this.job && this.job.status !== "publishing" ? `<button type="button" class="btn" data-naver="cancel" ${this.job.cancelRequestedAt ? "disabled" : ""}>${this.job.cancelRequestedAt ? "작업 정리 중…" : "발행 취소"}</button>` : ""}
      ${this.receipt && !busy ? `<button type="button" class="btn" data-naver="new">${["uncertain", "interrupted"].includes(this.job?.status || "") || !this.job ? "발행 여부 확인 후 새 발행 준비" : "새 발행 준비"}</button>` : ""}
      <p class="xs muted">${this.client.isRemote ? "서버에서 네이버에 발행해요. PC 실행기는 필요 없어요. 추가 인증이 나오면 이 화면에서 직접 완료해 주세요." : "이 PC의 SNS 실행기와 Chrome을 사용해요. 로그인·추가 인증이 필요할 때만 창이 열려요. 인증이 끝나면 창을 닫고 자동으로 발행해요."}</p>
    </div>`;
    if (remoteAuth && this.job) {
      this.authView ||= new NaverRemoteAuth(this.client, this.job.id);
      host.querySelector("[data-naver-auth]")?.append(this.authView.element);
    }
    const id = host.querySelector<HTMLInputElement>('[name="naver-username"]');
    const password = host.querySelector<HTMLInputElement>('[name="naver-password"]');
    if (id) {
      id.value = this.username;
      id.oninput = () => {
        this.username = id.value;
      };
    }
    if (password) {
      password.value = this.password;
      password.oninput = () => {
        this.password = password.value;
      };
    }
    const remember = host.querySelector<HTMLInputElement>('[name="naver-remember"]');
    if (remember)
      remember.onchange = () => {
        this.remember = remember.checked;
      };
    host.onclick = (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("[data-naver]");
      if (!button || button.disabled) return;
      event.preventDefault();
      void this.action(button.dataset["naver"] || "");
    };
    this.scheduleCapacity();
  }
  private authRemaining() {
    if (!this.job?.deadlineAt)
      return "인증은 5분 안에 완료해 주세요. 시간이 지나면 작업이 자동 종료돼요.";
    const seconds = Math.max(0, Math.ceil((this.job.deadlineAt - Date.now()) / 1000));
    return `인증 대기 ${Math.floor(seconds / 60)}분 ${seconds % 60}초 남음 · 시간이 지나면 작업이 자동 종료돼요.`;
  }
  private scheduleCapacity() {
    if (this.capacityTimer) clearTimeout(this.capacityTimer);
    this.capacityTimer = null;
    if (
      !this.host ||
      !this.client.isRemote ||
      !this.info?.capacity?.busy ||
      (this.job && !isNaverTerminal(this.job.status))
    )
      return;
    this.capacityTimer = setTimeout(async () => {
      if (!this.host) return;
      try {
        this.info = await this.client.status();
        const active = this.info.jobs.find((job) => !isNaverTerminal(job.status));
        if (active) {
          this.job = active;
          this.schedule();
        }
        if (!this.info.capacity?.busy || active || this.error) {
          this.error = "";
          this.draw();
        }
      } catch (error) {
        if (this.error !== (error as Error).message) {
          this.error = (error as Error).message;
          this.draw();
        }
      } finally {
        this.scheduleCapacity();
      }
    }, 3000);
  }
  private async action(action: string) {
    if (action === "publish") {
      await this.publish();
      return;
    }
    try {
      if (action === "retry" && this.job && !this.resuming) {
        this.resuming = true;
        this.error = "";
        this.draw();
        try {
          this.job = await this.client.retry(this.job.id);
        } finally {
          this.resuming = false;
          this.schedule();
        }
      }
      if (action === "check") {
        await this.load();
        return;
      }
      if (action === "cancel" && this.job) {
        this.job = await this.client.cancel(this.job.id);
        this.error = "취소 요청을 보냈어요. 잠시 기다려 주세요.";
        this.schedule();
      }
      if (action === "forget") {
        await this.client.forget();
        this.info = null;
        this.username = "";
        this.password = "";
        await this.load();
      }
      if (action === "new") {
        this.job = null;
        this.receipt = null;
        this.error = "";
        this.saveReceipt();
        await this.load();
      }
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.draw();
  }
  private async publish() {
    if (this.sending || this.receipt || (this.job && !isNaverTerminal(this.job.status))) return;
    this.sending = true;
    this.error = "";
    // Read the latest editor values through getDraft before creating the request.
    const draft = this.context.getDraft();
    const login = { username: this.username.trim(), password: this.password };
    this.draw();
    let sent = false;
    try {
      if (draft.mediaError) throw new Error(draft.mediaError);
      this.info = await this.client.status();
      if (this.client.isRemote && this.info.capacity?.busy)
        throw new Error(
          "서버가 발행 작업을 처리하고 있어요. 작업이 끝나면 발행 버튼이 다시 활성화돼요.",
        );
      if (!this.info.saved && (!login.username || !login.password))
        throw new Error("네이버 아이디와 비밀번호를 입력해 주세요.");
      const requestId = crypto.randomUUID();
      this.receipt = { requestId, signature: await signature(draft) };
      this.saveReceipt();
      const post: NaverPost = {
        ...draft,
        requestId,
        visibility: "public",
        remember: this.member && this.remember,
        ...(!this.info.saved ? { credentials: login } : {}),
      };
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
          this.receipt.jobId = this.job.id;
          this.saveReceipt();
          this.schedule();
        } catch {
          this.error =
            "발행 요청의 응답을 받지 못했어요. ‘연결·발행 상태 다시 확인’으로 확인해 주세요. 같은 글은 자동으로 다시 보내지 않아요.";
        }
      } else {
        this.receipt = null;
        this.saveReceipt();
      }
    } finally {
      login.password = "";
      this.password = "";
      this.sending = false;
      this.draw();
    }
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    if (!this.host || !this.job || isNaverTerminal(this.job.status)) return;
    this.timer = setTimeout(
      () => {
        void this.poll();
      },
      this.error ? 3000 : 1500,
    );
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
      retryRead =
        this.client.isRemote && e instanceof ConnectorError && (e.status === 0 || e.status >= 500);
    }
    // Keep the mobile keyboard, focus and partially typed OTP while polling.
    if (
      (!this.error || retryRead) &&
      this.job.status === "needs_auth" &&
      !this.job.cancelRequestedAt &&
      this.authView?.element.isConnected
    ) {
      this.authView.showConnectionError(this.error);
      const message = this.host?.querySelector("[data-naver-status]");
      if (message) message.textContent = this.job.message;
      const countdown = this.host?.querySelector("[data-naver-deadline]");
      if (countdown) countdown.textContent = this.authRemaining();
    } else this.draw();
    if (!this.error || retryRead) this.schedule();
  }
}
