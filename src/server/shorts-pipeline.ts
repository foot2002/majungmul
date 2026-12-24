import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { generateSchema } from "@/lib/ai/contracts";
import {
  shortsScriptPrompt,
  shortsScriptSchema,
  type ShortsResult,
} from "@/lib/ai/shorts-contracts";
import { generateJson } from "@/lib/ai/service.server";
import { generateShortsImage, generateShortsSpeech } from "@/lib/ai/shorts-service.server";
import {
  downloadShortsVideo,
  pollShortsVideo,
  submitShortsVideo,
} from "@/lib/ai/replicate-shorts.server";
import type { ShortsAsset } from "@/majungmul/shorts-renderer";
import { guardAiCall } from "./ai-guard";
import { encodeShorts } from "./shorts-encoder";
import { atomicSave, RenderError, type RenderWork } from "./shorts-jobs";

export async function runShortsPipeline({ input, request, dir, signal, update }: RenderWork) {
  const path = (name: string) => join(dir, name);
  // Commit each paid result before checking for cancellation. A retry reuses it.
  async function checkpoint(name: string, generate: () => Promise<string>) {
    signal.throwIfAborted();
    if (existsSync(path(name))) return readFileSync(path(name), "utf8");
    const data = await generate();
    atomicSave(path(name), data);
    return data;
  }
  async function guarded<T>(task: string, run: () => Promise<ShortsResult<T>>) {
    const answer = await guardAiCall(request, { task, shape: "text" }, () => {
      signal.throwIfAborted();
      return run();
    });
    if (!answer.ok) throw new RenderError(answer.error);
    return answer.value;
  }
  const { photos, facts, mode, voice, useAiImages } = input;
  update("서버에서 대본과 세 장면을 구성하고 있어요…");
  const script = shortsScriptSchema.parse(
    JSON.parse(
      await checkpoint("script.json", async () => {
        // An edited script can skip every supplier call. Keep access and request limits in that case.
        if (input.script) {
          const edited = input.script;
          return guarded("shortsScript", async () => ({ ok: true, value: JSON.stringify(edited) }));
        }
        const payload = generateSchema.parse({
          task: "shortsScript",
          provider: input.provider,
          prompt: shortsScriptPrompt(
            facts,
            photos.map((p) => p.caption),
            input.style,
            mode,
            input.storeInfo,
          ),
        });
        const response = await guardAiCall(request, { task: "shortsScript", shape: "json" }, () => {
          signal.throwIfAborted();
          return generateJson(payload);
        });
        if (!response.ok) throw new RenderError(response.error.message);
        const parsed = shortsScriptSchema.parse(JSON.parse(response.json));
        if (parsed.scenes.some((scene) => !photos[scene.photoIndex]))
          throw new RenderError("대본의 사진 순서를 다시 확인해 주세요.");
        return JSON.stringify(parsed);
      }),
    ),
  );
  const assets: ShortsAsset[] = [];
  for (const [i, scene] of script.scenes.entries()) {
    const reference = photos[scene.photoIndex];
    if (!reference) throw new RenderError("대본의 사진 순서를 확인해 주세요.");
    const data = { facts, visual: scene.visual, image: reference.image };
    const asset: ShortsAsset = { image: reference.image, ai: false };
    const stage = (message: string) => update(`${i + 1}/3 장면 · ${message}…`);
    if (mode === "video") {
      stage("사진으로 움직이는 영상을 만들고 있어요");
      const clip = `clip-${i}.mp4`;
      if (!existsSync(path(clip))) {
        const receipt = `ticket-${i}`;
        const submission = `submission-${i}`;
        const ticket = await checkpoint(receipt, async () => {
          // Ambiguous submissions are never silently repeated, including after a process crash.
          if (existsSync(path(submission)))
            throw new RenderError(
              "영상 접수 결과를 확인하지 못했어요. 중복 요청을 막기 위해 멈췄어요.",
            );
          const value = await guarded("shortsVideo", async () => {
            const requestId = randomUUID();
            atomicSave(path(submission), requestId);
            const outcome = await submitShortsVideo({ ...data, requestId });
            if (!outcome.ok && outcome.submission === "rejected")
              rmSync(path(submission), { force: true });
            return outcome;
          });
          return value.ticket;
        });
        for (;;) {
          signal.throwIfAborted();
          const result = await pollShortsVideo(ticket);
          if (!result.ok) throw new RenderError(result.error);
          if (result.value.state === "failed") {
            rmSync(path(receipt), { force: true });
            rmSync(path(submission), { force: true });
            throw new RenderError("영상 생성에 실패했어요. 이어서 만들면 이 장면을 다시 요청해요.");
          }
          if (result.value.state === "ready") break;
          await delay(4000, undefined, { signal });
        }
        signal.throwIfAborted();
        // Use the existing signed-ticket relay. It resolves only approved provider hosts,
        // blocks redirects, caps the download and verifies the MP4 container.
        const download = await downloadShortsVideo(
          new Request(`https://internal.invalid/?ticket=${encodeURIComponent(ticket)}`, { signal }),
        );
        if (!download.ok)
          throw new RenderError("완성된 장면을 가져오지 못했어요. 이어서 만들어 주세요.");
        atomicSave(path(clip), Buffer.from(await download.arrayBuffer()));
      }
      asset.video = clip;
    } else if (useAiImages) {
      stage("AI 연출 이미지를 만들고 있어요");
      asset.image = await checkpoint(
        `image-${i}`,
        async () => (await guarded("shortsImage", () => generateShortsImage(data))).image,
      );
      asset.ai = true;
    }
    if (voice !== "none") {
      stage("한국어 내레이션을 만들고 있어요");
      asset.audio = await checkpoint(
        `speech-${i}`,
        async () =>
          (
            await guarded("shortsSpeech", () =>
              generateShortsSpeech({ text: scene.narration, voice }),
            )
          ).audio,
      );
    }
    assets.push(asset);
  }
  update("서버에서 영상 합성 중…");
  await encodeShorts(
    dir,
    {
      name: facts.name,
      area: facts.area,
      script,
      mode,
      assets,
      narrated: voice !== "none",
      captionPreset: input.captionPreset,
    },
    input.music,
    signal,
  );
  return script;
}
