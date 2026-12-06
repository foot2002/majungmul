import { NaverClient, type NaverAuthScreen, type NaverAuthInput } from "@/lib/sns/naver-client";

/** A user-operated view of their own server login. No OCR, CAPTCHA solving or stored input. */
export class NaverRemoteAuth {
  readonly element = document.createElement("section");
  private frame: NaverAuthScreen | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private busy = false;
  private image: HTMLImageElement;
  private field: HTMLInputElement;
  private notice: HTMLElement;
  constructor(
    private client: NaverClient,
    readonly jobId: string,
  ) {
    this.element.className = "naver-remote-auth stack";
    this.element.innerHTML = `
      <h3>네이버 로그인·추가 인증</h3>
      <p class="small">아래 네이버 화면의 입력칸을 누른 뒤 내용을 전송하세요. 보안 확인은 직접 완료해 주세요. 네이버 앱 승인 요청은 앱에서 승인하면 돼요.</p>
      <p class="xs muted">인증이 끝나면 서버가 자동으로 글을 발행해요. 화면은 이 작업을 요청한 사용자에게만 보여요.</p>
      <p class="small" role="status" data-auth-notice>인증 화면을 불러오고 있어요…</p>
      <img class="naver-auth-screen" alt="서버의 네이버 인증 화면. 입력칸이나 버튼을 눌러 조작하세요." draggable="false" hidden>
      <form class="naver-auth-entry"><label class="small">선택한 네이버 입력칸에 보낼 내용<input class="inp" type="password" name="naver-auth-text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="256"></label><button class="btn primary" type="submit">입력 전송</button></form>
      <div class="naver-auth-controls"><button class="btn sm" type="button" data-key="Enter">확인(Enter)</button><button class="btn sm" type="button" data-key="Backspace">한 글자 지우기</button><button class="btn sm" type="button" data-scroll="-400">위로</button><button class="btn sm" type="button" data-scroll="400">아래로</button><button class="btn sm" type="button" data-refresh>화면 새로고침</button></div>`;
    this.image = this.element.querySelector("img")!;
    this.field = this.element.querySelector("input")!;
    this.notice = this.element.querySelector("[data-auth-notice]")!;
    this.image.onclick = (event) => {
      if (!this.frame) return;
      const rect = this.image.getBoundingClientRect();
      void this.send({
        type: "click",
        x: ((event.clientX - rect.left) * this.frame.width) / rect.width,
        y: ((event.clientY - rect.top) * this.frame.height) / rect.height,
      });
    };
    this.element.querySelector("form")!.onsubmit = (event) => {
      event.preventDefault();
      const text = this.field.value;
      if (this.busy || !text) return;
      this.field.value = "";
      void this.send({ type: "text", text });
    };
    this.element.querySelectorAll<HTMLButtonElement>("[data-key]").forEach((button) => {
      button.onclick = () => void this.send({ type: "key", key: button.dataset["key"]! });
    });
    this.element.querySelectorAll<HTMLButtonElement>("[data-scroll]").forEach((button) => {
      button.onclick = () =>
        void this.send({ type: "scroll", delta: Number(button.dataset["scroll"]) });
    });
    this.element.querySelector<HTMLButtonElement>("[data-refresh]")!.onclick = () =>
      void this.refresh();
    void this.refresh();
  }
  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.field.value = "";
    this.image.removeAttribute("src");
    this.frame = null;
    this.element.remove();
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.refresh(), 2000);
  }
  private setBusy(busy: boolean) {
    this.busy = busy;
    this.element
      .querySelectorAll<HTMLButtonElement>("button")
      .forEach((button) => (button.disabled = busy));
  }
  private async capture() {
    const frame = await this.client.screen(this.jobId);
    if (this.stopped) return;
    this.frame = frame;
    this.image.src = frame.image;
    this.image.hidden = false;
    this.notice.textContent = "네이버 화면에서 필요한 인증을 완료해 주세요.";
  }
  private async refresh() {
    if (this.stopped || this.busy) return;
    this.setBusy(true);
    try {
      await this.capture();
    } catch (error) {
      if (!this.stopped) this.notice.textContent = (error as Error).message;
    } finally {
      this.setBusy(false);
      this.schedule();
    }
  }
  private async send(input: NaverAuthInput) {
    if (this.stopped || this.busy || !this.frame) return;
    this.setBusy(true);
    try {
      await this.client.input(this.jobId, this.frame.id, input);
      await this.capture();
    } catch (error) {
      if (!this.stopped) this.notice.textContent = (error as Error).message;
    } finally {
      this.setBusy(false);
      this.schedule();
    }
  }
}
