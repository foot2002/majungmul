import type { OfficialPlatform } from "./official-client";
import { officialOAuthErrorMessage } from "./official-oauth-errors";

const cancelled = () =>
  new Error("공식 로그인 창을 닫았어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.");

export function reserveOfficialPopup(): Window | null {
  if (typeof BroadcastChannel !== "function") return null;
  let popup: Window | null = null;
  try {
    popup = window.open("about:blank", "_blank", "popup,width=540,height=720");
    if (!popup || popup === window) return null;
    // The provider never needs a reference to the editor window.
    popup.opener = null;
    if (popup.document?.body) {
      popup.document.title = "SNS 계정 연결";
      popup.document.body.textContent = "글을 저장하고 공식 로그인을 준비하고 있어요…";
    }
    return popup;
  } catch {
    popup?.close();
    return null;
  }
}

export async function awaitOfficialPopup(
  popup: Window,
  url: string,
  platform: OfficialPlatform,
  attempt: string,
  signal: AbortSignal,
): Promise<"returned" | "redirect"> {
  if (signal.aborted || popup.closed) throw cancelled();
  if (!/^[a-f0-9]{64}$/.test(attempt))
    throw new Error("공식 로그인 요청 정보를 확인하지 못했어요.");
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel("mj-official-oauth-" + attempt);
  } catch {
    return "redirect";
  }
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let closed: ReturnType<typeof setInterval> | undefined;
  let stop: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      stop = () => reject(cancelled());
      signal.addEventListener("abort", stop, { once: true });
      channel.addEventListener("message", (event: MessageEvent) => {
        const data = event.data;
        if (
          event.origin !== location.origin ||
          data?.type !== "official-oauth-result" ||
          data.platform !== platform ||
          data.attempt !== attempt ||
          typeof data.error !== "string"
        )
          return;
        channel.postMessage({ type: "official-oauth-received", attempt });
        if (data.error) reject(new Error(officialOAuthErrorMessage(data.error)));
        else resolve();
      });
      // A provider can isolate its browsing context. Let a foreground login finish
      // via BroadcastChannel even when the original WindowProxy reports closed.
      closed = setInterval(() => {
        if (popup.closed && document.hasFocus()) stop!();
      }, 500);
      timeout = setTimeout(
        () =>
          reject(
            new Error("공식 로그인 시간이 지났어요. 연결 상태를 확인한 뒤 다시 연결해 주세요."),
          ),
        10 * 60_000,
      );
      popup.location.replace(url);
    });
    return "returned";
  } finally {
    clearTimeout(timeout);
    clearInterval(closed);
    if (stop) signal.removeEventListener("abort", stop);
    channel.close();
  }
}
