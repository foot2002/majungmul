import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile, stat, rename } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { paintShortsFrame, shortsTimeline, type ShortsProject } from "@/majungmul/shorts-renderer";
import { composeMusic, type VideoMusic } from "@/majungmul/video-music";
import { SHORTS_SECONDS } from "@/lib/ai/shorts-contracts";
import { RenderError } from "./shorts-jobs";

const execute = promisify(execFile);
const executable = process.env["SHORTS_FFMPEG"] || "ffmpeg";
const fps = 30;
let available: Promise<boolean> | undefined;
export function serverRendererAvailable() {
  return (available ??= (async () => {
    try {
      const { stdout } = await execute(executable, ["-hide_banner", "-encoders"], {
        timeout: 4000,
      });
      if (!/\blibx264\b/.test(stdout) || !/\baac\b/.test(stdout)) return false;
      const { GlobalFonts } = await import("@napi-rs/canvas");
      const fonts = ["public/fonts", ".output/public/fonts"].find((dir) =>
        existsSync(join(dir, "Pretendard-Bold.woff2")),
      );
      return (
        !!fonts &&
        ["Medium", "SemiBold", "Bold"].every(
          (face) =>
            !!GlobalFonts.registerFromPath(join(fonts, `Pretendard-${face}.woff2`), "Pretendard"),
        )
      );
    } catch {
      return false;
    }
  })());
}

export async function encodeShorts(
  dir: string,
  project: ShortsProject,
  music: VideoMusic,
  signal: AbortSignal,
) {
  if (!(await serverRendererAvailable()))
    throw new RenderError("서버 영상 합성을 준비하지 못했어요.");
  const { createCanvas } = await import("@napi-rs/canvas");
  const run = (args: string[]) =>
    execute(
      executable,
      ["-nostdin", "-hide_banner", "-v", "error", "-y", "-filter_complex_threads", "1", ...args],
      { cwd: dir, signal, timeout: 120_000, maxBuffer: 16384, killSignal: "SIGKILL" },
    );
  // The speech service emits 24 kHz mono signed PCM with a fixed 44-byte WAV header.
  const speech = project.assets.map((a) =>
    a.audio ? Buffer.from(a.audio.split(",")[1]!, "base64").subarray(44) : Buffer.alloc(0),
  );
  const rate = 24_000;
  const timeline = shortsTimeline(speech.map((samples) => samples.length / (rate * 2)));
  const mixed =
    music === "none" ? new Float32Array(rate * SHORTS_SECONDS) : composeMusic(music).samples;
  for (let i = 0; i < mixed.length; i++) mixed[i]! *= project.narrated ? 0.13 : 0.6;
  for (const [i, samples] of speech.entries()) {
    const timing = timeline[i]!;
    const start = Math.round(timing.speechStart * rate);
    for (let j = 0; j * timing.rate < samples.length / 2; j++) {
      mixed[start + j]! += (samples.readInt16LE(2 * Math.floor(j * timing.rate)) / 32768) * 0.9;
    }
  }
  await writeFile(join(dir, "music.f32"), new Uint8Array(mixed.buffer));
  for (const [i, timing] of timeline.entries()) {
    signal.throwIfAborted();
    const frames = Math.round(timing.end * fps) - Math.round(timing.start * fps);
    // Reuse the exact browser title, disclosure, footer and subtitle layout as a transparent layer.
    const canvas = createCanvas(720, 1280);
    paintShortsFrame(
      canvas as unknown as HTMLCanvasElement,
      project,
      [],
      timeline,
      timing.start + 0.3,
      true,
    );
    await writeFile(join(dir, "overlay.png"), canvas.toBuffer("image/png"));
    const clip = project.mode === "video";
    if (!clip)
      await writeFile(
        join(dir, "scene.jpg"),
        Buffer.from(project.assets[i]!.image.split(",")[1]!, "base64"),
      );
    const crop = "crop='min(iw,ih*720/660)':'min(ih,iw*660/720)'";
    const progress = `on/${frames - 1}`;
    const motion = [
      `z='1+0.28*${progress}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2'`,
      `z=1.25:x='(iw-iw/zoom)*(1-${progress})':y='(ih-ih/zoom)*0.35'`,
      `z=1.25:x='(iw-iw/zoom)*${progress}':y='(ih-ih/zoom)*0.6'`,
    ][i];
    const image = clip
      ? `scale=720:660,setpts=(PTS-STARTPTS)*${frames}/${fps}/(81/16),fps=${fps},tpad=stop_mode=clone:stop_duration=15`
      : `scale=1440:1320,zoompan=${motion}:d=${frames}:s=720x660:fps=${fps}`;
    // Force the input demuxer and prohibit network access, even for malicious image uploads.
    const { stdout } = await run([
      "-xerror",
      "-progress",
      "pipe:1",
      "-threads",
      "1",
      "-max_pixels",
      "4194304",
      "-protocol_whitelist",
      "file",
      "-f",
      clip ? "mov" : "mjpeg",
      "-i",
      clip ? `clip-${i}.mp4` : "scene.jpg",
      "-threads",
      "1",
      "-i",
      "overlay.png",
      "-filter_complex",
      `[0:v]${crop},${image},setsar=1,pad=720:1280:0:340[v];[v][1:v]overlay=0:0`,
      "-an",
      "-frames:v",
      String(frames),
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-preset",
      "veryfast",
      "-crf",
      "21",
      "-pix_fmt",
      "yuv420p",
      "-maxrate",
      "4M",
      "-bufsize",
      "4M",
      `part-${i}.mp4`,
    ]);
    if (!stdout.split(/\r?\n/).includes(`frame=${frames}`))
      throw new RenderError("영상을 끝까지 합성하지 못했어요.");
  }
  await writeFile(join(dir, "parts.txt"), timeline.map((_, i) => `file part-${i}.mp4\n`).join(""));
  await run([
    "-f",
    "concat",
    "-safe",
    "1",
    "-i",
    "parts.txt",
    "-f",
    "f32le",
    "-ar",
    String(rate),
    "-ac",
    "1",
    "-i",
    "music.f32",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "96k",
    "-t",
    String(SHORTS_SECONDS),
    "-movflags",
    "+faststart",
    "encoded.mp4",
  ]);
  const output = join(dir, "encoded.mp4");
  const { size } = await stat(output);
  if (size < 1024 || size > 16 * 1024 * 1024)
    throw new RenderError("완성한 영상의 크기를 확인하지 못했어요.");
  signal.throwIfAborted();
  await rename(output, join(dir, "result.mp4"));
}
