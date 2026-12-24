import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getUserFromRequest, type AuthUser } from './auth';
import { handleAdminSession } from './admin-auth';
import { handleNoticeAdmin, handleFaqAdmin, handlePartnerAdmin } from './cs-http';
import { handleSupportAdmin, handleSupportPhotos, handleSupportSession } from './support-http';
import { createMemoryNoticeStore } from './notices';
import { createMemoryFaqStore } from './faqs';
import { createMemoryPartnerStore } from './partners';
import { createMemorySupportStore } from './support';

vi.mock('./auth', async (original) => ({ ...await original<typeof import('./auth')>(), getUserFromRequest: vi.fn() }));
vi.mock('./db', async (original) => ({ ...await original<typeof import('./db')>(), hasDatabaseUrl: () => true }));
vi.mock('./support-photos', async (original) => ({ ...await original<typeof import('./support-photos')>(), readLocalSupportPhoto: async () => ({ bytes: Buffer.from('fixture photo'), type: 'image/png' }) }));
const auth = vi.mocked(getUserFromRequest);
const user: AuthUser = { id: 'qa-admin', email: 'admin@example.test', name: 'QA', grade: 'admin' };
const request = (path: string) => new Request(`https://app.test/api/${path}`);
const handlers = [
  ['notices/admin', () => handleNoticeAdmin(request('notices/admin'), { store: createMemoryNoticeStore() })],
  ['faqs/admin', () => handleFaqAdmin(request('faqs/admin'), { store: createMemoryFaqStore() })],
  ['partners/admin', () => handlePartnerAdmin(request('partners/admin'), { store: createMemoryPartnerStore() })],
  ['support/admin', () => handleSupportAdmin(request('support/admin'), { store: createMemorySupportStore() })],
] as const;
beforeEach(() => { vi.stubEnv('ADMIN_EMAILS', 'support@example.test'); auth.mockReset().mockResolvedValue(user); });
afterEach(() => vi.unstubAllEnvs());

describe.each(handlers)('%s management access', (_path, handle) => {
  it('allows a DB administrator absent from ADMIN_EMAILS', async () => {
    const response = await handle();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  });
  it('preserves access for a support-only email member', async () => {
    auth.mockResolvedValue({ ...user, grade: 'member', email: 'support@example.test' });
    expect((await handle()).status).toBe(200);
    expect(await (await handleAdminSession(request('auth/admin'))).json()).toEqual({ ok: true, access: 'support' });
  });
  it('rejects an ordinary member', async () => {
    auth.mockResolvedValue({ ...user, grade: 'member' });
    expect((await handle()).status).toBe(403);
  });
  it('rejects an unauthenticated session', async () => {
    auth.mockResolvedValue(null);
    expect((await handle()).status).toBe(401);
  });
});

it('reports grade-only admins consistently in the support session', async () => {
  expect(await (await handleSupportSession(request('support/session'))).json()).toMatchObject({ admin: true, member: true });
});
it('allows grade-only admins to open inquiry attachments', async () => {
  const response = await handleSupportPhotos(request('support/photos?key=dev/support/another-member/photo.png&file=1'));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('fixture photo');
});
it('keeps another member inquiry photo private', async () => {
  auth.mockResolvedValue({ ...user, grade: 'member' });
  expect((await handleSupportPhotos(request('support/photos?key=dev/support/another-member/photo.png&file=1'))).status).toBe(403);
  expect(await (await handleSupportSession(request('support/session'))).json()).toMatchObject({ admin: false });
});
