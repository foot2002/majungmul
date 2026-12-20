import WebSocket from "ws";

// Observe one user-requested native click, including cross-process iframes.
// Never record labels, answers, field values, URLs, images or provider responses;
// never activate an element or retry an action. Observation failure is unknown.
function command(connection, method, params = {}, sessionId = connection.sessionId) {
  return new Promise((resolve, reject) => {
    const id = connection.nextId++;
    const socket = connection.socket;
    const cleanup = () => { clearTimeout(timer); socket.off("message", listener); };
    const listener = data => {
      let packet;
      try { packet = JSON.parse(data.toString()); } catch { return; }
      if (packet.id !== id) return;
      cleanup();
      if (packet.error) reject(new Error("Click observation unavailable"));
      else resolve(packet.result);
    };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Click observation timed out")); }, 1500);
    socket.on("message", listener);
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }), error => {
      if (error) { cleanup(); reject(new Error("Click observation disconnected")); }
    });
  });
}

async function connect(driver) {
  const capabilities = await driver.getCapabilities();
  const address = capabilities.get("goog:chromeOptions")?.debuggerAddress;
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(address || "")) throw new Error("Local browser required");
  const response = await fetch(`http://${address}/json/version`, { signal: AbortSignal.timeout(1500) });
  const url = new URL((await response.json()).webSocketDebuggerUrl);
  if (url.protocol !== "ws:" || !["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("Local browser required");
  const socket = new WebSocket(url, { handshakeTimeout: 1500 });
  try {
    await new Promise((resolve, reject) => {
      socket.once("open", resolve); socket.once("error", reject);
    });
    // A separate connection avoids Selenium 4.40's global sessionId changing
    // whenever an iframe target is attached. It never changes WebDriver frames.
    const connection = { socket, nextId: 1, sessionId: null };
    const { targetInfo } = await driver.sendAndGetDevToolsCommand("Target.getTargetInfo", {});
    const attached = await command(connection, "Target.attachToTarget", { targetId: targetInfo.targetId, flatten: true });
    connection.sessionId = attached.sessionId;
    return connection;
  } catch (error) { socket.terminate(); throw error; }
}

export function closeClickObserver(context) {
  context?.clickConnection?.socket.terminate();
  if (context) delete context.clickConnection;
}

export async function observeRemoteClick(context, x, y) {
  const unknown = { clickObserved: null };
  let connection, sessionId, observationId;
  const sessions = [], objects = [];
  const cleanup = async () => {
    if (!connection) return;
    for (const object of objects.reverse())
      await command(connection, "Runtime.releaseObject", { objectId: object.id }, object.session).catch(() => {});
    for (const session of sessions.reverse())
      await command(connection, "Target.detachFromTarget", { sessionId: session }, null).catch(() => {});
  };
  try {
    if (context.clickConnection?.socket.readyState !== WebSocket.OPEN) closeClickObserver(context);
    context.clickConnection ||= await connect(context.driver);
    connection = context.clickConnection;
    sessionId = connection.sessionId;
    for (let depth = 0; depth < 5; depth++) {
      const hit = await command(connection, "DOM.getNodeForLocation", { x: Math.floor(x), y: Math.floor(y) }, sessionId);
      const resolved = await command(connection, "DOM.resolveNode", { backendNodeId: hit.backendNodeId }, sessionId);
      const objectId = resolved.object.objectId;
      objects.push({ id: objectId, session: sessionId });
      const shape = await command(connection, "Runtime.callFunctionOn", {
        objectId, returnByValue: true,
        functionDeclaration: `function() {
          if (!this.matches?.('iframe,frame')) return null;
          const rect = this.getBoundingClientRect();
          return { left: rect.left, top: rect.top, width: rect.width, height: rect.height,
            offsetWidth: this.offsetWidth, offsetHeight: this.offsetHeight,
            borderLeft: this.clientLeft, borderTop: this.clientTop };
        }`,
      }, sessionId);
      if (shape.result.value) {
        const { node } = await command(connection, "DOM.describeNode", { backendNodeId: hit.backendNodeId }, sessionId);
        if (!node.frameId) throw new Error("Embedded frame unavailable");
        // Separate browser processes require their own CDP session. Coordinates
        // are translated only for observation; the actual click stays unchanged.
        const attached = await command(connection, "Target.attachToTarget", { targetId: node.frameId, flatten: true }, null);
        sessionId = attached.sessionId;
        sessions.push(sessionId);
        const r = shape.result.value;
        x = (x - r.left) * r.offsetWidth / r.width - r.borderLeft;
        y = (y - r.top) * r.offsetHeight / r.height - r.borderTop;
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Embedded coordinates unavailable");
        continue;
      }
      const installed = await command(connection, "Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: `function() {
          const hit = this.nodeType === 1 ? this : this.parentElement;
          if (!hit) return null;
          const control = hit.closest('button,[role="button"],input[type="submit"],input[type="button"]') || hit;
          const target = control.matches('button,[role="button"],input[type="submit"],input[type="button"]') ? 'button'
            : hit.closest('input,textarea,[contenteditable]') ? 'input' : 'other';
          // Return fixed control categories only, never the provider's label or
          // challenge content. This identifies the user's Next/Confirm click.
          const label = target === 'button' ? (control.getAttribute('aria-label') || (control.tagName === 'INPUT' ? control.value : control.innerText) || '').trim() : '';
          const buttonKind = /^(다음|next)$/i.test(label) ? 'next' : /^(확인|confirm|verify)$/i.test(label) ? 'confirm' : 'other';
          const state = { target, buttonKind, targetDisabled: !!(control.matches(':disabled') || control.closest('[aria-disabled="true"],[inert]')), clickObserved: false };
          const win = hit.ownerDocument.defaultView;
          const listener = event => {
            if (event.isTrusted && event.composedPath().includes(control)) state.clickObserved = true;
          };
          win.addEventListener('click', listener, { capture: true, passive: true });
          const timer = win.setTimeout(() => win.removeEventListener('click', listener, true), 3000);
          state.finish = () => {
            win.clearTimeout(timer); win.removeEventListener('click', listener, true);
            return { target: state.target, buttonKind: state.buttonKind, targetDisabled: state.targetDisabled, clickObserved: state.clickObserved };
          };
          return state;
        }`,
      }, sessionId);
      observationId = installed.result.objectId;
      if (!observationId) throw new Error("Click target unavailable");
      objects.push({ id: observationId, session: sessionId });
      break;
    }
    if (!observationId) throw new Error("Embedded frame nesting limit");
  } catch {
    await cleanup();
    return { finish: async () => unknown };
  }
  return {
    finish: async () => {
      try {
        const result = await command(connection, "Runtime.callFunctionOn", {
          objectId: observationId, functionDeclaration: "function() { return this.finish(); }", returnByValue: true,
        }, sessionId);
        const value = result.result.value;
        if (!value || !["button", "input", "other"].includes(value.target) || typeof value.clickObserved !== "boolean") return unknown;
        return { target: value.target, targetDisabled: value.targetDisabled === true, clickObserved: value.clickObserved,
          ...(["next", "confirm", "other"].includes(value.buttonKind) ? { buttonKind: value.buttonKind } : {}) };
      } catch { return unknown; }
      finally { await cleanup(); }
    },
  };
}
