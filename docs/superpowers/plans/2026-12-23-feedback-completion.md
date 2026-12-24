# Feedback completion implementation plan

> **For agentic workers:** Use superpowers:executing-plans for integrated application work and superpowers:dispatching-parallel-agents for independent bounded domains. Steps use checkbox syntax.

**Goal:** Complete the approved feedback development list locally.
**Architecture:** Extend existing shop JSON/state and rendering modules, separate post quota from AI request accounting, and add owner-scoped asynchronous rendering and OAuth connection results.
**Tech Stack:** TypeScript, TanStack Start, Vitest, existing PostgreSQL/S3 adapters and SNS connector.
**Spec:** docs/superpowers/specs/2026-12-23-feedback-completion.md

## Global Constraints
- Stay on feature/sns-multi-publish. No main merge, push, deployment or real SNS post.
- Preserve preexisting uncommitted changes. Never print secrets.
- Do not edit generated files, supabase/migrations, or drizzle.
- Member/guest/example data isolation and completion-only shorts billing must remain intact.
- Run red/green regression tests for behavioral changes. No per-task commits while prior changes remain mixed.

## Review Focus
- Login with cloud failure must not save blank state or expose another member's cache.
- Parallel generation and failure/retry must not overcharge or bypass limits.
- Old profile records, midnight hours, and range prices must round-trip without fabricated facts.
- OAuth cancellation, account change, duplicate events and blocked popup must preserve drafts.
- Background render cancellation/restart, ownership and output persistence must not double-charge or leak media.

### Task 1: Account restoration (root)
Files: src/majungmul/app.ts; src/test/feedback-account.test.ts.
- [x] Add failing ordinary-login/failed-cloud-load regression tests.
- [x] Preserve loaded profile/materials; block saving an unknown cloud state.
- [x] Verify login/signup/guest-resume tests.

### Task 2: Quota (independent worker)
Files: src/server/ai-usage.ts, ai-guard.ts, quota tests; src/lib/ai/functions.ts if required.
Interface: existing reserveUsage/readGuestQuota/guardAiCall contracts remain compatible.
- [x] Reproduce analysis-consuming-quota and failed generation behavior.
- [x] Separate successful post accounting from preparation and abuse throttling; preserve concurrency and refunds.
- [x] Verify server usage/quota tests; report client integration hooks to root.

### Task 3: Connection flow (independent worker)
Files: src/majungmul/official-publish.ts, src/lib/sns/official-client.ts, src/server/official-social/service.ts, related tests/docs; naver client request coalescing if root cause confirms.
- [x] Write popup return/cancel/fallback tests; inspect Naver duplicate requests.
- [x] Implement isolated connection flow and truthful YouTube privacy help.
- [x] Verify focused SNS tests.

### Task 4: Shorts reliability/rendering (independent worker)
Files: shorts-renderer.ts, shorts-studio.ts, new server render modules/routes/client, related tests.
- [x] Reproduce wake-lock false success and lifecycle races.
- [x] Implement wake-lock lifecycle and caption/font presets.
- [x] Implement bounded owner-scoped server jobs and browser reconnection, preserving completed-result billing.
- [x] Verify actual local render where dependencies are available and focused automated tests.

### Task 5: Shop facts and writing style (root)
Files: store-v2.ts, app.ts, lib/menu-import helpers, AI prompts and validation, tests.
Interface: additive profile.weeklyHours, profile.writingStyle; menu retains numeric price with optional priceMax/priceKind.
- [x] Add round-trip tests for legacy/range/from prices and per-day hours.
- [x] Extend data helpers, store UI and event handling, prompts and validators.
- [x] Test owner-isolated example/instruction storage and grounded generation.

### Task 6: Photo/library/UI (root)
Files: app.ts, library-v2.ts, photo-preparation prompt, common notice styles/tests.
- [x] Add analysis reuse, real quota refresh and bulk-delete regression tests.
- [x] Improve face prompt criteria, retain manual overrides; reuse material analysis.
- [x] Implement bulk deletion and unify remaining dialogs with responsive scrolling/focus.

### Task 7: Integration and verification
- [x] Review worker diffs and integrate interfaces, preserving existing reliability changes.
- [x] Run npm test, npx tsc --noEmit, npm run build.
- [x] Fresh independent review, fix material findings and recheck affected tests.
- [x] Record completed items, external prerequisites and real-device/DB tests not executed.

## Final evidence

- `SHORTS_RENDER_FIXTURE=1 npm test`: 896 passed, 2 DB integration tests skipped.
- `npx tsc --noEmit`, `npm run build`, `npm run build:ec2`, and `git diff --check`: passed.
- Local responsive checks: 21 screen/viewport combinations; actual device and external-service verification remains separate.
- Outcome and prerequisites: `docs/feedback-implementation-2026-12-23.md`.
- Work remains local on `feature/sns-multi-publish`; no commit, push, merge, deployment, or real SNS publication.
