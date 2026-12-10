import { listMemberFiles, mediaAccount, memberFileUrl } from "@/lib/member-media-client";
import type { SavedMediaFile } from "@/lib/media-files";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
let owner: string | null = null,
  host: HTMLElement | null = null,
  items: SavedMediaFile[] = [],
  hasMore = false;
let loading = false,
  loaded = false,
  error = "",
  epoch = 0;
export function refreshMemberMediaLibrary() {
  loaded = false;
}
export function mountMemberMediaLibrary(element: HTMLElement | null) {
  const next = mediaAccount();
  if (owner !== next) {
    epoch++;
    owner = next;
    items = [];
    loaded = false;
    loading = false;
    error = "";
  }
  host = element;
  if (!host || !owner) return;
  draw();
  if (!loaded && !loading) void load(false);
}
async function load(more: boolean) {
  const current = epoch;
  loading = true;
  error = "";
  draw();
  try {
    const result = await listMemberFiles(more ? items.at(-1) : undefined);
    if (current !== epoch) return;
    items = more ? [...items, ...result.files] : result.files;
    hasMore = result.hasMore;
    loaded = true;
  } catch (e) {
    if (current === epoch) error = (e as Error).message;
  } finally {
    if (current === epoch) {
      loading = false;
      draw();
    }
  }
}
function draw() {
  if (!host?.isConnected || !owner) return;
  const groups = new Map<string, SavedMediaFile[]>();
  for (const file of items) {
    const date = new Date(file.createdAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date)!.push(file);
  }
  host.innerHTML = `<div class="row between"><h2>저장한 사진·숏츠</h2><button type="button" class="btn sm" data-files-refresh ${loading ? "disabled" : ""}>새로고침</button></div>
    <p class="small muted">이 계정에서 저장한 파일을 날짜별로 확인하고 내려받을 수 있어요.</p>
    ${error ? `<p role="alert" class="small">${esc(error)}</p>` : ""}
    ${!items.length && !loading && !error ? '<p class="small muted">아직 저장한 파일이 없어요.</p>' : ""}
    ${[...groups].map(([date, files]) => `<div class="stack"><h3>${esc(date)}</h3><div class="member-file-grid">${files.map((file) => `<article class="card stack"><strong>${esc(file.title)}</strong><span class="small muted">${file.role === "video" ? (file.mode === "video" ? "영상 숏츠" : "내레이션 숏츠") : "사진"} · ${(file.size / 1024 / 1024).toFixed(1)}MB</span><div data-file-preview="${file.id}"></div><div class="row wrap"><button type="button" class="btn sm" data-file-open="${file.id}">보기</button><button type="button" class="btn sm" data-file-download="${file.id}">다운로드</button><button type="button" class="btn sm" data-act="delMat" data-v="${esc(file.materialId)}">삭제</button></div></article>`).join("")}</div></div>`).join("")}
    ${loading ? '<p role="status">파일을 불러오고 있어요.</p>' : hasMore ? '<button type="button" class="btn" data-files-more>더 보기</button>' : ""}`;
  host.querySelector<HTMLButtonElement>("[data-files-refresh]")!.onclick = () => void load(false);
  host
    .querySelector<HTMLButtonElement>("[data-files-more]")
    ?.addEventListener("click", () => void load(true));
  host
    .querySelectorAll<HTMLButtonElement>("[data-file-open], [data-file-download]")
    .forEach((button) => {
      button.onclick = async () => {
        const current = epoch,
          id = button.dataset["fileOpen"] || button.dataset["fileDownload"]!;
        button.disabled = true;
        try {
          const download = Boolean(button.dataset["fileDownload"]),
            url = await memberFileUrl(id, download);
          if (current !== epoch || !button.isConnected) return;
          if (download) {
            const a = document.createElement("a");
            a.href = url;
            a.rel = "noopener";
            a.click();
          } else {
            const file = items.find((f) => f.id === id)!;
            const preview = host!.querySelector<HTMLElement>(`[data-file-preview="${id}"]`)!;
            const el = document.createElement(file.role === "video" ? "video" : "img");
            el.src = url;
            el.style.maxWidth = "100%";
            el.style.maxHeight = "420px";
            if (el instanceof HTMLVideoElement) {
              el.controls = true;
              el.playsInline = true;
            } else el.alt = file.title;
            preview.replaceChildren(el);
          }
        } catch (e) {
          if (current === epoch) {
            error = (e as Error).message;
            draw();
          }
        } finally {
          button.disabled = false;
        }
      };
    });
}
