import {
  requestPromotionImage,
  requestPromotionImagePlan,
} from "@/lib/ai/promotion-image-functions";
import { PROMOTION_IMAGE_ROLES, type PromotionImagePlan } from "@/lib/ai/promotion-image-contracts";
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
  count: 1 | 2 | 3;
  plan?: PromotionImagePlan;
  phase?: "planning" | "generating" | "ready" | "error";
  error?: string;
  mode: "ai" | "original";
  cards: PromotionCard[];
};
export type PromotionFlow = { promotionImages?: PromotionImages };
export type PromotionImageContext = {
  flow: PromotionFlow;
  brief: MediaBrief;
  accountId: string | null;
  example: boolean;
  auto?: boolean;
  isCurrent: () => boolean;
  persist: () => unknown;
};
type Runtime = {
  busy: boolean;
  loading: boolean;
  progress: string;
  error: string;
  hydrationKey?: string;
};
const runtimes = new WeakMap<PromotionFlow, Runtime>();
function runtime(flow: PromotionFlow) {
  let value = runtimes.get(flow);
  if (!value) {
    value = { busy: false, loading: false, progress: "", error: "" };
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
  if (state?.mode === "original" || !brief.photos.length)
    return { photos: brief.photos.map((p) => p.src) };
  if (!state)
    return {
      photos: [],
      mediaError: "AI가 홍보이미지를 자동으로 준비하고 있어요. 완료 후 게시해 주세요.",
    };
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
  const cards =
    state?.cards.filter((c) => c.slot < state.count).sort((a, b) => a.slot - b.slot) || [];
  const ai = state?.mode !== "original",
    count = state?.count || 0;
  const busy = rt.busy || rt.loading,
    disabled = busy ? "disabled" : "";
  const message = state?.error || rt.error;
  const interrupted = !rt.busy && ["planning", "generating"].includes(state?.phase || "");
  const incomplete = state && cards.length < count;
  const role = (card: PromotionCard) =>
    state?.plan?.images[card.slot]?.role || PROMOTION_IMAGE_ROLES[card.slot] || "홍보이미지";
  const status = ctx.example
    ? "예시사용에서는 AI 이미지를 생성하지 않아요."
    : rt.loading
      ? "저장된 홍보이미지를 불러오고 있어요…"
      : rt.busy
        ? rt.progress || "사진과 글을 읽고 필요한 이미지 구성을 판단하고 있어요…"
        : message || interrupted
          ? "이미지 준비를 완료하지 못했어요. 완성된 이미지는 유지됩니다."
          : cards.length
            ? `AI 홍보이미지 ${cards.length}장 준비 완료`
            : ctx.auto === false
              ? "AI 글을 완성하면 홍보이미지도 자동으로 준비해요."
              : "사진과 글을 읽고 필요한 이미지 구성을 판단하고 있어요…";
  return `<section class="promo-images stack" aria-labelledby="promoImagesTitle">
    <div><span class="media-eyebrow">글에 맞춰 필요한 만큼</span><h3 id="promoImagesTitle">AI 홍보이미지</h3><p class="small muted">AI가 사진과 글을 보고 필요한 이미지 수와 구성을 정해 자동으로 만들어요. 한 장으로 충분하면 한 장만, 추가 설명이 필요하면 최대 세 장까지 보완해요.</p></div>
    <div class="banner info small" role="status" data-promo-phase="${rt.busy ? state?.phase || "planning" : state?.phase || "waiting"}">${esc(status)}</div>
    ${state?.plan ? `<p class="small" data-promo-plan>AI가 정한 구성 · ${count}장 — ${esc(state.plan.summary)}</p>` : ""}
    <p class="xs muted">완성 이미지는 SNS 첨부에 자동 적용돼요. 실제 메뉴·공간을 유지하며 조명·색감·구도를 보완합니다. 4:5 · 1080 × 1350 · AI 이미지 사용료가 발생해요.</p>
    ${message ? `<p class="banner warn small" role="alert">${esc(message)}</p>` : ""}
    ${!busy && !ctx.example && (message || interrupted || incomplete) ? `<button type="button" class="btn primary" data-act="promoGenerate">${state?.plan ? "남은 이미지 생성 다시 시도" : "자동 이미지 준비 다시 시도"}</button>` : ""}
    ${cards.some((c) => !c.src && c.mediaId) && !rt.loading ? '<button class="btn sm" data-act="promoReload">이미지 다시 불러오기</button>' : ""}
    ${cards.length || message || ctx.auto === false ? `<details><summary class="small">첨부 이미지 변경</summary><div class="row" role="group" aria-label="SNS에 사용할 이미지"><button class="btn sm ${ai ? "primary" : ""}" data-act="promoMode" data-v="ai" aria-pressed="${ai}" ${disabled}>AI 홍보이미지</button><button class="btn sm ${!ai ? "primary" : ""}" data-act="promoMode" data-v="original" aria-pressed="${!ai}" ${disabled}>선택 사진 원본</button></div></details>` : ""}
    ${cards.length || !ai ? `<p class="small" data-promo-publish-summary>${ai ? `SNS에 첨부할 AI 홍보이미지 ${cards.filter((c) => c.selected).length}장 · 자동 적용됨` : `SNS에 첨부할 선택 사진 원본 ${brief.photos.length}장`}</p>` : ""}
    <div class="promo-image-grid">${
      ai
        ? cards
            .map(
              (card) => `<article class="promo-image-card ${card.selected ? "selected" : ""}">
      ${card.src ? `<img data-promo-preview="${card.slot}" src="${esc(card.src)}" alt="${esc(card.title)} · AI 보완 홍보이미지">` : '<div class="promo-image-placeholder">이미지 불러오기 대기</div>'}
      <div class="stack" style="padding:12px;gap:8px"><button type="button" class="btn sm ${card.selected ? "primary" : ""}" data-act="promoSelect" data-v="${card.slot}" aria-pressed="${card.selected}" ${disabled}>${card.selected ? "✓ 게시에 포함" : "게시에서 제외"} · ${esc(role(card))}</button>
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
export async function finishPromotionCard(
  image: string,
  brief: MediaBrief,
  slot: number,
  plannedTitle?: string,
) {
  const title =
    plannedTitle ||
    (slot === 0
      ? brief.topic
      : slot === 1
        ? "한눈에 담기 아쉬운 디테일"
        : brief.name
          ? `${brief.name}의 오늘`
          : "사진으로 만나는 오늘의 이야기");
  const canvas = document.createElement("canvas");
  await paintCard(
    canvas,
    {
      ...brief,
      topic: title,
      photos: [{ id: "promotion", src: image, caption: title, example: false }],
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
  if (
    !ctx.example &&
    ctx.auto !== false &&
    ctx.brief.photos.length &&
    state?.mode !== "original" &&
    !rt.busy &&
    (!state || (!state.phase && !state.cards.length))
  ) {
    void handlePromotionImageAction("promoGenerate", "", ctx, render);
    return;
  }
  // A persisted in-flight marker is not proof that a billable provider call failed.
  // Reloads offer an explicit retry instead of silently submitting it twice.
  if (state && !rt.busy && ["planning", "generating"].includes(state.phase || "")) {
    const complete = Array.from({ length: state.count }, (_, i) => i).every((slot) =>
      state.cards.some((card) => card.slot === slot && (card.src || card.mediaId)),
    );
    state.phase = complete ? "ready" : "error";
    if (complete) delete state.error;
    else
      state.error =
        "이전 이미지 생성이 중단됐어요. 완성된 이미지는 유지돼요. 남은 이미지만 다시 시도할 수 있어요.";
    ctx.persist();
    render();
    return;
  }
  hydratePromotionImages(ctx, render);
}
/** Restore persisted media on the publishing screen without starting paid generation. */
export function hydratePromotionImages(ctx: PromotionImageContext, render: () => void) {
  const rt = runtime(ctx.flow), state = currentPromotionImages(ctx.flow, ctx.brief);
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
      "promoMode",
      "promoSelect",
      "promoGenerate",
      "promoRegenerate",
      "promoReload",
      "promoSave",
    ].includes(action)
  )
    return false;
  const rt = runtime(ctx.flow);
  if (rt.busy || rt.loading) return true;
  let state = currentPromotionImages(ctx.flow, ctx.brief);
  if (!state)
    ctx.flow.promotionImages = state = {
      key: promotionImageKey(ctx.brief),
      count: 1,
      mode: "ai",
      cards: [],
    };
  const current = () => ctx.isCurrent() && currentPromotionImages(ctx.flow, ctx.brief) === state;
  if (action === "promoMode" && (value === "ai" || value === "original")) {
    state.mode = value;
    state.phase ||= "ready";
  }
  if (action === "promoSelect") {
    const card = state.cards.find((c) => c.slot === Number(value));
    if (card) card.selected = !card.selected;
  }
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
    const legacy = state.cards.length > 0 && !state.plan;
    rt.busy = true;
    rt.error = "";
    delete state.error;
    state.mode = "ai";
    state.phase = state.plan || legacy ? "generating" : "planning";
    rt.progress =
      state.phase === "planning"
        ? "사진과 글을 읽고 필요한 이미지 구성을 판단하고 있어요…"
        : "홍보이미지 준비 중…";
    render();
    try {
      if ((await ctx.persist()) === false)
        throw new Error(
          "이미지 준비 상태를 저장하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.",
        );
      if (!current()) return true;
      if (!state.plan && !legacy) {
        const images = await Promise.all(
          ctx.brief.photos.map((p) => preparePromotionSource(p.src)),
        );
        if (!current()) return true;
        const planned = await requestPromotionImagePlan({
          data: {
            images,
            topic: ctx.brief.topic.slice(0, 200),
            name: ctx.brief.name.slice(0, 120),
            area: ctx.brief.area.slice(0, 160),
            post: (ctx.brief.post || "").slice(0, 8000),
          },
        });
        if (!current()) return true;
        if (!planned.ok) throw new Error(planned.error);
        state.plan = planned.value;
        state.count = planned.value.images.length as 1 | 2 | 3;
        state.phase = "generating";
        await ctx.persist();
        render();
      }
      const slots =
        action === "promoRegenerate"
          ? [Number(value)].filter((n) => Number.isInteger(n) && n >= 0 && n < state!.count)
          : Array.from({ length: state.count }, (_, i) => i).filter(
              (i) => !state!.cards.some((c) => c.slot === i),
            );
      for (const slot of slots) {
        if (!current()) return true;
        const plan = state.plan?.images[slot];
        rt.progress = `AI가 정한 ${state.count}장 중 ${slot + 1}번째 · ${plan?.role || PROMOTION_IMAGE_ROLES[slot]} 만들기…`;
        render();
        const photo = ctx.brief.photos[plan?.sourceIndex ?? slot % ctx.brief.photos.length]!;
        const image = await preparePromotionSource(photo.src);
        if (!current()) return true;
        const result = await requestPromotionImage({
          data: {
            image,
            slot,
            topic: ctx.brief.topic.slice(0, 200),
            name: ctx.brief.name.slice(0, 120),
            area: ctx.brief.area.slice(0, 160),
            description: photo.caption.slice(0, 1200),
            ...(plan ? { plan } : {}),
          },
        });
        if (!current()) return true;
        if (!result.ok) throw new Error(result.error);
        const finished = await finishPromotionCard(
          result.value.image,
          ctx.brief,
          slot,
          plan?.title,
        );
        if (!current()) return true;
        const previous = state.cards.find((c) => c.slot === slot);
        const card: PromotionCard = {
          ...finished,
          id: crypto.randomUUID(),
          slot,
          selected: previous?.selected ?? true,
        };
        state.cards = state.cards.filter((c) => c.slot !== slot).concat(card);
        await ctx.persist();
        render();
        await saveCard(ctx, card);
        if (current()) {
          await ctx.persist();
          render();
        }
      }
      state.phase = "ready";
    } catch (e) {
      if (current()) {
        state.phase = "error";
        state.error = (e as Error).message;
      }
    } finally {
      rt.busy = false;
      rt.progress = "";
      if (current()) ctx.persist();
      render();
    }
    return true;
  }
  if (current()) {
    ctx.persist();
    render();
  }
  return true;
}
