const BASE = "http://127.0.0.1:43127";
export type NaverJob = {
  kind: "connect" | "publish";
  id: string;
  requestId: string;
  status: string;
  message: string;
  authStep?: string;
  failureStage?: string;
  errorCode?: string;
  url?: string;
  blogUrl?: string;
  deadlineAt?: number;
  cancelRequestedAt?: number;
};
export type NaverStatus = {
  connected: boolean;
  blogUrl?: string;
  expiresAt?: number;
  saved: boolean;
  username: string;
  jobs: NaverJob[];
  capacity?: { busy: boolean };
};
export type NaverAuthScreen = { id: string; image: string; width: number; height: number };
export type NaverAuthInputResult = {
  ok: boolean;
  confirmationClick?: boolean | null;
  target?: "confirm" | "button" | "input" | "other";
  clickObserved?: boolean | null;
  targetDisabled?: boolean;
  buttonKind?: "next" | "confirm" | "other";
};
export type NaverAuthInput =
  | { type: "confirm" }
  | { type: "click"; x: number; y: number }
  | { type: "text"; text: string }
  | { type: "key"; key: string }
  | { type: "scroll"; delta: number };
export type NaverPost = {
  requestId: string;
  title: string;
  text: string;
  photos: string[];
  visibility: "public";
  remember: boolean;
  credentials?: { username: string; password: string };
};
export const isNaverTerminal = (status: string) =>
  ["done", "failed", "uncertain", "interrupted", "cancelled"].includes(status);
export class ConnectorError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}
// Multiple views may mount before the guest session cookie arrives. Only the
// concurrent cookie handshake is shared; status reads and publish jobs are independent.
const remoteTickets = new Map<string, Promise<{ expires: number } | null>>();

export class NaverClient {
  protected token = "";
  private validatedUntil = 0;
  private connecting: Promise<void> | null = null;
  isRemote = false;
  private transportSelected = false;
  constructor(
    protected member: boolean,
    private allowServer = true,
    protected remoteEndpoint = "/api/sns/naver",
    private serverOnly = false,
    private expectedUserId?: string,
  ) {
    // This capability identifies only the guest's connector session; no password is stored in the page.
    if (!member && !serverOnly)
      try {
        const saved = JSON.parse(sessionStorage.getItem("mj-naver-guest-session") || "null");
        if (typeof saved?.token === "string" && saved?.expires > Date.now())
          this.token = saved.token;
      } catch {
        /* Storage may be disabled. */
      }
  }
  protected async request<T>(path: string, method = "GET", data?: unknown): Promise<T> {
    if (this.isRemote) return this.remoteRequest<T>({ path }, method, data);
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}`, {
        method,
        mode: "cors",
        credentials: "omit",
        signal: AbortSignal.timeout(20000),
        headers: {
          ...(this.token && path !== "/health" && path !== "/auth/connect"
            ? { Authorization: `Bearer ${this.token}` }
            : {}),
          ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
      });
    } catch {
      throw new ConnectorError(
        "SNS 실행기에 연결하지 못했어요. 이 PC에서 npm run sns:connector를 실행하고 브라우저의 로컬 네트워크 접근을 허용해 주세요.",
      );
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ConnectorError(
        result.error || "SNS 연결 요청을 처리하지 못했어요.",
        response.status,
      );
    return result as T;
  }
  protected async remoteRequest<T>(
    query: Record<string, string>,
    method = "GET",
    data?: unknown,
  ): Promise<T> {
    let response: Response;
    try {
      const params = new URLSearchParams({ ...query, mode: this.member ? "member" : "guest", ...(this.member && this.expectedUserId ? { expectedUserId: this.expectedUserId } : {}) });
      response = await fetch(`${this.remoteEndpoint}?${params}`, {
        method,
        credentials: "same-origin",
        signal: AbortSignal.timeout(20000),
        headers: data !== undefined ? { "Content-Type": "application/json" } : {},
        ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
      });
    } catch {
      throw new ConnectorError(
        this.serverOnly
          ? "서버의 SNS 발행에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 상태를 다시 확인해 주세요."
          : "서버의 네이버 발행에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 상태를 다시 확인해 주세요.",
      );
    }
    const value = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ConnectorError(
        value.error || "서버 발행 요청을 처리하지 못했어요.",
        response.status,
      );
    return value as T;
  }
  private async prepareTransportTicket() {
    if (this.allowServer && !this.transportSelected) {
      const config = await this.remoteRequest<{ enabled: boolean }>({ op: "config" });
      if (typeof config.enabled !== "boolean")
        throw new ConnectorError("서버 발행 설정을 확인하지 못했어요. 화면을 새로고침해 주세요.");
      if (this.serverOnly && !config.enabled)
        throw new ConnectorError(
          "서버 SNS 발행이 아직 설정되지 않았어요. 관리자에게 연결 상태 확인을 요청해 주세요.",
        );
      this.isRemote = config.enabled;
      this.transportSelected = true;
    }
    if (!this.isRemote) return null;
    return this.remoteRequest<{ expires: number }>({ op: "connect" }, "POST", {});
  }
  private async remoteTicket() {
    if (!this.serverOnly || this.remoteEndpoint !== "/api/sns/naver" || (this.member && !this.expectedUserId)) return this.prepareTransportTicket();
    const key = JSON.stringify([this.remoteEndpoint, this.member, this.expectedUserId]);
    const ongoing = remoteTickets.get(key);
    if (ongoing) return ongoing;
    const ticket = this.prepareTransportTicket();
    remoteTickets.set(key, ticket);
    try {
      return await ticket;
    } finally {
      remoteTickets.delete(key);
    }
  }
  async connect() {
    if (this.connecting) return this.connecting;
    if (this.token && this.validatedUntil > Date.now() + 30_000) return;
    this.connecting = (async () => {
      const session = await this.remoteTicket();
      if (session) {
        this.isRemote = true;
        this.transportSelected = true;
        this.token = "server-cookie";
        this.validatedUntil = session.expires;
        return;
      }
      if (
        window.location.protocol !== "https:" &&
        !["localhost", "127.0.0.1"].includes(window.location.hostname)
      )
        throw new ConnectorError(
          "이 PC의 SNS 실행기는 HTTPS 사이트 또는 localhost 화면에서 연결할 수 있어요. 현재 IP의 HTTP 화면은 HTTPS 설정이 필요해요.",
        );
      const health = await this.request<{
        version: number;
        service: string;
        sessionHandshake?: boolean;
      }>("/health");
      if (
        health.version !== 3 ||
        health.service !== "majungmul-sns-connector" ||
        !health.sessionHandshake
      )
        throw new ConnectorError(
          "SNS 실행기를 종료한 뒤 npm run sns:connector로 새 버전을 실행해 주세요.",
        );
      let ticket: string | undefined;
      if (this.member) {
        const response = await fetch("/api/sns/member-ticket", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "issue" }),
          signal: AbortSignal.timeout(15000),
        });
        const value = await response.json();
        if (!response.ok || !value.ticket)
          throw new ConnectorError(
            value.error || "마중물에 다시 로그인해 주세요.",
            response.status,
          );
        ticket = value.ticket;
      }
      const value = await this.request<{ token: string; expires: number }>(
        "/auth/connect",
        "POST",
        {
          mode: this.member ? "member" : "guest",
          ticket,
          resumeToken: this.token || undefined,
        },
      );
      if (!value.token || !Number.isFinite(value.expires) || value.expires <= Date.now())
        throw new ConnectorError(
          "SNS 실행기의 연결 응답을 확인하지 못했어요. 실행기를 다시 켜 주세요.",
        );
      this.token = value.token;
      this.validatedUntil = value.expires;
      if (!this.member)
        try {
          sessionStorage.setItem(
            "mj-naver-guest-session",
            JSON.stringify({ token: this.token, expires: value.expires }),
          );
        } catch {
          /* Optional reload recovery. */
        }
    })();
    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
  }
  protected async read<T>(path: string): Promise<T> {
    await this.connect();
    const usedToken = this.token;
    try {
      return await this.request<T>(path);
    } catch (e) {
      if (!(e instanceof ConnectorError) || e.status !== 401) throw e;
      // Only read operations recover automatically. Never replay a public-publish POST.
      // An older concurrent response must not invalidate a newly established session.
      if (this.token === usedToken) this.validatedUntil = 0;
      await this.connect();
      return this.request<T>(path);
    }
  }
  async status(): Promise<NaverStatus> {
    return this.read<NaverStatus>("/naver/status");
  }
  async connectAccount(input: {
    requestId: string;
    credentials?: { username: string; password: string };
  }) {
    await this.connect();
    return this.request<NaverJob>("/naver/connections", "POST", input);
  }
  async publish(post: NaverPost) {
    await this.connect();
    return this.request<NaverJob>("/naver/jobs", "POST", post);
  }
  async job(id: string) {
    return this.read<NaverJob>(`/naver/jobs/${encodeURIComponent(id)}`);
  }
  async lookup(id: string) {
    return this.read<NaverJob>(`/naver/requests?id=${encodeURIComponent(id)}`);
  }
  async cancel(id: string) {
    await this.connect();
    return this.request<NaverJob>(`/naver/jobs/${encodeURIComponent(id)}/cancel`, "POST", {});
  }
  async retry(id: string) {
    await this.connect();
    return this.request<NaverJob>(`/naver/jobs/${encodeURIComponent(id)}/retry`, "POST", {});
  }
  async forget() {
    await this.connect();
    return this.request("/naver/account", "DELETE");
  }
  async screen(id: string) {
    await this.connect();
    if (!this.isRemote) throw new ConnectorError("서버 발행에서만 인증 화면을 확인할 수 있어요.");
    return this.read<NaverAuthScreen>(`/naver/jobs/${encodeURIComponent(id)}/screen`);
  }
  async input(id: string, frame: string, input: NaverAuthInput) {
    await this.connect();
    if (!this.isRemote) throw new ConnectorError("서버 발행에서만 인증 입력을 보낼 수 있어요.");
    return this.request<NaverAuthInputResult>(
      `/naver/jobs/${encodeURIComponent(id)}/input`,
      "POST",
      { ...input, frame },
    );
  }
}
