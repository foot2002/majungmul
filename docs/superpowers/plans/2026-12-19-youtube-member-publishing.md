# YouTube Member Publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 생성한 쇼츠를 회원 본인의 Google 채널 연결 후 재업로드 없이 게시한다.

**Architecture:** 기존 OfficialPanel/OfficialClient와 서버 OAuth를 확장한다. 게시 목록은 패널이 복원하고 검증한 미디어 상태 및 최신 연결 상태를 사용한다.

**Tech Stack:** TypeScript, DOM, Vitest, Google OAuth, YouTube Data API.

**Spec:** docs/superpowers/specs/2026-12-19-youtube-member-publishing-design.md

## Global Constraints

- 현재 DOM 기반 화면과 회원/무료 사용자 구분을 유지한다.
- 실제 토큰·시크릿은 코드에 넣지 않는다.
- 콘텐츠 생성만으로 외부 게시를 실행하지 않는다.
- 실제 Google 앱 키와 사용자 승인이 없으므로 모의 검증을 실계정 게시 성공으로 보고하지 않는다.

## Review Focus

- 로그인 후 생성 영상 복원 및 게시 토글 활성화.
- 캐시 만료·삭제·다른 회원/글에 속한 영상은 게시 가능으로 표시하지 않음.
- 연결 해제 직후 목록 갱신 및 옛 회원의 비동기 응답 무시.
- Google 채널 변경 중 취소하면 기존 연결 보존.
- 두 회원의 토큰, 갱신, 게시 결과, 해제 격리.

### Task 1: Complete the existing YouTube flow

**Files:** Modify `src/majungmul/official-publish.ts`, `src/majungmul/app.ts`, `docs/official-social-publishing.md`; test `src/test/official-publish.test.ts`, `src/test/guest-promotion.test.ts`, `src/server/official-social/service.test.ts`.

**Interfaces:** Add `OfficialContext.onConnection(platform, status)` and `onMediaReady()`; expose `officialVideoAvailability(platform, account, flow): "pending" | "ready" | "unavailable"` from validated panel media. Existing public OAuth and publishing endpoints remain unchanged.

- [x] Add failing DOM tests: connected YouTube can start Google account change without disconnecting; disconnect sends updated status to the parent; publishing is disabled until connected; detached panels restore generated MP4 and report readiness, then invalidate on source/owner changes; expired/missing cache is unavailable.
- [x] Run `npm test -- src/test/official-publish.test.ts` and confirm the new tests fail for missing behavior.
- [x] Add connection controls, status propagation and asynchronous media restoration to OfficialPanel. Fix the publishing list and callback restoration in app.ts.
- [x] Add page-level OAuth return regression for a restored generated video and expired/missing cache. Add service test with two real owners and mocked Google responses proving own-channel uploads and independent disconnects.
- [x] Run `npm test -- src/test/official-publish.test.ts src/test/guest-promotion.test.ts src/server/official-social` — expect all passing.
- [x] Document operator Google configuration, scopes, redirects and real-account test prerequisites.
- [x] Run `npx tsc --noEmit` and `npm run build` — expect exit 0. Review diff and commit explicit paths.

## Review fixes

- [x] Reproduce missing channel-status refresh after OAuth returns to settings without a draft; load all four statuses even when a panel supplied only one status.
- [x] Reproduce slow cache restoration and preserve the selected YouTube switch while pending; verify step 4 → 3 → 4 retains selection and batch posting uses the restored member video.
- [x] Use one MP4/100MB validation rule for list readiness, cache and upload. An unused WebM/oversized generated video no longer blocks OAuth for a selected valid MP4.
- [x] Disable the YouTube sheet's publish button for missing/expired/ineligible videos.
- Regression evidence: six failing cases before fixes; 74 targeted UI tests passed after fixes. Real Google authorization and public posting remain untested without operator credentials.

## Release procedure

Follow AGENTS.md: run `npm run release:dev` after the feature commit; it verifies the integrated tree before pushing and deploying dev. Report actual release result and the missing Google credentials separately. Do not run real public posting without user-provided account authorization/content.
