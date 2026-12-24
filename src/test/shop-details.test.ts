import { shortsFactsSchema } from '@/lib/ai/shorts-contracts';
import { outputSchemas } from '@/lib/ai/contracts';
import { describe, expect, it } from 'vitest';
import { applyMenuImport, formatMenuPrice, parseMenuPricing, menuReviewItems } from '@/lib/ai/menu-import';
import { findPromotionFactProblems } from '@/lib/ai/promotion-facts';
import { weeklyHoursFromLegacy, weeklyHoursSentence, validateWeeklyHours } from '@/majungmul/shop-details';

describe('menu price ranges',()=>{
 it('parses exact, range, from, zero and rejects reversed or fractional prices',()=>{
  expect(parseMenuPricing('8,000 ~ 12,000원')).toEqual({price:8000,priceKind:'range',priceMax:12000});
  expect(parseMenuPricing('5,000원부터')).toEqual({price:5000,priceKind:'from'});
  expect(parseMenuPricing('0원')).toEqual({price:0});
  for(const value of ['12,000~8,000','1.5','-10','가격 문의','5,000~'])expect(parseMenuPricing(value)).toBeNull();
 });
 it('round trips imported ranges and removes old range metadata on exact replacement',()=>{
  const incoming=menuReviewItems([{name:'식사',price:8000,priceKind:'range',priceMax:12000},{name:'음료',price:5000,priceKind:'from'}]);
  const {menu}=applyMenuImport([],incoming);
  expect(menu.map(formatMenuPrice)).toEqual(['8,000~12,000원','5,000원부터']);
  expect(applyMenuImport(menu,[{name:'식사',price:'9000',ok:true}]).menu[0]).toEqual({name:'식사',price:9000});
 });
 it('accepts documented ranges without accepting invented standalone prices',()=>{
  const rules={menu:[{name:'식사',price:8000,priceKind:'range' as const,priceMax:12000},{name:'음료',price:5000,priceKind:'from' as const}],hours:'월 10:00–21:00 · 토 11:00–22:00'};
  expect(findPromotionFactProblems('식사 8,000~12,000원, 음료 5,000원부터. 토요일 11:00',rules)).toEqual([]);
  expect(findPromotionFactProblems('식사 10,000원',rules)[0]?.kind).toBe('price');
  expect(findPromotionFactProblems('23:00에 문을 닫아요',rules)[0]?.kind).toBe('time');
 });
});
describe('weekly hours',()=>{
 it('preserves explicit legacy closed weekdays and their common list/range forms',()=>{
  expect(weeklyHoursFromLegacy('매일 10:00–21:00 · 월요일 휴무')?.find(row=>row.day==='월')?.closed).toBe(true);
  const rows=weeklyHoursFromLegacy('매일 10:00–21:00 · 월요일·수요일 휴무');
  expect(rows?.filter(row=>row.closed).map(row=>row.day)).toEqual(['월','수']);
  expect(weeklyHoursFromLegacy('매일 10:00–21:00 · 토–일 휴무')?.filter(row=>row.closed).map(row=>row.day)).toEqual(['토','일']);
  expect(weeklyHoursFromLegacy('매일 10:00–21:00 · 매월 첫째 월요일 휴무')).toBeNull();
 });
 it('keeps legacy free text separate rather than inventing opening days',()=>{
  expect(weeklyHoursFromLegacy('평일 예약제, 주말 문의')).toBeNull();
  const rows=weeklyHoursFromLegacy('매일 10:00–21:00')!;
  expect(rows).toHaveLength(7);
  expect(rows.every(row=>row.open==='10:00'&&!row.closed)).toBe(true);
 });
 it('formats different days, closed days and midnight closing without losing breaks',()=>{
  const rows=weeklyHoursFromLegacy('매일 10:00–21:00')!;
  rows[0]!.closed=true;
  rows[5]={day:'토',closed:false,open:'18:00',close:'02:00',breakStart:'',breakEnd:''};
  rows[6]={day:'일',closed:false,open:'11:00',close:'20:00',breakStart:'15:00',breakEnd:'16:00'};
  expect(validateWeeklyHours(rows)).toBe('');
  const text=weeklyHoursSentence(rows);
  for(const value of ['월 휴무','토 18:00–익일 02:00','일 11:00–20:00','브레이크 15:00–16:00'])expect(text).toContain(value);
  rows[6]!.breakEnd='25:00';
  expect(validateWeeklyHours(rows)).not.toBe('');
 });
});

it('validates range prices read from menus without silently stripping them',()=>{
 const input={items:[{name:'식사',price:8000,priceKind:'range',priceMax:12000}]};
 expect(outputSchemas.menu.parse(input)).toEqual(input);
 expect(outputSchemas.menu.safeParse({items:[{name:'식사',price:12000,priceKind:'range',priceMax:8000}]}).success).toBe(false);
});

it('allows the full seven-day schedule including daily breaks in shorts facts',()=>{
 const rows=weeklyHoursFromLegacy('매일 10:00–22:00 · 브레이크 15:00–17:00')!;
 const hours=weeklyHoursSentence(rows);expect(hours.length).toBeGreaterThan(200);
 expect(shortsFactsSchema.safeParse({name:'가게',area:'동네',hours,topic:'소개',menus:[]}).success).toBe(true);
});
