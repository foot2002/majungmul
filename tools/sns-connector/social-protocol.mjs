import { UserError, digest, postInput } from "./protocol.mjs";

export const PLATFORMS = {
  instagram: { label: "인스타그램", limit: 2200, home: "https://www.instagram.com/" },
  threads: { label: "스레드", limit: 500, home: "https://www.threads.com/" },
  facebook: { label: "페이스북 페이지", limit: 5000, home: "https://www.facebook.com/" },
  youtube: { label: "유튜브 쇼츠", limit: 5000, home: "https://studio.youtube.com/" },
};
export function targetFor(platform, raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (platform === "instagram" || platform === "threads") {
    const handle = value.replace(/^@/, "");
    if (!/^[a-zA-Z0-9_.]{1,30}$/.test(handle))
      throw new UserError("게시할 계정의 사용자 이름(@아이디)을 입력해 주세요.");
    return handle.toLowerCase();
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new UserError("게시할 페이지 또는 채널의 전체 주소를 입력해 주세요.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    throw new UserError("HTTPS 페이지·채널 주소를 확인해 주세요.");
  if (platform === "facebook" && ["facebook.com", "www.facebook.com"].includes(url.hostname)) {
    const id =
      url.pathname === "/profile.php"
        ? url.searchParams.get("id")
        : url.pathname.replace(/^\/|\/$/g, "");
    if (
      id &&
      /^[a-zA-Z0-9.]{3,100}$/.test(id) &&
      ![
        "me",
        "home",
        "login",
        "groups",
        "pages",
        "reel",
        "watch",
        "marketplace",
        "profile.php",
      ].includes(id)
    )
      return /^\d+$/.test(id)
        ? `https://www.facebook.com/profile.php?id=${id}`
        : `https://www.facebook.com/${id}`;
  }
  if (
    platform === "youtube" &&
    ["youtube.com", "www.youtube.com", "studio.youtube.com"].includes(url.hostname)
  ) {
    const match = /^\/channel\/(UC[\w-]{22})(?:\/.*)?$/.exec(url.pathname);
    if (match) return `https://studio.youtube.com/channel/${match[1]}`;
    throw new UserError(
      "YouTube Studio 주소창의 https://studio.youtube.com/channel/UC… 주소를 입력해 주세요.",
    );
  }
  throw new UserError("게시할 가게 페이지 또는 YouTube Studio 채널 주소를 확인해 주세요.");
}
export function socialInput(platform, value) {
  const config = PLATFORMS[platform];
  if (!config) throw new UserError("지원하지 않는 채널이에요.");
  const text = typeof value?.text === "string" ? value.text.trim() : "";
  const title = typeof value?.title === "string" ? value.title.trim() : "";
  if (!text || [...text].length > config.limit)
    throw new UserError(
      `${config.label} 본문은 1~${config.limit}자로 입력해 주세요. 자동으로 잘라서 게시하지 않아요.`,
    );
  if (platform === "youtube" && (!title || title.length > 100))
    throw new UserError("유튜브 제목은 1~100자로 입력해 주세요.");
  // Reuse the existing bounded, signature-checked image decoder.
  const base = postInput({ ...value, title: title || config.label, photos: value.photos ?? [] });
  const target = targetFor(platform, value.target);
  if (["instagram", "threads"].includes(platform) && value.publicAccount !== true)
    throw new UserError("게시 화면의 ‘게시할 계정이 공개 계정입니다’에 체크해 주세요.");
  const mediaId = value.mediaId || null;
  if (mediaId && !/^[a-f0-9-]{36}$/.test(mediaId))
    throw new UserError("영상 파일을 다시 선택해 주세요.");
  if (mediaId && base.photos.length) throw new UserError("사진과 영상 중 한 종류를 선택해 주세요.");
  if (platform === "instagram" && !mediaId && !base.photos.length)
    throw new UserError("인스타그램에는 사진 또는 영상이 필요해요.");
  if (
    platform === "youtube" &&
    (!mediaId ||
      typeof value.madeForKids !== "boolean" ||
      typeof value.alteredContent !== "boolean")
  )
    throw new UserError(
      "쇼츠 영상과 아동용 여부, 사실적인 AI 생성·변경 콘텐츠 여부를 선택해 주세요.",
    );
  const result = {
    ...base,
    target,
    mediaId,
    madeForKids: value.madeForKids === true,
    alteredContent: value.alteredContent === true,
  };
  result.hash = digest(
    JSON.stringify([
      platform,
      base.hash,
      target,
      mediaId,
      result.madeForKids,
      result.alteredContent,
    ]),
  );
  return result;
}
export function socialPostUrl(platform, raw, target) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (
      platform === "instagram" &&
      url.hostname === "www.instagram.com" &&
      /^\/(p|reel)\/[\w-]+\/?$/.test(url.pathname)
    )
      return url.origin + url.pathname;
    if (
      platform === "threads" &&
      ["www.threads.com", "www.threads.net"].includes(url.hostname) &&
      new RegExp(`^/@${target.replaceAll(".", "\\.")}\/post/[\\w-]+/?$`, "i").test(url.pathname)
    )
      return url.origin + url.pathname;
    if (
      platform === "youtube" &&
      ["youtu.be", "www.youtube.com", "youtube.com"].includes(url.hostname)
    ) {
      const id =
        url.hostname === "youtu.be"
          ? url.pathname.slice(1)
          : url.searchParams.get("v") || /^\/shorts\/([\w-]{11})/.exec(url.pathname)?.[1];
      if (/^[\w-]{11}$/.test(id || "")) return `https://www.youtube.com/shorts/${id}`;
    }
    if (platform === "facebook" && ["www.facebook.com", "facebook.com"].includes(url.hostname)) {
      const expected = new URL(target),
        id = expected.searchParams.get("id") || expected.pathname.slice(1);
      if (
        url.pathname.startsWith(`/${id}/posts/`) &&
        /^\/[^/]+\/posts\/[\w.-]+\/?$/.test(url.pathname)
      )
        return url.origin + url.pathname;
      if (
        url.pathname === "/permalink.php" &&
        url.searchParams.get("id") === id &&
        /^[\w.-]+$/.test(url.searchParams.get("story_fbid") || "")
      )
        return `https://www.facebook.com/permalink.php?story_fbid=${url.searchParams.get("story_fbid")}&id=${id}`;
    }
  } catch {
    /* Not a verified publication URL. */
  }
  return null;
}
