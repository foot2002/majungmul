export type OfficialPlatform = "instagram" | "threads" | "facebook" | "youtube";
export type OfficialJob = {
  id: string;
  requestId: string;
  platform: OfficialPlatform;
  status: "queued" | "publishing" | "done" | "failed" | "uncertain";
  message: string;
  url?: string;
  createdAt: number;
  updatedAt: number;
};
export type OfficialStatus = {
  configured: boolean;
  connected: boolean;
  accounts: { id: string; name: string }[];
  selectedAccountId?: string;
  jobs: OfficialJob[];
  message?: string;
};
export type OfficialPost = {
  requestId: string;
  title: string;
  text: string;
  mediaIds: string[];
  madeForKids?: boolean;
  alteredContent?: boolean;
};
export class OfficialError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}
export class OfficialClient {
  constructor(
    private member: boolean,
    readonly platform: OfficialPlatform,
    private expectedUserId?: string,
  ) {}
  private async request<T>(
    action: string,
    method = "GET",
    data?: unknown,
    query: Record<string, string> = {},
  ): Promise<T> {
    const params = new URLSearchParams({
      mode: this.member ? "member" : "guest",
      platform: this.platform,
      action,
      ...(this.member && this.expectedUserId ? { expectedUserId: this.expectedUserId } : {}),
      ...query,
    });
    const isMedia = data instanceof Blob;
    let response: Response;
    try {
      response = await fetch(`/api/sns/official?${params}`, {
        method,
        credentials: "same-origin",
        signal: AbortSignal.timeout(isMedia ? 150000 : 30000),
        headers:
          data === undefined
            ? {}
            : { "Content-Type": isMedia ? data.type.split(";")[0]! : "application/json" },
        ...(data === undefined ? {} : { body: isMedia ? data : JSON.stringify(data) }),
      });
    } catch {
      throw new OfficialError(
        "SNS 서버 응답을 받지 못했어요. 연결·게시 상태를 다시 확인해 주세요.",
      );
    }
    const value = await response.json().catch(() => null);
    if (!response.ok) {
      const message = value?.error || value?.message;
      throw new OfficialError(
        typeof message === "string"
          ? message.slice(0, 500)
          : "SNS 요청을 처리하지 못했어요. 잠시 후 상태를 확인해 주세요.",
        response.status,
      );
    }
    if (!value || typeof value !== "object")
      throw new OfficialError("SNS 응답을 확인하지 못했어요. 게시 상태를 다시 확인해 주세요.");
    return value as T;
  }
  status(attempt?: string) {
    return this.request<OfficialStatus>("status", "GET", undefined, attempt ? { attempt } : {});
  }
  connect(popup = false) {
    return this.request<{ url: string; attempt?: string }>("connect", "POST", {
      ...(popup ? { popup } : {}),
      returnPath: this.member ? "/" : "/?mode=guest",
    });
  }
  select(accountId: string) {
    return this.request<OfficialStatus>("select", "POST", { accountId });
  }
  disconnect() {
    return this.request<OfficialStatus>("disconnect", "POST", {});
  }
  upload(blob: Blob) {
    return this.request<{ id: string }>("media", "POST", blob);
  }
  publish(post: OfficialPost) {
    return this.request<OfficialJob>("publish", "POST", post);
  }
  lookup(requestId: string) {
    return this.request<OfficialJob>("job", "GET", undefined, { requestId });
  }
  job(id: string) {
    return this.request<OfficialJob>("job", "GET", undefined, { id });
  }
}
