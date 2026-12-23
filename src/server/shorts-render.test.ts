// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createCanvas } from "@napi-rs/canvas";
import { encodeShorts, serverRendererAvailable } from "./shorts-encoder";
import { createShortsJobs, renderInputSchema } from "./shorts-jobs";

const root = () => mkdtempSync(join(tmpdir(), "mj-shorts-test-"));
let directory: string;
beforeEach(() => {
  directory = root();
});
afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});
const source = createCanvas(120, 180);
source.getContext("2d").fillStyle = "#673";
source.getContext("2d").fillRect(0, 0, 120, 180);
const input = {
  facts: { name: "온기", area: "성수", hours: "", menus: [], topic: "라떼" },
  photos: [{ image: source.toDataURL("image/jpeg"), caption: "테스트" }],
  mode: "narration" as const,
  voice: "none" as const,
  music: "bright" as const,
  captionPreset: "bold" as const,
  style: "menu" as const,
  provider: "openai" as const,
  useAiImages: false,
  storeInfo: "",
};
const script = {
  title: "오늘의 한 잔",
  accent: "유자 라떼",
  scenes: Array.from({ length: 3 }, () => ({
    narration: "따뜻한 유자 라떼 한 잔 어때요?",
    visual: "카페 내부를 보여준다",
    photoIndex: 0,
  })),
};
const id = crypto.randomUUID();
const owner = "member:one";
const request = new Request("https://app.test/api/shorts/video");

it("isolates owners, coalesces requests and keeps finished media through restart", async () => {
  const work = vi.fn(async ({ dir }: { dir: string }) => {
    writeFileSync(join(dir, "result.mp4"), "sample");
    return script;
  });
  const jobs = createShortsJobs(directory, work);
  jobs.start(owner, id, input, request);
  jobs.start(owner, id, input, request);
  await vi.waitFor(() => expect(jobs.status(owner, id)?.state).toBe("ready"));
  expect(work).toHaveBeenCalledOnce();
  expect(jobs.status("guest:other", id)).toBeNull();
  expect(jobs.result("member:other", id)).toBeNull();
  expect(jobs.cancel("member:other", id)).toBeNull();
  const afterRestart = createShortsJobs(directory, work);
  expect(readFileSync(afterRestart.result(owner, id)!, "utf8")).toBe("sample");
  expect(() => afterRestart.start(owner, id, { ...input, music: "none" }, request)).toThrow();
  expect(work).toHaveBeenCalledOnce();
});
it("rejects source URLs, excess photos, malformed data and extra paths", () => {
  for (const image of [
    "https://example.com/photo.jpg",
    "file:///etc/passwd",
    "data:image/svg+xml;base64,AAAA",
    "data:image/jpeg;base64,AAAA",
  ]) {
    expect(
      renderInputSchema.safeParse({ ...input, photos: [{ image, caption: "" }] }).success,
    ).toBe(false);
  }
  expect(
    renderInputSchema.safeParse({ ...input, photos: Array(6).fill(input.photos[0]) }).success,
  ).toBe(false);
  expect(renderInputSchema.safeParse({ ...input, path: "../" }).success).toBe(false);
});
it("bounds concurrent work and suppresses results after cancellation", async () => {
  let finish!: () => void;
  const jobs = createShortsJobs(directory, async ({ dir }) => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    writeFileSync(join(dir, "result.mp4"), "sample");
    return script;
  });
  jobs.start(owner, id, input, request);
  expect(() => jobs.start(owner, crypto.randomUUID(), input, request)).toThrow();
  expect(jobs.cancel(owner, id)?.state).toBe("cancelled");
  finish();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(jobs.result(owner, id)).toBeNull();
  expect(jobs.status(owner, id)?.state).toBe("cancelled");
});
it.runIf(process.env["SHORTS_RENDER_FIXTURE"] === "1")(
  "makes a real 720p 15-second H.264/AAC clip with local Korean fonts and no AI",
  async () => {
    expect(await serverRendererAvailable()).toBe(true);
    await encodeShorts(
      directory,
      {
        name: input.facts.name,
        area: input.facts.area,
        script,
        narrated: false,
        assets: script.scenes.map(() => ({ image: input.photos[0]!.image, ai: false })),
        mode: "narration",
        captionPreset: "bold",
      },
      "bright",
      new AbortController().signal,
    );
    const file = join(directory, "result.mp4");
    const probe = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
        { encoding: "utf8" },
      ),
    );
    expect(probe.streams[0]).toMatchObject({ codec_name: "h264", width: 720, height: 1280 });
    expect(probe.streams[1]).toMatchObject({ codec_name: "aac" });
    expect(Number(probe.format.duration)).toBeCloseTo(15, 1);
  },
  90_000,
);

it("allows an authenticated retry after interruption and expires old results", async () => {
  const { utimesSync, readdirSync } = await import("node:fs");
  const worker = vi.fn(async ({ dir }: { dir: string }) => {
    writeFileSync(join(dir, "result.mp4"), "sample");
    return script;
  });
  const jobs = createShortsJobs(directory, worker.mockRejectedValueOnce(new Error("lost")));
  jobs.start(owner, id, input, request);
  await vi.waitFor(() => expect(jobs.status(owner, id)?.state).toBe("failed"));
  const restarted = createShortsJobs(directory, worker);
  expect(restarted.retry("guest:other", id, request)).toBeNull();
  expect(restarted.retry(owner, id, request)?.state).toBe("running");
  await vi.waitFor(() => expect(restarted.status(owner, id)?.state).toBe("ready"));
  const dir = join(directory, readdirSync(directory)[0]!);
  expect(readdirSync(dir).sort()).toEqual(["job.json", "result.mp4"]);
  utimesSync(dir, 0, 0);
  expect(restarted.result(owner, id)).toBeNull();
  expect(restarted.purge()).toBe(0);
});

it.runIf(process.env["SHORTS_RENDER_FIXTURE"] === "1")(
  "renders three timed video clips with speech and Korean subtitles",
  async () => {
    const { pcmWav } = await import("@/lib/ai/shorts-service.server");
    const { copyFileSync } = await import("node:fs");
    const clip = join(directory, "clip-0.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x240:rate=16",
      "-frames:v",
      "81",
      "-c:v",
      "libx264",
      clip,
    ]);
    for (const index of [1, 2]) copyFileSync(clip, join(directory, `clip-${index}.mp4`));
    const assets = [2, 5, 3].map((duration, index) => {
      const pcm = Buffer.alloc(duration * 48000);
      for (let j = 0; j < pcm.length; j += 2)
        pcm.writeInt16LE(Math.floor(Math.sin(j / 18) * 1000), j);
      return {
        image: "",
        ai: false,
        video: `clip-${index}.mp4`,
        audio: "data:audio/wav;base64," + pcmWav(pcm).toString("base64"),
      };
    });
    await encodeShorts(
      directory,
      {
        name: input.facts.name,
        area: input.facts.area,
        script,
        narrated: true,
        assets,
        mode: "video",
        captionPreset: "soft",
      },
      "none",
      new AbortController().signal,
    );
    const file = join(directory, "result.mp4");
    const probe = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
        { encoding: "utf8" },
      ),
    );
    expect(probe.streams[0]).toMatchObject({
      codec_name: "h264",
      width: 720,
      height: 1280,
      nb_frames: "450",
    });
    expect(probe.streams[1]).toMatchObject({ codec_name: "aac" });
    expect(Number(probe.format.duration)).toBeCloseTo(15, 1);
  },
  90_000,
);
