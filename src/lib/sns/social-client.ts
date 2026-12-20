import {
  ConnectorError,
  NaverClient,
  type NaverJob,
  type NaverStatus,
  type NaverAuthScreen,
  type NaverAuthInput,
  type NaverAuthInputResult,
} from "./naver-client";

export type SocialPlatform = "instagram" | "threads" | "facebook" | "youtube";
export type SocialPost = {
  requestId: string;
  target: string;
  title: string;
  text: string;
  photos: string[];
  mediaId?: string;
  madeForKids?: boolean;
  alteredContent?: boolean;
  publicAccount?: boolean;
  visibility: "public";
  remember: boolean;
};
export class SocialClient extends NaverClient {
  constructor(
    member: boolean,
    readonly platform: SocialPlatform,
  ) {
    super(member, true, "/api/sns/social", true);
  }
  private get base() {
    return `/sns/${this.platform}`;
  }
  override async status() {
    await this.connect();
    const health = await this.request<{ channels?: string[] }>("/health");
    if (!health.channels?.includes(this.platform))
      throw new ConnectorError(
        "서버 실행기에 이 SNS 채널이 아직 반영되지 않았어요. 관리자에게 업데이트를 요청해 주세요.",
      );
    return this.read<NaverStatus>(`${this.base}/status`);
  }
  override async publish(post: SocialPost) {
    await this.connect();
    return this.request<NaverJob>(`${this.base}/jobs`, "POST", post);
  }
  override async job(id: string) {
    return this.read<NaverJob>(`${this.base}/jobs/${encodeURIComponent(id)}`);
  }
  override async lookup(id: string) {
    return this.read<NaverJob>(`${this.base}/requests?id=${encodeURIComponent(id)}`);
  }
  override async retry(id: string) {
    await this.connect();
    return this.request<NaverJob>(`${this.base}/jobs/${encodeURIComponent(id)}/retry`, "POST", {});
  }
  override async cancel(id: string) {
    await this.connect();
    return this.request<NaverJob>(`${this.base}/jobs/${encodeURIComponent(id)}/cancel`, "POST", {});
  }
  override async forget() {
    await this.connect();
    return this.request(`${this.base}/account`, "DELETE");
  }
  async upload(blob: Blob) {
    await this.connect();
    let response: Response;
    try {
      response = await fetch(
        `${this.remoteEndpoint}?${new URLSearchParams({ path: `${this.base}/media`, mode: this.member ? "member" : "guest" })}`,
        {
          method: "POST",
          credentials: "same-origin",
          signal: AbortSignal.timeout(150000),
          headers: {
            "Content-Type": blob.type.split(";")[0] || "application/octet-stream",
          },
          body: blob,
        },
      );
    } catch {
      throw new ConnectorError("영상 전송을 완료하지 못했어요. 서버 연결을 확인해 주세요.");
    }
    const value = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ConnectorError(value.error || "영상 파일을 확인해 주세요.", response.status);
    return value as { id: string; duration: number; width: number; height: number };
  }
  override async screen(id: string) {
    return this.read<NaverAuthScreen>(`${this.base}/jobs/${encodeURIComponent(id)}/screen`);
  }
  override async input(id: string, frame: string, input: NaverAuthInput) {
    await this.connect();
    return this.request<NaverAuthInputResult>(
      `${this.base}/jobs/${encodeURIComponent(id)}/input`,
      "POST",
      { ...input, frame },
    );
  }
  async removeMedia(id: string) {
    await this.connect();
    return this.request(`${this.base}/media/${encodeURIComponent(id)}`, "DELETE");
  }
}
