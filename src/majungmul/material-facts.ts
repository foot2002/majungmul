type ObservedFact =
  | { type: "price"; item: string; value: number }
  | { type: "menu"; item: string }
  | { type: "event"; title: string; ends: string };

type FactSource = { mat: string; factKey: string };
export type MaterialFactInboxItem = FactSource &
  (
    | { type: "priceChange"; item: string; from: number | null; to: number }
    | { type: "menuNew"; item: string; to: number | null }
    | { type: "event"; title: string; ends: string }
  );

/** Compare names/keys without changing the label shown to the owner. */
export function normalizeMaterialFactText(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase()
    : "";
}

/** A real YYYY-MM-DD calendar date; blank/unknown dates are deliberately false. */
export function validMaterialFactDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day || month > 12 || day > 31) return false;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function amount(value: unknown): number | null {
  if (typeof value === "string") {
    const normalized = value.normalize("NFKC").trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(normalized)) return null;
    value = Number(normalized.replace(/,/g, ""));
  }
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function label(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  const normalized = value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  return normalized.length <= limit ? normalized : "";
}

function normalizeFact(value: unknown): ObservedFact | null {
  if (!value || typeof value !== "object") return null;
  const fact = value as {
    type?: unknown;
    item?: unknown;
    value?: unknown;
    title?: unknown;
    ends?: unknown;
  };
  if (fact.type === "price" || fact.type === "menu") {
    const item = label(fact.item, 80);
    if (!item) return null;
    if (fact.type === "menu") return { type: "menu", item };
    const price = amount(fact.value);
    return price === null ? null : { type: "price", item, value: price };
  }
  if (fact.type === "event") {
    const title = label(fact.title, 160);
    const ends = fact.ends == null ? "" : typeof fact.ends === "string" ? fact.ends.trim() : null;
    if (!title || ends === null || (ends !== "" && !validMaterialFactDate(ends))) return null;
    return { type: "event", title, ends };
  }
  return null;
}

/** Source-bound observation identity stays stable if the registered menu changes. */
export function materialFactKey(materialId: string, value: unknown): string | null {
  const fact = normalizeFact(value);
  if (!fact) return null;
  if (fact.type === "event")
    return JSON.stringify([materialId, "event", normalizeMaterialFactText(fact.title), fact.ends]);
  if (fact.type === "price")
    return JSON.stringify([materialId, "price", normalizeMaterialFactText(fact.item), fact.value]);
  return JSON.stringify([materialId, "menu", normalizeMaterialFactText(fact.item)]);
}

/** Migrate an existing inbox observation when it is confirmed or dismissed. */
export function legacyInboxFactKey(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const item = value as {
    mat?: unknown;
    type?: unknown;
    title?: unknown;
    ends?: unknown;
    to?: unknown;
    item?: unknown;
  };
  if (typeof item.mat !== "string" || !item.mat) return null;
  if (item.type === "event")
    return materialFactKey(item.mat, { type: "event", title: item.title, ends: item.ends });
  if (item.type === "priceChange" || item.type === "menuNew")
    return materialFactKey(
      item.mat,
      item.to == null
        ? { type: "menu", item: item.item }
        : { type: "price", item: item.item, value: item.to },
    );
  return null;
}

/** Derive confirmation candidates only. Callers own persistence and owner approval. */
export function deriveMaterialFactInbox(input: {
  materialId: string;
  facts: unknown;
  menu: ReadonlyArray<{ name: string; price?: unknown }>;
  today: string;
  acknowledgedKeys?: readonly string[];
}): MaterialFactInboxItem[] {
  if (!Array.isArray(input.facts) || !validMaterialFactDate(input.today)) return [];
  const facts = input.facts
    .slice(0, 50)
    .map(normalizeFact)
    .filter((fact): fact is ObservedFact => fact !== null);
  const menu = new Map<string, { name: string; price: number | null }>();
  for (const entry of Array.isArray(input.menu) ? input.menu : []) {
    const name = label(entry?.name, 80);
    const key = normalizeMaterialFactText(name);
    if (key && !menu.has(key)) menu.set(key, { name, price: amount(entry.price) });
  }
  const pricedNames = new Set(
    facts
      .filter((fact) => fact.type === "price")
      .map((fact) => normalizeMaterialFactText(fact.item)),
  );
  const seen = new Set(input.acknowledgedKeys || []);
  const inbox: MaterialFactInboxItem[] = [];
  for (const fact of facts) {
    const factKey = materialFactKey(input.materialId, fact)!;
    if (seen.has(factKey)) continue;
    seen.add(factKey);
    const source = { mat: input.materialId, factKey };
    if (fact.type === "event") {
      if (!fact.ends || fact.ends >= input.today)
        inbox.push({ ...source, type: "event", title: fact.title, ends: fact.ends });
      continue;
    }
    const name = normalizeMaterialFactText(fact.item);
    const current = menu.get(name);
    if (fact.type === "menu") {
      if (!current && !pricedNames.has(name))
        inbox.push({ ...source, type: "menuNew", item: fact.item, to: null });
    } else if (!current) {
      inbox.push({ ...source, type: "menuNew", item: fact.item, to: fact.value });
    } else if (current.price !== fact.value) {
      inbox.push({
        ...source,
        type: "priceChange",
        item: current.name,
        from: current.price,
        to: fact.value,
      });
    }
  }
  return inbox;
}
