import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffprobe from "@ffprobe-installer/ffprobe";
import { UserError } from "./protocol.mjs";

export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export class MediaStore {
  constructor(root, { probe = probeVideo, ttl = 30 * 60_000 } = {}) {
    this.root = join(root, "social-media");
    this.items = new Map();
    this.probe = probe;
    this.ttl = ttl;
    this.uploading = new Set();
  }
  async init() {
    await rm(this.root, { recursive: true, force: true });
    await mkdir(this.root, { recursive: true, mode: 0o700 });
  }
  async prune() {
    for (const [id, item] of this.items)
      if (item.expires < Date.now()) {
        await rm(item.path, { force: true });
        this.items.delete(id);
      }
  }
  async upload(session, platform, req) {
    await this.prune();
    const key = `${session.owner}:${platform}`;
    if (this.uploading.has(key) || this.uploading.size >= 4)
      throw new UserError("영상 전송이 진행 중이에요.", 429);
    if (
      [...this.items.values()].filter((x) => x.owner === session.owner).length >= 4 ||
      this.items.size >= 20
    )
      throw new UserError(
        "보관 중인 영상이 많아요. 기존 영상 작업이 끝난 뒤 다시 시도해 주세요.",
        429,
      );
    const mime = req.headers["content-type"]?.split(";")[0];
    const ext = mime === "video/mp4" ? "mp4" : mime === "video/webm" ? "webm" : null;
    if (!ext) throw new UserError("MP4 또는 WebM 영상만 사용할 수 있어요.", 415);
    if (Number(req.headers["content-length"]) > MAX_VIDEO_BYTES)
      throw new UserError("영상은 100MB 이하만 사용할 수 있어요.", 413);
    const id = randomUUID(),
      path = join(this.root, `${id}.${ext}`);
    this.uploading.add(key);
    let file;
    try {
      file = await open(path, "wx", 0o600);
      let size = 0,
        header = Buffer.alloc(0);
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_VIDEO_BYTES)
          throw new UserError("영상은 100MB 이하만 사용할 수 있어요.", 413);
        if (header.length < 16) header = Buffer.concat([header, chunk]).subarray(0, 16);
        await file.writeFile(chunk);
      }
      await file.close();
      file = null;
      if (
        ext === "mp4"
          ? header.subarray(4, 8).toString() !== "ftyp"
          : !header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
      )
        throw new UserError("영상 파일 형식이 올바르지 않아요.");
      const metadata = await this.probe(path);
      if (!(
        metadata.duration > 0 &&
        metadata.duration <= 180 &&
        metadata.width > 0 &&
        metadata.height > 0
      ))
        throw new UserError("3분 이하의 정상적인 영상 파일을 선택해 주세요.");
      if (platform === "youtube" && metadata.width > metadata.height)
        throw new UserError("유튜브 쇼츠는 세로 또는 정사각형 영상으로 선택해 주세요.");
      const item = {
        id,
        owner: session.owner,
        platform,
        path,
        extension: ext,
        expires: Date.now() + this.ttl,
        ...metadata,
      };
      this.items.set(id, item);
      return { id, ...metadata };
    } catch (error) {
      await file?.close().catch(() => {});
      await rm(path, { force: true });
      throw error;
    } finally {
      this.uploading.delete(key);
    }
  }
  get(session, platform, id) {
    const item = this.items.get(id);
    if (
      !item ||
      item.owner !== session.owner ||
      item.platform !== platform ||
      item.expires < Date.now()
    )
      throw new UserError("영상 전송이 만료됐어요. 영상을 다시 선택해 주세요.", 404);
    return item;
  }
  async remove(session, platform, id) {
    const item = this.get(session, platform, id);
    await rm(item.path, { force: true });
    this.items.delete(id);
  }
}
export async function probeVideo(path) {
  let stdout;
  try {
    ({ stdout } = await promisify(execFile)(
      process.env.SNS_FFPROBE_BINARY || ffprobe.path,
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        path,
      ],
      { timeout: 15000, maxBuffer: 1024 * 1024 },
    ));
  } catch (error) {
    throw new UserError(
      error.code === "ENOENT"
        ? "SNS 발행 서버 또는 실행기에 FFmpeg(ffprobe)가 필요해요. 관리자에게 설치를 요청해 주세요."
        : "영상 파일을 읽지 못했어요. MP4 또는 WebM 파일을 확인해 주세요.",
    );
  }
  const data = JSON.parse(stdout),
    stream = data.streams?.find((x) => x.codec_type === "video");
  let duration = Number(data.format?.duration || stream?.duration);
  // MediaRecorder WebM files often omit duration metadata. Inspect packet timestamps
  // rather than trusting a client-supplied duration or rejecting our own generated shorts.
  if (!Number.isFinite(duration) && stream) {
    try {
      const { stdout: packets } = await promisify(execFile)(
        process.env.SNS_FFPROBE_BINARY || ffprobe.path,
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file,pipe",
          "-select_streams",
          "v:0",
          "-show_entries",
          "packet=pts_time,duration_time",
          "-of",
          "csv=p=0",
          path,
        ],
        { timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
      );
      duration = packets
        .trim()
        .split("\n")
        .reduce((max, row) => {
          const [pts, span] = row.split(",").map(Number);
          return Number.isFinite(pts)
            ? Math.max(max, pts + (Number.isFinite(span) ? span : 0))
            : max;
        }, 0);
    } catch {
      throw new UserError("영상 길이를 확인하지 못했어요. 영상 파일을 다시 저장해 주세요.");
    }
  }
  const rotation =
    Math.abs(
      Number(
        stream?.side_data_list?.find((x) => x.rotation !== undefined)?.rotation ||
          stream?.tags?.rotate ||
          0,
      ),
    ) % 180;
  return {
    duration,
    width: rotation === 90 ? stream?.height : stream?.width,
    height: rotation === 90 ? stream?.width : stream?.height,
  };
}
