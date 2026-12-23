const gaps = "[\\s\\p{Cf}]*";

function bannedPattern(expression: string): RegExp | null {
  const term = expression
    .normalize("NFKC")
    .trim()
    .replace(/^[‘’'"]+|[‘’'"]+$/gu, "")
    .replace(/[\s\p{Cf}]/gu, "");
  if (!term) return null;
  const escaped = [...term].map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(escaped.join(gaps), "giu");
}

/** NFKC catches full-width spelling; whitespace/case changes do not evade a term. */
export function findBannedExpressions(text: string, expressions: readonly string[]): string[] {
  const normalized = text.normalize("NFKC");
  return [
    ...new Set(
      expressions.flatMap((expression) => {
        const pattern = bannedPattern(expression);
        return pattern ? Array.from(normalized.matchAll(pattern), (match) => match[0]) : [];
      }),
    ),
  ];
}

export function removeBannedExpressions(text: string, expressions: readonly string[]): string {
  if (!findBannedExpressions(text, expressions).length) return text;
  let result = text.normalize("NFKC");
  // Removing overlapping terms can join two halves into another forbidden word.
  let previous: string;
  do {
    previous = result;
    for (const expression of expressions) {
      const pattern = bannedPattern(expression);
      if (pattern) result = result.replace(pattern, "");
    }
  } while (result !== previous);
  return result.replace(/[^\S\n]{2,}/g, " ").trim();
}
