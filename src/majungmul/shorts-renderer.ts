import { SHORTS_CAPTIONS, type ShortsCaptionPreset } from "./shorts-captions";
import { SHORTS_SECONDS, SHORTS_SCENES, type ShortsScript } from "../lib/ai/shorts-contracts";
import { loadMediaClip, loadMediaImage, sceneMotion, videoMimeType } from "./media";
import { composeMusic, type VideoMusic } from "./video-music";

export type ShortsAsset = {
  image: string;
  ai: boolean;
  audio?: string;
  transcript?: string;
  video?: string;
  videoTicket?: string;
  videoRequestId?: string;
  videoFailed?: boolean;
};
export type ShortsProject = {
  name: string;
  area: string;
  script: ShortsScript;
  assets: ShortsAsset[];
  narrated: boolean;
  captionPreset?: ShortsCaptionPreset;
  mode?: "narration" | "video";
};
export type ShortsTiming = { start: number; end: number; speechStart: number; rate: number };

let shortsWakeLock: WakeLockSentinel | null = null;
let acquisition: Promise<boolean> | null = null;
let generation = 0;
let notify: (() => void) | undefined;

export function shortsWakeLockSupported() {
  return typeof navigator !== "undefined" && typeof navigator.wakeLock?.request === "function";
}

function onShortsVisible() {
  if (document.visibilityState === "visible") void holdShortsScreen();
}

export async function holdShortsScreen(onChange?: () => void): Promise<boolean> {
  if (!shortsWakeLockSupported()) return false;
  if (onChange) notify = onChange;
  if (shortsScreenHeld()) return true;
  if (acquisition) return acquisition;
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", onShortsVisible);
  const token = generation;
  acquisition = (async () => {
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (token !== generation || lock.released) {
        if (!lock.released) await lock.release().catch(() => {});
        return false;
      }
      shortsWakeLock = lock;
      lock.addEventListener(
        "release",
        () => {
          if (shortsWakeLock !== lock) return;
          shortsWakeLock = null;
          notify?.();
        },
        { once: true },
      );
      notify?.();
      return true;
    } catch {
      return false;
    }
  })();
  try {
    return await acquisition;
  } finally {
    if (token === generation) acquisition = null;
  }
}

export function releaseShortsScreen() {
  generation++;
  acquisition = null;
  notify = undefined;
  if (typeof document !== "undefined")
    document.removeEventListener("visibilitychange", onShortsVisible);
  const held = shortsWakeLock;
  shortsWakeLock = null;
  if (held && !held.released) void held.release().catch(() => {});
}

export function shortsScreenHeld() {
  return !!shortsWakeLock && !shortsWakeLock.released;
}

/** Real decoded speech durations determine scene boundaries. Never truncate speech. */
export function shortsTimeline(durations: number[]): ShortsTiming[] {
  if (
    durations.length !== SHORTS_SCENES ||
    durations.some((d) => !Number.isFinite(d) || d < 0 || d > 20)
  )
    throw new Error("세 장면의 음성 길이를 확인해 주세요.");
  const weights = durations.map((d) => Math.max(2.5, d + 0.35));
  const total = weights.reduce((sum, n) => sum + n, 0);
  let time = 0;
  return weights.map((weight, i) => {
    const start = time;
    time = i === SHORTS_SCENES - 1 ? SHORTS_SECONDS : time + (weight / total) * SHORTS_SECONDS;
    const rate = Math.max(1, durations[i]! / (time - start - 0.25));
    if (rate > 1.3)
      throw new Error(`${i + 1}번 내레이션이 길어요. 문장을 줄인 뒤 음성을 다시 만들어 주세요.`);
    return { start, end: time, speechStart: start + 0.12, rate };
  });
}

function fit(
  ctx: CanvasRenderingContext2D,
  text: string,
  size: number,
  width: number,
  weight = 900,
) {
  do {
    ctx.font = `${weight} ${size}px "Pretendard", "Apple SD Gothic Neo", sans-serif`;
    size--;
  } while (ctx.measureText(text).width > width && size > 20);
}
export function captionLines(ctx: CanvasRenderingContext2D, text: string, width = 610): string[] {
  const lines: string[] = [];
  let line = "";
  for (const char of text.trim()) {
    if (line && ctx.measureText(line + char).width > width) {
      lines.push(line.trim());
      line = "";
    }
    line += char;
  }
  if (line) lines.push(line.trim());
  return lines;
}

export function paintShortsFrame(
  canvas: HTMLCanvasElement,
  project: ShortsProject,
  images: (HTMLImageElement | HTMLVideoElement)[],
  timeline: ShortsTiming[],
  seconds: number,
  overlayOnly = false,
) {
  if (canvas.width !== 720) {
    canvas.width = 720;
    canvas.height = 1280;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("영상 화면을 만들 수 없어요.");
  const index = Math.max(
    0,
    timeline.findIndex((t) => seconds < t.end),
  );
  const timing = timeline[index]!,
    scene = project.script.scenes[index]!;
  const local = Math.max(0, seconds - timing.start);
  const progress = Math.min(1, local / (timing.end - timing.start));
  ctx.fillStyle = "#090909";
  ctx.fillRect(0, 0, 720, 1280);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#b9b4ae";
  const name = project.name.trim();
  if (name) {
    fit(ctx, name, 23, 610, 600);
    ctx.fillText(name, 360, 90);
  }
  ctx.fillStyle = "#fff";
  fit(ctx, project.script.title, 69, 620);
  ctx.fillText(project.script.title, 360, 182);
  ctx.fillStyle = "#ff482f";
  fit(ctx, project.script.accent, 69, 620);
  ctx.fillText(project.script.accent, 360, 270);
  const drawPhoto = (i: number, p: number, alpha: number) => {
    const img = images[i]!;
    const isVideo = "videoWidth" in img;
    const width = isVideo ? img.videoWidth : img.width;
    const height = isVideo ? img.videoHeight : img.height;
    const motion = isVideo ? { zoom: 1, x: 0.5, y: 0.5 } : sceneMotion(i, p);
    const scale = Math.max(720 / width, 660 / height) * motion.zoom;
    const w = width * scale,
      h = height * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 340, 720, 660);
    ctx.clip();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, (720 - w) * motion.x, 340 + (660 - h) * motion.y, w, h);
    ctx.restore();
  };
  if (overlayOnly) ctx.clearRect(0, 340, 720, 660);
  else if (index > 0 && local < 0.22) {
    drawPhoto(index - 1, 1, 1);
    drawPhoto(index, progress, local / 0.22);
  } else drawPhoto(index, progress, 1);
  const caption = SHORTS_CAPTIONS[project.captionPreset || "basic"];
  const lineHeight = caption.size + 12;
  ctx.font = `${caption.weight} ${caption.size}px "Pretendard", "Apple SD Gothic Neo", sans-serif`;
  const lines = captionLines(ctx, scene.narration);
  const height = lines.length * lineHeight + 24,
    y = 972 - height;
  ctx.fillStyle = caption.background;
  ctx.fillRect(30, y, 660, height);
  ctx.fillStyle = caption.color;
  lines.forEach((line, i) => ctx.fillText(line, 360, y + 12 + (i + 0.5) * lineHeight));
  ctx.fillStyle = "#ff482f";
  ctx.fillRect(0, 1000, 720 * Math.min(1, seconds / SHORTS_SECONDS), 5);
  ctx.fillStyle = "#f5f0e8";
  const footer =
    index === SHORTS_SCENES - 1
      ? name
        ? `${name}에서 만나요`
        : project.script.accent
      : project.area || name;
  if (footer) {
    fit(ctx, footer, 31, 620, 700);
    ctx.fillText(footer, 360, 1100);
  }
  ctx.fillStyle = "#a9a39b";
  ctx.font = '500 18px "Pretendard", sans-serif';
  ctx.fillText(
    [
      project.narrated ? "AI 내레이션" : "",
      project.assets[index]?.video
        ? "AI 생성 영상"
        : project.assets[index]?.ai
          ? "AI 연출 이미지"
          : "",
    ]
      .filter(Boolean)
      .join(" · "),
    360,
    1210,
  );
  ctx.fillText(
    `${String(index + 1).padStart(2, "0")} / ${String(SHORTS_SCENES).padStart(2, "0")}`,
    360,
    1160,
  );
}

async function resumeAudio(audio: AudioContext) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      audio.resume(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("음성을 시작하지 못했어요. 쇼츠 생성 버튼을 다시 눌러주세요.")),
          5000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Unlock on the initial click; the same context survives asynchronous AI preparation. */
export async function prepareShortsAudio(): Promise<AudioContext> {
  if (!videoMimeType(true) || typeof AudioContext === "undefined")
    throw new Error("최신 Chrome 또는 Safari에서 영상 저장을 이용해 주세요.");
  const audio = new AudioContext();
  try {
    await resumeAudio(audio);
    return audio;
  } catch (error) {
    await audio.close().catch(() => {});
    throw error;
  }
}

export async function recordReferenceShorts(
  project: ShortsProject,
  options: {
    signal: AbortSignal;
    music: VideoMusic;
    audioContext?: AudioContext;
    onProgress: (seconds: number, canvas: HTMLCanvasElement) => void;
  },
): Promise<{ blob: Blob; extension: string }> {
  const mimeType = videoMimeType(true);
  if (!mimeType || typeof AudioContext === "undefined")
    throw new Error("최신 Chrome 또는 Safari에서 영상 저장을 이용해 주세요.");
  if (
    project.assets.length !== SHORTS_SCENES ||
    (project.narrated && project.assets.some((a) => !a.audio)) ||
    (project.mode === "video" && project.assets.some((a) => !a.video))
  )
    throw new Error("먼저 모든 장면의 사진·영상과 음성을 준비해 주세요.");
  options.signal.throwIfAborted();
  const audio = options.audioContext ?? (await prepareShortsAudio());
  let stream: MediaStream | null = null,
    source: AudioBufferSourceNode | null = null;
  const clips: HTMLVideoElement[] = [];
  const preparation = new AbortController();
  const abortPreparation = () => preparation.abort();
  options.signal.addEventListener("abort", abortPreparation, { once: true });
  try {
    await resumeAudio(audio);
    const [images, buffers] = await Promise.all([
      Promise.all(
        project.assets.map(async (a) => {
          if (project.mode !== "video") return loadMediaImage(a.image);
          const clip = await loadMediaClip(a.video!, preparation.signal, 4.8);
          clips.push(clip);
          return clip;
        }),
      ),
      Promise.all(
        project.assets.map(async (a) => {
          if (!project.narrated || !a.audio) return null;
          const bytes = await (await fetch(a.audio, { signal: options.signal })).arrayBuffer();
          return audio.decodeAudioData(bytes);
        }),
      ),
      document.fonts?.ready,
    ]);
    options.signal.throwIfAborted();
    const timeline = shortsTimeline(buffers.map((b) => b?.duration || 0));
    const offline = new OfflineAudioContext(1, 48000 * SHORTS_SECONDS, 48000);
    if (options.music !== "none") {
      const composed = composeMusic(options.music, SHORTS_SECONDS),
        bg = offline.createBufferSource();
      const buffer = offline.createBuffer(1, composed.samples.length, composed.sampleRate);
      buffer.copyToChannel(composed.samples, 0);
      bg.buffer = buffer;
      const gain = offline.createGain();
      gain.gain.value = project.narrated ? 0.13 : 0.6;
      bg.connect(gain).connect(offline.destination);
      bg.start(0);
    }
    buffers.forEach((buffer, i) => {
      if (!buffer) return;
      const voice = offline.createBufferSource();
      voice.buffer = buffer;
      voice.playbackRate.value = timeline[i]!.rate;
      const gain = offline.createGain();
      gain.gain.value = 0.9;
      voice.connect(gain).connect(offline.destination);
      voice.start(timeline[i]!.speechStart);
    });
    const mixed = await offline.startRendering();
    options.signal.throwIfAborted();
    if (document.hidden) throw new Error("영상이 완성될 때까지 이 화면을 열어두세요.");
    const destination = audio.createMediaStreamDestination();
    source = audio.createBufferSource();
    source.buffer = mixed;
    source.connect(destination);
    const canvas = document.createElement("canvas");
    let playingIndex = -1,
      playbackError = false;
    const draw = (time: number) => {
      if (playbackError) throw new Error("AI 영상 재생을 시작하지 못했어요. 다시 합성해 주세요.");
      const seconds = Math.min(SHORTS_SECONDS - 0.001, time);
      const index = timeline.findIndex((t) => seconds < t.end);
      if (project.mode === "video" && index !== playingIndex) {
        const previous = images[playingIndex];
        if (previous && "pause" in previous) previous.pause();
        playingIndex = index;
        const clip = images[index] as HTMLVideoElement;
        const timing = timeline[index]!;
        clip.currentTime = 0;
        clip.playbackRate = clip.duration / (timing.end - timing.start);
        void clip.play().catch(() => {
          playbackError = true;
        });
      }
      paintShortsFrame(canvas, project, images, timeline, seconds);
      options.onProgress(time, canvas);
    };
    draw(0);
    stream = canvas.captureStream(30);
    destination.stream.getAudioTracks().forEach((track) => stream!.addTrack(track));
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 4_000_000,
      audioBitsPerSecond: 128_000,
    });
    const blob = await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      let finished = false,
        frame = 0,
        stopTimer = 0,
        guardTimer = 0;
      const clean = () => {
        cancelAnimationFrame(frame);
        clearTimeout(stopTimer);
        clearTimeout(guardTimer);
        options.signal.removeEventListener("abort", abort);
        document.removeEventListener("visibilitychange", visibility);
      };
      const fail = (error: Error) => {
        if (finished) return;
        finished = true;
        clean();
        if (recorder.state !== "inactive") recorder.stop();
        reject(error);
      };
      const abort = () => fail(new DOMException("영상 만들기를 취소했어요.", "AbortError"));
      const visibility = () => {
        if (document.hidden)
          fail(new Error("화면이 닫혀 녹화를 멈췄어요. 화면을 열어두고 다시 완성해 주세요."));
      };
      options.signal.addEventListener("abort", abort, { once: true });
      document.addEventListener("visibilitychange", visibility);
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => fail(new Error("영상 저장 중 문제가 생겼어요."));
      recorder.onstop = () => {
        if (finished) return;
        finished = true;
        clean();
        const result = new Blob(chunks, { type: recorder.mimeType });
        if (result.size) resolve(result);
        else reject(new Error("영상 파일이 비어 있어요."));
      };
      try {
        recorder.start();
        source!.start();
      } catch {
        fail(new Error("영상 녹화를 시작하지 못했어요."));
        return;
      }
      const start = audio.currentTime;
      const tick = () => {
        if (finished) return;
        try {
          draw(Math.min(SHORTS_SECONDS, audio.currentTime - start));
        } catch {
          fail(new Error("영상 장면을 그리지 못했어요."));
          return;
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      stopTimer = window.setTimeout(() => {
        cancelAnimationFrame(frame);
        if (recorder.state !== "inactive") recorder.stop();
      }, SHORTS_SECONDS * 1000);
      guardTimer = window.setTimeout(() => fail(new Error("영상 저장 시간이 초과됐어요.")), 45_000);
    });
    return { blob, extension: blob.type.includes("mp4") ? "mp4" : "webm" };
  } finally {
    preparation.abort();
    options.signal.removeEventListener("abort", abortPreparation);
    clips.forEach((clip) => {
      clip.pause();
      clip.removeAttribute("src");
      clip.load();
    });
    stream?.getTracks().forEach((t) => t.stop());
    try {
      source?.stop();
    } catch {
      /* Not started or already stopped. */
    }
    source?.disconnect();
    if (!options.audioContext) await audio.close();
  }
}
