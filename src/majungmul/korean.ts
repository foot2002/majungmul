function batchim(word: string) {
  const text = String(word ?? "").trim();
  const code = text.charCodeAt(text.length - 1);
  if (!code || code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

export function eulReul(word: string) {
  return batchim(word) ? "을" : "를";
}

export function eunNeun(word: string) {
  return batchim(word) ? "은" : "는";
}
