import { randomUUID } from "node:crypto";
import { SeleniumBrowser, LOGIN_STEPS } from "./browser.mjs";
import { UserError } from "./protocol.mjs";
import { RemoteAuthTrace } from "./remote-auth-trace.mjs";

// Server defaults to headless. Opt-in local comparison keeps a visible Chrome
// for the whole job, using exactly the same remote input/login path. Logical mode
// changes never restart Chrome or replace a live CAPTCHA/OTP challenge.
export const withRemoteControls = (Base) => class extends Base {
  constructor(root, { visibleAuthComparison = false, authTraceLog, ...options } = {}) {
    super(root, options);
    this.visibleAuthComparison = visibleAuthComparison;
    this.authTraceLog = authTraceLog;
    this.commands = new Map();
    this.screens = new Map();
  }
  oldestCommandAt() {
    return this.commands.size ? Math.min(...this.commands.values()) : null;
  }
  async track(operation) {
    const id = Symbol();
    this.commands.set(id, Date.now());
    try {
      return await operation();
    } finally {
      this.commands.delete(id);
    }
  }
  async buildDriver(profile) {
    const driver = await this.track(() => super.buildDriver(profile, !this.visibleAuthComparison));
    const executor = driver.getExecutor(),
      execute = executor.execute.bind(executor);
    executor.execute = (command) => this.track(() => execute(command));
    return driver;
  }
  async changeMode(context, headless) {
    await context.driver
      .manage()
      .window()
      .setRect({ width: headless ? 1280 : 960, height: 900 });
    context.headless = headless;
  }
  async open(job, remember) {
    const context = await super.open(job, remember);
    context.remoteJobId = job.id;
    if (this.authTraceLog && !context.authTrace) {
      context.authTrace = new RemoteAuthTrace(context.driver, {
        jobId: job.id, mode: this.visibleAuthComparison ? "headed" : "headless",
        log: this.authTraceLog, active: () => context.headless === false,
      });
      try { await this.track(() => context.authTrace.start()); }
      catch {
        context.authTrace.record({ phase: "observer_failed" });
        context.authTrace.stop();
        throw new UserError("인증 비교 기록을 준비하지 못했어요. 로그인은 시작하지 않았어요. 로컬 실행 로그를 확인해 주세요.");
      }
    }
    return context;
  }
  userMessage(message) {
    if (this.visibleAuthComparison) {
      if (message === LOGIN_STEPS.authentication_window.message)
        return "인증 비교 모드예요. 앱과 열린 Chrome은 같은 로그인 화면을 사용해요. 인증 뒤 글 발행이 자동으로 이어지며 비교 중에는 Chrome 창이 유지돼요.";
      if (message === LOGIN_STEPS.background.message)
        return "네이버 글쓰기 화면을 확인했어요. 같은 Chrome에서 발행을 준비하고 있어요.";
    }
    return message
      .replaceAll("열린 Chrome에서", "아래 네이버 인증 화면에서")
      .replaceAll("열린 Chrome의", "아래 네이버 인증 화면의")
      .replaceAll("Chrome 창을", "서버의 작업을")
      .replaceAll("인증 창을 열고 있어요", "휴대폰에서 확인할 인증 화면을 준비하고 있어요")
      .replaceAll("창을 닫고", "서버에서")
      .replaceAll("실행기가", "서버 작업이");
  }
  async authContext(job) {
    const context = [...this.drivers.values()].find((c) => c.remoteJobId === job.id);
    if (
      job.status !== "needs_auth" ||
      job.cancelRequestedAt ||
      !context ||
      context.headless !== false
    )
      throw new UserError("인증 화면을 기다리는 작업만 조작할 수 있어요.", 409);
    const url = await context.driver.getCurrentUrl();
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "nid.naver.com")
      throw new UserError("네이버 로그인 화면이 이동했어요. 상태를 다시 확인해 주세요.", 409);
    return { context, url };
  }
  async screen(job) {
    if (this.screens.has(job.id)) return this.screens.get(job.id);
    const pending = this.capture(job).finally(() => this.screens.delete(job.id));
    this.screens.set(job.id, pending);
    return pending;
  }
  async capture(job) {
    const { context, url } = await this.authContext(job);
    const metrics = await context.driver.sendAndGetDevToolsCommand("Page.getLayoutMetrics", {});
    const viewport = metrics.cssLayoutViewport || metrics.layoutViewport;
    const shot = await context.driver.sendAndGetDevToolsCommand("Page.captureScreenshot", {
      format: "jpeg",
      quality: 70,
      captureBeyondViewport: false,
      // The default screenshot includes scrollbar pixels, but clientWidth /
      // clientHeight exclude them. Crop to the same CSS viewport used for taps.
      clip: {
        x: viewport.pageX,
        y: viewport.pageY,
        width: viewport.clientWidth,
        height: viewport.clientHeight,
        scale: 1,
      },
    });
    const frame = { id: randomUUID(), width: viewport.clientWidth, height: viewport.clientHeight };
    // Only the current frame stays in memory. Never save screenshots or authentication input.
    context.remoteFrame = { ...frame, url, expires: Date.now() + 15000 };
    return { ...frame, image: `data:image/jpeg;base64,${shot.data}` };
  }
  async input(job, input) {
    const { context, url } = await this.authContext(job);
    const frame = context.remoteFrame;
    if (!frame || frame.id !== input.frame || frame.url !== url || frame.expires < Date.now())
      throw new UserError("인증 화면이 바뀌었어요. 새 화면을 확인하고 다시 눌러 주세요.", 409);
    if (context.remoteInputBusy) throw new UserError("이전 입력을 처리하고 있어요.", 409);
    context.remoteInputBusy = true;
    const cdp = (name, value) => context.driver.sendAndGetDevToolsCommand(name, value);
    const interaction = {};
    try {
      if (context.authTrace) {
        if (["click", "text", "confirm", "key", "scroll"].includes(input.type))
          context.authTrace.record({ phase: "app_action", action: input.type });
        await context.authTrace.appAction(true);
      }
      if (job.status !== "needs_auth" || context.headless !== false)
        throw new UserError("인증이 끝났어요. 발행 상태를 확인해 주세요.", 409);
      if (input.type === "click") {
        const { x, y } = input;
        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          x < 0 ||
          y < 0 ||
          x >= frame.width ||
          y >= frame.height
        )
          throw new UserError("화면 안을 눌러 주세요.");
        interaction.target = await context.driver.executeScript(`
          const hit = document.elementFromPoint(arguments[0], arguments[1]);
          const button = hit?.closest('button,[role="button"],input[type="submit"],input[type="button"]');
          const label = (button?.getAttribute('aria-label') || (button?.tagName === 'INPUT' ? button.value : button?.innerText) || '').trim();
          return ['확인','Confirm','Verify'].includes(label) ? 'confirm' : hit?.closest('input,textarea,[contenteditable]') ? 'input' : 'other';
        `, x, y);
        await cdp("Input.dispatchMouseEvent", {
          type: "mousePressed",
          x,
          y,
          button: "left",
          clickCount: 1,
        });
        await cdp("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          x,
          y,
          button: "left",
          clickCount: 1,
        });
      } else if (input.type === "text") {
        if (typeof input.text !== "string" || !input.text.length || input.text.length > 256)
          throw new UserError("입력할 내용을 확인해 주세요.");
        const field = await context.driver.executeScript(`
          const canEdit = element => !!element && !element.disabled && !element.readOnly && (
            element.isContentEditable || element.tagName === "TEXTAREA" ||
            (element.tagName === "INPUT" && ["text", "password", "tel", "number", "email", "search", "url"].includes(element.type))
          );
          if (canEdit(document.activeElement)) return document.activeElement;
          const visible = element => {
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
              rect.top < innerHeight && rect.left < innerWidth && style.visibility !== "hidden" &&
              style.display !== "none" && style.opacity !== "0";
          };
          const fields = [...document.querySelectorAll('input, textarea, [contenteditable]')]
            .filter(element => canEdit(element) && visible(element));
          // Forward only the user's submitted text. A lone visible verification
          // field needs no extra screenshot tap; never guess between login fields.
          if (fields.length !== 1 || fields[0].type === "password") return null;
          fields[0].focus({ preventScroll: true });
          return document.activeElement === fields[0] ? fields[0] : null;
        `);
        if (!field)
          throw new UserError("먼저 네이버 화면의 입력칸을 눌러 선택한 뒤 내용을 전송해 주세요.", 409);
        // The app sends a complete field value. Retrying/correcting must replace
        // the previous entry, not append to an answer left in the remote field.
        await field.clear();
        await field.click();
        await cdp("Input.insertText", { text: input.text });
        const applied = await context.driver.executeScript(`
          const field = arguments[0];
          return field.isConnected && document.activeElement === field &&
            (field.isContentEditable ? field.textContent : field.value) === arguments[1];
        `, field, input.text);
        if (!applied)
          throw new UserError("네이버 입력칸에 내용이 그대로 반영되지 않았어요. 화면을 확인한 뒤 다시 전송해 주세요.", 409);
      } else if (input.type === "confirm") {
        // This is an explicit user action, not a guessed Enter-key submission.
        // Only a single visible confirmation control can be activated. Never
        // inspect challenge text/answers, invoke page handlers, or retry a click.
        const buttons = await context.driver.executeScript(`
          return [...document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]')]
            .filter(element => {
              const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
              const label = (element.getAttribute('aria-label') || (element.tagName === 'INPUT' ? element.value : element.innerText) || '').trim();
              return ['확인', 'Confirm', 'Verify'].includes(label) && rect.width > 0 && rect.height > 0 &&
                style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
            });
        `);
        if (buttons.length !== 1)
          throw new UserError("확인 버튼을 하나로 찾지 못했어요. 네이버 화면의 확인 버튼을 직접 눌러 주세요.", 409);
        if (!(await buttons[0].isEnabled()) || (await buttons[0].getAttribute("aria-disabled")) === "true")
          throw new UserError("네이버 확인 버튼이 아직 비활성화돼 있어요. 입력 내용을 확인해 주세요.", 409);
        const empty = await context.driver.executeScript(`
          const scope = arguments[0].closest('form') || document;
          const fields = [...scope.querySelectorAll('input, textarea')].filter(field => {
            const rect = field.getBoundingClientRect();
            return !field.disabled && !field.readOnly && rect.width > 0 && rect.height > 0 &&
              getComputedStyle(field).visibility !== 'hidden' &&
              (field.tagName === 'TEXTAREA' || ['text','password','tel','number','email','search','url'].includes(field.type));
          });
          return fields.length === 1 && !fields[0].value;
        `, buttons[0]);
        if (empty)
          throw new UserError("네이버 입력칸이 비어 있어요. 인증 내용을 입력 전송한 뒤 확인해 주세요.", 409);
        const observationKey = `mj-click-${randomUUID()}`;
        await context.driver.executeScript(`
          const button = arguments[0], key = arguments[1];
          const observation = { clicked: false, events: [], button };
          observation.listener = () => { observation.clicked = true; };
          observation.types = ['pointerdown','mousedown','focusout','focusin','pointerup','mouseup','click'];
          observation.trace = event => {
            if (observation.events.length >= 12) return;
            const target = button.contains(event.target) ? 'confirm' : event.target?.closest?.('input,textarea,[contenteditable]') ? 'input' : 'other';
            observation.events.push({ type: event.type, target, trusted: event.isTrusted });
          };
          window[key] = observation;
          for (const type of observation.types) window.addEventListener(type, observation.trace, { capture: true, passive: true });
          button.addEventListener('click', observation.listener, { capture: true, once: true });
        `, buttons[0], observationKey);
        try {
          await buttons[0].click();
        } finally {
          // Observe the native click only. Never invoke or alter Naver's handler.
          // A removed button is still observable in this document. Navigation to
          // a new document makes the observation unavailable instead of false.
          const observed = await context.driver.executeScript(`
            const key = arguments[0], observation = window[key];
            if (!observation) return null;
            observation.button.removeEventListener('click', observation.listener, true);
            for (const type of observation.types) window.removeEventListener(type, observation.trace, true);
            delete window[key];
            return { clicked: observation.clicked, events: observation.events };
          `, observationKey).catch(() => null);
          interaction.confirmationClick = observed?.clicked ?? null;
          interaction.pointerEvents = observed?.events ?? [];
        }
      } else if (input.type === "key") {
        const keys = { Enter: 13, Tab: 9, Backspace: 8, Escape: 27 };
        if (!Object.hasOwn(keys, input.key)) throw new UserError("지원하지 않는 키예요.");
        for (const type of ["keyDown", "keyUp"])
          await cdp("Input.dispatchKeyEvent", {
            type,
            key: input.key,
            code: input.key,
            windowsVirtualKeyCode: keys[input.key],
            // Enter needs its character event for native form submission and
            // focused buttons. A keyDown/keyUp pair without text is insufficient.
            ...(input.key === "Enter" && type === "keyDown"
              ? { text: "\r", unmodifiedText: "\r" }
              : {}),
          });
      } else if (input.type === "scroll") {
        if (![400, -400].includes(input.delta)) throw new UserError("잘못된 스크롤 요청이에요.");
        await cdp("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: frame.width / 2,
          y: frame.height / 2,
          deltaX: 0,
          deltaY: input.delta,
        });
      } else throw new UserError("지원하지 않는 입력이에요.");
      return { ok: true, ...interaction };
    } finally {
      await context.authTrace?.appAction(false);
      context.remoteInputBusy = false;
    }
  }
  async release(job, remember) {
    const current = [...this.drivers.values()].find(c => c.remoteJobId === job.id);
    if (["done", "failed", "cancelled", "uncertain"].includes(job.status))
      current?.authTrace?.record({ phase: "job_finished", status: job.status });
    current?.authTrace?.stop();
    if (!remember) return super.close(job);
    const context = this.drivers.get(job.owner);
    if (context) {
      await context.driver.quit().catch(() => {});
      this.drivers.delete(job.owner);
    }
  }
  async shutdown() {
    for (const context of this.drivers.values()) context.authTrace?.stop();
    return super.shutdown();
  }
};

export class RemoteBrowser extends withRemoteControls(SeleniumBrowser) {
  async login(job, login, remember, needsAuth, check) {
    const context = await super.login(
      job,
      login,
      remember,
      (progress) => {
        const current = [...this.drivers.values()].find(c => c.remoteJobId === job.id);
        if (Object.hasOwn(LOGIN_STEPS, progress.step))
          current?.authTrace?.record({ phase: "login_step", step: progress.step });
        return needsAuth({
          ...progress,
          // Unknown Naver security checks must also be visible to the user; do not
          // require a particular CAPTCHA selector before exposing their login screen.
          waiting: progress.waiting || progress.step === "login_pending",
        });
      },
      check,
    );
    context.authTrace?.record({ phase: "editor_ready" });
    return context;
  }
}
