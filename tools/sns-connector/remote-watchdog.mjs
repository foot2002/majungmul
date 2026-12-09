import { terminal } from "./protocol.mjs";

export const LIMITS = Object.freeze({
  auth: 300000,
  browser: 45000,
  prepare: 180000,
  attention: 300000,
  publish: 90000,
  cleanup: 20000,
  cancel: 10000,
  total: 900000,
  admission: 45000,
});

export function jobDeadline(job, limits = LIMITS) {
  const phase = job.phaseStartedAt || job.createdAt;
  if (job.cancelRequestedAt && !terminal(job.status))
    return { at: job.cancelRequestedAt + limits.cancel, reason: "cancel_timeout" };
  if (terminal(job.status)) return { at: phase + limits.cleanup, reason: "cleanup_timeout" };
  const kind =
    {
      queued: "admission",
      logging_in: "auth",
      needs_auth: "auth",
      preparing: "prepare",
      needs_attention: "attention",
      publishing: "publish",
    }[job.status] || "total";
  return {
    at: Math.min(
      (kind === "auth" ? job.createdAt : phase) + limits[kind],
      job.createdAt + limits.total,
    ),
    reason: `${kind}_timeout`,
  };
}
export function timedJob(job) {
  return { ...job, ...(!terminal(job.status) ? { deadlineAt: jobDeadline(job).at } : {}) };
}

// Runs independently of Selenium promises. Never release the admission lock while
// an old Chrome can still publish: persist a safe outcome and restart the whole
// systemd cgroup (which kills Chrome and ChromeDriver) before accepting new work.
export class RemoteWatchdog {
  constructor(connector, browser, recover, { limits = LIMITS, now = Date.now } = {}) {
    Object.assign(this, { connector, browser, recover, limits, now });
    this.busySince = null;
    this.triggered = false;
  }
  async tick() {
    if (this.triggered) return;
    const now = this.now(),
      c = this.connector;
    const command = this.browser.oldestCommandAt?.();
    let reason = command != null && now - command >= this.limits.browser ? "browser_timeout" : null;
    if (c.locks.size) this.busySince ??= now;
    else this.busySince = null;
    const active = [...c.jobs.values()].filter(
      (job) => c.locks.has(job.owner) && (c.operations.has(job.id) || !terminal(job.status)),
    );
    for (const job of active) {
      const deadline = jobDeadline(job, this.limits);
      if (now >= deadline.at) {
        reason = deadline.reason;
        break;
      }
    }
    if (!reason && c.locks.size && !active.length && now - this.busySince >= this.limits.admission)
      reason = "admission_timeout";
    if (!reason) return;
    this.triggered = true;
    c.stopping = true;
    for (const job of active) {
      if (terminal(job.status)) continue; // A completed post stays completed even if quit() hangs.
      const uncertain = job.status === "publishing";
      const cancelled = Boolean(job.cancelRequestedAt || c.cancelled.has(job.id));
      job.status = uncertain ? "uncertain" : cancelled ? "cancelled" : "failed";
      job.errorCode = reason;
      job.updatedAt = now;
      job.phaseStartedAt = now;
      job.message = uncertain
        ? "발행 결과를 확인하지 못했어요. 해당 SNS에서 발행 여부를 확인해 주세요. 중복 게시를 막기 위해 자동으로 다시 발행하지 않아요."
        : cancelled
          ? "발행을 취소했어요. 서버 작업을 정리하고 있어요."
          : reason === "auth_timeout"
            ? "로그인·추가 인증 대기 시간 5분이 지나 작업을 종료했어요. 새 발행을 시작해 주세요."
            : "SNS 화면이 오래 응답하지 않아 작업을 종료하고 서버를 복구했어요. 새 발행을 시작해 주세요.";
    }
    await this.recover(reason);
  }
}
