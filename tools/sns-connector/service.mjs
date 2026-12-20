import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Vault, atomicJson } from "./storage.mjs";
import { UserError, postInput, credentials, terminal, postUrl } from "./protocol.mjs";

const publicJob = (job) =>
  Object.fromEntries(
    [
      "id",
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
    try {
      const saved = JSON.parse(await readFile(join(this.root, "naver-jobs.json"), "utf8"));
      for (const job of saved) {
        if (!terminal(job.status)) {
          job.status = job.status === "publishing" ? "uncertain" : "interrupted";
          job.message =
            "실행기가 종료되어 중단됐어요. 네이버 블로그에서 발행 여부를 확인해 주세요. 자동으로 다시 발행하지 않아요.";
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
  async status(session) {
    const saved = session.member ? await this.vault.read(session.owner) : null;
    return {
      saved: Boolean(saved),
      username: saved?.username || "",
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
  async create(session, value) {
    if (this.stopping)
      throw new UserError("서버 발행을 복구하고 있어요. 잠시 후 다시 확인해 주세요.", 503);
    const input = postInput(value);
    const old = [...this.jobs.values()].find(
      (j) => j.owner === session.owner && j.requestId === input.requestId,
    );
    if (old) {
      if (old.hash !== input.hash)
        throw new UserError("이미 보낸 발행 요청의 내용이 달라졌어요.", 409);
      return publicJob(old);
    }
    if (this.locks.has(session.owner))
      throw new UserError("이 계정의 발행 작업이 진행 중이에요.", 409);
    if (this.locks.size >= this.maxConcurrent)
      throw new UserError("진행 중인 발행이 많아요. 잠시 후 다시 시도해 주세요.", 429);
    this.locks.add(session.owner);
    try {
      const supplied = credentials(value.credentials);
      const saved = session.member ? await this.vault.read(session.owner) : null;
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      const login = supplied || saved;
      if (!login) throw new UserError("네이버 아이디와 비밀번호를 입력해 주세요.");
      // Changing an account requires explicitly forgetting the previous connection.
      if (saved && supplied && saved.username !== supplied.username)
        throw new UserError("다른 네이버 계정은 저장된 연결을 해제한 뒤 사용해 주세요.");
      const job = {
        id: randomUUID(),
        requestId: input.requestId,
        owner: session.owner,
        member: session.member,
        hash: input.hash,
        status: "queued",
        message: "백그라운드 발행을 준비하고 있어요.",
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
      const operation = this.run(
        job,
        input,
        login,
        session.member && (Boolean(saved) || value.remember === true),
      );
      this.operations.set(job.id, operation);
      void operation.finally(() => {
        this.operations.delete(job.id);
        this.locks.delete(session.owner);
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
  async run(job, input, login, remember) {
    const folder = join(this.root, "uploads", job.id);
    let publicationStarted = false;
    const check = () => {
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      if (this.cancelled.has(job.id)) throw new UserError("발행을 취소했어요.");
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
      const context = await this.browser.login(
        job,
        login,
        remember,
        async (progress) => {
          await this.update(
            job,
            progress?.waiting === false ? "logging_in" : "needs_auth",
            progress?.message ||
              "열린 Chrome에서 네이버 추가 인증을 완료해 주세요. 완료하면 자동으로 이어서 발행해요.",
            { authStep: progress?.step || "two_factor" },
          );
        },
        check,
      );
      check();
      if (remember) await this.vault.save(job.owner, login);
      login.password = ""; // Only the vault retains a member password after successful login.
      await this.update(
        job,
        "preparing",
        "백그라운드에서 제목·본문·사진을 입력하고 전체 공개 설정을 확인하고 있어요.",
        { blogUrl: `https://blog.naver.com/${encodeURIComponent(context.blogId)}` },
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
      await this.update(
        job,
        uncertain ? "uncertain" : this.cancelled.has(job.id) ? "cancelled" : "failed",
        this.cancelled.has(job.id) && !uncertain
          ? "발행을 취소했어요."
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
      // Guest credentials/cookies never survive a completed, failed, or cancelled job.
      if (this.browser.release) await this.browser.release(job, remember).catch(() => {});
      else if (!remember) await this.browser.close(job).catch(() => {});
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
        "발행 취소 요청을 받았어요. 서버 작업을 정리하고 있어요.",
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
    await this.browser.forget(session.owner);
    if (session.member) await this.vault.remove(session.owner);
    return { ok: true };
  }
}
