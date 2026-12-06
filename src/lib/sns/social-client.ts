import { ConnectorError, NaverClient, type NaverJob, type NaverStatus } from "./naver-client";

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
    super(member, false);
  }
  private get base() {
    return `/sns/${this.platform}`;
  }
  override async status() {
    await this.connect();
    const health = await this.request<{ channels?: string[] }>("/health");
    if (!health.channels?.includes(this.platform))
      throw new ConnectorError(
        "이 채널을 사용하려면 SNS 실행기를 종료한 뒤 npm run sns:connector로 새 버전을 실행해 주세요.",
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
      response = await fetch(`http://127.0.0.1:43127${this.base}/media`, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        signal: AbortSignal.timeout(120000),
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": blob.type.split(";")[0] || "application/octet-stream",
        },
        body: blob,
      });
    } catch {
      throw new ConnectorError("영상 전송을 완료하지 못했어요. SNS 실행기 연결을 확인해 주세요.");
    }
    const value = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ConnectorError(value.error || "영상 파일을 확인해 주세요.", response.status);
    return value as { id: string; duration: number; width: number; height: number };
  }
  async removeMedia(id: string) {
    await this.connect();
    return this.request(`${this.base}/media/${encodeURIComponent(id)}`, "DELETE");
  }
}
