import { randomBytes } from "node:crypto";
import type { Platform } from "./shared";

export function officialPopupResponse(
  platform: Platform,
  attempt: string,
  error: string,
  fallback: string,
) {
  const nonce = randomBytes(16).toString("base64");
  const serialize = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  const result = serialize({ type: "official-oauth-result", platform, attempt, error });
  // If the editor closed or the browser partitions contexts, resume the saved draft here.
  const script = `
    const result = ${result};
    const resume = () => location.replace(${serialize(fallback)});
    try {
      const channel = new BroadcastChannel("mj-official-oauth-" + result.attempt);
      const timer = setTimeout(resume, 2500);
      channel.onmessage = event => {
        if (event.origin !== location.origin || event.data?.type !== "official-oauth-received"
          || event.data.attempt !== result.attempt) return;
        clearTimeout(timer);
        channel.close();
        window.close();
        setTimeout(resume, 300);
      };
      channel.postMessage(result);
    } catch { resume(); }
  `;
  const href = fallback.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return new Response(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SNS 계정 연결</title><p>공식 로그인 결과를 확인하고 있어요.</p><a href="${href}">마중물로 돌아가기</a><script nonce="${nonce}">${script}</script></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, private",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
      },
    },
  );
}
