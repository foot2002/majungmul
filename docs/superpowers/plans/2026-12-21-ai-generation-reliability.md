# Implementation plan

1. Add failing tests for configured provider migration and unavailable-AI behavior; update client selection and settings copy.
2. Add photo fact contracts/prompt schema and pure normalization/deduplication tests; wire all photo-analysis paths into existing confirmation inbox, preserving acknowledgement and account isolation.
3. Verify store context on real generation paths, add normalized banned-expression matching and correction tests, and protect publication against remaining content issues.
4. Independently implement owner-bound, transactional/idempotent shorts completion and retained-result retry; test failure/cancellation and settlement concurrency without live charges.
5. Integrate, run targeted and full app checks, typecheck/build, review diff. Report local changes and verification limits. Do not commit, merge, or deploy in this task.

## Verification — 2026-12-21

- Full Vitest suite: 775 passed, 2 skipped across 77 files (75 passed, 2 skipped).
- `npx tsc --noEmit`, `npm run build`, and `git diff --check`: passed.
- Isolated headless Chrome at mobile width: legacy `off` resolved to the configured Anthropic provider; the outgoing draft request used that provider; unavailable/malformed AI response retained the entered topic and displayed a retry message instead of sample copy. API writes and AI calls were intercepted (no external AI requests or DB writes).
- Focused regressions cover current store/banned-expression prompts, actual outgoing publication validation, observed photo facts and legacy acknowledgement, member/free identity, cancellation, duplicate/lost completion responses, durable reload/navigation recovery, stale artifacts after store edits, and account/brief changes while recovery is pending.
- No real paid generation, live database changes, SNS publication, commit, push, merge, or deployment performed. Browser cache deletion/eviction and deployed DB permissions/locking remain outside this local validation.
