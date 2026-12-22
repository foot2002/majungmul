import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Vault, atomicJson } from "./storage.mjs";
import { UserError, postInput, credentials, terminal, postUrl, digest } from "./protocol.mjs";

const publicJob = (job) =>
  Object.fromEntries(
    [
      "id",
      "kind",
      "requestId",
      "status",
      "message",
      "url",
      "blogUrl",
      "createdAt",
      "phaseStartedAt",
      "cancelRequestedAt",
      "authStep",
      "failureStage",
      "errorCode",
    ].map((key) => [key, job[key]]),
  );
export class Connector {
  constructor(root, browser, { attentionTimeout = 300000, maxConcurrent = 4 } = {}) {
    this.root = root;
    this.browser = browser;
    this.vault = new Vault(root);
    this.jobs = new Map();
    this.guests = new Map();
    this.locks = new Set();
    this.operations = new Map();
    this.cancelled = new Set();
    this.writes = Promise.resolve();
    this.attentionTimeout = attentionTimeout;
    this.attention = new Map();
    this.maxConcurrent = maxConcurrent;
    this.stopping = false;
  }
  async init() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await this.vault.init();
    for (const profile of this.guests.values()) clearTimeout(profile.timer);
    this.guests.clear();
    try {
      const saved = JSON.parse(await readFile(join(this.root, "naver-jobs.json"), "utf8"));
      for (const job of saved) {
        job.kind ??= "publish";
        if (!terminal(job.status)) {
          job.status = job.status === "publishing" ? "uncertain" : "interrupted";
          job.message =
            job.kind === "connect"
              ? "실행기가 종료되어 네이버 연결이 중단됐어요."
              : "실행기가 종료되어 중단됐어요. 네이버 블로그에서 발행 여부를 확인해 주세요. 자동으로 다시 발행하지 않아요.";
          if (this.browser.userMessage) job.message = this.browser.userMessage(job.message);
        }
        this.jobs.set(job.id, job);
      }
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    await rm(join(this.root, "uploads"), { recursive: true, force: true });
    await rm(join(this.root, "guest-profiles"), { recursive: true, force: true });
    await this.persist();
  }
  persist() {
    const snapshot = [...this.jobs.values()];
    const task = this.writes
      .catch(() => {})
      .then(() => atomicJson(join(this.root, "naver-jobs.json"), snapshot));
    this.writes = task;
    return task;
  }
  // The profile id is unique to a single connection. Expiry cannot delete a new
  // connection or close a browser in use by an already admitted operation.
  guest(owner) {
    const profile = this.guests.get(owner);
    if (!profile || profile.expiresAt > Date.now()) return profile;
    if (!this.locks.has(owner)) void this.dropGuest(owner).catch(() => {});
    return undefined;
  }
  async dropGuest(owner, profile = this.guests.get(owner)) {
    if (!profile) return;
    if (this.guests.get(owner) === profile) this.guests.delete(owner);
    clearTimeout(profile.timer);
    profile.cookies = [];
    await rm(join(this.root, "guest-profiles", profile.id), {
      recursive: true,
      force: true,
      maxRetries: 12,
      retryDelay: 150,
    });
  }
  async status(session) {
    const saved = session.member ? await this.vault.read(session.owner) : null;
    const account = session.member ? saved : this.guest(session.owner);
    return {
      connected: Boolean(account && account.connected !== false),
      saved: Boolean(saved),
      username: account?.username || "",
      blogUrl: account?.blogUrl,
      expiresAt: account?.expiresAt,
      jobs: [...this.jobs.values()]
        .filter((j) => j.owner === session.owner)
        .slice(-10)
        .map(publicJob),
    };
  }
  get(session, id) {
    const job = this.jobs.get(id);
    if (!job || job.owner !== session.owner) throw new UserError("발행 작업을 찾지 못했어요.", 404);
    return publicJob(job);
  }
  byRequest(session, id) {
    const job = [...this.jobs.values()].find(
      (j) => j.owner === session.owner && j.requestId === id,
    );
    if (!job) throw new UserError("발행 작업을 찾지 못했어요.", 404);
    return publicJob(job);
  }
  async connect(session, value) {
    const login = credentials(value?.credentials);
    if (
      typeof value?.requestId !== "string" ||
      !/^[a-zA-Z0-9-]{16,80}$/.test(value.requestId)
    )
      throw new UserError("네이버 연결 요청을 확인해 주세요.");
    return this.start(session, value, "connect", {
      requestId: value.requestId,
      photos: [],
      hash: digest(login?.username || "interactive-login"),
    });
  }
  async create(session, value) {
    return this.start(session, value, "publish", postInput(value));
  }
  async start(session, value, kind, input) {
    if (this.stopping)
      throw new UserError("서버 발행을 복구하고 있어요. 잠시 후 다시 확인해 주세요.", 503);
    const old = [...this.jobs.values()].find(
      (j) => j.owner === session.owner && j.requestId === input.requestId,
    );
    if (old) {
      if (old.kind !== kind || old.hash !== input.hash)
        throw new UserError("이미 보낸 발행 요청의 내용이 달라졌어요.", 409);
      return publicJob(old);
    }
    if (this.locks.has(session.owner))
      throw new UserError("이 계정의 발행 작업이 진행 중이에요.", 409);
    if (this.locks.size >= this.maxConcurrent)
      throw new UserError("진행 중인 발행이 많아요. 잠시 후 다시 시도해 주세요.", 429);
    const current = !session.member && this.guest(session.owner);
    this.locks.add(session.owner);
    try {
      const supplied = credentials(value.credentials);
      const saved = session.member ? await this.vault.read(session.owner) : null;
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      if (current && (kind === "connect" || (supplied && current.username !== supplied.username)))
        throw new UserError("기존 네이버 연결을 해제한 뒤 다시 연결해 주세요.", 409);
      const login =
        supplied || (saved && { ...saved }) || (current && { username: current.username }) ||
        (kind === "connect" ? { username: "" } : null);
      if (!login) throw new UserError("네이버 아이디와 비밀번호를 입력해 주세요.");
      // Changing an account requires explicitly forgetting the previous connection.
      if (saved && supplied && saved.username !== supplied.username)
        throw new UserError("다른 네이버 계정은 저장된 연결을 해제한 뒤 사용해 주세요.");
      const job = {
        id: randomUUID(),
        kind,
        requestId: input.requestId,
        owner: session.owner,
        member: session.member,
        hash: input.hash,
        status: "queued",
        message:
          kind === "connect"
            ? "네이버 연결을 준비하고 있어요."
            : "백그라운드 발행을 준비하고 있어요.",
        createdAt: Date.now(),
      };
      this.jobs.set(job.id, job);
      try {
        await this.persist();
      } catch (e) {
        this.jobs.delete(job.id);
        throw e;
      }
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      const guestProfile =
        current ||
        (!session.member && kind === "connect"
          ? {
              id: job.id,
              username: login.username,
              expiresAt: Math.min(session.expires ?? Infinity, Date.now() + 7200000),
            }
          : null);
      const operation = this.run(
        job,
        input,
        login,
        session.member && (kind === "connect" || Boolean(saved) || value.remember === true),
        saved,
        guestProfile,
      );
      this.operations.set(job.id, operation);
      void operation.finally(() => {
        this.operations.delete(job.id);
        this.locks.delete(session.owner);
        this.guest(session.owner);
      });
      return publicJob(job);
    } catch (e) {
      this.locks.delete(session.owner);
      throw e;
    }
  }
  async update(job, status, message, extra = {}) {
    if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
    if (this.browser.userMessage) message = this.browser.userMessage(message);
    if (job.status !== status) job.phaseStartedAt = Date.now();
    job.updatedAt = Date.now();
    Object.assign(job, { status, message }, extra);
    await this.persist();
  }
  async prepare(job, context, input, paths, check) {
    const phases = {
      editor: "글쓰기 화면 확인",
      dialogs: "안내창 확인",
      title: "제목 입력",
      body: "본문 입력",
      photos: "사진 첨부",
      verify: "입력 내용 확인",
      visibility: "공개 범위 설정",
      ready: "발행 버튼 확인",
    };
    for (;;) {
      check();
      try {
        await this.browser.prepare(context, input, paths, check);
        return;
      } catch (error) {
        check();
        if (["NoSuchWindowError", "InvalidSessionIdError"].includes(error.name))
          throw new UserError("네이버 글쓰기 창이 닫혔어요. 새 발행을 시작해 주세요.");
        const failureStage = Object.hasOwn(phases, context.phase) ? context.phase : "editor";
        const errorCode = [
          "UserError",
          "TimeoutError",
          "NoSuchElementError",
          "ElementNotInteractableError",
          "ElementClickInterceptedError",
          "StaleElementReferenceError",
          "JavascriptError",
        ].includes(error.name)
          ? error.name
          : error instanceof UserError
            ? "UserError"
            : "WebDriverError";
        const diagnostics = await this.browser.diagnostics?.(context).catch(() => null);
        let resume;
        const pending = new Promise((resolve) => {
          resume = resolve;
        });
        this.attention.set(job.id, resume);
        let timer;
        try {
          await this.update(
            job,
            "needs_attention",
            `${phases[failureStage]} 단계에서 멈췄어요. ${error instanceof UserError ? error.message + " " : "네이버 편집기 응답을 확인하지 못했어요. "}${context.headless ? "백그라운드 작업을" : "Chrome 창을"} 5분간 유지해요. ‘다시 확인하고 발행’을 눌러 재확인하거나, 계속 실패하면 취소 후 새 발행을 시작해 주세요.`,
            { failureStage, errorCode, diagnostics },
          );
          timer = setTimeout(() => resume("expired"), this.attentionTimeout);
          const result = await pending;
          check();
          if (result !== "retry")
            throw new UserError(
              "편집기 확인 대기 시간이 지나 작업을 중단했어요. 새 발행을 시작해 주세요.",
            );
          await this.update(job, "preparing", "글·사진 입력 상태를 다시 확인하고 있어요.");
        } finally {
          clearTimeout(timer);
          this.attention.delete(job.id);
        }
      }
    }
  }
  async run(job, input, login, remember, saved, guestProfile) {
    const folder = join(this.root, "uploads", job.id);
    let publicationStarted = false,
      verified = false,
      released = false;
    const connecting = job.kind === "connect";
    const release = async (preserve) => {
      if (this.browser.release) await this.browser.release(job, remember, preserve);
      else if (!remember && !preserve) await this.browser.close(job);
      released = true;
    };
    const check = () => {
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      if (this.cancelled.has(job.id)) throw new UserError("작업을 취소했어요.");
      if (guestProfile && Date.now() >= guestProfile.expiresAt)
        throw new UserError("네이버 연결이 만료됐어요. 다시 연결해 주세요.");
    };
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const paths = [];
      for (const [i, photo] of input.photos.entries()) {
        const path = join(folder, `${i}.${photo.extension}`);
        await writeFile(path, photo.data, { mode: 0o600 });
        paths.push(path);
      }
      check();
      await this.update(job, "logging_in", "네이버 로그인과 글쓰기 화면을 확인하고 있어요.");
      // A crash during first login may have left an authenticated profile without a vault entry.
      if (remember && !saved) await this.browser.forget?.(job.owner);
      check();
      const context = await this.browser.login(
        guestProfile ? { ...job, guestProfile } : job,
        login,
        remember,
        async (progress) => {
          await this.update(
            job,
            progress?.waiting === false ? "logging_in" : "needs_auth",
            connecting && (!progress?.message || progress.message.includes("발행"))
              ? progress?.waiting === false
                ? "네이버 로그인과 블로그를 확인하고 있어요."
                : "네이버 추가 인증을 직접 완료해 주세요. 인증 후 연결만 완료돼요."
              : progress?.message ||
                  "열린 Chrome에서 네이버 추가 인증을 완료해 주세요. 완료하면 자동으로 이어서 발행해요.",
            { authStep: progress?.step || "two_factor" },
          );
        },
        check,
      );
      check();
      if (!context.blogId) throw new UserError("블로그 주소를 확인하지 못했어요.");
      const blogUrl = `https://blog.naver.com/${encodeURIComponent(context.blogId)}`;
      const expected = saved?.blogUrl || guestProfile?.blogUrl;
      if (expected && expected !== blogUrl)
        throw new UserError("연결한 블로그와 달라요. 연결을 해제하고 다시 확인해 주세요.");
      if (connecting) {
        // Finish remote Chrome cleanup before reporting readiness for a new publish job.
        await release(guestProfile);
        check();
      }
      if (!login.username) login.username = context.blogId;
      if (connecting && guestProfile) {
        guestProfile.username = login.username;
        guestProfile.blogUrl = blogUrl;
        this.guests.set(job.owner, guestProfile);
        guestProfile.timer = setTimeout(
          () => this.guest(job.owner),
          guestProfile.expiresAt - Date.now(),
        );
        guestProfile.timer.unref();
      }
      if (remember)
        await this.vault.save(job.owner, {
          username: login.username,
          password: login.password,
          blogUrl,
        });
      check();
      verified = true;
      login.password = ""; // Only the vault retains a member password after successful login.
      if (connecting) {
        await this.update(job, "done", "네이버 블로그를 연결했어요.", { blogUrl });
        return;
      }
      await this.update(
        job,
        "preparing",
        "백그라운드에서 제목·본문·사진을 입력하고 전체 공개 설정을 확인하고 있어요.",
        { blogUrl },
      );
      await this.prepare(job, context, input, paths, check);
      check();
      // Durable boundary before the one irreversible click. Never retry this click.
      await this.update(
        job,
        "publishing",
        "백그라운드에서 전체 공개로 발행하고 결과를 확인하고 있어요.",
      );
      publicationStarted = true;
      check();
      const url = postUrl(await this.browser.publish(context, input), context.blogId);
      if (!url) throw new Error("missing post URL");
      await this.update(job, "done", "네이버 블로그에 공개 발행했어요.", { url });
    } catch (e) {
      const uncertain = publicationStarted || job.status === "publishing";
      if (!verified || connecting) {
        // A client may refresh status immediately upon seeing a terminal job.
        if (guestProfile) guestProfile.connected = false;
        if (remember) {
          if (saved)
            await this.vault.save(job.owner, { ...saved, connected: false }).catch(() => {});
          else await this.vault.remove(job.owner).catch(() => {});
        }
      }
      await this.update(
        job,
        uncertain ? "uncertain" : this.cancelled.has(job.id) ? "cancelled" : "failed",
        this.cancelled.has(job.id) && !uncertain
          ? connecting
            ? "네이버 연결을 취소했어요."
            : "발행을 취소했어요."
          : uncertain
            ? "발행 결과를 확인하지 못했어요. 중복 발행을 막기 위해 블로그에서 발행 여부를 먼저 확인해 주세요."
            : e instanceof UserError
              ? e.message
              : "네이버 로그인·글쓰기 화면을 처리하지 못했어요. 로그인 정보와 추가 인증, 편집기 상태를 확인한 뒤 다시 시도해 주세요.",
      ).catch(() => {});
    } finally {
      login.password = "";
      this.cancelled.delete(job.id);
      await rm(folder, { recursive: true, force: true }).catch(() => {});
      if (!released) {
        try {
          await release(verified ? guestProfile : null);
        } catch {
          if (guestProfile) verified = false;
        }
      }
      if (guestProfile && (!verified || (connecting && job.status !== "done"))) {
        await this.dropGuest(job.owner, guestProfile).catch(() => {});
      }
      if (remember && !saved && (!verified || (connecting && job.status !== "done")))
        await this.browser.forget?.(job.owner).catch(() => {});
    }
  }
  async cancel(session, id) {
    this.get(session, id);
    const job = this.jobs.get(id);
    if (job.status === "publishing" || terminal(job.status))
      throw new UserError("발행 시작 후에는 취소할 수 없어요. 결과를 확인해 주세요.", 409);
    this.cancelled.add(id);
    if (!job.cancelRequestedAt)
      await this.update(
        job,
        job.status,
        job.kind === "connect"
          ? "네이버 연결을 취소하고 있어요."
          : "발행 취소 요청을 받았어요. 서버 작업을 정리하고 있어요.",
        { cancelRequestedAt: Date.now() },
      );
    this.attention.get(id)?.("cancel");
    return publicJob(job);
  }
  async retry(session, id) {
    this.get(session, id);
    const job = this.jobs.get(id),
      resume = this.attention.get(id);
    if (job.status !== "needs_attention" || !resume || this.cancelled.has(id))
      throw new UserError("편집기 확인을 기다리는 작업만 다시 준비할 수 있어요.", 409);
    await this.update(job, "preparing", "기존 작업의 입력 상태를 다시 확인하고 있어요.");
    resume("retry");
    return publicJob(job);
  }
  async forget(session) {
    if (this.locks.has(session.owner))
      throw new UserError("진행 중인 발행이 끝난 후 연결을 해제해 주세요.", 409);
    this.locks.add(session.owner);
    try {
      if (session.member) {
        await this.browser.forget(session.owner);
        await this.vault.remove(session.owner);
      } else await this.dropGuest(session.owner);
      return { ok: true };
    } finally {
      this.locks.delete(session.owner);
    }
  }
}
