// The bundled Pretendard family includes real Medium, SemiBold and Bold faces.
export const SHORTS_CAPTIONS = {
  basic: {
    label: "기본 · 굵게",
    weight: 700,
    size: 38,
    color: "#fff",
    background: "rgba(0,0,0,.9)",
  },
  bold: {
    label: "강조 · 크게",
    weight: 700,
    size: 46,
    color: "#ffdf57",
    background: "rgba(12,12,12,.94)",
  },
  soft: {
    label: "담백 · 중간",
    weight: 500,
    size: 36,
    color: "#272126",
    background: "rgba(255,248,235,.96)",
  },
} as const;
export type ShortsCaptionPreset = keyof typeof SHORTS_CAPTIONS;
export function shortsCaptionPreview(preset: ShortsCaptionPreset = "basic") {
  const style = SHORTS_CAPTIONS[preset];
  return `<div data-caption-preview="${preset}" style="margin-top:10px;padding:10px;text-align:center;color:${style.color};background:${style.background};font:${style.weight} ${style.size / 2}px/1.35 Pretendard,sans-serif">이렇게 자막이 보여요</div>`;
}
