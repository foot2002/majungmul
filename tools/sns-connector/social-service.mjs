import { mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { atomicJson, Vault } from "./storage.mjs";
import { UserError, terminal } from "./protocol.mjs";
import { PLATFORMS, socialInput, socialPostUrl } from "./social-protocol.mjs";

const publicJob = (job) =>
  Object.fromEntries(
    ["id", "requestId", "status", "message", "url", "target", "createdAt", "phaseStartedAt", "cancelRequestedAt", "errorCode"].map((k) => [k, job[k]]),
  );
export class SocialConnector {
  constructor(root, platform, browser, media, { attentionTimeout = 300000, maxConcurrent = 4 } = {}) {
    this.root = root;
    this.platform = platform;
    this.label = PLATFORMS[platform].label;
    this.browser = browser;
    this.media = media;
    this.vault = new Vault(root);
    this.jobs = new Map();
    this.locks = new Set();
    this.operations = new Map();
    this.cancelled = new Set();
    this.attention = new Map();
    this.writes = Promise.resolve();
    this.attentionTimeout = attentionTimeout;
    this.maxConcurrent = maxConcurrent;
    this.stopping = false;
  }
  async init() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await this.vault.init();
    try {
      for (const job of JSON.parse(await readFile(join(this.root, "jobs.json"), "utf8"))) {
        if (!terminal(job.status)) {
          job.status = job.status === "publishing" ? "uncertain" : "interrupted";
          job.message =
            "실행기가 종료됐어요. 채널에서 게시 여부를 확인해 주세요. 자동으로 다시 게시하지 않아요.";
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
    const snapshot = JSON.stringify([...this.jobs.values()]);
    this.writes = this.writes
      .catch(() => {})
      .then(() => atomicJson(join(this.root, "jobs.json"), JSON.parse(snapshot)));
    return this.writes;
  }
  async update(job, status, message, extra = {}) {
    if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
    if (job.status !== status) job.phaseStartedAt = Date.now();
    job.updatedAt = Date.now();
    if (this.browser.userMessage) message = this.browser.userMessage(message);
    Object.assign(job, { status, message }, extra);
    await this.persist();
  }
  async status(session) {
    const saved = session.member ? await this.vault.read(session.owner) : null;
    return {
      saved: Boolean(saved),
      username: saved?.target || "",
      jobs: [...this.jobs.values()]
        .filter((j) => j.owner === session.owner)
        .slice(-10)
        .map(publicJob),
    };
  }
  get(session, id) {
    const job = this.jobs.get(id);
    if (!job || job.owner !== session.owner) throw new UserError("게시 작업을 찾지 못했어요.", 404);
    return publicJob(job);
  }
  byRequest(session, id) {
    const job = [...this.jobs.values()].find(
      (j) => j.owner === session.owner && j.requestId === id,
    );
    if (!job) throw new UserError("게시 작업을 찾지 못했어요.", 404);
    return publicJob(job);
  }
  async create(session, value) {
    if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
    const input = socialInput(this.platform, value);
    const old = [...this.jobs.values()].find(
      (j) => j.owner === session.owner && j.requestId === input.requestId,
    );
    if (old) {
      if (old.hash !== input.hash) throw new UserError("이미 보낸 요청의 내용이 달라졌어요.", 409);
      return publicJob(old);
    }
    if (this.locks.has(session.owner))
      throw new UserError("이 채널의 게시 작업이 진행 중이에요.", 409);
    if (this.locks.size >= this.maxConcurrent)
      throw new UserError("진행 중인 게시가 많아요. 잠시 후 다시 시도해 주세요.", 429);
    this.locks.add(session.owner);
    try {
      const saved = session.member ? await this.vault.read(session.owner) : null;
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      if (saved && saved.target !== input.target)
        throw new UserError("다른 계정·페이지는 저장된 연결을 해제한 뒤 사용해 주세요.");
      if (input.mediaId) input.video = this.media.get(session, this.platform, input.mediaId);
      const job = {
        id: randomUUID(),
        requestId: input.requestId,
        owner: session.owner,
        member: session.member,
        target: input.target,
        hash: input.hash,
        status: "queued",
        message: `${this.label} 게시를 준비하고 있어요.`,
        createdAt: Date.now(),
      };
      this.jobs.set(job.id, job);
      try {
        await this.persist();
      } catch (error) {
        this.jobs.delete(job.id);
        throw error;
      }
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      const remember = session.member && (Boolean(saved) || value.remember === true);
      const operation = this.run(job, input, remember);
      this.operations.set(job.id, operation);
      void operation.finally(() => {
        this.operations.delete(job.id);
        this.locks.delete(session.owner);
      });
      return publicJob(job);
    } catch (error) {
      this.locks.delete(session.owner);
      throw error;
    }
  }
  async prepare(job, context, input, paths, check) {
    for (;;) {
      try {
        check();
        await this.browser.prepare(context, input, paths, check);
        return;
      } catch (error) {
        check();
        if (["NoSuchWindowError", "InvalidSessionIdError"].includes(error.name))
          throw new UserError("SNS 창이 닫혔어요. 새 게시를 시작해 주세요.");
        // Expose the editor for account-specific prompts. Never dismiss challenges or publish here.
        await this.browser.reveal(context);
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
            this.browser.remote
              ? `${error instanceof UserError ? error.message : "편집기 입력 상태를 확인하지 못했어요."} ‘다시 확인하고 게시’를 눌러 재확인하거나 취소해 주세요. 5분간 기다려요.`
              : `${error instanceof UserError ? error.message : "편집기 입력 상태를 확인하지 못했어요."} 열린 Chrome에서 안내를 확인해 주세요. 게시 버튼은 직접 누르지 말고 이 화면의 ‘다시 확인하고 게시’를 눌러 주세요. 5분간 기다려요.`,
          );
          timer = setTimeout(() => resume("expired"), this.attentionTimeout);
          const result = await pending;
          check();
          if (result !== "retry")
            throw new UserError("편집기 확인 시간이 지났어요. 게시하지 않고 중단했어요.");
          await this.browser.background?.(context, check);
          await this.update(job, "preparing", "본문·첨부 파일·게시 대상을 다시 확인하고 있어요.");
        } finally {
          clearTimeout(timer);
          this.attention.delete(job.id);
        }
      }
    }
  }
  async run(job, input, remember) {
    const folder = join(this.root, "uploads", job.id);
    let publishing = false;
    const check = () => {
      if (this.stopping) throw new UserError("서버 발행을 복구하고 있어요.", 503);
      if (this.cancelled.has(job.id)) throw new UserError("게시를 취소했어요.");
    };
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const paths = [];
      for (const [i, photo] of input.photos.entries()) {
        const path = join(folder, `${i}.${photo.extension}`);
        await writeFile(path, photo.data, { mode: 0o600 });
        paths.push(path);
      }
      if (input.video) {
        const path = join(folder, `video.${input.video.extension}`);
        await copyFile(input.video.path, path);
        paths.push(path);
        await this.media.remove({ owner: job.owner }, this.platform, input.mediaId);
      }
      check();
      await this.update(
        job,
        "logging_in",
        `${this.label} 로그인 상태와 게시 대상을 확인하고 있어요.`,
      );
      const context = await this.browser.login(
        job,
        { username: input.target },
        remember,
        async (progress) => {
          await this.update(
            job,
            progress.waiting === false ? "logging_in" : "needs_auth",
            progress.message,
          );
        },
        check,
      );
      check();
      if (remember) await this.vault.save(job.owner, { target: input.target });
      await this.update(job, "preparing", "백그라운드에서 본문과 첨부 파일을 입력하고 있어요.");
      await this.prepare(job, context, input, paths, check);
      check();
      // Persist BEFORE the irreversible action. This action is never automatically replayed.
      await this.update(job, "publishing", "공개 게시하고 결과를 확인하고 있어요.");
      publishing = true;
      const url = socialPostUrl(
        this.platform,
        await this.browser.publish(context, input),
        input.target,
      );
      if (!url) throw new Error("Unverified publication URL");
      await this.update(job, "done", `${this.label}에 공개 게시했어요.`, { url });
    } catch (error) {
      const failurePhase = job.status;
      const errorCode = ["TimeoutError", "StaleElementReferenceError", "NoSuchElementError", "NoSuchFrameError", "NoSuchWindowError", "InvalidSessionIdError", "ElementClickInterceptedError", "ElementNotInteractableError"].includes(error?.name)
        ? error.name : error instanceof UserError ? "user_error" : "unexpected_error";
      await this.update(
        job,
        publishing ? "uncertain" : this.cancelled.has(job.id) ? "cancelled" : "failed",
        publishing
          ? "게시 결과를 확인하지 못했어요. 중복 게시를 막기 위해 해당 채널에서 먼저 확인해 주세요. 자동 재시도하지 않아요."
          : error instanceof UserError
            ? error.message
            : ["logging_in", "needs_auth"].includes(failurePhase)
              ? `${this.label} 로그인 확인 단계에서 중단됐어요. 다시 연결해 주세요.`
              : "로그인 또는 편집기 상태를 확인하지 못했어요. SNS 연결 상태를 확인해 주세요.",
        { failurePhase, errorCode },
      ).catch(() => {});
    } finally {
      this.cancelled.delete(job.id);
      await rm(folder, { recursive: true, force: true }).catch(() => {});
      if (input.mediaId)
        await this.media.remove({ owner: job.owner }, this.platform, input.mediaId).catch(() => {});
      await this.browser.release(job, remember).catch(() => {});
    }
  }
  async retry(session, id) {
    this.get(session, id);
    const job = this.jobs.get(id),
      resume = this.attention.get(id);
    if (job.status !== "needs_attention" || !resume || this.cancelled.has(id))
      throw new UserError("편집기 확인 대기 중에만 다시 확인할 수 있어요.", 409);
    await this.update(job, "preparing", "게시 내용을 다시 확인하고 있어요.");
    resume("retry");
    return publicJob(job);
  }
  async cancel(session, id) {
    this.get(session, id);
    const job = this.jobs.get(id);
    if (job.status === "publishing" || terminal(job.status))
      throw new UserError("게시 시작 후에는 취소할 수 없어요. 결과를 확인해 주세요.", 409);
    this.cancelled.add(id);
    job.cancelRequestedAt = Date.now();
    await this.persist();
    this.attention.get(id)?.("cancel");
    return publicJob(job);
  }
  async forget(session) {
    if (this.locks.has(session.owner))
      throw new UserError("진행 중인 작업이 끝난 뒤 연결을 해제해 주세요.", 409);
    await this.browser.forget(session.owner);
    if (session.member) await this.vault.remove(session.owner);
    return { ok: true };
  }
}
