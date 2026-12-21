import { NaverClient, type NaverAuthScreen, type NaverAuthInput } from "@/lib/sns/naver-client";

/** A user-operated view of their own server login. No OCR, CAPTCHA solving or stored input. */
export class NaverRemoteAuth {
  readonly element = document.createElement("section");
  private frame: NaverAuthScreen | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private busy = false;
  private refreshing: Promise<void> | null = null;
  private refreshError = "";
  private image: HTMLImageElement;
  private field: HTMLInputElement;
  private notice: HTMLElement;
  private loginEntry = false;
  constructor(
    private client: NaverClient,
    readonly jobId: string,
    private label = "네이버",
    completionMessage = "인증이 끝나면 서버가 자동으로 글을 발행해요.",
    authStep = "",
  ) {
    this.element.className = "naver-remote-auth stack";
    this.element.innerHTML = `
      <h3>${this.label} 로그인·추가 인증</h3>
      <p class="small">인증 내용을 아래에 적고 ‘${this.label} 확인’을 누르면 입력하고 확인해요. 입력만 하려면 ‘입력 전송’을 누르세요. ${this.label} 입력칸이 여러 개면 먼저 화면에서 원하는 칸을 선택하세요.</p>
      <p class="xs muted">앱 승인 요청은 ${this.label} 앱에서 직접 승인해 주세요. ${completionMessage} 화면은 이 작업을 요청한 사용자에게만 보여요.</p>
      <p class="small" role="alert" data-auth-connection hidden></p>
      <p class="small" role="status" data-auth-notice>인증 화면을 불러오고 있어요…</p>
      <div class="naver-auth-display">
        <div class="naver-auth-viewport"><img class="naver-auth-screen" alt="서버의 ${this.label} 인증 화면. 입력칸이나 버튼을 눌러 조작하세요." draggable="false" hidden></div>
        <div class="naver-auth-busy small" data-auth-busy role="status" hidden>조작을 전달하고 화면을 갱신하고 있어요.<br>새 화면이 나오면 다음 항목을 눌러 주세요.</div>
      </div>
      <button class="btn sm" type="button" data-zoom aria-pressed="false">인증 화면 확대</button>
      <form class="naver-auth-entry"><label class="small">${this.label}에 입력할 내용<input class="inp" type="text" inputmode="text" lang="ko" name="naver-auth-text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="256" placeholder="한글·영문·숫자로 인증 내용 입력"></label><button class="btn primary" type="submit">입력 전송</button></form>
      <button class="btn sm" type="button" data-reveal aria-pressed="true">입력 내용 숨기기</button>
      <div class="naver-auth-controls"><button class="btn sm primary" type="button" data-confirm>${this.label} 확인</button><button class="btn sm" type="button" data-key="Tab">다음 입력칸</button><button class="btn sm" type="button" data-key="Backspace">한 글자 지우기</button><button class="btn sm" type="button" data-scroll="-400">${this.label} 화면 위로</button><button class="btn sm" type="button" data-scroll="400">${this.label} 화면 아래로</button><button class="btn sm" type="button" data-refresh>화면 새로고침</button></div>
      <p class="small" data-auth-result hidden></p>`;
    this.image = this.element.querySelector("img")!;
    this.field = this.element.querySelector("input")!;
    this.notice = this.element.querySelector("[data-auth-notice]")!;
    this.image.onclick = (event) => {
      if (!this.frame) return;
      const rect = this.image.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      void this.send(
        {
          type: "click",
          x: ((event.clientX - rect.left) * this.frame.width) / rect.width,
          y: ((event.clientY - rect.top) * this.frame.height) / rect.height,
        },
        this.frame,
      );
    };
    this.element.querySelector("form")!.onsubmit = (event) => {
      event.preventDefault();
      const text = this.field.value;
      if (this.busy || !text) return;
      void this.send({ type: "text", text });
    };
    this.element.querySelectorAll<HTMLButtonElement>("[data-key]").forEach((button) => {
      button.onclick = () => void this.send({ type: "key", key: button.dataset["key"]! });
    });
    this.element.querySelector<HTMLButtonElement>("[data-confirm]")!.onclick = () => {
      const text = this.field.value;
      void this.send(text ? { type: "text", text } : { type: "confirm" }, undefined, !!text);
    };
    this.element.querySelectorAll<HTMLButtonElement>("[data-scroll]").forEach((button) => {
      button.onclick = () =>
        void this.send({ type: "scroll", delta: Number(button.dataset["scroll"]) });
    });
    this.element.querySelector<HTMLButtonElement>("[data-refresh]")!.onclick = () =>
      void this.refresh();
    const zoom = this.element.querySelector<HTMLButtonElement>("[data-zoom]")!;
    zoom.onclick = () => {
      const enlarged = this.element.classList.toggle("naver-auth-enlarged");
      zoom.setAttribute("aria-pressed", String(enlarged));
      zoom.textContent = enlarged ? "인증 화면 축소" : "인증 화면 확대";
    };
    const reveal = this.element.querySelector<HTMLButtonElement>("[data-reveal]")!;
    reveal.onclick = () => {
      const shown = this.field.type === "password";
      this.field.type = shown ? "text" : "password";
      reveal.setAttribute("aria-pressed", String(shown));
      reveal.textContent = shown ? "입력 내용 숨기기" : "입력 내용 보기";
    };
    if (this.label !== "네이버") {
      const paragraphs = this.element.querySelectorAll("p");
      paragraphs[0]!.textContent =
        "아래 SNS 화면에서 입력할 칸을 누른 뒤 내용을 입력 전송하세요. 아이디와 비밀번호를 각각 입력한 다음, 화면 안의 로그인·다음·확인 버튼을 직접 눌러 주세요.";
      paragraphs[1]!.textContent =
        "추가 인증이나 앱 승인은 직접 완료해 주세요. 지정한 계정이 확인되면 서버가 자동으로 게시해요. 입력 내용은 저장하지 않아요.";
      this.field.type = "password";
      reveal.setAttribute("aria-pressed", "false");
      reveal.textContent = "입력 내용 보기";
      // Social verification can be inside an embedded page. The user must click
      // its own visible button; the Naver-only helper cannot confirm that page.
      this.element.querySelector<HTMLButtonElement>("[data-confirm]")!.remove();
    }
    this.setStep(authStep);
    void this.refresh();
  }
  setStep(step: string) {
    if (this.label !== "네이버") return;
    const login = step === "manual_login" || step === "login_rejected";
    if (login === this.loginEntry) return;
    this.loginEntry = login;
    this.field.value = "";
    this.field.type = login ? "password" : "text";
    const reveal = this.element.querySelector<HTMLButtonElement>("[data-reveal]")!;
    reveal.setAttribute("aria-pressed", String(!login));
    reveal.textContent = login ? "입력 내용 보기" : "입력 내용 숨기기";
    this.element.querySelector<HTMLButtonElement>("[data-confirm]")!.hidden = login;
    this.element.querySelector("p")!.textContent = login
      ? "네이버 화면에서 아이디와 비밀번호 입력칸을 각각 선택하고, 아래에서 아이디와 비밀번호를 각각 입력 전송해 주세요. 두 칸을 채운 뒤 화면 안의 로그인 버튼을 직접 눌러 주세요."
      : "네이버 화면에서 인증 입력칸을 선택하고 아래에 인증 내용을 적은 뒤 ‘네이버 확인’을 눌러 주세요. 앱 승인 요청은 네이버 앱에서 직접 완료해 주세요.";
  }
  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.field.value = "";
    this.image.removeAttribute("src");
    this.frame = null;
    this.element.remove();
  }
  showConnectionError(message: string) {
    const notice = this.element.querySelector<HTMLElement>("[data-auth-connection]")!;
    notice.textContent = message;
    notice.hidden = !message;
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.refresh(), 2000);
  }
  private setBusy(busy: boolean) {
    this.busy = busy;
    this.element
      .querySelectorAll<HTMLButtonElement>(
        "[type=submit], [data-confirm], [data-key], [data-scroll]",
      )
      .forEach((button) => (button.disabled = busy));
    this.element.querySelector<HTMLButtonElement>("[data-refresh]")!.disabled =
      busy || !!this.refreshing;
    this.element.setAttribute("aria-busy", String(busy));
    this.element.querySelector<HTMLElement>("[data-auth-busy]")!.hidden = !busy;
    this.image.setAttribute("aria-disabled", String(busy));
  }
  private async capture() {
    const frame = await this.client.screen(this.jobId);
    if (this.stopped) return;
    // Do not associate a new frame ID with old pixels while the image is decoding.
    if (frame.image !== this.frame?.image) {
      const decoded = new Image();
      decoded.src = frame.image;
      if (decoded.decode) await decoded.decode();
      if (this.stopped) return;
    }
    const initial = !this.frame;
    this.frame = frame;
    this.image.src = frame.image;
    this.image.hidden = false;
    if (initial) this.notice.textContent = `${this.label} 화면의 입력칸이나 버튼을 눌러 주세요.`;
  }
  private async refresh() {
    if (this.refreshing) return this.refreshing;
    if (this.stopped || this.busy) return;
    const previousError = this.refreshError;
    this.refreshError = "";
    this.refreshing = (async () => {
      try {
        await this.capture();
        if (!this.stopped && previousError && this.notice.textContent === previousError)
          this.notice.textContent = `${this.label} 화면의 입력칸이나 버튼을 눌러 주세요.`;
      } catch (error) {
        this.refreshError = (error as Error).message;
        if (!this.stopped) this.notice.textContent = this.refreshError;
      } finally {
        this.refreshing = null;
        this.setBusy(this.busy);
        this.schedule();
      }
    })();
    this.setBusy(this.busy);
    return this.refreshing;
  }
  private async send(
    input: NaverAuthInput,
    selectedFrame?: NaverAuthScreen,
    confirmAfterText = false,
  ) {
    if (this.stopped || this.busy || !this.frame) return;
    this.setBusy(true);
    const result = this.element.querySelector<HTMLElement>("[data-auth-result]")!;
    result.hidden = false;
    result.textContent = `${this.label} 화면에 전달하고 있어요…`;
    let textDelivered = false;
    try {
      if (this.refreshing) {
        this.notice.textContent = "화면을 확인한 뒤 입력을 전달하고 있어요…";
        await this.refreshing;
        if (this.refreshError) throw new Error(this.refreshError);
      }
      if (this.stopped || !this.frame) return;
      if (
        selectedFrame &&
        (selectedFrame.image !== this.frame.image ||
          selectedFrame.width !== this.frame.width ||
          selectedFrame.height !== this.frame.height)
      )
        throw new Error(
          `${this.label} 화면이 바뀌었어요. 새 화면에서 입력칸이나 버튼을 다시 눌러 주세요.`,
        );
      let outcome = await this.client.input(this.jobId, this.frame.id, input);
      if (this.stopped) return;
      // Only clear text after the server acknowledges it. Failed or uncertain input
      // stays in this field, never in storage, and is never sent again automatically.
      if (input.type === "text" && this.field.value === input.text) this.field.value = "";
      textDelivered = input.type === "text";
      if (confirmAfterText) {
        await this.capture();
        if (this.stopped || !this.frame) return;
        if (this.field.value)
          throw new Error("입력 내용이 바뀌었어요. 바꾼 내용을 전송한 뒤 다시 확인해 주세요.");
        outcome = await this.client.input(this.jobId, this.frame.id, { type: "confirm" });
        if (this.stopped) return;
      }
      const clickedButton = outcome?.buttonKind === "next" ? "‘다음’ 버튼" :
        outcome?.buttonKind === "confirm" ? "‘확인’ 버튼" : "화면 안의 버튼";
      this.notice.textContent =
        input.type === "confirm" || confirmAfterText
          ? outcome?.confirmationClick === true
            ? `확인 클릭이 전달됐어요. ${this.label} 로그인 상태를 확인하고 있어요.`
            : outcome?.confirmationClick === false
              ? `${this.label} 확인 버튼의 클릭을 확인하지 못했어요. 인증 완료도 아직 확인되지 않았어요.`
              : `확인 요청은 전달했지만 클릭 결과를 확인하지 못했어요. ${this.label} 로그인 상태를 확인하고 있어요.`
          : input.type === "text"
            ? this.label === "네이버"
              ? "네이버 입력칸에 반영됐어요. 위 화면에서 확인한 뒤 ‘네이버 확인’을 누르세요."
              : `${this.label} 입력칸에 반영됐어요. 화면 안의 로그인·다음·확인 버튼을 눌러 진행하세요.`
            : input.type === "click"
              ? outcome?.targetDisabled
                ? `${outcome.target === "button" ? clickedButton : "누른 항목"}이 SNS 화면에서 비활성 상태예요. 화면 안의 안내를 확인해 주세요.`
                : outcome?.clickObserved === false
                  ? "요청은 전달했지만 해당 항목의 클릭 반응을 확인하지 못했어요. 새 화면을 확인해 주세요."
                  : outcome?.clickObserved === true
                    ? outcome.target === "button"
                      ? `${clickedButton}이 클릭을 받았어요. 인증 완료 여부는 SNS의 다음 화면에서 확인해 주세요.`
                      : "누른 항목의 클릭을 확인했어요. 위 화면의 선택 표시와 안내를 확인해 주세요."
                    : "요청은 전달했지만 화면 안의 클릭 여부는 확인하지 못했어요. 위 화면을 확인해 주세요."
              : "조작을 전달했어요. 입력칸을 선택했다면 아래에 내용을 적어 전송하세요.";
      await this.capture();
    } catch (error) {
      if (!this.stopped)
        this.notice.textContent =
          (confirmAfterText && textDelivered ? "입력은 전달했어요. " : "") +
          (error as Error).message;
    } finally {
      if (!this.stopped) result.textContent = this.notice.textContent;
      this.setBusy(false);
      this.schedule();
    }
  }
}
