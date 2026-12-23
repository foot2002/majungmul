import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  shortsFactsSchema,
  shortsScriptSchema,
  type ShortsScript,
} from "@/lib/ai/shorts-contracts";

const jpeg = z
  .string()
  .max(2_800_000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/);
export const renderInputSchema = z
  .object({
    facts: shortsFactsSchema.strict(),
    photos: z
      .array(z.object({ image: jpeg, caption: z.string().max(3000) }).strict())
      .min(1)
      .max(5),
    storeInfo: z.string().max(10_000),
    provider: z.enum(["openai", "anthropic"]),
    mode: z.enum(["narration", "video"]),
    style: z.enum(["menu", "story", "visit"]),
    voice: z.enum(["marin", "cedar", "none"]),
    music: z.enum(["bright", "calm", "none"]),
    captionPreset: z.enum(["basic", "bold", "soft"]),
    useAiImages: z.boolean(),
    script: shortsScriptSchema.optional(),
  })
  .strict()
  .refine((v) => v.mode !== "video" || (v.voice !== "none" && v.provider === "openai"));
export type RenderInput = z.infer<typeof renderInputSchema>;
export type RenderWork = {
  dir: string;
  input: RenderInput;
  request: Request;
  signal: AbortSignal;
  update: (stage: string) => void;
};
export type RenderStatus = {
  state: "running" | "ready" | "failed" | "cancelled";
  stage: string;
  script?: ShortsScript;
};
type Manifest = { digest: string; status: RenderStatus };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const retention = 24 * 60 * 60_000;
const interrupted: RenderStatus = {
  state: "failed",
  stage: "작업이 중단됐어요. 이어서 만들면 준비한 장면을 다시 사용해요.",
};
export class RenderError extends Error {}
export function atomicSave(path: string, bytes: string | Buffer) {
  writeFileSync(path + ".tmp", bytes, { mode: 0o600 });
  renameSync(path + ".tmp", path);
}

// One Node process per host. No cookie, API credential or public URL is persisted.
export function createShortsJobs(root: string, run: (job: RenderWork) => Promise<ShortsScript>) {
  const active = new Map<string, AbortController>();
  const folder = (owner: string, id: string) => join(root, hash(JSON.stringify([owner, id])));
  const manifest = (dir: string) => join(dir, "job.json");
  const output = (dir: string) => join(dir, "result.mp4");
  function expired(dir: string) {
    return !active.has(dir) && Date.now() - statSync(dir).mtimeMs > retention;
  }
  function read(dir: string): Manifest | null {
    if (!existsSync(manifest(dir)) || expired(dir)) return null;
    const record: Manifest = JSON.parse(readFileSync(manifest(dir), "utf8"));
    if (record.status.state === "running" && !active.has(dir)) record.status = interrupted;
    return record;
  }
  function purge() {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    let count = 0;
    for (const name of readdirSync(root)) {
      if (!/^[a-f0-9]{64}$/.test(name)) continue;
      const dir = join(root, name);
      if (expired(dir)) rmSync(dir, { recursive: true, force: true });
      else count++;
    }
    return count;
  }
  return {
    purge,
    status(owner: string, id: string) {
      return read(folder(owner, id))?.status || null;
    },
    result(owner: string, id: string) {
      const dir = folder(owner, id);
      return read(dir)?.status.state === "ready" && existsSync(output(dir)) ? output(dir) : null;
    },
    retry(owner: string, id: string, request: Request) {
      const dir = folder(owner, id);
      const record = read(dir);
      if (!record) return null;
      if (record.status.state === "ready" || record.status.state === "running")
        return record.status;
      const input = renderInputSchema.parse(
        JSON.parse(readFileSync(join(dir, "input.json"), "utf8")),
      );
      return this.start(owner, id, input, request);
    },
    cancel(owner: string, id: string) {
      const dir = folder(owner, id);
      const record = read(dir);
      if (!record || record.status.state !== "running") return record?.status || null;
      active.get(dir)?.abort();
      record.status = { state: "cancelled", stage: "쇼츠 만들기를 취소했어요." };
      atomicSave(manifest(dir), JSON.stringify(record));
      return record.status;
    },
    start(owner: string, id: string, input: RenderInput, request: Request) {
      const dir = folder(owner, id);
      input = renderInputSchema.parse(input);
      const digest = hash(JSON.stringify(input));
      const count = purge();
      const old = read(dir);
      if (old && old.digest !== digest)
        throw new RenderError("설정이 바뀌었어요. 새 작업으로 시작해 주세요.");
      if (old && ["ready", "running"].includes(old.status.state)) return old.status;
      if (active.size || (!old && count >= 32))
        throw new RenderError("서버에서 다른 쇼츠를 만들고 있어요. 잠시 후 다시 시도해 주세요.");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const save = (status: RenderStatus) =>
        atomicSave(manifest(dir), JSON.stringify({ digest, status }));
      const initial: RenderStatus = { state: "running", stage: "서버에서 쇼츠를 준비하고 있어요…" };
      if (!old) atomicSave(join(dir, "input.json"), JSON.stringify(input));
      save(initial);
      const controller = new AbortController();
      active.set(dir, controller);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45 * 60_000)]);
      const update = (stage: string) => {
        signal.throwIfAborted();
        save({ state: "running", stage });
      };
      void run({ dir, input, request, signal, update })
        .then((script) => {
          signal.throwIfAborted();
          if (!statSync(output(dir)).size) throw new Error();
          save({ state: "ready", stage: "영상 합성을 마쳤어요.", script });
          // A ready job needs only the result and its receipt-bound manifest.
          for (const name of readdirSync(dir)) {
            if (name !== "job.json" && name !== "result.mp4") {
              try {
                rmSync(join(dir, name), { force: true });
              } catch {
                /* Expiration retries cleanup. */
              }
            }
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted)
            save(
              error instanceof RenderError
                ? { state: "failed", stage: error.message }
                : interrupted,
            );
        })
        .finally(() => active.delete(dir))
        .catch(() => {
          /* Retry reads an interrupted manifest. */
        });
      return initial;
    },
  };
}
