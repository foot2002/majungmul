# Official Social Publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Publish to Instagram, Threads, Facebook Pages and YouTube using official account authorization and APIs.
**Architecture:** Independent provider adapters, encrypted owner-scoped server service, private S3 media staging, and a shared client/controller for individual and selected-channel publishing. Existing Naver service remains separate. No managed schema edits.
**Tech Stack:** TypeScript, Node fetch/crypto/fs, AWS S3 SDK, TanStack server routes, existing DOM app, Vitest.
**Spec:** docs/superpowers/specs/2026-12-16-official-social.md

## Global Constraints
- No changes in drizzle/ or supabase/migrations/; no raw credentials in browser/logs.
- Guest authorization expires after 2 hours. Member ownership comes from server session.
- Four providers use official APIs only. Naver retains its existing path.
- Real completion requires a provider publication ID. No timer-driven success.
- Commit feature branch, run release:dev; no production deployment.

## Review Focus
- OAuth callback from a different browser/account or replay must fail.
- Response loss/restart must never automatically duplicate a post.
- Facebook must publish only to a page chosen from authorized candidates.
- Guest/member media and token isolation, oversized media, and arbitrary URLs.
- Late async results after account/flow changes cannot mutate the new flow.

### Task 1: Provider adapters
Files: src/server/official-social/providers.ts, providers.test.ts, shared.ts.
- [x] Test official authorization URLs/scopes, exchange/refresh, image carousel/video publish and status, explicit page selection, Google audience flags.
- [x] Implement typed adapters with injected fetch, bounded polling, sanitized errors and uncertain final-write failures.
- [x] Verify targeted tests and tsc.

### Task 2: Server authorization and durable jobs
Files: src/server/official-social/{config,store,service}.ts and tests, src/routes/api/sns.official.ts.
- [x] Test ownership, one-use state, callback binding, CSRF, encrypted persistence, idempotency and restart uncertainty.
- [x] Implement /api/sns/official actions status/connect/select/disconnect/media/publish/job and OAuth callback.
- [x] Verify targeted tests and tsc.

### Task 3: Media and UI integration
Files: src/server/official-social/media.ts, src/lib/sns/official-client.ts, src/majungmul/official-publish.ts and tests, src/majungmul/app.ts.
- [x] Test bounded owner-scoped uploads and real-state UI behavior, selected-channel handling, uncertain results and missing configuration.
- [x] Implement account connect/selection, media settings, actual job polling, publication links and stop fake success outside example mode.
- [ ] Add env documentation and persistent service configuration.

### Task 4: Integration/release
- [x] Review failure cases, run full test suite/tsc and independent code review.
- [x] Verify local missing-config responses without real publication; repeat against dev after release.
- [ ] Commit, release:dev, verify deployed release and report pending operator app credentials precisely.
