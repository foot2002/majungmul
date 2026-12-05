import { createHash } from "node:crypto";

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const digest = (value) => createHash("sha256").update(value).digest("hex");
export const terminal = (status) =>
  ["done", "failed", "uncertain", "interrupted", "cancelled"].includes(status);
export function credentials(value) {
  if (!value) return null;
  const username = String(value.username || "").trim();
  const password = value.password;
  if (
    !/^[a-zA-Z0-9_.@-]{2,100}$/.test(username) ||
    typeof password !== "string" ||
    !password ||
    password.length > 256
  )
    throw new UserError("네이버 아이디와 비밀번호를 입력해 주세요.");
  return { username, password };
}
export function postInput(value) {
  if (!value || !/^[a-zA-Z0-9-]{16,80}$/.test(value.requestId || ""))
    throw new UserError("잘못된 발행 요청이에요.");
  if (value.visibility !== "public") throw new UserError("전체 공개 발행을 선택해 주세요.");
  const title = typeof value.title === "string" ? value.title.trim() : "";
  const text = typeof value.text === "string" ? value.text.trim() : "";
  if (!title || title.length > 100 || !text || text.length > 50000)
    throw new UserError("제목(100자 이하)과 본문을 확인해 주세요.");
  if (!Array.isArray(value.photos) || value.photos.length > 3)
    throw new UserError("사진은 최대 3장까지 올릴 수 있어요.");
  const photos = value.photos.map((photo) => {
    if (typeof photo !== "string" || photo.length > 3_000_000)
      throw new UserError("사진 용량이 너무 커요.");
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(photo);
    if (!match) throw new UserError("JPG·PNG·WebP 사진만 올릴 수 있어요.");
    const data = Buffer.from(match[2], "base64");
    const valid =
      match[1] === "jpeg"
        ? data.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
        : match[1] === "png"
          ? data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP";
    if (!valid || data.length > 2_000_000)
      throw new UserError("사진 파일 형식 또는 용량을 확인해 주세요.");
    return { data, extension: match[1] };
  });
  return {
    requestId: value.requestId,
    title,
    text,
    photos,
    hash: digest(JSON.stringify([title, text, value.photos, "public"])),
  };
}
export function postUrl(raw, blogId) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== "blog.naver.com") return null;
    const match = /^\/([\w.-]+)\/(\d+)$/.exec(url.pathname);
    const blog = match?.[1] || url.searchParams.get("blogId");
    const log = match?.[2] || (url.pathname === "/PostView.naver" && url.searchParams.get("logNo"));
    if (blog !== blogId || !/^\d+$/.test(log || "")) return null;
    return `https://blog.naver.com/${encodeURIComponent(blog)}/${log}`;
  } catch {
    return null;
  }
}
