import {
  ConnectorError,
  NaverClient,
  isNaverTerminal,
  type NaverJob,
  type NaverStatus,
} from "@/lib/sns/naver-client";
import { NaverRemoteAuth } from "./naver-remote-auth";
import { prepareNaverPhotos } from "./naver-mobile-share";
import "./naver-publish.css";

type Draft = { title: string; text: string; photos: string[]; mediaError?: string };
type Snapshot = { title: string; text: string };
type Receipt = { requestId: string; signature: string; draft: Snapshot; job?: NaverJob };
export type NaverChannelContext = {
  account: string;
  member: boolean;
  example?: boolean;
  manageOnly?: boolean;
  flow: { naverReceipt?: Receipt };
  getDraft: () => Draft;
  isCurrent: () => boolean;
  persist?: () => unknown | Promise<unknown>;
  onConnection?: (info: NaverStatus) => void;
  onConnected?: () => void;
  onJob?: (job: NaverJob, draft: Snapshot) => void;
  onAttention?: () => void;
};
export type NaverPrepared = {
  panel: NaverChannelPanel;
  signature: string;
  draft: Snapshot;
  photos: string[];
};
const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const connected = (info: NaverStatus | null) =>
  !!(info && (info.connected ?? info.saved) && (!info.expiresAt || info.expiresAt > Date.now()));
const uncertain = (error: unknown) =>
  !(error instanceof ConnectorError) || error.status === 0 || error.status >= 500;
const fingerprint = async (draft: Draft) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify([draft.title, draft.text, draft.photos])),
      ),
    ),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");

/** Download before submission; all selected photos are required. Oversized photos are resized without cropping. */
export async function prepareNaverImages(
  sources: string[],
  signal: AbortSignal,
): Promise<string[]> {
  const files = await prepareNaverPhotos(sources, signal);
  const result: string[] = [];
  for (const file of files) {
    if (signal.aborted) throw new Error("사진 준비를 취소했어요.");
    if (["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 2_000_000) {
      result.push(await dataUrl(file));
      continue;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          img.src = "";
          reject(new Error("사진을 읽는 시간이 초과됐어요."));
        }, 15000);
        img.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        img.onerror = () => {
          clearTimeout(timer);
          reject(new Error("사진 형식을 확인해 주세요."));
        };
        img.src = url;
      });
      if (signal.aborted) throw new Error("사진 준비를 취소했어요.");
      let size = 1600,
        output = "";
      while (size >= 600) {
        const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("사진을 준비하지 못했어요.");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        output = canvas.toDataURL("image/jpeg", 0.88);
        canvas.width = canvas.height = 0;
        if (output.startsWith("data:image/jpeg;base64,") && output.length < 2_600_000) break;
        size = Math.floor(size * 0.75);
      }
      if (!output.startsWith("data:image/jpeg;base64,") || output.length >= 2_600_000)
        throw new Error("사진 용량이 커서 준비하지 못했어요.");
      result.push(output);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return result;
}
function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("사진을 읽지 못했어요."));
    reader.readAsDataURL(blob);
  });
}

export class NaverChannelPanel {
  private host: HTMLElement | null = null;
  private info: NaverStatus | null = null;
  private linkJob: NaverJob | null = null;
  private linkRequest = "";
  private error = "";
  private busy = false;
  private dead = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private refreshing: Promise<void> | null = null;
  private auth: NaverRemoteAuth | null = null;
  private lastInfo = "";
  private lastJob = "";
  private attention = "";
  private preparation: AbortController | null = null;
  private client: NaverClient;
  constructor(
    readonly context: NaverChannelContext,
    client?: NaverClient,
  ) {
    this.client =
      client ||
      new NaverClient(
        context.member,
        true,
        "/api/sns/naver",
        true,
        context.member ? context.account.replace(/^member:/, "") : undefined,
      );
    if (!context.example)
      try {
        this.linkRequest = sessionStorage.getItem(this.connectionKey()) || "";
      } catch {
        /* Optional recovery. */
      }
  }
  private connectionKey() {
    return `mj-naver-connect:${this.context.account}`;
  }
  private alive() {
    return !this.dead && this.context.isCurrent();
  }
  private receipt() {
    return this.context.flow.naverReceipt;
  }
  private job() {
    return this.linkRequest ? this.linkJob : this.receipt()?.job || this.linkJob;
  }
  private pending() {
    const job = this.job();
    return !!this.linkRequest || (!!job && !isNaverTerminal(job.status));
  }
  private setLinkRequest(value: string) {
    this.linkRequest = value;
    try {
      if (value) sessionStorage.setItem(this.connectionKey(), value);
      else sessionStorage.removeItem(this.connectionKey());
    } catch {
      /* Server request IDs still deduplicate. */
    }
  }
  mount(host: HTMLElement | null) {
    this.host = host;
    if (!host) {
      this.auth?.stop();
      this.auth = null;
    }
    this.draw();
    if (!this.info && !this.context.example) void this.refresh();
    this.schedule();
  }
  dispose() {
    this.dead = true;
    this.host = null;
    this.auth?.stop();
    this.auth = null;
    this.preparation?.abort();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private setInfo(info: NaverStatus) {
    if (!this.alive()) return;
    this.info = info;
    const value = JSON.stringify([connected(info), info.saved, info.username, info.expiresAt]);
    if (value !== this.lastInfo) {
      this.lastInfo = value;
      this.context.onConnection?.(info);
    }
  }
  async refresh(): Promise<void> {
    if (!this.alive() || this.context.example) {
      this.draw();
      return;
    }
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const receiptRequest = this.receipt()?.requestId;
      try {
        this.setInfo(await this.client.status());
        if (!this.alive()) return;
        const receipt = this.receipt();
        if (this.linkRequest) {
          const requestId = this.linkRequest;
          try {
            await this.accept(await this.client.lookup(requestId), true, requestId);
          } catch (error) {
            if (
              error instanceof ConnectorError &&
              error.status === 404 &&
              this.linkRequest === requestId
            ) {
              this.setLinkRequest("");
              this.linkJob = null;
            } else throw error;
          }
        } else if (receipt)
          await this.accept(await this.client.lookup(receipt.requestId), false, receipt.requestId);
        if (this.alive()) this.error = "";
      } catch (error) {
        if (
          this.alive() &&
          error instanceof ConnectorError &&
          error.status === 404 &&
          this.receipt()
        )
          await this.missingPublication(receiptRequest);
        if (this.alive())
          this.error = this.receipt()
            ? "이전 발행 결과를 확인하지 못했어요. 네이버에서 확인한 뒤 상태 다시 확인을 눌러 주세요."
            : (error as Error).message;
      } finally {
        this.refreshing = null;
        if (this.alive()) {
          this.draw();
          this.schedule();
        }
      }
    })();
    return this.refreshing;
  }
  private async accept(job: NaverJob, linking: boolean, requestId: string) {
    if (!this.alive() || (linking ? this.linkRequest : this.receipt()?.requestId) !== requestId)
      return;
    if (linking) this.linkJob = job;
    else {
      const receipt = this.receipt();
      if (!receipt) return;
      // A connect job can never become a publication receipt, even after a stale/malformed response.
      if (job.kind === "connect")
        throw new Error("발행 작업의 종류가 맞지 않아요. 상태를 다시 확인해 주세요.");
      if (
        job.status === "done" &&
        !/^https:\/\/blog\.naver\.com\/[\w.-]+\/\d+$/.test(job.url || "")
      )
        job = {
          ...job,
          status: "uncertain",
          message: "게시된 글 주소를 확인하지 못했어요. 네이버에서 발행 여부를 확인해 주세요.",
        };
      receipt.job = job;
      const value = JSON.stringify(job);
      if (value !== this.lastJob) {
        this.lastJob = value;
        this.context.onJob?.(job, receipt.draft);
        void this.context.persist?.();
      }
    }
    if (isNaverTerminal(job.status) && linking) {
      this.setInfo(await this.client.status());
      if (!this.alive()) return;
      this.setLinkRequest("");
      if (job.status === "done" && connected(this.info)) this.context.onConnected?.();
    }
    if (!this.alive()) return;
    if (["needs_auth", "needs_attention", "uncertain", "interrupted"].includes(job.status)) {
      const key = `${job.id}:${job.status}`;
      if (this.attention !== key) {
        this.attention = key;
        this.context.onAttention?.();
      }
    } else this.attention = "";
    this.draw();
    this.schedule();
  }
  private async missingPublication(requestId?: string) {
    const receipt = this.receipt();
    if (!receipt || receipt.requestId !== requestId) return;
    await this.accept(
      {
        ...receipt.job,
        id: receipt.job?.id || "missing",
        requestId: receipt.requestId,
        kind: "publish",
        status: "interrupted",
        message:
          "이전 게시 작업을 찾지 못했어요. 네이버에서 발행 여부를 확인한 뒤 새 게시를 준비해 주세요.",
      },
      false,
      receipt.requestId,
    );
  }
  async poll() {
    const job = this.job();
    if (!this.alive()) return;
    // A terminal login job still needs a verified connection status before completion.
    if (this.linkRequest && (!job || isNaverTerminal(job.status))) {
      await this.refresh();
      return;
    }
    if (!job || isNaverTerminal(job.status)) return;
    const linking = job.kind === "connect",
      requestId = linking ? this.linkRequest : this.receipt()?.requestId;
    if (!requestId) return;
    try {
      await this.accept(await this.client.job(job.id), linking, requestId);
      if (this.alive()) this.error = "";
    } catch (error) {
      if (this.alive() && !linking && error instanceof ConnectorError && error.status === 404)
        await this.missingPublication(requestId);
      if (this.alive()) this.error = (error as Error).message;
    }
    if (this.alive()) {
      this.draw();
      this.schedule();
    }
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.alive() && this.pending())
      this.timer = setTimeout(() => void this.poll(), this.error ? 3000 : 1500);
  }
  async prepare(): Promise<NaverPrepared> {
    try {
      if (!this.alive()) throw new Error("작성 중인 계정과 글을 다시 확인해 주세요.");
      if (this.context.example) throw new Error("예시 가게에서는 실제로 올리지 않아요.");
      if (this.busy || this.pending())
        throw new Error("네이버 작업이 진행 중이에요. 완료 후 다시 확인해 주세요.");
      if (this.receipt())
        throw new Error(
          "이전 발행 결과를 먼저 확인해 주세요. 같은 글을 자동으로 다시 올리지 않아요.",
        );
      this.setInfo(await this.client.status());
      if (!this.alive()) throw new Error("계정이 바뀌었어요. 다시 확인해 주세요.");
      if (!connected(this.info)) throw new Error("네이버 계정을 먼저 연결해 주세요.");
      if (this.info?.capacity?.busy)
        throw new Error("다른 네이버 작업이 진행 중이에요. 잠시 후 다시 눌러 주세요.");
      const value = this.context.getDraft(),
        draft = { ...value, photos: [...value.photos] };
      if (draft.mediaError) throw new Error(draft.mediaError);
      if (
        !draft.title.trim() ||
        draft.title.trim().length > 100 ||
        !draft.text.trim() ||
        draft.text.trim().length > 50000
      )
        throw new Error("블로그 제목(100자 이하)과 본문을 확인해 주세요.");
      this.preparation?.abort();
      const controller = (this.preparation = new AbortController());
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const photos = await prepareNaverImages(draft.photos, controller.signal);
        if (!this.alive() || controller.signal.aborted) throw new Error("사진 준비가 취소됐어요.");
        return {
          panel: this,
          signature: await fingerprint(draft),
          draft: { title: draft.title, text: draft.text },
          photos,
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      if (this.alive()) {
        this.error = (error as Error).message;
        this.context.onAttention?.();
        this.draw();
      }
      throw error;
    }
  }
  async publish(prepared: NaverPrepared): Promise<void> {
    if (this.busy || this.receipt() || !this.alive())
      throw new Error("이전 발행 상태를 먼저 확인해 주세요.");
    if (prepared.panel !== this || this.context.example)
      throw new Error("현재 글의 게시 준비를 다시 확인해 주세요.");
    this.busy = true;
    this.error = "";
    this.draw();
    let sent = false;
    try {
      if (prepared.signature !== (await fingerprint(this.context.getDraft())))
        throw new Error("글이나 사진이 바뀌었어요. 다시 올리기를 눌러 주세요.");
      if (!this.alive()) return;
      const receipt: Receipt = {
        requestId: crypto.randomUUID(),
        signature: prepared.signature,
        draft: prepared.draft,
      };
      this.context.flow.naverReceipt = receipt;
      if ((await this.context.persist?.()) === false)
        throw new Error("발행 요청 기록을 저장하지 못했어요. 다시 확인해 주세요.");
      if (!this.alive()) return;
      sent = true;
      await this.accept(
        await this.client.publish({
          ...prepared.draft,
          photos: prepared.photos,
          requestId: receipt.requestId,
          visibility: "public",
          remember: this.context.member,
        }),
        false,
        receipt.requestId,
      );
    } catch (error) {
      if (!this.alive()) return;
      if (sent && uncertain(error) && this.receipt()) {
        const requestId = this.receipt()!.requestId;
        try {
          await this.accept(await this.client.lookup(requestId), false, requestId);
          return;
        } catch {
          this.error =
            "발행 결과를 아직 확인하지 못했어요. 상태 다시 확인으로 확인해 주세요. 자동으로 다시 올리지 않아요.";
        }
      } else {
        delete this.context.flow.naverReceipt;
        void this.context.persist?.();
        this.error = (error as Error).message;
      }
      this.context.onAttention?.();
      throw error;
    } finally {
      this.busy = false;
      if (this.alive()) {
        this.draw();
        this.schedule();
      }
    }
  }
  async connectAccount() {
    if (
      this.busy ||
      this.pending() ||
      this.context.example ||
      !this.alive() ||
      connected(this.info)
    )
      return;
    this.busy = true;
    this.error = "";
    let requestId = "";
    this.draw();
    try {
      // Let mount-time recovery finish before creating a new request.
      if (this.refreshing) await this.refreshing;
      if (!this.alive() || this.pending() || connected(this.info)) return;
      requestId = crypto.randomUUID();
      this.linkJob = null;
      this.setLinkRequest(requestId);
      await this.accept(await this.client.connectAccount({ requestId }), true, requestId);
    } catch (error) {
      if (!this.alive()) return;
      if (uncertain(error)) {
        try {
          await this.accept(await this.client.lookup(requestId), true, requestId);
        } catch {
          this.error = "연결 결과를 받지 못했어요. 상태 다시 확인을 눌러 주세요.";
        }
      } else {
        this.setLinkRequest("");
        this.error = (error as Error).message;
      }
    } finally {
      this.busy = false;
      if (this.alive()) {
        this.draw();
        this.schedule();
      }
    }
  }
  private async action(action: string) {
    if (!this.alive() || this.context.example) return;
    try {
      if (action === "connect") return await this.connectAccount();
      if (action === "check") return await this.refresh();
      if (action === "forget" && !this.busy && !this.pending()) {
        await this.client.forget();
        if (!this.alive()) return;
        this.linkJob = null;
        this.setLinkRequest("");
        this.error = "";
        await this.refresh();
      }
      if ((action === "cancel" || action === "retry") && this.job()) {
        const job = this.job()!,
          linking = job.kind === "connect",
          requestId = linking ? this.linkRequest : this.receipt()?.requestId;
        if (requestId) await this.accept(await this.client[action](job.id), linking, requestId);
      }
      if (action === "new" && !this.busy && !this.pending()) {
        if (
          (!this.receipt()?.job ||
            ["uncertain", "interrupted"].includes(this.receipt()?.job?.status || "")) &&
          !window.confirm(
            "네이버에서 발행 여부를 확인하셨나요? 이미 올라간 글을 다시 보내면 중복 게시될 수 있어요.",
          )
        )
          return;
        delete this.context.flow.naverReceipt;
        this.lastJob = "";
        this.error = "";
        await this.context.persist?.();
        this.draw();
      }
    } catch (error) {
      if (this.alive()) {
        this.error = (error as Error).message;
        this.draw();
      }
    }
  }
  private draw() {
    const host = this.host;
    if (!host || !host.isConnected || !this.alive()) return;
    const job = this.job(),
      locked = this.busy || this.pending();
    if (
      job?.status === "needs_auth" &&
      !job.cancelRequestedAt &&
      this.auth?.jobId === job.id &&
      host.contains(this.auth.element)
    ) {
      this.auth.setStep(job.authStep || "");
      this.auth.showConnectionError(this.error);
      const label = host.querySelector("[data-naver-job]");
      if (label) label.textContent = job.message;
      return;
    }
    const retainedAuth =
      job?.status === "needs_auth" && !job.cancelRequestedAt && this.auth?.jobId === job.id
        ? this.auth
        : null;
    if (!retainedAuth) {
      this.auth?.stop();
      this.auth = null;
    }
    const draft = this.context.getDraft();
    const isConnected = connected(this.info);
    host.innerHTML = `<section class="stack naver-publish" aria-label="네이버 계정 연결과 게시">
      ${this.context.example ? '<p class="banner info">예시 가게에서는 계정 연결과 게시를 실행하지 않아요.</p>' : ""}
      ${
        isConnected
          ? `<div class="row between"><b>연결됨 · ${esc(this.info?.username)}</b><button type="button" class="btn sm" data-naver-channel="forget" ${locked ? "disabled" : ""}>연결 해제</button></div>`
          : `<p class="small">네이버 화면에서 로그인하고 필요한 보안인증을 완료하면 자동으로 연결돼요.</p>
      ${locked ? '<p class="small" role="status">네이버 연결을 진행하고 있어요…</p>' : `<button class="btn primary" type="button" data-naver-channel="connect" ${this.context.example ? "disabled" : ""}>네이버 연결하기</button>`}${this.info?.saved ? `<p class="small">저장된 계정: ${esc(this.info.username)}</p><button type="button" class="btn sm" data-naver-channel="forget" ${locked ? "disabled" : ""}>저장된 연결 해제</button>` : ""}`
      }
      <p class="xs muted">${this.context.member ? "연결된 계정은 회원별로 보관하고 다음 게시에 사용해요." : "무료사용 연결은 이 브라우저에서 최대 2시간 유지돼요. 비밀번호는 보관하지 않아요."} 추가 인증은 필요할 때만 이 화면에서 직접 해 주세요.</p>
      ${this.error ? `<p class="banner warn" role="alert">${esc(this.error)}</p>` : ""}
      <button type="button" class="btn sm" data-naver-channel="check" ${this.busy ? "disabled" : ""}>상태 다시 확인</button>
      ${job ? `<p class="banner info" role="status" data-naver-job>${esc(job.message)}</p>` : ""}
      ${this.receipt()?.job?.status === "done" && this.receipt()?.job?.url ? `<a class="btn primary" href="${esc(this.receipt()!.job!.url)}" target="_blank" rel="noopener noreferrer">게시된 글 보기</a>` : ""}
      ${job?.status === "needs_attention" ? '<button type="button" class="btn primary" data-naver-channel="retry">입력 상태 다시 확인하고 올리기</button>' : ""}
      ${this.pending() && job?.status !== "publishing" ? `<button type="button" class="btn" data-naver-channel="cancel" ${job?.cancelRequestedAt ? "disabled" : ""}>${job?.cancelRequestedAt ? "취소 처리 중…" : "작업 취소"}</button>` : ""}
      <div data-naver-channel-auth></div>
      ${
        !this.context.manageOnly
          ? `<div class="mj-v2-card"><b>${esc(draft.title)}</b><p class="mj-v2-copy">${esc(draft.text)}</p><p class="small">사진 ${draft.photos.length}장 · 전체 공개</p>${draft.mediaError ? `<p class="banner warn">${esc(draft.mediaError)}</p><button type="button" class="btn sm" data-act="promoReload">이미지 다시 불러오기</button><button type="button" class="btn sm" data-act="createStep" data-v="2">글 확인으로 돌아가기</button>` : ""}${draft.photos.length ? `<div class="sns-photo-preview">${draft.photos.map((src, i) => `<img src="${esc(src)}" alt="올릴 사진 ${i + 1}">`).join("")}</div>` : ""}</div>
      ${!this.receipt() ? `<p class="small">목록으로 돌아가 네이버 스위치를 켠 뒤 ‘올리기’를 눌러 주세요.</p>` : !locked ? '<button type="button" class="btn" data-naver-channel="new">발행 여부 확인 후 새 게시 준비</button>' : ""}`
          : ""
      }
      </section>`;
    host.querySelectorAll<HTMLButtonElement>("[data-naver-channel]").forEach(
      (button) =>
        (button.onclick = (event) => {
          event.stopPropagation();
          void this.action(button.dataset["naverChannel"]!);
        }),
    );
    if (job?.status === "needs_auth" && !job.cancelRequestedAt && this.client.isRemote) {
      this.auth =
        retainedAuth ||
        new NaverRemoteAuth(
          this.client,
          job.id,
          "네이버",
          job.kind === "connect"
            ? "인증이 끝나면 계정 연결만 완료해요. 글은 올리기를 눌러야 발행돼요."
            : "인증이 끝나면 요청한 글의 발행을 이어가요.",
          job.authStep || "",
        );
      this.auth.setStep(job.authStep || "");
      host.querySelector("[data-naver-channel-auth]")!.append(this.auth.element);
    }
  }
}

let active: NaverChannelPanel | null = null;
export function resetNaverChannel() {
  active?.dispose();
  active = null;
}
export function mountNaverChannel(context: NaverChannelContext | null, host: HTMLElement | null) {
  if (!context) {
    resetNaverChannel();
    return;
  }
  if (
    !active ||
    active.context.account !== context.account ||
    active.context.flow !== context.flow
  ) {
    resetNaverChannel();
    active = new NaverChannelPanel(context);
  }
  active.mount(host);
}
export async function connectNaverAccount() {
  await active?.connectAccount();
}
export async function prepareNaverPublication() {
  if (!active) throw new Error("네이버 연결 화면을 먼저 확인해 주세요.");
  return active.prepare();
}
export async function publishNaverPrepared(prepared: NaverPrepared) {
  if (active !== prepared.panel) throw new Error("계정이나 글이 바뀌었어요. 다시 확인해 주세요.");
  return active.publish(prepared);
}
export async function naverConnectionStatus(member: boolean, memberId?: string) {
  return new NaverClient(member, true, "/api/sns/naver", true, memberId).status();
}
