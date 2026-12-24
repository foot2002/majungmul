# Feedback reliability fixes

The user requested completion of the defects reproduced in the December 24 senior audit. Source: `/Users/jinseongkim/Downloads/마중물 피드백 심층 점검 (2026-12-24).md`, reproduction archive `/Users/jinseongkim/Downloads/majungmul-feedback-audit-2026-12-24`.

Preserve the existing architecture and current feature branch. No main merge, push, deployment, customer-data changes, real SNS publication, or paid generation. The earlier audit supplies reproducible behavior and accepted correction directions; no additional product approval is needed for these repairs.

Required behavior:
- Import guest draft/photos into an existing member workspace without replacing member profile, stories, posts or materials. Handle IDs and missing/stale resume data safely.
- Discard async work after its owning workspace/account changes, including topic generation and file decoding; never recreate cleared member caches.
- Use the same final banned-expression/fact rules before successful guest usage settlement and display; failed drafts must not consume a successful-generation allowance.
- Bound photo display waiting, handle image failure, make per-photo Undo local to that photo, and make the usable-photo action actually continue.
- Validate prices as amounts associated with menus (including Korean units), and hours as weekday/open-close/closed relationships; corrections must be position-safe and revalidated. Preserve legacy closed days.
- Let failed shorts navigate back/skip with truthful details; recover video-mode completed/pending artifacts after reload; retain receipts during uncertain initial acceptance and cancel/retain work safely when settings change.
- Resolve the obsolete DB integration fixture and outdated demo privacy copy. Keep advanced provider selection and public-only posting decisions unchanged.
- Convert audit cases into permanent desired-behavior regressions, inspect adjacent races, run focused/full safe suites, typecheck, both builds, and independent review.

Do not generate music/audio in test code. Exclude the existing composeMusic case and opt-in musical rendering fixtures; mock synthesis or use silence.
