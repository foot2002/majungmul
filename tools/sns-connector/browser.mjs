import { Builder, By, Key } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { UserError, postUrl } from "./protocol.mjs";

// Crashpad keeps CrashpadMetrics-active.pma mapped after quit, so Windows cannot
// delete the profile and the next Chrome start waits on that lock.
const chromeProfileArgs = ["--disable-breakpad", "--disable-crash-reporter", "--disable-features=Crashpad"];

export async function quitDriver(driver) {
  if (!driver) return;
  await Promise.race([
    driver.quit().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 8000)),
  ]);
}

export function removeTree(path) {
  return rm(path, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
}

export const SELECTORS = {
  login: '#loginBtn_row, #loginBtn_column, [id="log.login"], button.btn_login',
  title: '.se-documentTitle .se-text-paragraph, .se-documentTitle [contenteditable="true"]',
  body: '.se-component.se-text .se-text-paragraph, .se-section-text [contenteditable="true"]',
  publish: 'button[class*="publish_btn"]',
  confirm: 'button[class*="confirm_btn"]',
};
// Keep progress messages static: page text, account names and credentials never enter job logs.
export const LOGIN_STEPS = {
  opening: {
    step: "opening",
    waiting: false,
    message: "백그라운드에서 네이버 연결을 확인하고 있어요.",
  },
  authentication_window: {
    step: "authentication_window",
    waiting: false,
    message:
      "로그인이 필요해 인증 창을 열고 있어요. 인증이 끝나면 창을 닫고 백그라운드에서 발행해요.",
  },
  background: {
    step: "background",
    waiting: false,
    message: "인증을 완료했어요. 창을 닫고 백그라운드 발행을 준비하고 있어요.",
  },
  submitting: {
    step: "submitting",
    waiting: false,
    message: "아이디·비밀번호를 입력하고 네이버 로그인 버튼을 누르고 있어요.",
  },
  login_pending: {
    step: "login_pending",
    waiting: false,
    message: "네이버에서 로그인 요청을 처리하고 있어요. 아직 2차 인증 화면은 확인되지 않았어요.",
  },
  two_factor: {
    step: "two_factor",
    waiting: true,
    message:
      "네이버 2차 인증 화면을 확인했어요. 휴대폰 네이버 앱에서 승인하거나 열린 Chrome에서 OTP 인증을 완료해 주세요. 완료하면 자동으로 이어서 발행해요.",
  },
  captcha: {
    step: "captcha",
    waiting: true,
    message:
      "네이버 보안문자(CAPTCHA) 확인이 필요해요. 열린 Chrome에서 직접 입력하고 로그인해 주세요. 로그인 후 2차 인증이 나오면 이어서 완료해 주세요.",
  },
  login_rejected: {
    step: "login_rejected",
    waiting: true,
    message:
      "네이버가 로그인을 완료하지 못했어요. 열린 Chrome의 오류 안내와 아이디·비밀번호를 확인해 직접 로그인해 주세요. 자동으로 반복 로그인하지 않아요.",
  },
  manual_login: {
    step: "manual_login",
    waiting: true,
    message:
      "자동 로그인이 진행되지 않았어요. 열린 Chrome에서 로그인 버튼을 눌러 주세요. 2차 인증이 나타나면 완료 후 자동으로 이어서 발행해요.",
  },
  editor_pending: {
    step: "editor_pending",
    waiting: false,
    message: "네이버 블로그 글쓰기 화면을 확인하고 있어요.",
  },
};
const transientNavigationError = (error) =>
  ["StaleElementReferenceError", "NoSuchFrameError", "NoSuchElementError"].includes(error?.name);
const normalize = (text) => text.replace(/\s+/g, " ").trim();
async function find(driver, selector) {
  for (const el of await driver.findElements(By.css(selector)))
    if (await el.isDisplayed().catch(() => false)) return el;
  return null;
}
async function visible(driver, selector, timeout = 15000) {
  return driver.wait(
    () => find(driver, selector),
    timeout,
    "네이버 입력 화면을 찾지 못했습니다.",
    300,
  );
}
export async function loginButton(driver) {
  // The current login screen has row/column layouts and a separate passkey button.
  // Only use a visible, enabled password-login button, never a generic .btn_done.
  for (const el of await driver.findElements(By.css(SELECTORS.login))) {
    if ((await el.isDisplayed()) && (await el.isEnabled())) return el;
  }
  const password = await find(driver, "#pw");
  if (!password) return null;
  const form = await password.findElements(By.xpath("ancestor::form[1]"));
  if (!form.length) return null;
  for (const el of await form[0].findElements(By.css('button, input[type="submit"]'))) {
    if (!(await el.isDisplayed()) || !(await el.isEnabled())) continue;
    const label = normalize((await el.getText()) || (await el.getAttribute("value")) || "");
    if (label === "로그인" || label === "Log in" || label === "Sign in") return el;
  }
  return null;
}
export async function loginChallenge(driver) {
  // Return booleans only. Do not persist the DOM, OTP, password, or raw error messages.
  const flags = await driver.executeScript(`
    const visible = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const any = selector => [...document.querySelectorAll(selector)].some(visible);
    const text = document.body?.innerText || '';
    const errors = [...document.querySelectorAll('[role="alert"], .error_message, .error_text, .error_msg, [id^="err_"]')]
      .filter(visible).map(e => e.innerText || '').join(' ');
    const form = any('#id') && any('#pw');
    return {
      form,
      captcha: any('#captcha, #captchaimg, #captchaImg, input[name="captcha"], input[name="captcha_value"]') || /자동\\s*입력\\s*방지|보안\\s*문자/.test(errors),
      twoFactor: !form && (/(?:2\\s*단계|2차)\\s*인증|OTP\\s*인증|인증\\s*요청.*(?:허락|승인)|알림\\s*발송\\s*완료/.test(text) || any('input[name="otp"], #otp')),
      rejected: errors.trim().length > 0
    };`);
  if (flags.captcha) return "captcha";
  if (flags.twoFactor) return "two_factor";
  if (flags.rejected) return "login_rejected";
  return flags.form ? "form" : null;
}
async function insertEditorText(element, value) {
  const driver = element.getDriver();
  await element.click();
  // SmartEditor can move focus from the clicked paragraph to its actual editing host.
  // Send real keyboard events to that active host, not WebElement.sendKeys to a non-editable P.
  const keys = driver.actions();
  const lines = value.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (i) keys.sendKeys(Key.ENTER);
    if (lines[i]) keys.sendKeys(lines[i]);
  }
  await keys.perform();
}
async function editorText(driver, selector) {
  return driver.executeScript(
    `
    const all = [...document.querySelectorAll(arguments[0])];
    const read = node => {
      if (node.nodeType === 3) return node.textContent;
      if (node.nodeType !== 1 || node.matches('.se-placeholder')) return '';
      if (node.tagName === 'BR') return '\\n';
      const text = [...node.childNodes].map(read).join('');
      return /^(DIV|P|LI)$/.test(node.tagName) ? '\\n' + text + '\\n' : text;
    };
    return all.filter(e => !all.some(other => other !== e && other.contains(e))).map(e => {
      return read(e);
    }).join('\\n');`,
    selector,
  );
}
export function editorBlogId(raw) {
  try {
    const url = new URL(raw);
    if (url.hostname !== "blog.naver.com" || url.protocol !== "https:") return null;
    const id = url.searchParams.get("blogId");
    return id && /^[\w.-]+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
export function koreanLoginUrl(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" || url.hostname !== "nid.naver.com" ||
    url.pathname !== "/nidlogin.login" || url.searchParams.get("locale") === "ko_KR"
  ) return null;
  url.searchParams.set("locale", "ko_KR");
  return url.href;
}
export class SeleniumBrowser {
  constructor(root, { factory, authTimeout = 300000 } = {}) {
    this.root = root;
    this.factory = factory;
    this.authTimeout = authTimeout;
    this.drivers = new Map();
    this.memberCookies = new Map();
  }
  async buildDriver(profile, headless) {
    const options = new chrome.Options().addArguments(
      `--user-data-dir=${profile}`,
      "--lang=ko-KR",
      "--window-size=1280,900",
      ...chromeProfileArgs,
    ).setUserPreferences({
      // --lang alone does not set navigator.language or Accept-Language in
      // headless Linux Chrome, including existing member profiles.
      "intl.accept_languages": "ko-KR,ko,en-US,en",
      "intl.selected_languages": "ko-KR,ko",
      "credentials_enable_service": false,
      "profile.password_manager_enabled": false,
      // Chrome's leak warning is a separate, tab-modal native dialog even when
      // saving passwords is disabled. It is invisible to page screenshots and
      // blocks all page input. Configure only our headless worker's dedicated
      // profile; the user's personal Chrome profile is never used or modified.
      ...(headless ? { "profile.password_manager_leak_detection": false } : {}),
    });
    if (headless) options.addArguments("--headless=new");
    const driver = this.factory
      ? await this.factory(profile, { headless })
      : await new Builder().forBrowser("chrome").setChromeOptions(options).build();
    try {
      await driver.manage().setTimeouts({ implicit: 0, pageLoad: 45000, script: 15000 });
      await driver.sendDevToolsCommand("Emulation.setLocaleOverride", { locale: "ko_KR" });
      return driver;
    } catch (error) {
      await quitDriver(driver);
      throw error;
    }
  }
  async transferableCookies(context, sessionsOnly = false) {
    const { cookies } = await context.driver.sendAndGetDevToolsCommand("Storage.getCookies", {});
    return cookies.filter(cookie => !sessionsOnly || cookie.session).map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
      ...(!cookie.session && cookie.expires > 0 ? { expires: cookie.expires } : {}),
      ...(cookie.partitionKey ? { partitionKey: cookie.partitionKey } : {}),
    }));
  }
  async changeMode(context, headless) {
    if (context.headless === headless) return;
    // Session cookies may disappear on a normal Chrome restart. Transfer them only in memory
    // between browsers using this same job/member profile, never to the app or job logs.
    const transfer = await this.transferableCookies(context);
    // Release the profile lock before opening its replacement. Never run both together.
    await context.driver.quit();
    context.driver = await this.buildDriver(context.profile, headless);
    context.headless = headless;
    if (transfer.length)
      await context.driver.sendDevToolsCommand("Network.setCookies", { cookies: transfer });
  }
  async navigateToEditor(context) {
    try {
      await context.driver.get("https://blog.naver.com/GoBlogWrite.naver");
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
    }
    // Choose language before submitting credentials. Do not reload an in-progress
    // CAPTCHA/OTP from the login polling loop.
    const localized = koreanLoginUrl(await context.driver.getCurrentUrl());
    if (localized) await context.driver.get(localized);
  }
  async background(context, check) {
    if (context.headless !== false) return;
    check();
    await this.changeMode(context, true);
    check();
    await this.navigateToEditor(context);
    try {
      await context.driver.wait(
        async () => {
          check();
          try {
            if (await this.editor(context)) return true;
            const current = new URL(await context.driver.getCurrentUrl());
            if (current.hostname === "nid.naver.com")
              throw new UserError(
                "백그라운드 전환 후 네이버가 다시 인증을 요청했어요. 글은 발행하지 않았어요. 새 발행을 시작해 다시 인증해 주세요.",
              );
          } catch (error) {
            if (!transientNavigationError(error)) throw error;
          }
          return false;
        },
        30000,
        "백그라운드 글쓰기 화면을 확인하지 못했습니다.",
        300,
      );
    } catch (error) {
      if (error.name === "TimeoutError")
        throw new UserError(
          "백그라운드 글쓰기 화면을 확인하지 못했어요. 글은 발행하지 않았어요. 새 발행을 시작해 주세요.",
        );
      throw error;
    }
  }
  async open(job, remember) {
    const key = remember ? job.owner : job.id;
    const previous = this.drivers.get(key);
    if (previous) {
      try {
        await previous.driver.getWindowHandle();
        // An interrupted authentication attempt may have left a visible member browser.
        if (previous.headless === false) await this.changeMode(previous, true);
        return previous;
      } catch {
        await quitDriver(previous.driver);
        this.drivers.delete(key);
      }
    }
    const profile = join(this.root, remember ? "profiles" : "guest-profiles", job.guestProfile?.id || key);
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const driver = await this.buildDriver(profile, true);
    const context = { driver, key, profile, remember, blogId: null, headless: true };
    this.drivers.set(key, context);
    const cookies = remember ? this.memberCookies.get(job.owner) : job.guestProfile?.cookies;
    if (cookies?.length) {
      try {
        await driver.sendDevToolsCommand("Network.setCookies", { cookies });
      } catch (error) {
        await quitDriver(driver);
        this.drivers.delete(key);
        this.memberCookies.delete(job.owner);
        throw error;
      }
    }
    return context;
  }
  async editor(context) {
    const d = context.driver;
    await d.switchTo().defaultContent();
    let id = editorBlogId(await d.getCurrentUrl());
    if (!(await find(d, SELECTORS.title))) {
      const frames = await d.findElements(By.css("iframe#mainFrame"));
      if (!frames.length) return false;
      id = editorBlogId(await frames[0].getAttribute("src")) || id;
      await d.switchTo().frame(frames[0]);
    }
    if (!(await find(d, SELECTORS.title))) return false;
    id = editorBlogId(await d.executeScript("return location.href")) || id;
    if (!id)
      throw new UserError(
        "발행할 블로그 주소를 확인하지 못했어요. 네이버에서 내 블로그를 먼저 개설해 주세요.",
      );
    if (context.blogId && context.blogId !== id)
      throw new UserError(
        "처음 연결한 블로그와 다른 글쓰기 화면이에요. 원래 블로그로 돌아간 뒤 다시 준비해 주세요.",
      );
    context.blogId = id;
    return true;
  }
  async login(job, login, remember, needsAuth, check) {
    const context = await this.open(job, remember);
    // A member reuses the browser, but every new post has its own preparation state.
    delete context.photoUploadRequested;
    delete context.publicRadio;
    delete context.finalButton;
    delete context.phase;
    let lastStep = "",
      attempted = false,
      submittedAt = 0;
    const announce = async (step) => {
      if (step !== lastStep) {
        lastStep = step;
        await needsAuth(LOGIN_STEPS[step]);
      }
    };
    await announce("opening");
    await this.navigateToEditor(context);
    try {
      await context.driver.wait(
        async () => {
          check();
          const d = context.driver;
          try {
            if (await this.editor(context)) return true;
            await d.switchTo().defaultContent();
            const current = new URL(await d.getCurrentUrl());
            if (current.hostname === "nid.naver.com") {
              if (context.headless === true) {
                // Switch BEFORE submitting any credentials so 2FA stays in one visible
                // browser. Never restart an in-progress login/OTP challenge after a click.
                await announce("authentication_window");
                await this.changeMode(context, false);
                check();
                await this.navigateToEditor(context);
                return false;
              }
              const challenge = await loginChallenge(d);
              if (["two_factor", "captcha", "login_rejected"].includes(challenge)) {
                attempted = true;
                await announce(challenge);
                return false;
              }
              if (!attempted && challenge === "form") {
                if (!login.password) {
                  attempted = true;
                  await announce("manual_login");
                  return false;
                }
                const id = await find(d, "#id"),
                  password = await find(d, "#pw");
                if (id && password) {
                  const button = await loginButton(d);
                  if (!button) {
                    attempted = true;
                    await announce("manual_login");
                    return false;
                  }
                  await id.clear();
                  await id.sendKeys(login.username);
                  await password.clear();
                  await password.sendKeys(login.password);
                  if (
                    (await id.getAttribute("value")) !== login.username ||
                    (await password.getAttribute("value")) !== login.password
                  ) {
                    attempted = true;
                    await announce("manual_login");
                    return false;
                  }
                  await announce("submitting");
                  // Set before the click: navigation/interception must not repeatedly send login/2FA requests.
                  attempted = true;
                  submittedAt = Date.now();
                  try {
                    await button.click();
                  } catch (error) {
                    if (
                      ["ElementClickInterceptedError", "ElementNotInteractableError"].includes(
                        error.name,
                      )
                    ) {
                      await announce("manual_login");
                      return false;
                    }
                    if (error.name !== "TimeoutError" && !transientNavigationError(error))
                      throw error;
                  }
                  return false;
                }
              }
              await announce(
                challenge === "form" && (!submittedAt || Date.now() - submittedAt > 15000)
                  ? "manual_login"
                  : "login_pending",
              );
            } else {
              await announce("editor_pending");
            }
          } catch (error) {
            if (!transientNavigationError(error)) throw error;
            // A successful login may replace the page/frame between two WebDriver commands.
          }
          return false;
        },
        this.authTimeout,
        "네이버 추가 인증 시간이 지났습니다.",
        750,
      );
    } catch (error) {
      if (error.name === "TimeoutError")
        throw new UserError(
          lastStep === "two_factor"
            ? "네이버 2차 인증 대기 시간이 지났어요. 새 발행을 시작한 뒤 휴대폰 승인 또는 OTP 인증을 완료해 주세요."
            : lastStep === "captcha"
              ? "네이버 보안문자 확인 시간이 지났어요. 새 발행에서 Chrome의 보안문자를 직접 입력해 주세요."
              : "네이버 로그인이 완료되지 않았어요. 2차 인증 요청 단계까지 도달하지 못했을 수 있어요. 아이디·비밀번호와 Chrome의 로그인 안내를 확인해 주세요.",
        );
      if (error.name === "NoSuchWindowError" || error.name === "InvalidSessionIdError")
        throw new UserError(
          "네이버 로그인 창이 닫혔어요. 새 발행을 시작한 후 인증이 끝날 때까지 Chrome 창을 열어 두세요.",
        );
      throw error;
    }
    check();
    if (context.headless === false) await announce("background");
    await this.background(context, check);
    return context;
  }
  async prepare(context, input, paths, check) {
    if (context.headless === false)
      throw new UserError("백그라운드 전환이 완료되지 않아 글 입력을 중단했어요.");
    const d = context.driver;
    context.phase = "editor";
    if (!(await this.editor(context)))
      throw new UserError("네이버 글쓰기 화면을 확인하지 못했어요. 잠시 후 다시 확인해 주세요.");
    context.phase = "dialogs";
    // Explicitly dismiss the editor's saved-draft suggestion, never an arbitrary dialog.
    const draftCancel = await find(d, ".se-popup-button-cancel");
    if (draftCancel) {
      const isDraftDialog = await d.executeScript(
        `const popup = arguments[0].closest('.se-popup, .se-popup-container, [role="dialog"]'); return !!popup && /임시|작성 중|저장된/.test(popup.innerText);`,
        draftCancel,
      );
      if (isDraftDialog) await draftCancel.click();
    }
    const helpClose = await find(d, ".se-help-panel-close-button");
    if (helpClose) await helpClose.click();
    // Rechecking the same job must not duplicate text or overwrite another draft.
    for (const [phase, selector, text] of [
      ["title", SELECTORS.title, input.title],
      ["body", SELECTORS.body, input.text],
    ]) {
      check();
      context.phase = phase;
      const element = await visible(d, selector);
      const existing = normalize(await editorText(d, selector));
      if (existing && existing !== normalize(text))
        throw new UserError(
          `${phase === "title" ? "제목" : "본문"}에 다른 내용이 있어 덮어쓰지 않고 중단했어요. 취소 후 새 발행을 시작해 주세요.`,
        );
      if (!existing) await insertEditorText(element, text);
      const filled = normalize(await editorText(d, selector));
      if (filled !== normalize(text))
        throw new UserError(
          `${phase === "title" ? "제목" : "본문"} 입력을 확인하지 못했어요. 잠시 후 다시 확인해 주세요.`,
        );
    }
    context.phase = "photos";
    if (paths.length) {
      if (!context.photoUploadRequested) {
        if ((await d.findElements(By.css(".se-component.se-image, .se-component.se-video"))).length)
          throw new UserError(
            "편집기에 다른 사진이나 영상이 있어요. 취소 후 새 발행을 시작해 주세요.",
          );
        let intercepted = false;
        try {
          if (!(await d.findElements(By.css('input[type="file"][accept*="image"]'))).length) {
            // The toolbar creates the editor's file input and opens the OS picker together.
            // Suppress only the picker; let the editor create its own upload input/handlers.
            await d.sendDevToolsCommand("Page.setInterceptFileChooserDialog", { enabled: true });
            intercepted = true;
            await (await visible(d, 'button[data-name="image"], button[title="사진"]')).click();
          }
          const file = await d.wait(
            async () =>
              (
                await d.findElements(
                  By.css('input[type="file"][accept*="image"], input[type="file"]'),
                )
              )[0] || false,
            15000,
          );
          if (paths.length > 1 && (await file.getAttribute("multiple")) === null)
            throw new UserError(
              "사진 여러 장 첨부를 지원하는 입력란을 찾지 못했어요. 사진 한 장으로 다시 시도해 주세요.",
            );
          context.photoUploadRequested = true;
          await file.sendKeys(paths.join("\n"));
        } finally {
          // Restore normal manual uploads, including when preparation pauses after an error.
          if (intercepted)
            await d.sendDevToolsCommand("Page.setInterceptFileChooserDialog", { enabled: false });
        }
      }
      await d.wait(
        async () => {
          check();
          const images = await d.findElements(By.css(".se-component.se-image img"));
          if (images.length < paths.length) return false;
          return d.executeScript(
            'return arguments[0].every(i => i.complete && i.naturalWidth > 0 && !i.src.startsWith("blob:"));',
            images,
          );
        },
        90000,
        "사진 업로드 완료를 확인하지 못했습니다.",
        500,
      );
    }
    context.phase = "verify";
    const title = normalize(await editorText(d, SELECTORS.title));
    const body = normalize(await editorText(d, SELECTORS.body));
    if (title !== normalize(input.title) || body !== normalize(input.text))
      throw new UserError(
        "네이버 편집기에 입력된 글이 원문과 달라요. 취소 후 새 발행을 시작해 주세요.",
      );
    check();
    context.phase = "visibility";
    if (!(await find(d, SELECTORS.confirm))) await (await visible(d, SELECTORS.publish)).click();
    // Naver's publish dialog must explicitly expose and select 전체공개.
    const publicRadio = await d.wait(
      async () => {
        for (const label of await d.findElements(By.css("label"))) {
          if (
            (await label.getText()).replace(/\s/g, "") !== "전체공개" ||
            !(await label.isDisplayed())
          )
            continue;
          const id = await label.getAttribute("for");
          const candidates = id
            ? await d.findElements(By.id(id))
            : await label.findElements(By.css('input[type="radio"]'));
          const radio = candidates[0];
          if (radio && (await radio.getAttribute("type")) === "radio") return { label, radio };
        }
        return false;
      },
      15000,
      "전체공개 설정을 확인하지 못했습니다.",
      300,
    );
    await publicRadio.label.click();
    if (!(await publicRadio.radio.isSelected()))
      throw new UserError("전체공개 설정이 선택되지 않았어요. 발행을 중단했어요.");
    // A scheduling control, when present, must be set to immediate publication.
    let immediate = false,
      scheduling = false;
    for (const label of await d.findElements(By.css("label"))) {
      if (!(await label.isDisplayed())) continue;
      const name = normalize(await label.getText());
      if (name.includes("예약")) scheduling = true;
      if (!["현재", "즉시 발행", "지금 발행"].includes(name)) continue;
      const id = await label.getAttribute("for");
      if (!id) continue;
      const radio = await d.findElement(By.id(id));
      if ((await radio.getAttribute("type")) === "radio") {
        await label.click();
        if (!(await radio.isSelected())) throw new UserError("즉시 발행 설정을 확인해 주세요.");
        immediate = true;
      }
    }
    if (scheduling && !immediate)
      throw new UserError("즉시 발행 설정을 확인하지 못했어요. 발행을 중단했어요.");
    context.phase = "ready";
    const final = await visible(d, SELECTORS.confirm);
    if (normalize(await final.getText()) !== "발행" || !(await final.isEnabled()))
      throw new UserError("최종 발행 버튼을 확인하지 못했어요.");
    context.publicRadio = publicRadio.radio;
    context.finalButton = final;
  }
  async diagnostics(context) {
    // Structural data only: no text, field values, credentials, URLs, HTML or screenshots.
    return context.driver.executeScript(
      `
      const visible = e => !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
      const describe = selector => [...document.querySelectorAll(selector)].slice(0, 4).map(e => ({tag:e.tagName,visible:visible(e),editable:e.isContentEditable,childEditable:!!e.querySelector('[contenteditable="true"]')}));
      return {title:describe(arguments[0]),body:describe(arguments[1]),dialogs:describe('.se-popup,.se-popup-container,[role="dialog"]'),activeTag:document.activeElement?.tagName,activeEditable:!!document.activeElement?.isContentEditable};`,
      SELECTORS.title,
      SELECTORS.body,
    );
  }
  async publish(context, input) {
    if (context.headless === false)
      throw new UserError("백그라운드 전환이 완료되지 않아 발행을 중단했어요.");
    if (!(await context.publicRadio.isSelected()))
      throw new UserError("전체공개 설정이 바뀌었어요.");
    const d = context.driver;
    await context.finalButton.click(); // Exactly once. No retries after this line.
    return d.wait(
      async () => {
        await d.switchTo().defaultContent();
        let url = postUrl(await d.getCurrentUrl(), context.blogId);
        const frames = await d.findElements(By.css("iframe#mainFrame"));
        if (frames.length) {
          url = postUrl(await frames[0].getAttribute("src"), context.blogId) || url;
          await d.switchTo().frame(frames[0]);
        }
        if (!url || (await find(d, SELECTORS.publish))) return false;
        const title = await find(d, ".se-title-text, .se-documentTitle, .pcol1 .htitle");
        return title && normalize(await title.getText()) === normalize(input.title) ? url : false;
      },
      45000,
      "발행된 글 주소와 제목을 확인하지 못했습니다.",
      750,
    );
  }
  async close(job) {
    const context = this.drivers.get(job.id);
    if (!context) return;
    await quitDriver(context.driver);
    this.drivers.delete(job.id);
    await removeTree(context.profile);
  }
  async forget(owner) {
    this.memberCookies.delete(owner);
    const context = this.drivers.get(owner);
    if (context) {
      await quitDriver(context.driver);
      this.drivers.delete(owner);
    }
    await removeTree(join(this.root, "profiles", owner));
  }
  async release(job, remember, guestProfile) {
    if (guestProfile) {
      const context = this.drivers.get(job.id);
      if (!context) throw new UserError("네이버 연결을 유지하지 못했어요.");
      try {
        guestProfile.cookies = await this.transferableCookies(context, true);
      } finally {
        await quitDriver(context.driver);
        this.drivers.delete(job.id);
      }
      return;
    }
    if (!remember) return this.close(job);
    const context = this.drivers.get(job.owner);
    // Visible local authentication is parked; remote workers park every member job.
    if (context?.headless === false) await this.parkMember(job);
  }
  async parkMember(job) {
    const context = this.drivers.get(job.owner);
    this.memberCookies.delete(job.owner);
    if (!context) return;
    try {
      if (context.blogId && !["failed", "cancelled", "interrupted"].includes(job.status))
        this.memberCookies.set(job.owner, await this.transferableCookies(context, true));
    } finally {
      await quitDriver(context.driver);
      this.drivers.delete(job.owner);
    }
  }
  async shutdown() {
    await Promise.allSettled([...this.drivers.values()].map((c) => quitDriver(c.driver)));
    this.drivers.clear();
    this.memberCookies.clear();
  }
}
