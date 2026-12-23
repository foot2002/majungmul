# Feedback completion design

The user approved implementing the remaining development list on 2026-12-23. Work stays in feature/sns-multi-publish. Do not merge main, push, or deploy. Preserve the existing uncommitted reliability work.

## Outcomes
1. Preserve member cloud shop and material data on ordinary login, and never overwrite unavailable cloud data with empty state.
2. Guest post allowance counts successful generated post sets, not photo analysis; failures release reservations, concurrent calls respect limits; request throttling remains distinct. Refresh displayed quotas and reuse photo analysis.
3. Accurate wake-lock status, including rejection/release/races.
4. Store weekday hours and price ranges without losing legacy values; include them in grounded text/video prompts and validation. Add per-shop writing examples/instructions.
5. Improve face detection prompt grounding and preserve manual corrections.
6. Official SNS login in a popup with same-origin result signaling, cancellation/timeout handling, safe redirect fallback, and original draft retention. Investigate duplicate Naver connection requests and make YouTube privacy messaging reflect actual configuration.
7. Subtitle/font presets with preview and final rendering. Server-managed shorts jobs must not depend on the phone staying visible; retain existing completed-video settlement guarantees, owner isolation, and bounded inputs.
8. Bulk material deletion, common resumable-draft/material-edit dialogs, mobile-safe scrolling/focus.

## Decisions
Use the existing JSON shop state for profile extensions; no database schema migration required. Preserve advanced AI selection with configured default resolution. Keep Naver verification within the app and require the user action to publish; no test posts. Preserve existing signed guest cookie/IP limits while separating post quota from AI-request throttling. These defaults avoid introducing new commercial policies or account requirements.

## Verification
Regression tests first for behavior changes; focused tests, then full Vitest, TypeScript, production build, and independent code review. Live paid generation, real SNS publication, and destructive/live account changes are excluded from local automated verification. Real mobile hardware and opt-in DB/S3 checks must be reported separately if unavailable.
