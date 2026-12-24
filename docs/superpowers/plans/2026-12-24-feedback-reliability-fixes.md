# Feedback Reliability Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Correct all 13 reproduced audit defects and their directly related recovery/validation regressions.
**Architecture:** Keep app.ts state architecture but enforce ownership at asynchronous boundaries. Share fact normalization across frontend/server. Treat shorts receipts and completion caches as recoverable durable state rather than transient screen state.
**Tech Stack:** TypeScript, Vitest/jsdom, TanStack Start, Node, Postgres.
**Spec:** docs/superpowers/specs/2026-12-24-feedback-reliability-fixes.md

## Global Constraints
- Work on feature/sns-multi-publish; no main merge, push or deployment.
- No customer DB changes, real SNS publication, paid provider calls or generated music/audio.
- No generated schema/routes edits; external boundaries mocked; opt-in DB tests rollback.
- Current Orca workspace/branch is the authorized working location; do not move the user's task into another checkout.

## Review Focus
- Guest draft with colliding material IDs and existing member posts must preserve all member content (Task 1).
- Late file/AI response after logout or replacement by another account must not persist old content (Task 1).
- Same price repeated for different menus, Korean units, mixed weekday ranges and legacy closed days must remain correct (Task 2).
- Finished video with lost billing acknowledgement must be discoverable after reload without a new generation (Task 3).
- Initial start/status/cancellation races must neither forget active work nor resubmit ambiguous external work (Task 3).

### Task 1: Account, guest metering and photo UI (root)
**Files:** src/majungmul/app.ts, focused new tests in src/test, small pure workspace helper if useful.
**Interfaces:** Preserve existing UI actions; integrate Task 2's exported `repairPromotionFacts(text, rules)` for positional corrections and Task 3's explicit error acknowledgement hook.
- [x] Turn UI audit observations into desired-behavior assertions and reproduce failures.
- [x] Import only guest draft plus necessary photos; remap colliding IDs; preserve member state.
- [x] Guard async write boundaries with captured workspace/account identity; cover late requests and file reads.
- [x] Send guest banned expressions to server and add full UI/server usage regression.
- [x] Bound upload reveal and correct photo notice Undo/generate actions.
- [x] Run focused account/guest/photo regression suites.

### Task 2: Fact validation and legacy hours (independent worker)
**Files:** src/lib/ai/promotion-facts.ts, post-generation.server.ts, src/majungmul/shop-details.ts, relevant tests. Do not edit app.ts; send integration instructions.
**Interfaces:** Export `repairPromotionFacts(text, rules): string`; preserve findPromotionFactProblems compatibility with optional positional fields.
- [x] Reproduce audit price/time/legacy cases with desired assertions.
- [x] Implement menu-linked amount parsing, weekday-aware time checks and position-safe repair plus final validation.
- [x] Preserve valid price ranges/from and cross-midnight/brake behavior; add positive controls.
- [x] Run targeted service/menu/hours/policy tests; report exports and remaining integration.

### Task 3: Shorts recovery and navigation (independent worker)
**Files:** shorts-studio/background/completion-cache, server shorts-job-api/jobs if needed, create-v2.ts shorts sections, focused tests. Do not edit app.ts; send necessary integration patch.
**Interfaces:** Explicit acknowledgement/navigation API for studio errors; receipt lifecycle distinguishes uncertain acceptance from terminal absence.
- [x] Reproduce all three primary shorts defects plus conditional settings-orphan case.
- [x] Restore mode/artifacts after reload, preserve receipts during initial status race and safely handle settings changes.
- [x] Make failure back/skip work through app integration and show actual failure details.
- [x] Run focused studio/API/flow/settlement tests with audio/render mocks.

### Task 4: Integration and final verification (root)
- [x] Apply workers' app integrations; review diff for cross-account/state/settlement regressions.
- [x] Update opt-in member quota DB fixture for active trial policy and demo privacy copy.
- [x] Run independent fresh review, fix substantive findings with failing tests first.
- [x] Run safe full Vitest, script/SNS fixture tests as relevant, TypeScript and Worker/EC2 builds.
- [x] Record result and limitations in a completion report; preserve local changes without merging or deploying.

Execution note: Parallel problem-domain workers are authorized by the dispatching-parallel-agents skill; the user authorized the audit's concrete remediation. Avoid extra approval loops and commits not requested by the user.

## Completion evidence (2026-12-24)
- Final safe Vitest: 1,036 passed / 5 intentionally skipped.
- Script tests: 26 passed. SNS fixtures: 97 passed / 1 live test skipped.
- Opt-in non-owner development DB quota test: passed; fixture transaction rolled back.
- TypeScript, Worker build, EC2 build, git diff --check: exit 0.
- Independent review: all blocking findings corrected; final material queue stress checks passed.
- Detailed record: ../reviews/2026-12-24-feedback-fixes-verification.md
- Local branch only. No commits, push, main merge, deployment, real publication or paid generation.
