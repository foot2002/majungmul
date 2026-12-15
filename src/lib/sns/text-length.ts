/** Threads counts emoji by UTF-8 byte length and other graphemes as one character. */
export function threadsTextLength(text: string): number {
  const encoder = new TextEncoder();
  return [...new Intl.Segmenter("und", { granularity: "grapheme" }).segment(text)].reduce(
    (total, { segment }) =>
      total +
      (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(segment)
        ? encoder.encode(segment).byteLength
        : 1),
    0,
  );
}
