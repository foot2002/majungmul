import { By, Key } from "selenium-webdriver";
import { SeleniumBrowser } from "./browser.mjs";
import { PLATFORMS, socialPostUrl } from "./social-protocol.mjs";
import { UserError } from "./protocol.mjs";

const normalize = (text) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .trim();
const names = {
  create: ["만들기", "새 게시물", "새로운 게시물", "Create", "New post", "Create new post"],
  next: ["다음", "Next"],
  // "공유" is also the cross-posting settings accordion in the Korean composer.
  share: ["공유하기", "Share"],
  post: ["게시", "게시하기", "Post", "Publish"],
};
export async function visible(driver, selector, scope = null) {
  for (const el of await (scope || driver).findElements(By.css(selector)))
    if (await el.isDisplayed().catch(() => false)) return el;
  return null;
}
// Exact, visible accessible labels only. No arbitrary "last button" publishing fallback.
export async function labelled(driver, labels, scope = null) {
  const found = [];
  for (const el of await (scope || driver).findElements(
    By.css('button, [role="button"], a, tp-yt-paper-radio-button, tp-yt-paper-checkbox'),
  )) {
    if (!(await el.isDisplayed().catch(() => false)) || !(await el.isEnabled())) continue;
    if ((await el.getAttribute("aria-disabled")) === "true") continue;
    const icons = await el.findElements(By.css("svg[aria-label], img[alt]"));
    const iconLabels = await Promise.all(
      icons.map(
        async (icon) => (await icon.getAttribute("aria-label")) || (await icon.getAttribute("alt")),
      ),
    );
    const texts = [await el.getAttribute("aria-label"), await el.getText(), ...iconLabels].map(
      normalize,
    );
    if (texts.some((text) => labels.includes(text))) found.push(el);
  }
  if (found.length === 1) return found[0];
  // Collapse a labelled wrapper around the same control, never choose between siblings.
  return driver.executeScript((elements) => {
    const controls = elements.filter(
      (el) => !elements.some((other) => other !== el && el.contains(other)),
    );
    return controls.length === 1 ? controls[0] : null;
  }, found);
}
async function clickLabel(d, labels, scope = null) {
  const el = await labelled(d, labels, scope);
  if (!el) throw new UserError(`‘${labels[0]}’ 버튼을 확인하지 못했어요.`);
  await el.click();
}
async function fill(d, el, text) {
  if (!el) throw new UserError("글 입력란을 확인하지 못했어요.");
  const read = async () => normalize((await el.getAttribute("value")) ?? (await el.getText()));
  if ((await read()) === normalize(text)) return;
  await el.click();
  await el.sendKeys(
    Key.chord(process.platform === "darwin" ? Key.COMMAND : Key.CONTROL, "a"),
    Key.BACK_SPACE,
  );
  // Native input events, including Korean/emoji, without clipboard access.
  await d.sendDevToolsCommand("Input.insertText", { text });
  if ((await read()) !== normalize(text))
    throw new UserError("입력한 글이 원문과 달라요. 본문을 다시 확인해 주세요.");
}
async function upload(d, paths, video, scope = null) {
  const inputs = await (scope || d).findElements(By.css('input[type="file"]'));
  const eligible = [];
  for (const el of inputs) {
    const accept = (await el.getAttribute("accept")) || "";
    if (!accept || (video ? /video|mp4|webm/.test(accept) : /image|jpeg|jpg|png/.test(accept)))
      eligible.push(el);
  }
  if (eligible.length !== 1) throw new UserError("파일 첨부 입력란을 확인하지 못했어요.");
  if (paths.length > 1 && !(await eligible[0].getAttribute("multiple")))
    throw new UserError(
      "이 화면에서는 사진 여러 장 첨부를 확인할 수 없어요. 사진을 한 장 선택해 주세요.",
    );
  await eligible[0].sendKeys(paths.join("\n"));
}
export function profileUrl(platform, target) {
  return platform === "instagram"
    ? `https://www.instagram.com/${target}/`
    : platform === "threads"
      ? `https://www.threads.com/@${target}`
      : target;
}

export class SocialBrowser extends SeleniumBrowser {
  constructor(root, platform, options = {}) {
    super(root, options);
    this.platform = platform;
    this.config = PLATFORMS[platform];
  }
  async wait(context, fn, check, timeout = 20000) {
    return context.driver.wait(
      async () => {
        check();
        try {
          return await fn();
        } catch (error) {
          // Login and composer navigation can replace the elements being read.
          // Retry the bounded observation, never the final publication click.
          if (["StaleElementReferenceError", "NoSuchElementError", "NoSuchFrameError"].includes(error?.name))
            return false;
          throw error;
        }
      },
      timeout,
      "SNS 화면 확인 시간 초과",
      500,
    );
  }
  async identity(context) {
    const d = context.driver,
      platform = this.platform,
      target = context.target;
    const url = new URL(await d.getCurrentUrl());
    if (platform === "youtube") {
      if (
        url.hostname !== "studio.youtube.com" ||
        !url.pathname.startsWith(new URL(target).pathname)
      )
        return false;
      return Boolean(
        await visible(d, "ytcp-app ytcp-header, ytcp-header #avatar-btn, ytcp-entity-page"),
      );
    }
    if (platform === "facebook") {
      const expected = new URL(target);
      if (
        url.hostname !== "www.facebook.com" ||
        url.pathname.replace(/\/$/, "") !== expected.pathname.replace(/\/$/, "") ||
        (expected.searchParams.get("id") &&
          url.searchParams.get("id") !== expected.searchParams.get("id"))
      )
        return false;
      // Page management controls disappear when merely viewing somebody else's Page.
      const dashboard = await labelled(d, [
        "프로페셔널 대시보드",
        "Professional dashboard",
        "페이지 관리",
        "Manage Page",
      ]);
      const switchNeeded = await labelled(d, ["지금 전환", "Switch now", "전환", "Switch"]);
      return Boolean(dashboard && !switchNeeded);
    }
    const hosts = platform === "instagram" ? ["www.instagram.com", "instagram.com"] : ["www.threads.com", "threads.com", "www.threads.net", "threads.net"];
    if (url.protocol !== "https:" || !hosts.includes(url.hostname)) return false;
    // Only the account navigation/profile control proves identity; arbitrary feed links do not.
    return d.executeScript(
      (platform, target) => {
        const shown = (e) => e.getClientRects().length > 0;
        const anchors = [...document.querySelectorAll("a[href]")].filter(shown);
        const expected =
          platform === "instagram"
            ? `/${target}`
            : platform === "threads"
              ? `/@${target}`
              : new URL(target).pathname.replace(/\/$/, "");
        const isTarget = (a) => {
          const u = new URL(a.href);
          if (platform === "facebook") {
            const t = new URL(target);
            return (
              u.hostname.endsWith("facebook.com") &&
              u.pathname.replace(/\/$/, "") === expected &&
              (t.searchParams.get("id")
                ? u.searchParams.get("id") === t.searchParams.get("id")
                : true)
            );
          }
          const allowedHosts = platform === "instagram"
            ? ["www.instagram.com", "instagram.com"]
            : ["www.threads.com", "threads.com", "www.threads.net", "threads.net"];
          return u.protocol === "https:" && !u.port && allowedHosts.includes(u.hostname) &&
            u.pathname.replace(/\/$/, "").toLowerCase() === expected.toLowerCase();
        };
        const accountNavigation = (a) => {
          if (a.closest('main, article, [role="main"], [role="article"]')) return false;
          if (a.closest('nav, [role="navigation"]')) return true;
          // Instagram's desktop sidebar uses plain divs and an avatar-only link.
          // Require a separate navigation container, not a profile link in a feed.
          for (let parent = a.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
            if (parent.querySelector('main, article, [role="main"], [role="article"]')) return false;
            const routes = new Set([...parent.querySelectorAll('a[href]')].filter(shown).map(link => {
              const url = new URL(link.href);
              return ["www.instagram.com", "instagram.com"].includes(url.hostname) ? url.pathname : "";
            }));
            if (routes.has("/") && ["/explore/", "/reels/", "/direct/inbox/"].some(path => routes.has(path))) return true;
          }
          return false;
        };
        return anchors.some(
          (a) =>
            isTarget(a) &&
            (platform !== "instagram" || accountNavigation(a)) &&
            (/^(프로필|내 프로필|Profile|Your profile)$/i.test(
              (a.getAttribute("aria-label") || a.innerText || "").trim(),
            ) ||
              [...a.querySelectorAll("svg, img")].some((e) =>
                /^(프로필|내 프로필|Profile|Your profile)$/i.test(e.getAttribute("aria-label") || e.getAttribute("alt") || "") ||
                (platform === "instagram" && [
                  `${target.toLowerCase()}님의 프로필 사진`,
                  `${target.toLowerCase()}'s profile picture`,
                ].includes((e.getAttribute("alt") || "").trim().toLowerCase())),
              ) ||
              (platform === "facebook" &&
                a.closest('[role="navigation"]') &&
                /프로필|profile/i.test(a.getAttribute("aria-label") || ""))),
        );
      },
      platform,
      target,
    );
  }
  async login(job, login, remember, needsAuth, check) {
    const context = await this.open(job, remember);
    context.target = login.username;
    context.started = false;
    context.attached = false;
    context.phase = "editor";
    context.beforeUrls = new Set();
    const start =
      this.platform === "youtube" || this.platform === "facebook"
        ? context.target
        : this.config.home;
    await context.driver.get(start);
    let authenticated = false;
    try {
      authenticated = await this.wait(context, () => this.identity(context), check, 8000);
    } catch (e) {
      if (e.name !== "TimeoutError") throw e;
    }
    if (!authenticated) {
      await this.changeMode(context, false);
      if (!this.remote) await context.driver.get(start);
      await needsAuth({
        message:
          this.platform === "facebook"
            ? "열린 Chrome에서 로그인·추가 인증을 완료하고, 계정 메뉴에서 지정한 가게 페이지로 전환해 주세요. 개인 프로필로는 게시하지 않아요. 확인되면 자동으로 이어서 게시해요."
            : `열린 Chrome에서 ${this.config.label}에 로그인해 주세요. 추가 인증·보안 확인은 직접 완료해 주세요. 지정한 계정이 확인되면 자동으로 이어서 게시해요.`,
      });
      try {
        await this.wait(context, () => context.remoteInputBusy ? false : this.identity(context), check, this.authTimeout);
      } catch (e) {
        if (e.name === "TimeoutError")
          throw new UserError(
            "지정한 계정·페이지의 로그인을 확인하지 못했어요. 주소와 로그인 계정을 확인해 주세요.",
          );
        throw e;
      }
      await needsAuth({
        waiting: false,
        message: "로그인과 게시 대상을 확인했어요. 백그라운드 게시로 전환하고 있어요.",
      });
      await this.changeMode(context, true);
      await context.driver.get(start);
      await this.wait(context, () => this.identity(context), check);
    }
    return context;
  }
  async reveal(context) {
    if (!context.headless) return;
    await this.changeMode(context, false);
    await context.driver.get(
      this.platform === "youtube" || this.platform === "facebook"
        ? context.target
        : this.config.home,
    );
    // A browser restart loses the unsent editor. Recreate and verify it on retry.
    context.started = false;
    context.attached = false;
  }
  async background(context, check) {
    check();
    if (context.headless) return;
    await this.changeMode(context, true);
    await context.driver.get(
      this.platform === "youtube" || this.platform === "facebook"
        ? context.target
        : this.config.home,
    );
    context.started = false;
    context.attached = false;
    await this.wait(context, () => this.identity(context), check);
  }
  async links(context) {
    return (
      await context.driver.executeScript(
        'return [...document.querySelectorAll("a[href]")].map(a => a.href)',
      )
    )
      .map((url) => socialPostUrl(this.platform, url, context.target))
      .filter(Boolean);
  }
  async composer(context, check) {
    const d = context.driver;
    if (!context.started) {
      if (!(await this.identity(context)))
        throw new UserError("지정한 계정·페이지가 아니에요. 로그인과 게시 대상을 확인해 주세요.");
      if (this.platform !== "youtube") {
        await d.get(profileUrl(this.platform, context.target));
        await this.wait(context, () => this.identity(context), check);
        context.beforeUrls = new Set(await this.links(context));
      }
      if (this.platform === "instagram") await clickLabel(d, names.create);
      if (this.platform === "threads")
        await clickLabel(d, [
          ...names.create,
          "새로운 소식이 있나요?",
          "What's new?",
          "시작하기",
          "Start a thread",
        ]);
      if (this.platform === "facebook")
        await clickLabel(d, [
          "게시물 만들기",
          "Create post",
          "무슨 생각을 하고 계신가요?",
          "What's on your mind?",
        ]);
      if (this.platform === "youtube") {
        await clickLabel(d, ["만들기", "Create"]);
        await clickLabel(d, ["동영상 업로드", "Upload videos"]);
      }
      context.started = true;
    }
    return this.wait(
      context,
      () => visible(d, this.platform === "youtube" ? "ytcp-uploads-dialog" : '[role="dialog"]'),
      check,
    );
  }
  async prepare(context, input, paths, check) {
    const d = context.driver;
    if (this.platform === "youtube") return this.prepareYouTube(context, input, paths, check);
    let dialog = await this.composer(context, check);
    if (this.platform === "facebook") {
      // The composer must identify the requested Page as author as well as the account navigation.
      const actor = await d.executeScript(
        (dialog, target) =>
          [...dialog.querySelectorAll("a[href]")].some((a) => {
            const aUrl = new URL(a.href),
              t = new URL(target);
            return (
              aUrl.hostname.endsWith("facebook.com") &&
              aUrl.pathname.replace(/\/$/, "") === t.pathname.replace(/\/$/, "") &&
              (!t.searchParams.get("id") ||
                aUrl.searchParams.get("id") === t.searchParams.get("id"))
            );
          }),
        dialog,
        context.target,
      );
      if (!actor || !(await this.identity(context)))
        throw new UserError(
          "게시물 작성자가 지정한 가게 페이지인지 확인하지 못했어요. 페이지로 전환해 주세요.",
        );
    }
    if (paths.length && !context.attached) {
      // Never click "select files" (OS picker); send paths directly to the file input.
      if (this.platform === "instagram") {
        // The dialog appears before its upload input. Other page inputs belong
        // to profile-photo editing and must never receive the post's images.
        await this.wait(context, async () => {
          const current = await visible(d, '[role="dialog"]');
          if (!current || !(await current.findElements(By.css('input[type="file"]'))).length)
            return false;
          dialog = current;
          return true;
        }, check);
      }
      const fileInput = await dialog.findElements(By.css('input[type="file"]'));
      if (!fileInput.length && this.platform !== "instagram")
        await clickLabel(
          d,
          ["사진/동영상", "Photo/video", "첨부", "Attach media", "미디어 첨부", "Attach"],
          dialog,
        );
      await upload(d, paths, Boolean(input.mediaId), dialog);
      context.attached = true;
    }
    let editor;
    if (this.platform === "instagram") {
      ({ dialog, editor } = await this.instagramCaption(context, check));
    } else {
      editor = await this.wait(
        context,
        () => visible(d, '[contenteditable="true"][role="textbox"], textarea', dialog),
        check,
      );
    }
    await fill(d, editor, input.text);
    if (paths.length)
      await this.wait(
        context,
        async () => {
          const previews = await dialog.findElements(
            By.css(
              'img[src^="blob:"], img[src^="data:"], video, canvas, [aria-label*="Remove photo"], [aria-label*="사진 삭제"], [aria-label*="Remove attachment"]',
            ),
          );
          let count = 0;
          for (const el of previews) if (await el.isDisplayed().catch(() => false)) count++;
          return (
            count >= (input.mediaId ? 1 : paths.length) &&
            !(await visible(d, '[role="progressbar"]', dialog))
          );
        },
        check,
        90000,
      );
    const publish = await labelled(
      d,
      this.platform === "instagram" ? names.share : names.post,
      dialog,
    );
    if (!publish)
      throw new UserError(
        "게시 준비가 완료된 버튼을 확인하지 못했어요. 공개 범위·첨부 파일 상태를 확인해 주세요.",
      );
    // Instagram/Threads account privacy is confirmed by the user before submission.
    // Reply permissions are separate; never silently change them.
    context.publishButton = publish;
    context.editor = editor;
    context.dialog = dialog;
    context.phase = "ready";
  }
  async instagramCaption(context, check) {
    const d = context.driver;
    let previous = null;
    for (let step = 0; step <= 4; step++) {
      const current = await this.wait(context, async () => {
        // Instagram can update the same dialog or replace it between crop,
        // filter and caption. Observe BOTH possible destinations on every poll.
        const dialog = await visible(d, '[role="dialog"]');
        if (!dialog) return false;
        const editor = await visible(
          d, 'textarea[aria-label], [contenteditable="true"][role="textbox"]', dialog,
        );
        if (editor) return { dialog, editor };
        const next = await labelled(d, names.next, dialog);
        if (!next) return false;
        const heading = await d.executeScript(el =>
          [...el.querySelectorAll('h1, h2, h3, [role="heading"]')]
            .filter(e => e.getClientRects().length > 0)
            .map(e => e.textContent.trim()).join("\n"), dialog);
        const id = await next.getId();
        // A still-visible old Next button does not mean the transition finished.
        if (previous && (previous.heading && heading
          ? previous.heading === heading
          : previous.id === id)) return false;
        return { dialog, next, id, heading };
      }, check, 60000);
      if (current.editor) return current;
      if (step === 4) break;
      check();
      // Mutations stay outside the observation retry loop.
      await current.next.click();
      previous = current;
    }
    throw new UserError("인스타그램 캡션 입력 화면으로 이동하지 못했어요.");
  }
  async prepareYouTube(context, input, paths, check) {
    const d = context.driver,
      dialog = await this.composer(context, check);
    if (!context.attached) {
      await upload(d, paths, true, dialog);
      context.attached = true;
    }
    const title = await this.wait(
      context,
      () =>
        visible(d, '#title-textarea #textbox, #title-textarea [contenteditable="true"]', dialog),
      check,
      120000,
    );
    const description = await visible(
      d,
      '#description-textarea #textbox, #description-textarea [contenteditable="true"]',
      dialog,
    );
    await fill(d, title, input.title);
    await fill(d, description, input.text);
    const audience = await visible(
      d,
      `tp-yt-paper-radio-button[name="${input.madeForKids ? "VIDEO_MADE_FOR_KIDS_MFK" : "VIDEO_MADE_FOR_KIDS_NOT_MFK"}"]`,
      dialog,
    );
    if (!audience) throw new UserError("아동용 콘텐츠 선택 항목을 확인하지 못했어요.");
    if ((await audience.getAttribute("aria-checked")) !== "true") await audience.click();
    const more = await labelled(d, ["자세히 보기", "Show more"], dialog);
    if (more) await more.click();
    const altered = await visible(
      d,
      `ytcp-video-metadata-altered-content tp-yt-paper-radio-button[name="${input.alteredContent ? "VIDEO_HAS_ALTERED_CONTENT_YES" : "VIDEO_HAS_ALTERED_CONTENT_NO"}"], #altered-content tp-yt-paper-radio-button[name="${input.alteredContent ? "YES" : "NO"}"]`,
      dialog,
    );
    if (!altered)
      throw new UserError(
        "변경된 콘텐츠(AI 생성) 선택 항목을 확인하지 못했어요. 열린 YouTube Studio에서 해당 항목을 확인해 주세요.",
      );
    if ((await altered.getAttribute("aria-checked")) !== "true") await altered.click();
    // Studio's own drafts can remain after cancellation; this code never publishes them twice.
    for (let i = 0; i < 4; i++) {
      check();
      if (await visible(d, 'tp-yt-paper-radio-button[name="PUBLIC"]', dialog)) break;
      await clickLabel(d, names.next, dialog);
      await d.sleep(500);
    }
    const publicOption = await this.wait(
      context,
      () => visible(d, 'tp-yt-paper-radio-button[name="PUBLIC"]', dialog),
      check,
    );
    if ((await publicOption.getAttribute("aria-checked")) !== "true") await publicOption.click();
    if ((await publicOption.getAttribute("aria-checked")) !== "true")
      throw new UserError("유튜브 전체 공개 설정을 확인하지 못했어요.");
    const publish = await this.wait(
      context,
      () => labelled(d, ["게시", "Publish"], dialog),
      check,
      120000,
    );
    context.publishButton = publish;
    context.dialog = dialog;
    context.phase = "ready";
  }
  async publish(context, input) {
    const d = context.driver;
    if (context.headless === false) throw new UserError("백그라운드 전환을 확인하지 못했어요.");
    if (context.phase !== "ready" || !context.publishButton)
      throw new UserError("게시 준비가 완료되지 않았어요.");
    // Check the exact original text immediately before committing. Do not select a different button.
    if (
      context.editor &&
      normalize(
        (await context.editor.getText()) || (await context.editor.getAttribute("value")),
      ) !== normalize(input.text)
    )
      throw new UserError("게시 직전에 본문이 변경됐어요.");
    if (!(await this.identity(context))) throw new UserError("게시 직전에 계정이 변경됐어요.");
    await context.publishButton.click();
    if (this.platform === "youtube") {
      return this.wait(
        context,
        async () => {
          const success = await visible(d, "ytcp-video-share-dialog");
          if (!success) return false;
          const urls = await success.findElements(By.css("a[href]"));
          for (const a of urls) {
            const url = socialPostUrl("youtube", await a.getAttribute("href"), input.target);
            if (url) return url;
          }
          return false;
        },
        () => {},
        120000,
      );
    }
    await this.wait(
      context,
      async () => {
        if (!(await visible(d, '[role="dialog"]'))) return true;
        return Boolean(
          await d.executeScript(
            "return /Your post has been shared|게시물이 공유되었습니다|게시물이 공유되었어요/.test(document.body.innerText)",
          ),
        );
      },
      () => {},
      60000,
    );
    await d.get(profileUrl(this.platform, context.target));
    // Only a new permalink with matching content and account identity confirms success.
    return this.wait(
      context,
      async () => {
        if (!(await this.identity(context))) return false;
        const candidates = (await this.links(context)).filter(
          (url) => !context.beforeUrls.has(url),
        );
        for (const url of candidates) {
          const match = await d.executeScript(
            (url, text) => {
              const normalize = (x) => (x || "").replace(/\s+/g, " ").trim();
              const a = [...document.querySelectorAll("a[href]")].find(
                (a) => a.href.replace(/\/$/, "") === url.replace(/\/$/, ""),
              );
              const card = a?.closest('article, [role="article"]');
              return card && normalize(card.innerText).includes(normalize(text));
            },
            url,
            input.text,
          );
          if (match) return url;
        }
        // Instagram profile thumbnails have no caption. Inspect only the newly appeared post.
        if (this.platform === "instagram" && candidates[0]) {
          await d.get(candidates[0]);
          const article = await visible(d, "article");
          if (
            article &&
            normalize(await article.getText()).includes(normalize(input.text)) &&
            (await this.identity(context))
          )
            return candidates[0];
        }
        return false;
      },
      () => {},
      45000,
    );
  }
}
