import {
  getPromotionImageConfiguration,
  requestPromotionImage,
} from "@/lib/ai/promotion-image-functions";
import { PROMOTION_IMAGE_ROLES } from "@/lib/ai/promotion-image-contracts";
import { memberFileUrl, uploadMemberFile } from "@/lib/member-media-client";
import { loadMediaImage, paintCard, type MediaBrief } from "./media";
import { refreshMemberMediaLibrary } from "./member-media-library";

export type PromotionCard = {
  id: string;
  slot: number;
  src?: string;
  selected: boolean;
  title: string;
  mediaId?: string;
  storageError?: string;
};
export type PromotionImages = {
  key: string;
  count: 2 | 3;
  mode: "ai" | "original";
  cards: PromotionCard[];
};
export type PromotionFlow = { promotionImages?: PromotionImages };
export type PromotionImageContext = {
  flow: PromotionFlow;
  brief: MediaBrief;
  accountId: string | null;
  example: boolean;
  isCurrent: () => boolean;
  persist: () => unknown;
};
type Runtime = {
  busy: boolean;
  loading: boolean;
  progress: string;
  error: string;
  config?: boolean;
  configLoading: boolean;
  hydrationKey?: string;
};
const runtimes = new WeakMap<PromotionFlow, Runtime>();
function runtime(flow: PromotionFlow) {
  let value = runtimes.get(flow);
  if (!value) {
    value = { busy: false, loading: false, progress: "", error: "", configLoading: false };
    runtimes.set(flow, value);
  }
  return value;
}
const esc = (s: string) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

// Change detection only: never reuse an image for another photo, topic or store.
export function promotionImageKey(brief: MediaBrief) {
  const value = JSON.stringify([
    brief.topic,
    brief.name,
    brief.area,
    brief.photos.map((p) => [p.id, p.src, p.caption]),
  ]);
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return `${value.length}:${hash >>> 0}`;
}
export function currentPromotionImages(flow: PromotionFlow, brief: MediaBrief) {
  const state = flow.promotionImages;
  return state?.key === promotionImageKey(brief) ? state : undefined;
}
export function serializePromotionImages(state?: PromotionImages) {
  return (
    state && {
      ...state,
      cards: state.cards.map(({ src, ...card }) => (card.mediaId ? card : { ...card, src })),
    }
  );
}

/** This is the single image list used by both preview and every photo publisher. */
export function promotionPublishMedia(
  flow: PromotionFlow,
  brief: MediaBrief,
): { photos: string[]; mediaError?: string } {
  const state = currentPromotionImages(flow, brief),
    rt = runtime(flow);
  if (!state || state.mode === "original") return { photos: brief.photos.map((p) => p.src) };
  const selected = state.cards
    .filter((c) => c.slot < state.count && c.selected)
    .sort((a, b) => a.slot - b.slot);
  if (rt.busy || rt.loading)
    return { photos: [], mediaError: "홍보이미지를 준비하고 있어요. 완료 후 게시해 주세요." };
  if (!selected.length)
    return {
      photos: [],
      mediaError: "게시할 AI 홍보이미지를 선택하거나 선택 사진 원본으로 변경해 주세요.",
    };
  if (selected.some((c) => !c.src))
    return {
      photos: [],
      mediaError: "저장된 홍보이미지를 불러오지 못했어요. 이미지 다시 불러오기를 눌러 주세요.",
    };
  return { photos: selected.map((c) => c.src!) };
}

export function promotionImagesHtml(ctx: PromotionImageContext) {
  const { flow, brief } = ctx,
    state = currentPromotionImages(flow, brief),
    rt = runtime(flow);
  const count = state?.count || 3,
    ai = state?.mode === "ai",
    cards = state?.cards.filter((c) => c.slot < count).sort((a, b) => a.slot - b.slot) || [];
  const disabled = rt.busy || rt.loading ? "disabled" : "";
  const complete = cards.length === count;
  const selected = cards.filter((c) => c.selected).length;
  return `<section class="promo-images stack" aria-labelledby="promoImagesTitle">
    <div><span class="media-eyebrow">사진 한 장도, 홍보는 여러 장으로</span><h3 id="promoImagesTitle">AI 홍보이미지</h3><p class="small muted">사진의 조명·색감·구도를 다듬어 대표 홍보·디테일·분위기가 다른 이미지를 만들어요. 선택한 완성 이미지가 네이버·인스타그램·스레드·페이스북에 그대로 첨부돼요.</p></div>
    <div class="row"><span class="small">만들 이미지</span>${[2, 3].map((n) => `<button type="button" class="btn sm ${n === count ? "primary" : ""}" data-act="promoCount" data-v="${n}" aria-pressed="${n === count}" ${disabled}>${n}장</button>`).join("")}<span class="xs muted">4:5 · 1080 × 1350</span></div>
    <button type="button" class="btn primary block" data-act="promoGenerate" ${disabled || ctx.example || !brief.photos.length || rt.config === false || complete ? "disabled" : ""}>${rt.busy ? esc(rt.progress || "AI 홍보이미지 준비 중…") : complete ? `AI 홍보이미지 ${count}장 완성` : cards.length ? `남은 ${count - cards.length}장 만들기` : `AI 홍보이미지 ${count}장 만들기`}</button>
    <p class="xs muted">${ctx.example ? "예시사용에서는 AI 이미지를 생성하지 않아요." : rt.config === false ? "AI 이미지 연결을 확인해 주세요." : "생성에는 수 분이 걸릴 수 있으며 AI 이미지 사용료가 발생해요. 실제 메뉴·공간을 유지하며 사진에 없는 상품이나 손님을 추가하지 않아요."}</p>
    ${rt.config === false ? '<button class="btn sm" type="button" data-act="promoConfig">연결 다시 확인</button>' : ""}
    ${state ? `<div class="row" role="group" aria-label="SNS에 사용할 이미지"><button class="btn sm ${ai ? "primary" : ""}" data-act="promoMode" data-v="ai" aria-pressed="${ai}" ${disabled}>AI 홍보이미지</button><button class="btn sm ${!ai ? "primary" : ""}" data-act="promoMode" data-v="original" aria-pressed="${!ai}" ${disabled}>선택 사진 원본</button></div>` : ""}
    ${rt.error ? `<p class="banner warn small" role="alert">${esc(rt.error)}</p>` : ""}
    ${rt.loading ? '<p class="small" role="status">저장된 홍보이미지를 불러오고 있어요…</p>' : ""}
    ${cards.some((c) => !c.src && c.mediaId) && !rt.loading ? '<button class="btn sm" data-act="promoReload">이미지 다시 불러오기</button>' : ""}
    <p class="small" data-promo-publish-summary>${ai ? `SNS에 첨부할 AI 홍보이미지 ${selected}장 · 아래에서 선택해 주세요.` : `SNS에는 아래 선택 사진 원본 ${brief.photos.length}장이 첨부돼요. AI 홍보이미지를 만들면 자동으로 전환돼요.`}</p>
    <div class="promo-image-grid">${
      ai
        ? cards
            .map(
              (card) => `<article class="promo-image-card ${card.selected ? "selected" : ""}">
      ${card.src ? `<img data-promo-preview="${card.slot}" src="${esc(card.src)}" alt="${esc(card.title)} · AI 보완 홍보이미지">` : '<div class="promo-image-placeholder">이미지 불러오기 대기</div>'}
      <div class="stack" style="padding:12px;gap:8px"><button type="button" class="btn sm ${card.selected ? "primary" : ""}" data-act="promoSelect" data-v="${card.slot}" aria-pressed="${card.selected}" ${disabled}>${card.selected ? "✓ 게시에 포함" : "게시에서 제외"} · ${PROMOTION_IMAGE_ROLES[card.slot]}</button>
      <div class="row">${card.src ? `<a class="btn sm" href="${esc(card.src)}" download="홍보이미지-${card.slot + 1}.jpg">이미지 저장 ↓</a>` : ""}<button class="btn sm ghost" type="button" data-act="promoRegenerate" data-v="${card.slot}" ${disabled || ctx.example ? "disabled" : ""}>이 장 다시 만들기</button></div>
      ${card.mediaId ? '<span class="xs muted">내 자료함에 저장됨</span>' : card.storageError ? `<span class="xs" role="alert">${esc(card.storageError)}</span><button class="btn sm" data-act="promoSave" data-v="${card.slot}" ${disabled}>자료함 저장 재시도</button>` : ""}</div></article>`,
            )
            .join("")
        : brief.photos
            .map(
              (p) =>
                `<article class="promo-image-card"><img data-promo-original src="${esc(p.src)}" alt="${esc(p.caption)}"><p class="small" style="padding:12px">선택 사진 원본</p></article>`,
            )
            .join("")
    }</div>
  </section>`;
}

async function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("이미지를 읽지 못했어요."));
    reader.readAsDataURL(blob);
  });
}
export async function preparePromotionSource(src: string) {
  const image = await loadMediaImage(src),
    canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("사진을 준비하지 못했어요.");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const result = canvas.toDataURL("image/jpeg", 0.85);
  if (result.length > 2_800_000)
    throw new Error("기준 사진 크기가 너무 커요. 작은 사진을 골라주세요.");
  return result;
}
export async function finishPromotionCard(image: string, brief: MediaBrief, slot: number) {
  const title =
    slot === 0
      ? brief.topic
      : slot === 1
        ? "한눈에 담기 아쉬운 디테일"
        : brief.name
          ? `${brief.name}의 오늘`
          : "사진으로 만나는 오늘의 이야기";
  const canvas = document.createElement("canvas");
  await paintCard(
    canvas,
    {
      ...brief,
      topic: title,
      photos: [{ id: "promotion", src: image, caption: title, example: false, aiEnhanced: true }],
    },
    0,
  );
  // Same bounded JPEG bytes are previewed, downloaded, saved and published.
  for (const quality of [0.9, 0.82, 0.72, 0.6, 0.48]) {
    const src = canvas.toDataURL("image/jpeg", quality);
    if (src.length <= 650_000) return { src, title };
  }
  throw new Error("홍보이미지 용량을 줄이지 못했어요. 다른 사진으로 다시 시도해 주세요.");
}
async function saveCard(ctx: PromotionImageContext, card: PromotionCard) {
  if (!ctx.accountId || !card.src || card.mediaId) return;
  try {
    const file = await uploadMemberFile(
      await (await fetch(card.src)).blob(),
      {
        requestId: card.id,
        role: "original",
        title: card.title,
        sourceIds: ctx.brief.photos.map((p) => p.id),
      },
      ctx.accountId,
    );
    if (!ctx.isCurrent()) return;
    card.mediaId = file.id;
    delete card.storageError;
    refreshMemberMediaLibrary();
  } catch {
    if (ctx.isCurrent())
      card.storageError =
        "이미지는 완성됐지만 자료함에 저장하지 못했어요. 저장을 다시 시도해 주세요.";
  }
}
export function mountPromotionImages(ctx: PromotionImageContext, render: () => void) {
  if (!document.getElementById("promoImagesTitle")) return;
  const rt = runtime(ctx.flow),
    state = currentPromotionImages(ctx.flow, ctx.brief);
  if (!ctx.example && rt.config === undefined && !rt.configLoading) {
    rt.configLoading = true;
    void getPromotionImageConfiguration()
      .then((c) => {
        rt.config = c.ready;
      })
      .catch(() => {
        rt.config = false;
      })
      .finally(() => {
        rt.configLoading = false;
        if (ctx.isCurrent()) render();
      });
  }
  const missing = state?.cards.filter((c) => !c.src && c.mediaId) || [];
  if (ctx.accountId && missing.length && !rt.loading && rt.hydrationKey !== state?.key) {
    rt.hydrationKey = state!.key;
    rt.loading = true;
    void (async () => {
      try {
        for (const card of missing) {
          const url = await memberFileUrl(card.mediaId!);
          const response = await fetch(url);
          if (!response.ok) throw new Error("이미지 불러오기 실패");
          const src = await blobDataUrl(await response.blob());
          if (!ctx.isCurrent()) return;
          card.src = src;
        }
        rt.error = "";
      } catch {
        rt.error = "자료함의 이미지를 불러오지 못했어요. 이미지 다시 불러오기를 눌러 주세요.";
      } finally {
        rt.loading = false;
        if (ctx.isCurrent()) render();
      }
    })();
  }
}

export async function handlePromotionImageAction(
  action: string,
  value: string,
  ctx: PromotionImageContext,
  render: () => void,
) {
  if (
    ![
      "promoCount",
      "promoMode",
      "promoSelect",
      "promoGenerate",
      "promoRegenerate",
      "promoReload",
      "promoSave",
      "promoConfig",
    ].includes(action)
  )
    return false;
  const rt = runtime(ctx.flow);
  if (rt.busy || rt.loading) return true;
  let state = currentPromotionImages(ctx.flow, ctx.brief);
  if (!state)
    ctx.flow.promotionImages = state = {
      key: promotionImageKey(ctx.brief),
      count: 3,
      mode: "original",
      cards: [],
    };
  const current = () => ctx.isCurrent() && currentPromotionImages(ctx.flow, ctx.brief) === state;
  if (action === "promoCount" && (value === "2" || value === "3"))
    state.count = Number(value) as 2 | 3;
  if (action === "promoMode" && (value === "ai" || value === "original")) state.mode = value;
  if (action === "promoSelect") {
    const card = state.cards.find((c) => c.slot === Number(value));
    if (card) card.selected = !card.selected;
  }
  if (action === "promoConfig") delete rt.config;
  if (action === "promoReload") {
    delete rt.hydrationKey;
    rt.error = "";
  }
  if (action === "promoSave") {
    const card = state.cards.find((c) => c.slot === Number(value));
    if (card) {
      rt.busy = true;
      render();
      await saveCard(ctx, card);
      rt.busy = false;
    }
  }
  if (action === "promoGenerate" || action === "promoRegenerate") {
    if (ctx.example || !ctx.brief.photos.length) return true;
    const slots =
      action === "promoRegenerate"
        ? [Number(value)].filter((n) => Number.isInteger(n) && n >= 0 && n < state!.count)
        : Array.from({ length: state.count }, (_, i) => i).filter(
            (i) => !state!.cards.some((c) => c.slot === i),
          );
    if (!slots.length) return true;
    rt.busy = true;
    rt.error = "";
    state.mode = "ai";
    render();
    try {
      for (const slot of slots) {
        if (!current()) break;
        rt.progress = `AI 홍보이미지 ${slot + 1}/${state.count}장 · ${PROMOTION_IMAGE_ROLES[slot]} 만들기…`;
        render();
        try {
          const photo = ctx.brief.photos[slot % ctx.brief.photos.length]!;
          const image = await preparePromotionSource(photo.src);
          if (!current()) break;
          const result = await requestPromotionImage({
            data: {
              image,
              slot,
              topic: ctx.brief.topic.slice(0, 200),
              name: ctx.brief.name.slice(0, 120),
              area: ctx.brief.area.slice(0, 160),
              description: photo.caption.slice(0, 1200),
            },
          });
          if (!current()) break;
          if (!result.ok) throw new Error(result.error);
          const finished = await finishPromotionCard(result.value.image, ctx.brief, slot);
          if (!current()) break;
          const previous = state.cards.find((c) => c.slot === slot);
          const card: PromotionCard = {
            ...finished,
            id: crypto.randomUUID(),
            slot,
            selected: previous?.selected ?? true,
          };
          state.cards = state.cards.filter((c) => c.slot !== slot).concat(card);
          ctx.persist();
          render();
          await saveCard(ctx, card);
          if (current()) {
            ctx.persist();
            render();
          }
        } catch (e) {
          if (current())
            rt.error = `${slot + 1}번째 이미지: ${(e as Error).message} 완성된 이미지는 그대로 사용할 수 있어요.`;
          // Stop on failure; the user explicitly retries only missing cards.
          break;
        }
      }
    } finally {
      rt.busy = false;
      rt.progress = "";
    }
  }
  if (current()) {
    ctx.persist();
    render();
  }
  return true;
}
