# Naver Connected Publishing Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development / executing-plans for the assigned scope. All changes stay uncommitted locally.

**Goal:** Naver account connection, selection switch, and common publish button for mobile users.
**Architecture:** Add login-only jobs to the existing owned worker; reuse its browser authentication and durable publication boundary. A separate frontend controller integrates into the native HTML app.
**Tech Stack:** TypeScript DOM, Node worker, existing Selenium/RemoteBrowser, Vitest/node:test.
**Spec:** docs/superpowers/specs/2026-12-21-naver-connected-publish-design.md

## Global Constraints

- Local changes only: no commit, push, merge, deployment, real SNS login/public post, new packages or schema changes.
- Preserve previous uncommitted mobile-share work and unrelated code.
- Connection never publishes; only an explicit publish action starts publication.
- Credentials never enter browser storage, receipt logs or public job DTOs. Existing member vault remains the only durable password store.
- Guest connections expire within 2 hours and do not survive restart; account isolation is enforced by the existing trusted session owner.
- No CAPTCHA solving or security-authentication bypass. Reuse manual RemoteAuth.
- Only a verified publication URL can become published history. Ambiguous jobs cannot silently retry.

## Review Focus

- Login-only requests, replays, mismatched operation kinds and cross-owner access.
- Guest session TTL/cleanup/restart and member-profile compatibility.
- Lost response or remount/account switch while an operation is pending.
- Five images in order, unavailable saved images and unsupported source/size.
- Common button includes blog-only and mixed selections; no fake success for connection/manual copy.

### Task 1: Worker connection lifecycle and API

**Files:** tools/sns-connector/{service,browser,remote-browser,remote-http,server}.mjs and relevant tests; src/server/sns-remote.ts and tests; src/lib/sns/naver-client.ts and tests.
**Produces:** `POST /naver/connections` with `{requestId,credentials?}` => owned NaverJob `kind:connect`. Existing publish jobs carry `kind:publish`. `NaverStatus` adds `connected:boolean`, optional `blogUrl`/`expiresAt`. `NaverClient.connectAccount({requestId,credentials?})` calls that endpoint. Publish accepts connected accounts without sending credentials. Guest uses an isolated reusable temporary browser profile for at most 2 hours; no durable guest password. Existing direct publish remains compatible.
- [x] Add failing tests proving connect never prepares/publishes; owner isolation; request replay/kind mismatch; guest reuse/expiry/restart; failed auth/cancel/forget cleanup.
- [x] Implement lifecycle and routes while retaining durable publish boundary.
- [x] Add client/proxy tests and run targeted node tests plus Vitest.

### Task 2: Frontend connection and publication controller

**Files:** new src/majungmul/naver-channel.ts and src/test/naver-channel.test.ts; existing NaverRemoteAuth reused.
**Consumes:** Task 1 API. **Produces:** typed context with account/member/flow/getDraft/isCurrent/persist/onConnection/onJob/onAttention; controller retains current owned job, polls without a mounted sheet, and mounts details/auth without losing focused auth fields. Export manager functions `mountNaverChannel`, `prepareNaverPublication`, `publishNaverPrepared`, `resetNaverChannel`, `naverConnectionStatus`.
- [x] Test connection without publication, current connected status, photos conversion, publish-once, ambiguous result, cancellation, receipt recovery, account disposal, and example mode.
- [x] Implement independent controller; no full app rewrite or real provider calls in tests.
- [x] Run controller tests GREEN.

### Task 3: Common selection/publishing UI and final verification

**Files:** src/majungmul/{app,create-v2}.ts, src/test/create-v2.test.ts, minimal CSS if needed.
- [x] Change blog row to normal switch, connection action and accurate status. Blog details host the channel controller without a manual copy/share fallback (latest user requirement).
- [x] Keep selected blog in the plan and include blog-only/mixed requests in the common button. Preflight before sending, report actual job URLs/status, bring authentication to the foreground only when required.
- [x] Preserve example suppression, account separation, current drafts and saved media.
- [x] Run full unit suites, appropriate worker tests, TypeScript and build; run local mobile browser mock integration (no actual publish).
- [x] Review final diff and document verification limits. Leave all edits uncommitted.

## Progress

- Current branch feature/sns-multi-publish; prior mobile handoff edits are uncommitted and will be preserved.
- Ruling: user has explicitly requested implementation of the concrete connect→switch→publish flow; proceed within that scope without another design approval round.
- Ruling: worker and browser-session work delegated as one bounded task; controller/app work remains in the primary session with disjoint file ownership until integration.


## Previous iteration verification

- App suite: 665 passed, 2 skipped; the additional final connection-cancellation test passed in the 16-test Naver controller run.
- Worker suite: 53 passed, 33 opt-in browser tests skipped, no failures.
- Final TypeScript check and production build passed. Focused frontend suites passed 96 tests before the final cancellation test was added.
- New controller/share files and their tests pass ESLint. Legacy touched files pass the scoped semantic rules with `prettier/prettier` disabled; the broad formatting check reports existing full-file formatting differences, so those files were not reformatted wholesale.
- Local Chrome mobile emulation at 390px and 320px: connect alone made zero publication requests, switch/common-button publication sent all five JPEG photos, verified URL/history displayed, duplicate click and reload did not re-post, and no horizontal overflow occurred. These runs stubbed provider responses.
- Additional 390px mock-auth run preserved the same Korean input element, text and focus through an app-level rerender, then completed the mock connection and common publication.
- Read-only review found three recovery defects (old receipt hiding reconnection, stale poll replacing new receipt, auth input lost on host replacement). All three were fixed and regression-tested; final review has no critical/important findings.
- Local worker was idle before restart; it now serves the new code. Live loopback checks: config enabled, transport/status HTTP 200, invalid connection payload HTTP 400 from the new endpoint. No real login was started.
- Branch and HEAD unchanged: feature/sns-multi-publish at 2d51b0ab1916fd51ec38ad923acac78e7a1507b8. No commit, push, merge, database change or deployment.

## Final decisions and limits

- The Naver details sheet uses the selected switch and common publish button; it has no separate unchecked-channel publish action. The latest request removes the optional manual copy/share menu as well.
- Member connections use the existing encrypted vault; guests have a maximum two-hour worker session and must reconnect after expiry/restart.
- Naver can still request manual additional authentication. Actual account login, OTP/CAPTCHA completion, physical-phone behavior and public publication remain unverified. Mock/browser-emulation evidence is not a claim of live Naver success.
- Existing generated/AI media and photo preparation helpers are retained. Superseded manual-share UI is removed. No schema or environment changes were required.

## One-click connection refinement

- [x] Add failing tests for credential-free connection, manual login waiting, authentication completion and duplicate-click protection.
- [x] Allow login-only jobs to open the actual Naver login screen, retain only owned session metadata for manually entered login, and keep publish preflight separate.
- [x] Start connection from the outer button, automatically reflect verified completion, retain explicit switch selection, remove manual copy UI and fake manual completion.
- [x] Run app/worker suites, browser fixtures, typecheck/build and local mobile integration without real posting.
- Ruling: latest explicit user request removes the previously optional copy fallback; no new design approval is needed. All work remains local and uncommitted.

## Final one-click verification

- App suite: 661 passed, 2 skipped; worker suite: 56 passed, 34 opt-in tests skipped; selected synthetic browser fixtures: 10 passed, 1 live-provider test skipped. No failures. The removed manual-copy tests account for the changed app total.
- TypeScript, production build, scoped ESLint semantic checks, worker syntax checks and `git diff --check` passed. Existing full-file formatting was not rewritten.
- Independent review findings were fixed with failing-then-passing regression tests: preserve verified member session cookies per owner when releasing a browser; default-mask remote login input; recover status after authentication; require acknowledgement before replacing an unknown publication receipt; reject stale member requests after another tab changes the session; block publication if selected photos or generated promotion images are unavailable.
- Local Chrome at 390×844 completed one connection and one publication using entirely mocked APIs. Verified password masking, automatic return after verified connection, switch remaining off until user selection, no publication before the explicit common button, verified result link, removal of manual copy controls, and no horizontal overflow. Screenshots were inspected.
- Actual local app and worker returned HTTP 200; worker reported ready with zero active jobs after restart. No real Naver login/security challenge or public publication was performed.
- Branch remains `feature/sns-multi-publish` at `2d51b0ab1916fd51ec38ad923acac78e7a1507b8`. No commit, push, merge, deployment, schema or environment change.
