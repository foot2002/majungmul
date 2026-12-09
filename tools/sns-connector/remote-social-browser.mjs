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
