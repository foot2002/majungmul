import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { HelpAskPage } from '@/site/help-ask-page';

const fetchMock = vi.fn();
let root: Root | undefined;
let container: HTMLDivElement;
const savedStorage = globalThis.sessionStorage;
const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data)));
beforeEach(() => {
  savedStorage.clear();
  fetchMock.mockReset().mockImplementation((url: string) => json(url === '/api/support/session' ? { ok: true, member: true, email: 'member@example.test' } : url === '/api/billing/me' ? { ok: true, plan: { name: '프로' } } : { ok: true, inquiries: [] }));
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div'); document.body.append(container);
});
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function hydrate(mobile: boolean, context?: object, storageDenied = false) {
  const browserWindow = window;
  vi.stubGlobal('window', undefined); vi.stubGlobal('sessionStorage', undefined);
  let markup: string;
  try { markup = renderToString(<HelpAskPage fromApp />); }
  finally { vi.stubGlobal('window', browserWindow); vi.stubGlobal('sessionStorage', savedStorage); }
  if (context) savedStorage.setItem('mj_help_context', JSON.stringify(context));
  if (storageDenied) vi.stubGlobal('sessionStorage', { getItem() { throw new Error('Storage denied'); }, setItem() { throw new Error('Storage denied'); } });
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: mobile, media: query } as MediaQueryList));
  container.innerHTML = markup!;
  const recover = vi.fn();
  await act(async () => { root = hydrateRoot(container, <HelpAskPage fromApp />, { onRecoverableError: recover }); });
  await waitFor(() => expect(container.querySelector('.mj-ask-context p')).toHaveTextContent(mobile ? '휴대폰 화면' : 'PC 화면'));
  return recover;
}

it('hydrates mobile inquiry markup without regenerating the server tree', async () => {
  const recover = await hydrate(true);
  expect(recover).not.toHaveBeenCalled();
});
it('restores browser context only after hydration and submits the current plan', async () => {
  const recover = await hydrate(false, { shop: 'QA 카페', plan: '베이직', draft: 'QA 홍보 글', screen: '글 확인' });
  expect(recover).not.toHaveBeenCalled();
  expect(container.querySelector('.mj-ask-context p')).toHaveTextContent('QA 카페 · 프로 · QA 홍보 글 · 글 확인 · PC 화면');
  fetchMock.mockImplementation(() => json({ ok: false, error: 'QA submission intercepted' }));
  fireEvent.click(Array.from(container.querySelectorAll('button')).find(button => button.textContent === '보내기')!);
  await waitFor(() => expect(container.querySelector('.mj-ask-error')).toHaveTextContent('QA submission intercepted'));
  const post = fetchMock.mock.calls.find(([, options]) => options?.method === 'POST');
  expect(JSON.parse(post![1].body).context).toMatchObject({ shop: 'QA 카페', plan: '프로', device: 'PC 화면' });
});
it('remains usable with browser storage disabled', async () => {
  expect(await hydrate(true, undefined, true)).not.toHaveBeenCalled();
  expect(container.querySelector('.mj-ask-context p')).toHaveTextContent('프로');
});
