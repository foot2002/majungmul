import { z } from "zod";
import { shortsScriptSchema } from "@/lib/ai/shorts-contracts";
import type { RenderInput } from "@/server/shorts-jobs";
import type { ShortsCompletionScope } from "./shorts-completion-cache";

const receiptSchema = z.object({
  id: z.string().uuid(),
  sourceBriefKey: z.string(),
  sourceIds: z.array(z.string()),
  title: z.string(),
  accepted: z.boolean().optional(),
});
export type BackgroundReceipt = z.infer<typeof receiptSchema>;
const storageKey = (scope: ShortsCompletionScope) =>
  "mj-shorts-job:" + JSON.stringify([scope.owner, scope.recoveryId || scope.briefKey, scope.mode]);

export function savedJob(scope: ShortsCompletionScope) {
  try {
    const parsed = receiptSchema.safeParse(
      JSON.parse(localStorage.getItem(storageKey(scope)) || "null"),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function forgetJob(scope: ShortsCompletionScope, id: string) {
  if (savedJob(scope)?.id === id) localStorage.removeItem(storageKey(scope));
}

export class CancellationUnconfirmed extends Error {
  constructor() {
    super("서버 작업의 취소 여부를 확인하지 못했어요. 연결 후 작업 상태를 다시 확인해 주세요.");
  }
}
const statusSchema = z.object({
  state: z.enum(["running", "ready", "failed", "cancelled"]),
  stage: z.string(),
  script: shortsScriptSchema.optional(),
});
export async function backgroundShorts(options: {
  receipt: BackgroundReceipt;
  scope: ShortsCompletionScope;
  input?: RenderInput;
  resumeOnly: boolean;
  headers: Record<string, string>;
  signal: AbortSignal;
  update: (stage: string) => void;
}) {
  const { receipt, scope, signal, input } = options;
  const { id } = receipt;
  if (input) {
    try {
      localStorage.setItem(storageKey(scope), JSON.stringify({ ...receipt, accepted: false }));
    } catch {
      throw new Error("작업을 보관할 수 없어요. 브라우저 저장 공간을 확인해 주세요.");
    }
  }
  const send = async (action: "start" | "retry" | "status" | "cancel" | "result") => {
    const changing = action === "start" || action === "retry" || action === "cancel";
    const timeout = AbortSignal.timeout(
      action === "start" || action === "result" ? 120_000 : 20_000,
    );
    const acceptedBeforeRequest = savedJob(scope)?.accepted;
    const response = await fetch("/api/shorts/video", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { ...options.headers, "Content-Type": "application/json", "x-mj-shorts": "1" },
      body: JSON.stringify({ action, id, ...(action === "start" ? { input } : {}) }),
      signal: changing ? timeout : AbortSignal.any([signal, timeout]),
    });
    if (!response.ok) {
      // A missing status can race the original start before its manifest exists.
      // Only a confirmed job's absence or an explicit start rejection is terminal.
      const data = await response.json().catch(() => null);
      const saved = savedJob(scope);
      if (
        (response.status === 404 && ["status", "retry"].includes(action) && acceptedBeforeRequest) ||
        (action === "start" && !saved?.accepted &&
          ([400, 404, 409, 413].includes(response.status) || data?.code === "SHORTS_NOT_ACCEPTED"))
      ) forgetJob(scope, id);
      if (response.status === 404 && ["status", "retry"].includes(action) && !acceptedBeforeRequest)
        throw new Error("서버가 작업을 접수 중일 수 있어요. 기존 작업의 상태를 다시 확인해 주세요.");
      throw new Error(data?.error || "서버 작업을 확인하지 못했어요. 이어서 만들어 주세요.");
    }
    return response;
  };
  try {
    signal.throwIfAborted();
    let response = await send(input ? "start" : options.resumeOnly ? "status" : "retry");
    for (;;) {
      const status = statusSchema.parse(await response.json());
      const saved = savedJob(scope);
      if (saved?.id === id && !saved.accepted) {
        try { localStorage.setItem(storageKey(scope), JSON.stringify({ ...saved, accepted: true })); }
        catch { /* Retaining an uncertain receipt is safer than forgetting accepted work. */ }
      }
      signal.throwIfAborted();
      if (status.state === "cancelled") forgetJob(scope, id);
      if (status.state === "failed" || status.state === "cancelled") throw new Error(status.stage);
      options.update(status.stage);
      if (status.state === "ready") {
        const download = await send("result");
        const blob = await download.blob();
        if (
          !blob.size ||
          blob.type !== "video/mp4" ||
          !status.script ||
          (download.headers.has("content-length") &&
            Number(download.headers.get("content-length")) !== blob.size)
        )
          throw new Error("완성된 영상을 모두 가져오지 못했어요. 다시 확인해 주세요.");
        return { blob, script: status.script };
      }
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer);
          reject(signal.reason);
        };
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", abort);
          resolve();
        }, 2500);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
      response = await send("status");
    }
  } finally {
    // Navigating away detaches the UI. Only the explicit cancel action stops server work.
    if (signal.aborted && signal.reason === "shortsCancel") {
      try {
        const response = await send("cancel");
        const status = statusSchema.parse(await response.json());
        if (status.state !== "cancelled") throw new CancellationUnconfirmed();
        forgetJob(scope, id);
      } catch {
        throw new CancellationUnconfirmed();
      }
    }
  }
}
