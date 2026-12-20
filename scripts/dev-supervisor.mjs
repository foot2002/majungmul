import { spawn } from "node:child_process";

// Vite stays available while the SNS worker performs watchdog recovery. Each
// child owns its process group so an old Chrome cannot survive a worker restart.
export class DevelopmentSupervisor {
  constructor({ cwd, env, onStop, log = console.error, stdio = "inherit", restartDelay = 1000, maxRestartDelay = 30000 }) {
    Object.assign(this, { cwd, env, onStop, log, stdio, restartDelay, maxRestartDelay });
    this.children = new Map();
    this.stopping = false;
    this.recoveryEnabled = false;
    this.restartTimer = null;
    this.failures = 0;
  }
  enableWorkerRecovery() { this.recoveryEnabled = true; }
  cleanupGroup(child) {
    if (!child.pid || process.platform === "win32") return false;
    try { process.kill(-child.pid, "SIGKILL"); }
    catch (error) {
      if (error.code !== "ESRCH") {
        this.log("Could not clean up the previous worker process group. Automatic restart stopped.");
        return false;
      }
    }
    return true;
  }
  start(role, args) {
    if (this.stopping) return;
    if (this.children.has(role)) throw new Error(`Development ${role} is already running.`);
    const startedAt = Date.now();
    const child = spawn(process.execPath, args, {
      cwd: this.cwd, env: this.env, stdio: this.stdio, detached: process.platform !== "win32",
    });
    this.children.set(role, child);
    child.on("error", () => {
      this.log(`Local ${role} process could not start.`);
      this.children.delete(role);
      this.stop(1);
    });
    child.on("exit", (code) => {
      const cleaned = this.cleanupGroup(child);
      this.children.delete(role);
      if (this.stopping) return;
      if (role !== "worker" || !this.recoveryEnabled) {
        this.stop(code || 1);
        return;
      }
      if (!cleaned) {
        this.log("The app is still running, but the SNS worker needs a manual restart.");
        return;
      }
      if (Date.now() - startedAt >= 30000) this.failures = 0;
      const delay = Math.min(this.restartDelay * 2 ** Math.min(this.failures++, 10), this.maxRestartDelay);
      this.log(`SNS worker stopped; restarting in ${delay} ms. The web app stays running.`);
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        this.start("worker", args);
      }, delay);
    });
    return child;
  }
  stop(code = 0) {
    if (this.stopping) return;
    this.stopping = true;
    clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.onStop?.(code);
    for (const child of this.children.values()) child.kill("SIGTERM");
    const forced = setTimeout(() => {
      for (const child of this.children.values()) {
        if (process.platform === "win32") child.kill("SIGKILL");
        else this.cleanupGroup(child);
      }
    }, 12000);
    forced.unref();
  }
}
