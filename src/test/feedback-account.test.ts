import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { SHELL_HTML } from '@/majungmul/shell';

vi.mock('@/lib/ai/client', () => ({
  getAiConfiguration: vi.fn(async () => ({ environment: 'dev', defaultProvider: 'openai', providers: [] })),
  resolveAiProvider: () => 'off',
  createAiSample: () => null,
  saveAiPreference: vi.fn(),
}));
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
let removeListeners = () => {};
beforeEach(() => {
  vi.resetModules();
  localStorage.clear(); sessionStorage.clear();
  window.history.replaceState(null, '', '/?view=login');
  const docEvents = vi.spyOn(document, 'addEventListener');
  const windowEvents = vi.spyOn(window, 'addEventListener');
  removeListeners = () => {
    docEvents.mock.calls.forEach(([type, listener, options]) => document.removeEventListener(type, listener, options));
    windowEvents.mock.calls.forEach(([type, listener, options]) => window.removeEventListener(type, listener, options));
  };
});
afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 30));
  removeListeners(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  localStorage.clear(); sessionStorage.clear(); document.body.innerHTML = '';
});

async function loginMember(unavailable: boolean | 'materials' = false, materials: Record<string,unknown> = {}, deleteResult=(id:string)=>!!id) {
  const user = { id: 'audit-user', email: 'audit@example.test', name: '테스트 사장님' };
  const cloud = {
    v: 2, example: false, accountEmail: user.email, seenLanding: true, setupDone: true,
    profile: { industry: 'restaurant', name: '보존할 가게', area: '테스트 동네', hours: '매일 10:00–20:00', menu: [], strengths: [], tone: 'warm', banned: [], fields: {}, extra: {}, sns: {} },
    stories: [{ q: '소개', a: '보존할 소개', at: Date.now() }], posts: [], inbox: [],
    conn: { blog: false, insta: false, shorts: false, threads: false, facebook: false, place: false }, placeStats: [],
  };
  const saved: any[] = [];
  const deleted: string[] = [];
  let loggedIn = false;
  const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url);
    if (path.includes('/api/health/db')) return json({ ok: true });
    if (path.includes('/api/auth/me')) return json({ ok: true, db: true, user: loggedIn ? user : null });
    if (path.includes('/api/auth/login')) { loggedIn = true; return json({ ok: true, user }); }
    if (path.includes('/api/shop/state')) {
      if (init?.method === 'PUT') saved.push(JSON.parse(String(init.body)));
      if (unavailable===true && init?.method !== 'PUT') return new Response(JSON.stringify({ok:false}), {status:500});
      return json({ ok: true, state: cloud });
    }
    if (path.includes('/api/shop/materials')&&init?.method==='DELETE') {const id=new URL(path,'http://localhost').searchParams.get('id')!;deleted.push(id);return deleteResult(id)?json({ok:true}):new Response(JSON.stringify({ok:false}),{status:500});}
    if (path.includes('/api/shop/materials')&&unavailable==='materials') return new Response(JSON.stringify({ok:false}),{status:500});
    if (path.includes('/api/shop/materials')) return json({ ok: true, materials });
    if (path.includes('/api/post/quota')) return json({ ok: true, quota: { status: 'active', createLimit: 10, remaining: 10, created: 0, period: 'day' } });
    if (path.includes('/api/channels/credentials')) return json({ ok: true, channels: {} });
    if (path.includes('/api/industries')) return json({ ok: true, industries: [] });
    return json({ ok: true });
  });
  vi.stubGlobal('fetch', mockFetch);
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import('@/majungmul/app');
  startMajungmul();
  await waitFor(() => expect(mockFetch.mock.calls.some(([url]) => String(url).includes('/api/industries'))).toBe(true));
  await new Promise(resolve => setTimeout(resolve, 30));
  fireEvent.input(document.querySelector('#authEmail')!, { target: { value: user.email } });
  fireEvent.input(document.querySelector('#authPass')!, { target: { value: 'synthetic-test-only' } });
  fireEvent.click(document.querySelector('[data-act=doLogin]')!);
  if (unavailable) {
    await waitFor(() => expect(document.body.textContent).toContain('가게 정보를 불러오지 못했어요'));
    expect(saved).toEqual([]);
    unavailable=false;
    fireEvent.click(document.querySelector('[data-act=noticeReloadShop]')!);
  }
  await waitFor(() => expect(saved.length).toBeGreaterThan(0));
  expect(saved[0].state.profile.name).toBe(cloud.profile.name);
  expect(saved[0].state.setupDone).toBe(true);
  expect(saved[0].state.stories).toEqual(cloud.stories);
  return {cloud,saved,deleted};
}
it.each([false,true,'materials'] as const)('preserves cloud data on login (initial load unavailable: %s)',async(unavailable)=>{await loginMember(unavailable);});

it('saves weekday hours and personal style with the existing member profile',async()=>{
 const {saved}=await loginMember();
 const click=async(selector:string)=>{await waitFor(()=>{expect(document.querySelector(selector)).not.toBeNull();expect((document.querySelector(selector) as HTMLButtonElement).disabled).not.toBe(true);});fireEvent.click(document.querySelector(selector)!);await Promise.resolve();};
 await click('[data-act=nav][data-v=store]');await click('[data-act=v2Edit][data-v="2"]');await click('[data-act=v2Edit][data-v="3"]');
 await click('[data-act=v2HoursMode][data-v=weekly]');
 await waitFor(()=>expect(document.querySelector('[data-weekday="월"][data-weekfield=open]')).not.toBeNull());
 const monday=document.querySelector<HTMLInputElement>('[data-weekday="월"][data-weekfield=open]')!;
 fireEvent.input(monday,{target:{value:'09:00'}});
 fireEvent.input(document.querySelector('[data-weekday="월"][data-weekfield=close]')!,{target:{value:'18:00'}});
 await click('[data-act=v2WeekClosed][data-v="일"]');
 await click('[data-act=v2FillNext]');
 await waitFor(()=>expect(saved.at(-1).state.profile.weeklyHours).toHaveLength(7));
 expect(saved.at(-1).state.profile.hours).toContain('월 09:00–18:00');
 expect(saved.at(-1).state.profile.hours).toContain('일 휴무');
 await waitFor(()=>expect(document.querySelector('[data-act=v2Edit][data-v="7"]')).not.toBeNull());
 await click('[data-act=v2Edit][data-v="7"]');
 await waitFor(()=>expect(document.querySelector('[data-writing=examples]')).not.toBeNull());
 fireEvent.input(document.querySelector('[data-writing=examples]')!,{target:{value:'오늘도 따뜻하게 준비했어요.'}});
 fireEvent.input(document.querySelector('[data-writing=instructions]')!,{target:{value:'짧은 문장, 존댓말'}});
 await click('[data-act=v2FillNext]');
 await waitFor(()=>expect(saved.at(-1).state.profile.writingStyle).toEqual({examples:'오늘도 따뜻하게 준비했어요.',instructions:'짧은 문장, 존댓말'}));
 expect(saved.at(-1).state.profile.name).toBe('보존할 가게');
});

const material=(id:string)=>({id,src:'photo',kind:'메뉴',summary:`자료 ${id}`,thumb:'data:image/jpeg;base64,YWJj',menu:[],tags:[],facts:[],status:'ready',rep:true,used:0,at:Date.now()});
it('confirms bulk deletion and retains only failed items for retry',async()=>{
 const {deleted}=await loginMember(false,{one:material('one'),two:material('two')},id=>id!=='two');
 const click=async(selector:string)=>{await waitFor(()=>{expect(document.querySelector(selector)).not.toBeNull();expect((document.querySelector(selector) as HTMLButtonElement).disabled).not.toBe(true);});fireEvent.click(document.querySelector(selector)!);};
 await click('[data-act=nav][data-v=library]');
 await click('[data-act=libSelectMode]');
 await click('[data-act=libSelectAll]');
 await click('[data-act=libDeleteSelected]');
 await waitFor(()=>expect(document.querySelector('[role=dialog]')?.textContent).toContain('2개'));
 expect(deleted).toEqual([]);
 await click('[data-act=confirmDeleteSelected]');
 await waitFor(()=>expect(deleted).toEqual(['one','two']));
 await waitFor(()=>expect(document.querySelector('[data-act=libSelect][data-v=one]')).toBeNull());
 expect(document.querySelector('[data-act=libSelect][data-v=two]')).not.toBeNull();
 expect(document.body.textContent).toContain('1개를 지웠어요');
 expect(document.body.textContent).toContain('1개');
});
it('opens the material editor as the shared accessible dialog and retains keyboard focus',async()=>{
 await loginMember(false,{one:material('one')});
 fireEvent.click(document.querySelector('[data-act=nav][data-v=library]')!);
 await waitFor(()=>expect(document.querySelector('[data-act=editMat]')).not.toBeNull());
 fireEvent.click(document.querySelector('[data-act=editMat]')!);
 await waitFor(()=>expect(document.querySelector('.mj-v2-notice [data-act=saveEditMat]')).not.toBeNull());
 expect(document.querySelector('[role=dialog]')).toHaveAttribute('aria-modal','true');
 fireEvent.keyDown(document,{key:'Escape'});
 await waitFor(()=>expect(document.querySelector('[role=dialog]')).toBeNull());
 expect(document.activeElement).toHaveAttribute('data-act','editMat');
});
