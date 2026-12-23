import { formatMenuPrice, parseMenuPricing, type MenuItem, type MenuPricing } from './menu-import';
export type PromotionFactRules={menu:MenuItem[];hours:string;ownerNotes?:string};
export type PromotionFactProblem={kind:'price'|'time';token:string;suggest:string|null;menu:string|null};
const prices=()=>/(?:\d{1,3}(?:,\d{3})+|\d+)\s*(?:원\s*)?(?:[~〜～–—-]\s*(?:\d{1,3}(?:,\d{3})+|\d+)\s*)?원(?:\s*(?:부터|이상))?/g;
const same=(a:MenuPricing,b:MenuPricing)=>a.price===b.price&&(a.priceKind||'exact')===(b.priceKind||'exact')&&a.priceMax===b.priceMax;
export function findPromotionFactProblems(text:string,rules:PromotionFactRules):PromotionFactProblem[]{
  const out:PromotionFactProblem[]=[];
  const noted=[...(rules.ownerNotes||'').matchAll(prices())].map(m=>parseMenuPricing(m[0])).filter((x):x is MenuPricing=>!!x);
  for(const match of text.matchAll(prices())){
    const pricing=parseMenuPricing(match[0]);
    if(!pricing)continue;
    const nearby=rules.menu.map(item=>({item,index:text.lastIndexOf(item.name,match.index)})).filter(x=>x.index>=0&&match.index-x.index<40).sort((a,b)=>b.index-a.index)[0]?.item;
    const saved=nearby?[nearby]:rules.menu;
    if(!saved.some(item=>same(item,pricing))&&!noted.some(item=>same(item,pricing)))out.push({kind:'price',token:match[0],suggest:nearby?formatMenuPrice(nearby):null,menu:nearby?.name||null});
  }
  const normalized=(value:string)=>value.replace(/\b(\d):/g,'0$1:');
  const allowed=new Set([...(rules.hours+' '+(rules.ownerNotes||'')).matchAll(/\b\d{1,2}:\d{2}\b/g)].map(m=>normalized(m[0])));
  for(const match of text.matchAll(/\b\d{1,2}:\d{2}\b/g))if(!allowed.has(normalized(match[0])))out.push({kind:'time',token:match[0],suggest:null,menu:null});
  return out;
}
