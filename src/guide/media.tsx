import { CLIP_CAPTION, CLIP_HEIGHT, CLIP_WIDTH } from "./channels";

export function GuideClip({ file, alt, maxWidth, eager = false, caption = false }: { file: string; alt: string; maxWidth: number; eager?: boolean; caption?: boolean }) {
  return (
    <figure style={{ flex: "0 0 auto", width: "100%", maxWidth, minWidth: `min(100%, ${maxWidth}px)`, margin: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: caption ? 6 : 0, justifyContent: "center" }}>
      <picture style={{ display: "block", width: "100%", maxWidth }}>
        <source media="(prefers-reduced-motion: reduce)" srcSet={`/guide/clips/${file}-poster.png`} />
        <img
          src={`/guide/clips/${file}.webp`}
          width={CLIP_WIDTH}
          height={CLIP_HEIGHT}
          alt={alt}
          decoding="async"
          {...(eager ? {} : { loading: "lazy" as const })}
          style={{ width: "100%", height: "auto", display: "block", aspectRatio: `${CLIP_WIDTH} / ${CLIP_HEIGHT}` }}
        />
      </picture>
      {caption ? <figcaption style={{ fontSize: 12, color: "#6B7280", textAlign: "center" }}>{CLIP_CAPTION}</figcaption> : null}
    </figure>
  );
}
