# Admin Login Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a dedicated administrator login and usable entry/logout flow.
**Architecture:** Reuse the password/session handler with a server-selected management audience. A management session probe distinguishes full administrators, existing support operators, unauthenticated visitors, and ordinary members. Keep the login route outside the dashboard's nested layout.
**Tech Stack:** TanStack Start, React, TypeScript, Vitest, existing PostgreSQL session store.
**Spec:** `docs/superpowers/specs/2026-12-24-admin-login.md`

## Global Constraints

- Preserve current authorization boundaries and uncommitted feedback fixes.
- No production mutations, real account password tests, commits, merges or deployment.
- Mock database/session/provider effects in tests. Never run audio synthesis fixtures.

## Review Focus

- Ordinary members and blocked accounts must not receive a session from management login.
- Existing support operators retain only their existing support permissions.
- Expired authentication redirects to login; database failures remain retryable errors.
- Direct `/admin/login` navigation must not render the dashboard parent.
- A failed logout or duplicate login submission must not claim success.

## Task 1: Server authentication

Files: `src/server/auth-login.ts`, `src/server/admin-auth.ts`, `src/routes/api/auth.login.ts`, `src/routes/api/auth.admin.ts`, `src/server/admin-auth.test.ts`.

- [x] Add failing tests for admin/member/support/blocked login, invalid credentials, throttling, member login compatibility, session probe and DB failure.
- [x] Extract existing login handler and add a management-only server-side role gate before session issuance.
- [x] Add GET/POST `/api/auth/admin`; run focused tests.

## Task 2: Entry, form and logout

Files: `src/routes/admin_.login.tsx`, `src/site/admin-auth.tsx`, `src/site/admin-auth.css`, `src/routes/admin.tsx`, `src/test/admin-auth.test.tsx`.

- [x] Add failing tests for form validation, feedback, duplicate submission, existing session, dashboard entry and logout.
- [x] Build the accessible responsive form, gate the dashboard using HTTP status, and add logout.
- [x] Verify targeted tests, route generation, typecheck, build and responsive browser rendering.
- [x] Obtain an independent final review and record verification results.

## Execution ledger

- Existing Orca workspace on `feature/sns-multi-publish` reused; prior changes remain untouched.
- Ruling: preserve the existing `ADMIN_EMAILS` support access alongside `grade=admin`, because `/admin` already supports that restricted role.

- Review fixes: added management-only DELETE logout so DB revocation failures remain retryable; added real support component expiry/outage coverage. Existing ordinary logout behavior is unchanged.
- Ruling: fixed the discovered native dependency optimization failure in local Vite because it prevented any client hydration, including this login. Only browser optimization excludes `@napi-rs/canvas`; the native server pipeline remains available.
- Verification: 1,085 passed / 5 skipped; typecheck, EC2 build, diff check and Chrome desktop/mobile fixture flow passed. See `docs/superpowers/reviews/2026-12-24-admin-login-verification.md`.
