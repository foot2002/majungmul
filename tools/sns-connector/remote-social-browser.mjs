import { SocialBrowser } from "./social-browser.mjs";
import { withRemoteControls } from "./remote-browser.mjs";
import { UserError } from "./protocol.mjs";

const AUTH_HOSTS = {
  instagram: ["www.instagram.com", "instagram.com", "www.facebook.com", "m.facebook.com"],
  threads: [
    "www.threads.com",
    "threads.com",
    "www.threads.net",
    "threads.net",
    "www.instagram.com",
    "instagram.com",
    "www.facebook.com",
  ],
  facebook: ["www.facebook.com", "facebook.com", "m.facebook.com", "accountscenter.facebook.com"],
  youtube: ["studio.youtube.com", "www.youtube.com", "accounts.google.com"],
};
class PlatformBrowser extends SocialBrowser {
  constructor(root, options) {
    super(root, options.platform, options);
  }
}

// Reuse Naver's bounded, user-operated screenshot/input transport, while keeping
// each channel's login profile and host allowlist separate. Chrome never restarts
// while an OTP or security challenge is in progress.
export class RemoteSocialBrowser extends withRemoteControls(PlatformBrowser) {
  constructor(root, platform, options = {}) {
    super(root, { ...options, platform });
    this.remote = true;
  }
  async authContext(job) {
    const context = [...this.drivers.values()].find((c) => c.remoteJobId === job.id);
    if (
      job.status !== "needs_auth" ||
      job.cancelRequestedAt ||
      !context ||
      context.headless !== false
    )
      throw new UserError("로그인·추가 인증 대기 중에만 조작할 수 있어요.", 409);
    const url = await context.driver.getCurrentUrl();
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      parsed.port ||
      parsed.username ||
      parsed.password ||
      !AUTH_HOSTS[this.platform].includes(parsed.hostname)
    )
      throw new UserError("SNS 로그인 화면이 이동했어요. 상태를 다시 확인해 주세요.", 409);
    return { context, url };
  }
  async input(job, input) {
    try {
      return await super.input(job, input);
    } catch (error) {
      if (error instanceof UserError)
        error.message = error.message.replaceAll("네이버", this.config.label);
      throw error;
    }
  }
  userMessage(message) {
    if (this.visibleAuthComparison && message.includes("열린 Chrome에서"))
      return "인증 비교 모드예요. 앱과 열린 Chrome은 같은 로그인 화면이에요. Chrome 창에서 직접 로그인·추가 인증을 진행해 주세요. 인증이 완료되면 요청한 콘텐츠가 자동 게시돼요. " +
        (this.platform === "facebook" ? "게시 전 지정한 가게 페이지로 전환해 주세요." : "");
    return message
      .replaceAll("열린 Chrome에서", "아래 로그인 화면에서")
      .replaceAll("이 화면의", "이 페이지의")
      .replaceAll("실행기가", "서버 작업이")
      .replaceAll("열린 Chrome", "SNS 화면");
  }
  async reveal() {
    // Editor errors are retried only by the explicit retry action. Do not expose
    // an editor as a login screen or let a retry reset and duplicate an upload.
  }
  async background(context, check) {
    check();
    await this.changeMode(context, true);
  }
}
