import { formatMenuPrice, parseMenuPrice, type MenuItem, type MenuPricing } from './menu-import';

export type PromotionFactRules = { menu: MenuItem[]; hours: string; ownerNotes?: string };
export type PromotionFactProblem = {
  kind: 'price' | 'time'; token: string; suggest: string | null; menu: string | null;
  /** Offsets refer to the original text, never to an already repaired string. */
  start?: number; end?: number;
};
type Span = { start: number; end: number };
type PriceFact = Span & { token: string; pricing: MenuPricing | null; menu: MenuItem | null; ambiguous: boolean };

const amountPattern = String.raw`(?:[+-]?\d[\d,.]*(?:\s*[천만](?:\s*\d[\d,.]*)?)*|[천만])`;
const pricePattern = () => new RegExp(`${amountPattern}(?:\\s*원)?(?:\\s*[~〜～–—-]\\s*(?:${amountPattern})?(?:\\s*원)?)*\\s*원(?:\\s*(?:부터|이상))*(?:\\s*[~〜～–—-])?`, 'g');
const samePrice = (a: MenuPricing, b: MenuPricing) => a.price === b.price && (a.priceKind || 'exact') === (b.priceKind || 'exact') && a.priceMax === b.priceMax;
const sentenceBreak = /[!?。\n]|(?<!\d)\.|\.(?!\d)/;
const clauseBreak = /[;·]|(?<!\d),|,(?!\d)/;

function parseAmount(value: string): number | null {
  const text = value.trim().replace(/\s*원$/, '').replace(/\s+/g, '').replace(/^([천만])$/, '1$1');
  if (!/[천만]/.test(text)) return parseMenuPrice(text);
  // A decimal coefficient is meaningful only with a unit (1.2만원 = 12,000원).
  const terms = [...text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([천만]?)/g)];
  if (terms.map(term => term[0]).join('') !== text) return null;
  let total = 0, previousUnit = Infinity;
  for (const term of terms) {
    const unit = term[2] === '만' ? 10000 : term[2] === '천' ? 1000 : 1;
    if (unit >= previousUnit) return null;
    total += Number(term[1]!.replace(/,/g, '')) * unit;
    previousUnit = unit;
  }
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function parsePrice(value: string): MenuPricing | null {
  const from = /(?:부터|이상)$/.test(value);
  const text = from ? value.replace(/\s*(?:부터|이상)$/, '') : value;
  if (/^[+-]/.test(text)) return null;
  const parts = text.split(/\s*[~〜～–—-]\s*/);
  const price = parseAmount(parts[0]!);
  if (price === null) return null;
  if (parts.length === 1) return from ? { price, priceKind: 'from' } : { price };
  if (parts.length !== 2 || from) return null;
  const priceMax = parseAmount(parts[1]!);
  return priceMax !== null && priceMax >= price ? { price, priceMax, priceKind: 'range' } : null;
}

function menuMentions(text: string, menu: MenuItem[]) {
  const found: (Span & { item: MenuItem })[] = [];
  for (const item of menu) {
    if (!item.name) continue;
    let start = text.indexOf(item.name);
    while (start >= 0) {
      const end = start + item.name.length, before = text.slice(0, start), after = text.slice(end);
      if (!/[\p{L}\p{N}]$/u.test(before) && (!/^\p{L}/u.test(after) || /^(?:(?:은|는|이|가|을|를|와|과|도|만|의|에|로)(?!\p{L})|입니다|이에요|예요)/u.test(after)))
        found.push({ start, end, item });
      start = text.indexOf(item.name, end);
    }
  }
  const longest: typeof found = [];
  for (const mention of found.sort((a, b) => b.item.name.length - a.item.name.length))
    if (!longest.some(other => mention.start < other.end && mention.end > other.start)) longest.push(mention);
  return longest.sort((a, b) => a.start - b.start);
}

function priceFacts(text: string, menu: MenuItem[]): PriceFact[] {
  const mentions = menuMentions(text, menu);
  const amounts = [...text.matchAll(pricePattern())];
  const listLinks = new Map<number, MenuItem | null>();
  const listSeparator = /^\s*(?:와|과|,|·|\/|및|그리고)\s*$/;
  // Only pair an explicit ordered list when every menu has exactly one amount.
  // A partial/unordered list must not inherit the nearest menu's replacement.
  for (let index = 1; index < mentions.length; index++) {
    const last = mentions[index]!;
    const firstPrice = amounts.findIndex(amount => amount.index >= last.end);
    if (firstPrice < 0) continue;
    const bridge = text.slice(last.end, amounts[firstPrice]!.index).match(/^\s*(?:은|는|을|를|이|가)?\s*(각각)?\s*$/);
    if (!bridge) continue;
    let firstMenu = index;
    while (firstMenu > 0 && listSeparator.test(text.slice(mentions[firstMenu - 1]!.end, mentions[firstMenu]!.start))) firstMenu--;
    if (firstMenu === index) continue;
    const menuList = mentions.slice(firstMenu, index + 1);
    const priceList = [amounts[firstPrice]!];
    for (let next = firstPrice + 1; next < amounts.length; next++) {
      const previous = priceList.at(-1)!;
      if (!listSeparator.test(text.slice(previous.index + previous[0].length, amounts[next]!.index))) break;
      priceList.push(amounts[next]!);
    }
    const ordered = !!bridge[1] && menuList.length === priceList.length;
    priceList.forEach((amount, position) => listLinks.set(amount.index, ordered ? menuList[position]!.item : null));
  }
  const usedMentions = new Set<number>();
  return amounts.map(match => {
    const start = match.index, end = start + match[0].length;
    if (listLinks.has(start)) return { start, end, token: match[0], pricing: parsePrice(match[0]), menu: listLinks.get(start)!, ambiguous: listLinks.get(start) === null };
    const before = mentions.filter(m => m.end <= start && start - m.end < 40 && !sentenceBreak.test(text.slice(m.end, start))).at(-1);
    const after = mentions.find(m => m.start >= end && m.start - end < 40 && !sentenceBreak.test(text.slice(end, m.start)));
    const following = after && (!before || (clauseBreak.test(text.slice(before.end, start)) && !clauseBreak.test(text.slice(end, after.start))) || /^\s*(?:인|짜리|의)\s*$/.test(text.slice(end, after.start)) || (usedMentions.has(before.start) && /^\s*$/.test(text.slice(end, after.start))));
    const linked = following ? after : before;
    if (linked) usedMentions.add(linked.start);
    return { start, end, token: match[0], pricing: parsePrice(match[0]), menu: linked?.item ?? null, ambiguous: false };
  });
}

const days = ['월', '화', '수', '목', '금', '토', '일'];
const dayAtom = '[월화수목금토일](?:요일)?';
const dayRange = `${dayAtom}(?:\\s*(?:[~〜～–—-]|부터)\\s*${dayAtom}(?:까지)?)?`;
const dayPattern = () => new RegExp(`(?<![\\p{L}\\p{N}])(?:매일|평일|주말|${dayRange}(?:\\s*[,·/와과]\\s*${dayRange})*)(?:에는|에도|은|는|에|도)?(?![\\p{L}\\p{N}])`, 'gu');
const timePattern = () => /(?<![\d:.])\d{1,2}:\d{2}(?![\d:])/g;
const normalizeTime = (value: string) => value.padStart(5, '0');
const isTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
type DayMention = Span & { days: string[] };
type TimeFact = Span & { first: string; last?: string; role: 'hours' | 'break' | 'open' | 'close' | 'any' };
type Schedule = { days: string[]; closed: boolean | undefined; open: string | undefined; close: string | undefined; breaks: TimeFact[]; times: TimeFact[]; noBreak: boolean };
const noBreakPattern = () => /(?:브레이크(?:\s*타임)?|휴식(?:\s*시간)?|쉬는\s*시간)\s*(?:은|는|이|가)?\s*없(?:이|는|어요|습니다|음|다)?/g;

function dayMentions(text: string): DayMention[] {
  return [...text.matchAll(dayPattern())].map(match => {
    const value = match[0];
    let selected: string[];
    if (value.startsWith('매일')) selected = days;
    else if (value.startsWith('평일')) selected = days.slice(0, 5);
    else if (value.startsWith('주말')) selected = days.slice(5);
    else {
      selected = [];
      const groups = value.replace(/요일/g, '').replace(/(?:에는|에도|은|는|에|도)$/, '').split(/\s*[,·/와과]\s*/);
      for (const group of groups) {
        const [first, last] = group.replace(/까지/g, '').split(/\s*(?:[~〜～–—-]|부터)\s*/).map(day => day.trim());
        const a = days.indexOf(first!), b = days.indexOf(last ?? first!);
        if (a >= 0 && b >= 0) for (let index = a; ; index = (index + 1) % 7) {
          selected.push(days[index]!);
          if (index === b) break;
        }
      }
    }
    return { start: match.index, end: match.index + value.length, days: [...new Set(selected)] };
  });
}

function timeFacts(text: string): TimeFact[] {
  const tokens = [...text.matchAll(timePattern())];
  const result: TimeFact[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!, next = tokens[index + 1];
    const start = token.index, end = start + token[0].length;
    const prefix = text.slice(result.at(-1)?.end ?? 0, start).split(/[.!?。\n,·()]/).at(-1) ?? '';
    const suffix = text.slice(end, next?.index ?? text.length);
    const isBreak = /브레이크|휴식|쉬는\s*시간/.test(prefix.replace(noBreakPattern(), '')) || /^\s*(?:은|는)?\s*(?:브레이크|휴식)/.test(suffix.replace(noBreakPattern(), ''));
    if (next && /^\s*(?:[~〜～–—-]|부터)\s*(?:익일\s*|다음\s*날\s*)?$/.test(suffix)) {
      result.push({ start, end: next.index + next[0].length, first: normalizeTime(token[0]), last: normalizeTime(next[0]), role: isBreak ? 'break' : 'hours' });
      index++;
    } else {
      const role = (value: string) => /마감|닫|종료|클로즈/.test(value) ? 'close' : /오픈|열|여는|개점|영업\s*시작/.test(value) ? 'open' : null;
      result.push({ start, end, first: normalizeTime(token[0]), role: isBreak ? 'break' : role(suffix.split(/[.!?。\n,·()]/)[0] ?? '') ?? role(prefix.slice(-15)) ?? 'any' });
    }
  }
  return result;
}

const closedClaim = /휴무|휴점|쉬는\s*날|쉬어요|쉽니다/;
const openClaim = /영업|운영|문을\s*열|오픈|연중무휴/;
const notClosed = /휴무\s*(?:없|없이)|휴무가\s*아니|연중무휴/;

function schedules(text: string): Schedule[] {
  return text.split(sentenceBreak).flatMap(sentence => {
    const mentions = dayMentions(sentence);
    const sections = mentions.length ? mentions : [{ start: 0, end: 0, days: [] }];
    return sections.flatMap((mention, index) => {
      const section = sentence.slice(mention.end, sections[index + 1]?.start ?? sentence.length);
      const times = timeFacts(section), interval = times.find(time => time.role === 'hours');
      const open = interval?.first ?? times.find(time => time.role === 'open')?.first;
      const close = interval?.last ?? times.find(time => time.role === 'close')?.first;
      const noBreak = noBreakPattern().test(section);
      const closed = closedClaim.test(section) && !notClosed.test(section) ? true : open || close || openClaim.test(section) || noBreak ? false : undefined;
      if (closed === undefined && !times.length) return [];
      return [{ days: mention.days, closed, open, close, breaks: times.filter(time => time.role === 'break'), times, noBreak }];
    });
  });
}

function timeProblems(text: string, rules: PromotionFactRules): PromotionFactProblem[] {
  const primary = schedules(rules.hours), noted = schedules(rules.ownerNotes ?? '');
  const registered = [...primary, ...noted];
  const mentions = dayMentions(text), facts = timeFacts(text);
  const out: PromotionFactProblem[] = [];
  const add = (span: Span) => out.push({ kind: 'time', token: text.slice(span.start, span.end), suggest: null, menu: null, start: span.start, end: span.end });
  // A later explicit closed-day clause overrides legacy "매일" hours in the same source.
  const forDay = (day: string) => {
    const matching = primary.filter(row => row.days.includes(day));
    return [...(matching.length ? [matching.at(-1)!] : []), ...noted.filter(row => row.days.includes(day))];
  };
  for (const fact of facts) {
    const mention = mentions.filter(day => day.end <= fact.start && !sentenceBreak.test(text.slice(day.end, fact.start))).at(-1)
      ?? mentions.find(day => day.start >= fact.end && !sentenceBreak.test(text.slice(fact.end, day.start)));
    const matches = (row: Schedule) => {
      if (row.closed || !isTime(fact.first) || (fact.last && !isTime(fact.last))) return false;
      if (fact.role === 'hours') return row.open === fact.first && row.close === fact.last;
      if (fact.role === 'break') return row.breaks.some(pause => fact.last ? pause.first === fact.first && pause.last === fact.last : [pause.first, pause.last].includes(fact.first));
      if (fact.role === 'open') return row.open === fact.first;
      if (fact.role === 'close') return row.close === fact.first;
      return [row.open, row.close, ...row.times.flatMap(time => [time.first, time.last])].includes(fact.first);
    };
    if (!(mention ? mention.days.every(day => forDay(day).some(matches)) : registered.some(matches))) add(fact);
  }
  for (let index = 0; index < mentions.length; index++) {
    const mention = mentions[index]!;
    const tail = text.slice(mention.end, mentions[index + 1]?.start ?? text.length).split(sentenceBreak)[0]!;
    const closed = closedClaim.test(tail) && !notClosed.test(tail);
    const open = notClosed.test(tail) || openClaim.test(tail);
    if ((closed || open) && !mention.days.every(day => forDay(day).some(row => row.closed === closed)))
      add({ start: mention.start, end: mention.end + tail.length });
  }
  for (const match of text.matchAll(/연중무휴|휴무\s*(?:없이|없)/g)) {
    const scoped = mentions.filter(day => day.end <= match.index && !sentenceBreak.test(text.slice(day.end, match.index))).at(-1);
    if (!scoped && !days.every(day => forDay(day).some(row => row.closed === false)))
      add({ start: match.index, end: match.index + match[0].length });
  }
  for (const match of text.matchAll(noBreakPattern())) {
    const scoped = mentions.filter(day => day.end <= match.index && !sentenceBreak.test(text.slice(day.end, match.index))).at(-1);
    const uninterrupted = (row: Schedule) => row.closed === false && row.breaks.length === 0 && (!!(row.open && row.close) || row.noBreak);
    const applicableDays = scoped?.days ?? days.filter(day => forDay(day).some(row => row.closed === false));
    const valid = applicableDays.length ? applicableDays.every(day => forDay(day).some(uninterrupted)) : registered.some(uninterrupted);
    if (!valid) add({ start: match.index, end: match.index + match[0].length });
  }
  return out;
}

export function findPromotionFactProblems(text: string, rules: PromotionFactRules): PromotionFactProblem[] {
  const noted = priceFacts(rules.ownerNotes ?? '', rules.menu);
  const out: PromotionFactProblem[] = [];
  for (const fact of priceFacts(text, rules.menu)) {
    const saved = fact.menu ? [fact.menu] : rules.menu;
    if (fact.ambiguous || !fact.pricing || (!saved.some(item => samePrice(item, fact.pricing!)) && !noted.some(note => !note.ambiguous && note.pricing && samePrice(note.pricing, fact.pricing!) && (!note.menu || note.menu.name === fact.menu?.name))))
      out.push({ kind: 'price', token: fact.token, suggest: fact.menu ? formatMenuPrice(fact.menu) : null, menu: fact.menu?.name ?? null, start: fact.start, end: fact.end });
  }
  return [...out, ...timeProblems(text, rules)];
}

function containingSentence(text: string, span: Span): Span {
  const endings = [...text.matchAll(/[!?。\n]|(?<!\d)\.|\.(?!\d)/g)].map(match => match.index + 1);
  return { start: endings.filter(end => end <= span.start).at(-1) ?? 0, end: endings.find(end => end >= span.end) ?? text.length };
}

/** Repair original spans once, then remove any sentence that still cannot be verified. */
export function repairPromotionFacts(text: string, rules: PromotionFactRules): string {
  const repair = (value: string, replace: boolean) => {
    const problems = findPromotionFactProblems(value, rules);
    const removals: Span[] = [];
    const sentences = problems.filter(problem => !replace || !problem.suggest)
      .map(problem => containingSentence(value, { start: problem.start!, end: problem.end! })).sort((a, b) => a.start - b.start);
    for (const sentence of sentences) {
      const previous = removals.at(-1);
      if (previous && sentence.start <= previous.end) previous.end = Math.max(previous.end, sentence.end);
      else removals.push(sentence);
    }
    const edits = problems.filter(problem => replace && problem.suggest && !removals.some(span => problem.start! < span.end && problem.end! > span.start))
      .map(problem => ({ start: problem.start!, end: problem.end!, value: problem.suggest! }));
    for (const removal of removals) edits.push({ ...removal, value: '' });
    for (const edit of edits.sort((a, b) => b.start - a.start)) value = value.slice(0, edit.start) + edit.value + value.slice(edit.end);
    return value.trim();
  };
  const repaired = repair(text, true);
  const verified = findPromotionFactProblems(repaired, rules).length ? repair(repaired, false) : repaired;
  return findPromotionFactProblems(verified, rules).length ? '' : verified;
}
