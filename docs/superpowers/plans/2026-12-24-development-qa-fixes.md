# Development QA fixes implementation plan

> **For agentic workers:** Use superpowers:executing-plans inline. Track each task and verify before deployment.

**Goal:** Resolve QA-01 through QA-04 from the development QA report and verify the same cases on dev.
**Architecture:** Share the existing admin/support role decision across management entry and CS APIs. Render a stable initial inquiry context, then populate browser-only context after mount. Make existing layouts fit narrow viewports without hiding overflow.
**Tech Stack:** TypeScript, React, Vitest, Chrome/Playwright, TanStack Start.
**Spec:** docs/superpowers/reviews/2026-12-24-development-full-qa.md

## Constraints
- Work in the existing Orca workspace on feature/sns-multi-publish; preserve main and production.
- No schema changes, real customer writes, email sending, paid generation or public SNS publishing.
- Reuse the authorized dev release procedure after tests pass.
- Keep support-only admins limited to their existing role; ordinary members remain denied.

## Review focus
- Grade-only admin must also read inquiry attachments and see the support session admin flag.
- Support-email member must not gain core member/billing administration.
- Missing session and ordinary member remain 401/403.
- Saved browser context or unavailable sessionStorage must not cause hydration mismatch.
- Consent label/link remain usable at 320/390px and pricing remains usable at desktop widths.

### Task 1: Consistent management authorization
Files: src/server/management-access.ts (new), auth-login.ts, cs-http.ts, support-http.ts; new management-access.test.ts.
Interface: managementAccess({grade?, email?} | null | undefined) -> 'admin' | 'support' | null; preserve auth-login export.
- [x] Add tests invoking real CS handlers with memory stores and mocked auth boundary: grade admin and support email allowed, member denied, missing session denied; include support session/photos and member isolation.
- [x] Run targeted Vitest and observe grade-admin failures before changing code.
- [x] Extract existing role policy; use it for CS/session/photo checks without broadening core admin gates.
- [x] Verify targeted auth and CS tests pass.

### Task 2: Hydration-safe inquiry context
Files: src/site/help-ask-page.tsx; new src/test/help-ask-hydration.test.tsx.
Interface: existing HelpAskPage and submission payload remain unchanged.
- [x] Render server markup then hydrate with mobile/saved context, assert no recoverable error and correct post-mount context. Cover storage unavailable and updated billing label.
- [x] Observe failure on current implementation.
- [x] Use stable initial state; load device/storage/date in effect; keep fetched billing plan in payload and display.
- [x] Verify hydration and existing help tests pass.

### Task 3: Narrow-screen layout and release verification
Files: src/styles.css, src/billing/screens.tsx; QA evidence/report.
- [x] Reproduce actual document overflow in browser for partners 390px and pricing 320px.
- [x] Allow consent text wrapping and constrain pricing minimum track to available width.
- [x] Repeat browser checks at 320/390/768/1440px, including help hydration and consent controls.
- [x] Run full safe unit suite, TypeScript, production build; fresh independent final review.
- [ ] Commit source, tests, plans and QA records; release:dev runs integrated verification then deploys.
- [ ] Repeat public UI checks and temporary grade-only admin checks on dev; clean up exact QA user/session; verify main/prod unchanged.
