# Publish Channel Switches Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation. Track steps with checkboxes.

**Goal:** 모든 공식 SNS를 스위치로 선택하고 명시적인 게시 버튼으로 업로드한다.
**Architecture:** 기존 `v2ListChannel`은 선택과 준비 상태를 분리하며 `OfficialPanel.prepare`에서 실제 게시 가능 여부를 검증한다.
**Tech Stack:** TypeScript DOM, CSS, Vitest.
**Spec:** docs/superpowers/specs/2026-12-20-publish-channel-switches-design.md

## Constraints and review focus

- 실제 SNS 공개 발행 테스트는 실행하지 않는다. 회원/무료 구분과 서버 소유자 검증을 유지한다.
- 연결 전/영상 없음/상태 확인 중에도 선택 의도와 개수를 유지한다.
- 게시 버튼을 누르면 준비되지 않은 채널의 시트를 열며 어느 채널에도 미리 게시하지 않는다.
- 켜기·끄기 후 저장, 계정 연결 후 복원, 재클릭 중복 방지를 확인한다.
- 네이버 직접 복사와 모바일 줄 배치를 유지한다.

## Task 1: Switch selection and guided publishing

Files: `src/majungmul/create-v2.ts`, `src/majungmul/app.ts`, `src/styles.css`, `src/majungmul/official-publish.ts`; tests in `src/test/create-v2.test.ts`, `src/test/guest-promotion.test.ts`, `src/test/official-publish.test.ts`.

- [x] Add regressions for all four switches before connection, selected count/persistence, missing-media selection, settings-sheet routing and selected-only uploads for guest/member.
- [x] Run focused tests and confirm failures from existing gates/markup.
- [x] Preserve selection in v2ListChannel; render switches alongside connection help; save toggle choices; route validation failures to sheets; lock batch controls during submission.
- [x] Run focused/full tests and type checks. Review once, resolve findings, commit explicit paths.
- [ ] Run `npm run release:dev`, verify deployed commit and HTTP status, report actual credential limitations.

## Local verification

- Initial regression run: 13 expected failures (hidden/disabled switches, lost selection, unlocked batch controls).
- Focused tests: 85 passed. Full suite: 551 passed, 2 skipped. TypeScript: passed.
- Chrome at 320, 390 and 1280px: four switches, no horizontal overflow or overlapping controls. Switching on/off updates the count.
- Official API responses in posting tests are fixtures; no live SNS post was sent.

## Review corrections

- V2 channel sheets return to the selection list; publishing is only through the bottom batch button. Sheet inputs are locked during a batch.
- Row status reads the persisted official receipt, so a reload between persistence callbacks cannot hide a known publishing result.
- Regression tests reproduced both findings before the corrections.

After review corrections: 553 tests passed, 2 skipped; TypeScript passed.
