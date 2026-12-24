# Naver Mobile Transfer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add a mobile-first Naver handoff to the existing blog publishing sheet locally.

**Architecture:** The existing native HTML renderer owns the sheet. A small browser controller preloads image files, calls native share synchronously from a click, and manages copy/download fallback without mutating publication state. App rendering mounts and disposes that controller.

**Tech Stack:** TypeScript, DOM, Clipboard/Web Share APIs, Vitest/jsdom, existing Selenium local browser tooling.

**Spec:** `docs/superpowers/specs/2026-12-20-naver-mobile-transfer-design.md`

## Global Constraints

- Local changes only; no commit/push/merge/deploy or public SNS post.
- Preserve the existing native HTML app and five-photo selection.
- No new dependencies, AI calls, credential collection, schema or server changes.
- Only explicit user confirmation marks a blog post as manually published.

## Review Focus

- Async image fetching must finish before a share click, preserving transient activation.
- Unsupported file combinations and failed photos must never silently lose attachments.
- Share cancellation and transfer completion must never become publication success.
- A closed/replaced sheet must not update or retain the next account's content.
- Examples and unsafe/insecure contexts must keep working without invoking external posting.

### Task 1: Mobile transfer controller and sheet

**Files:** Create `src/majungmul/naver-mobile-share.ts`, `src/test/naver-mobile-share.test.ts`; modify `src/majungmul/create-v2.ts`, `src/styles.css`, `src/test/create-v2.test.ts`.

**Interfaces:** `mountNaverMobileShare(root, draft, { example })` returns a disposer. Draft contains title, text, photos. `prepareNaverPhotos(photos, signal)` returns ordered File objects or rejects without a partial result.

- [x] Write integration tests for synchronous share invocation, original text/files, five photos, rejected/cancelled/unsupported sharing, image failure/retry, fallback copying and cleanup; run them RED.
- [x] Implement file preparation, sharing and fallback handlers; add instructions and accessible progress in the existing sheet.
- [x] Run targeted tests GREEN.

### Task 2: App integration and local verification

**Files:** Modify `src/majungmul/app.ts`; add manual device checks to the design document.

**Interfaces:** App passes its existing `v2BlogSheet` content and example flag; render cleanup runs before replacing the DOM. Sharing never calls the existing manual-post marker.

- [x] Connect sheet lifecycle and preserve up to MAX_PROMOTION_PHOTOS rather than truncating to four.
- [x] Run TypeScript, full Vitest suite and production build locally.
- [x] Verify the local app in mobile-sized Chrome with clipboard/share boundary doubles; inspect screenshots. Do not treat emulation as real Android/iPhone app verification.
- [x] Review the final diff and leave changes uncommitted in the current feature branch.

## Progress

- Baseline: 627 tests passed, 2 skipped; existing Node localStorage experimental warnings.
- Existing workspace: `feature/sns-multi-publish`, clean before this work. Work stays here as requested.
- User already approved local implementation of the described mobile approach; no additional implementation approval is needed.

## Local completion — 2026-12-21 KST

- Added 19 tests; full suite: 646 passed, 2 existing skipped (68 passing files).
- `npx tsc --noEmit`, `npm run build`, and `git diff --check` passed.
- Chrome mobile emulation at 390×844 and 320×844: actual local app opened the sheet, preloaded five PNG files (2,030,940 bytes each), passed title/body and ordered files to the mocked native share boundary, copied the exact body, downloaded a PNG, closed/reopened, and handled cancellation without setting blogHandPosted.
- Screenshots inspected: no horizontal document overflow; inline copy feedback is visible near its button. Browser console had no severe errors in the successful runs.
- Review fixes: block sharing while saved selected images are missing; inline copy/save feedback; consistent example/preview restrictions; photo restoration retry on the completion screen.
- Final read-only review found no important remaining defect.
- Browser test script and logs are local `/tmp/majungmul-mobile-local.cjs`, `/tmp/majungmul-mobile-browser.log`; test/build logs use `/tmp/majungmul-mobile-blog-*-final.log`.
- Native share and clipboard OS boundaries were test doubles. Actual Android/iPhone Naver reception and public publication remain unverified.
- No commit, push, merge, deployment, or public SNS post was performed.
