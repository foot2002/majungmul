import { randomUUID } from "node:crypto";

const pointerTypes = ["pointerdown", "mousedown", "focusout", "focusin", "pointerup", "mouseup", "click"];
const sources = ["browser", "app"];
const targets = ["confirm", "input", "other"];
const resourceTypes = ["Document", "XHR", "Fetch"];

// Diagnostic observations only. Never retain URL paths/queries, HTTP headers or
// bodies, console messages, DOM text, input values, coordinates, or screenshots.
export function safeAuthObservation(method, params, binding, origin = "https://nid.naver.com") {
  if (method === "Runtime.bindingCalled" && params.name === binding) {
    let value;
    try { value = JSON.parse(params.payload); } catch { return null; }
    if (!value || !pointerTypes.includes(value.type) || !sources.includes(value.source) || !targets.includes(value.target)) return null;
    return { phase: "pointer", type: value.type, source: value.source, target: value.target, trusted: value.trusted === true };
  }
  const location = raw => {
    try {
      const url = new URL(raw);
      return url.origin === origin ? "login" : url.origin === "https://blog.naver.com" ? "blog" : "other";
    } catch { return "other"; }
  };
  if (method === "Page.frameNavigated" && params.frame && !params.frame.parentId)
    return { phase: "navigation", destination: location(params.frame.url) };
  if (method === "Network.requestWillBeSent" && resourceTypes.includes(params.type) && location(params.request?.url) === "login")
    return { phase: "request", resource: params.type, method: ["GET", "POST"].includes(params.request.method) ? params.request.method : "other" };
  if (method === "Network.responseReceived" && resourceTypes.includes(params.type) && location(params.response?.url) === "login") {
    const status = params.response.status;
    if (Number.isInteger(status) && status >= 100 && status <= 599)
      return { phase: "response", resource: params.type, status };
  }
  return null;
}

// This opt-in observer survives document replacement and streams only whitelisted
// metadata. It never handles a challenge, dispatches input, or changes page handlers.
export class RemoteAuthTrace {
  constructor(driver, { jobId, mode, log, active, origin = "https://nid.naver.com" }) {
    Object.assign(this, { driver, jobId, mode, log, active, origin });
    this.key = `mj_auth_trace_${randomUUID().replaceAll("-", "")}`;
    this.count = 0;
  }
  record(value) {
    if (this.stopped || this.count++ >= 250) return;
    try { this.log(JSON.stringify({ event: "naver_auth_compare", at: new Date().toISOString(), jobId: this.jobId, mode: this.mode, ...value })); } catch {}
  }
  async start() {
    const connection = await this.driver.createCDPConnection("page");
    this.connection = connection;
    // Selenium 4.40 uses this same connection for its own Runtime binding observers.
    this.socket = connection._wsConnection;
    this.listener = message => {
      if (!this.active() || this.stopped) return;
      try {
        const packet = JSON.parse(message.toString());
        if (packet.sessionId !== connection.sessionId) return;
        const value = safeAuthObservation(packet.method, packet.params || {}, this.key, this.origin);
        if (value) this.record(value);
      } catch {} // Observability must not alter login or expose a raw protocol error.
    };
    this.socket.on("message", this.listener);
    for (const name of ["Runtime.enable", "Page.enable", "Network.enable"])
      await this.command(name, {});
    await this.command("Runtime.addBinding", { name: this.key });
    const source = `(() => {
      if (window !== top || location.origin !== ${JSON.stringify(this.origin)}) return;
      const key = ${JSON.stringify(this.key)}, stateKey = key + '_state';
      if (window[stateKey]) return;
      const state = { source: 'browser', count: 0 };
      window[stateKey] = state;
      const listener = event => {
        if (state.count++ >= 250) return;
        const element = event.target?.closest?.('button,[role="button"],input,textarea,[contenteditable]');
        const label = element?.matches('button,[role="button"],input[type="submit"],input[type="button"]')
          ? (element.getAttribute('aria-label') || (element.tagName === 'INPUT' ? element.value : element.innerText) || '').trim() : '';
        const target = ['확인','Confirm','Verify'].includes(label) ? 'confirm'
          : element?.matches('input,textarea,[contenteditable]') ? 'input' : 'other';
        window[key](JSON.stringify({ type: event.type, target, source: state.source, trusted: event.isTrusted }));
      };
      for (const type of ${JSON.stringify(pointerTypes)}) window.addEventListener(type, listener, { capture: true, passive: true });
    })();`;
    await this.command("Page.addScriptToEvaluateOnNewDocument", { source });
    await this.command("Runtime.evaluate", { expression: source });
    this.record({ phase: "ready" });
  }
  async command(method, params) {
    const result = await this.connection.send(method, params);
    if (result.error) throw new Error("Authentication diagnostic setup failed");
    return result;
  }
  async appAction(active) {
    // Label the interval in the page, so a late WebSocket event is not mislabeled
    // as a direct click after an app request finishes. A concurrent physical click
    // during this interval is also labeled app; compare sequential actions only.
    await this.driver.executeScript(`
      const state = window[arguments[0] + '_state'];
      if (state) state.source = arguments[1] ? 'app' : 'browser';
    `, this.key, active).catch(() => {});
  }
  stop() {
    this.stopped = true;
    if (this.listener) this.socket?.off("message", this.listener);
    // Every server job quits its Chrome in release/shutdown. Selenium closes the
    // CDP socket with that browser; no observer is shared with another owner/job.
  }
}
