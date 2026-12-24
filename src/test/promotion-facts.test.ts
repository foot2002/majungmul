import { describe, expect, it } from 'vitest';
import * as facts from '@/lib/ai/promotion-facts';
import { generatePostSet } from '@/lib/ai/post-generation.server';
import type { AiResult, GenerateInput } from '@/lib/ai/contracts';

const rules = {
  menu: [{ name: '커피', price: 4000 }, { name: '차', price: 5000 }, { name: '케이크', price: 8000 }],
  hours: '월~금 10:00–21:00 · 토 11:00–22:00 · 일 휴무',
  ownerNotes: '', banned: [], photoPermissions: [],
};
const problems = (text: string, kind: 'price' | 'time', other = rules) =>
  facts.findPromotionFactProblems(text, other).filter(problem => problem.kind === kind);

describe('promotion schedule facts', () => {
  it.each([
    '월요일 11:00–22:00 영업해요.',
    '일요일 10:00–21:00 영업해요.',
    '토요일 22:00–11:00 영업해요.',
    '월~토 10:00–21:00 영업해요.',
    '토요일 22:00에 문을 열어요.',
    '토요일 11:00에 마감해요.',
    '일요일에도 영업해요.',
    '월요일은 휴무입니다.',
    '매일 영업합니다.',
    '10:00–22:00 영업합니다.',
    '토요일 11:00에 문을 열고 11:00에 마감해요.',
    '월요일 10:00 오픈, 마감 10:00입니다.',
    '연중무휴로 운영해요.',
    '휴무 없이 운영합니다.',
  ])('rejects the incorrect weekday or time role: %s', text => {
    expect(problems(text, 'time').length).toBeGreaterThan(0);
  });

  it.each([
    '월요일 10:00–21:00, 토요일 11:00–22:00. 일요일 휴무예요.',
    '월~금 10:00–21:00 영업합니다.',
    '평일 10:00–21:00 영업합니다.',
    '월·수·금 10:00–21:00 영업해요.',
    '토요일 11:00에 문을 열고 22:00에 마감해요.',
    '토요일 11:00',
    '월~토 휴무 없이 영업해요.',
  ])('keeps accurate schedules: %s', text => {
    expect(problems(text, 'time')).toEqual([]);
  });

  it('keeps overnight opening and break roles distinct', () => {
    const overnight = { ...rules, hours: '토 18:00–익일 02:00 (브레이크 23:00–23:30) · 일 휴무' };
    expect(problems('토요일 18:00–익일 02:00 영업, 브레이크 23:00–23:30입니다.', 'time', overnight)).toEqual([]);
    for (const text of ['토요일 23:00–23:30 영업해요.', '토요일 브레이크 18:00–02:00입니다.', '토요일 02:00–18:00 영업합니다.'])
      expect(problems(text, 'time', overnight).length).toBeGreaterThan(0);
  });

  it('allows an owner-specified exceptional schedule only for its stated day', () => {
    const exceptional = { ...rules, ownerNotes: '일요일 12:00–15:00 특별 영업합니다.' };
    expect(problems('일요일 12:00–15:00 영업합니다.', 'time', exceptional)).toEqual([]);
    expect(problems('월요일 12:00–15:00 영업합니다.', 'time', exceptional).length).toBeGreaterThan(0);
  });

  it('accepts owner-provided single times while retaining their role and weekday', () => {
    const exceptional = { ...rules, ownerNotes: '월요일은 20:00에 마감해요. 오늘 행사 시작은 13:00입니다.' };
    expect(problems('월요일은 20:00에 마감해요. 행사는 13:00입니다.', 'time', exceptional)).toEqual([]);
    expect(problems('월요일 20:00 오픈합니다.', 'time', exceptional).length).toBeGreaterThan(0);
    expect(problems('토요일 20:00 마감합니다.', 'time', exceptional).length).toBeGreaterThan(0);
    expect(problems('월요일 13:00–20:00 영업합니다.', 'time', exceptional).length).toBeGreaterThan(0);
  });

  it.each([
    '토요일 브레이크 타임 없이 11:00–22:00 영업합니다.',
    '토요일 브레이크 없이 11:00–22:00 영업합니다.',
    '토요일 11:00–22:00 영업합니다. 브레이크 타임은 없어요.',
  ])('preserves a true no-break assertion without misclassifying opening hours: %s', text => {
    expect(problems(text, 'time')).toEqual([]);
    expect(facts.repairPromotionFacts(text, rules)).toBe(text);
  });

  it.each([
    '토요일 브레이크 타임 없이 11:00–22:00 영업합니다.',
    '토요일 브레이크 타임은 없어요.',
    '토요일 11:00–22:00 영업하며 브레이크 타임 없이 운영해요.',
  ])('rejects a no-break assertion when that day has a registered break: %s', text => {
    const breaks = { ...rules, hours: '월~금 10:00–21:00 · 토 11:00–22:00 (브레이크 15:00–16:00) · 일 휴무' };
    expect(problems(text, 'time', breaks).length).toBeGreaterThan(0);
  });
});

describe('promotion menu amount facts', () => {
  it.each([
    '커피 9천원이에요.', '커피 2만원이에요.', '8,000원인 커피를 드세요.',
    '커피 9,000~19,000원부터 즐기세요.', '커피 4.5원이에요.', '커피 -4,000원이에요.',
    '커피 4,00원이에요.', '커피 4,000원부터부터 즐겨요.', '커피 4,000~원이에요.',
    '커피 4,000원 또는 5,000원이에요.',
    '커피는5천원이에요.', '커피 4,000원~ 즐겨요.', '커피 만원이에요.',
  ])('rejects the entire unsupported amount: %s', text => {
    expect(problems(text, 'price').length).toBeGreaterThan(0);
  });

  it.each(['커피 4천원, 차 5,000원.', '4천원인 커피를 드세요.', '8,000원 케이크, 4,000원 커피.', '커피 4,000원 차 5,000원', '4,000원 커피와 5,000원 차', '커피4천원 차5천원'])
  ('keeps menu-associated amounts: %s', text => expect(problems(text, 'price')).toEqual([]));

  it('uses the full overlapping menu name and does not find short names inside unrelated words', () => {
    const overlapping = { ...rules, menu: [{ name: '라떼', price: 5000 }, { name: '바닐라 라떼', price: 6000 }, { name: '차', price: 3000 }] };
    expect(problems('바닐라 라떼 6천원, 라떼 5천원.', 'price', overlapping)).toEqual([]);
    expect(problems('바닐라 라떼 5천원.', 'price', overlapping)[0]?.suggest).toBe('6,000원');
    expect(problems('바닐라 라떼 6천원. 차분하게 즐겨요.', 'price', overlapping)).toEqual([]);
  });

  it('accepts real ranges and starting prices without treating their endpoints as exact prices', () => {
    const ranges = { ...rules, menu: [
      { name: '식사', price: 8000, priceKind: 'range' as const, priceMax: 12000 },
      { name: '음료', price: 5000, priceKind: 'from' as const },
    ] };
    expect(facts.findPromotionFactProblems('식사 8천~1만2천원, 음료 5천원부터.', ranges)).toEqual([]);
    expect(facts.findPromotionFactProblems('식사 10,000원, 음료 5,000원.', ranges)).toHaveLength(2);
    expect(facts.findPromotionFactProblems('식사 8,000~12,000원부터.', ranges)).toHaveLength(1);
    expect(facts.findPromotionFactProblems('음료 5,000원부터부터.', ranges)).toHaveLength(1);
    expect(facts.findPromotionFactProblems('음료 5,000원부터이상.', ranges)).toHaveLength(1);
  });

  it('associates owner-provided promotional prices with their menu', () => {
    const promotional = { ...rules, ownerNotes: '오늘 커피는 3천원으로 할인 판매해요.' };
    expect(problems('커피 3,000원이에요.', 'price', promotional)).toEqual([]);
    expect(problems('차 3,000원이에요.', 'price', promotional).length).toBeGreaterThan(0);
  });

  it('normalizes Korean coefficients to whole won without allowing fractional won', () => {
    const unit = { ...rules, menu: [{ name: '세트', price: 12000 }, { name: '물', price: 1000 }] };
    expect(problems('세트 1.2만원, 물 천원.', 'price', unit)).toEqual([]);
    expect(problems('물 0.00001만원.', 'price', unit).length).toBeGreaterThan(0);
  });

  it.each([
    '커피와 차는 각각 4,000원과 5,000원이에요.',
    '커피와 케이크를 각각 4천원, 8천원에 만나요.',
    '커피, 차와 케이크는 각각 4천원, 5천원, 8천원이에요.',
  ])('preserves ordered menu-price lists: %s', text => {
    expect(problems(text, 'price')).toEqual([]);
    expect(facts.repairPromotionFacts(text, rules)).toBe(text);
  });

  it.each([
    ['커피와 차는 각각 5,000원과 4,000원이에요.', '커피와 차는 각각 4,000원과 5,000원이에요.'],
    ['커피와 케이크를 각각 8천원, 4천원에 만나요.', '커피와 케이크를 각각 4,000원, 8,000원에 만나요.'],
  ])('repairs reversed prices by the explicit list order: %s', (text, expected) => {
    expect(problems(text, 'price')).toHaveLength(2);
    expect(facts.repairPromotionFacts(text, rules)).toBe(expected);
    expect(problems(expected, 'price')).toEqual([]);
  });

  it.each([
    '커피와 차는 각각 4,000원이에요.',
    '커피와 차는 4,000원과 5,000원이에요.',
    '커피와 차는 각각 4천원, 5천원, 8천원이에요.',
  ])('does not invent an association for an ambiguous price list: %s', text => {
    const found = problems(text, 'price');
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(problem => problem.suggest === null)).toBe(true);
    expect(facts.repairPromotionFacts(`${text} 반갑습니다.`, rules)).toBe('반갑습니다.');
  });
});

describe('shared and server fact repair', () => {
  const channels = ['blog', 'insta', 'shorts', 'threads', 'facebook', 'daangn'];
  const input: GenerateInput = { provider: 'openai', task: 'drafts', prompt: 'fact repair regression', images: [], modelTier: 'default', postRules: rules };
  const generated = (body: string): AiResult => ({ ok: true, json: JSON.stringify(Object.fromEntries(channels.map(channel => [channel, { body }]))), provider: 'openai', model: 'test' });

  it.each([
    ['커피 5,000원, 차 4,000원.', '커피 4,000원, 차 5,000원.'],
    ['커피 5,000원, 차 5,000원, 케이크 5,000원.', '커피 4,000원, 차 5,000원, 케이크 8,000원.'],
    ['커피 4.5원이에요.', '커피 4,000원이에요.'],
    ['커피 9,000~19,000원부터 즐기세요.', '커피 4,000원 즐기세요.'],
    ['반갑습니다. 일요일 10:00–21:00 영업해요. 커피 4천원이에요.', '반갑습니다. 커피 4천원이에요.'],
  ])('repairs original occurrences without corrupting other prices: %s', async (body, expected) => {
    const result = await generatePostSet(input, async () => generated(body), new AbortController().signal);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const draft = JSON.parse(result.json).blog;
      expect(draft.body).toBe(expected);
      expect(facts.findPromotionFactProblems(draft.body, rules)).toEqual([]);
    }
  });

  it('exports the same position-safe repair for client validation', () => {
    expect(facts.repairPromotionFacts).toBeTypeOf('function');
    const text = facts.repairPromotionFacts('커피 5,000원, 차 4,000원.', rules);
    expect(text).toBe('커피 4,000원, 차 5,000원.');
    expect(facts.repairPromotionFacts(text, rules)).toBe(text);
  });

  it('merges overlapping sentence removals without cutting later valid text', () => {
    const text = '월요일 11:00–22:00에 영업해요.\n9천~\n2만원, 일요일에도 영업해요.\n반갑습니다.';
    expect(facts.repairPromotionFacts(text, rules)).toBe('반갑습니다.');
  });

  it('does not report generation success when removing unsupported facts leaves an empty body', async () => {
    const result = await generatePostSet(input, async () => generated('일요일에도 영업해요.'), new AbortController().signal);
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_response' } });
  });
});
