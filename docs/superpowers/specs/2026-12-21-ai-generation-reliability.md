# AI generation and completion reliability

Scope: local feature branch only. No deployment, main merge, real SNS publication, paid model generation, or schema changes.

## Required behavior

- Member/free text generation uses a configured AI. Legacy `off` preferences migrate to the configured default. Only explicit example mode produces sample copy. The setting displays the actual selected provider; unavailable AI produces a retryable error with inputs preserved.
- Prompts include the current member's store information, owner-to-customer voice, and banned expressions. Guest prompts never inherit member store data. Generated/revised copy is checked against store facts and banned expressions, including normalized case/spacing, before display/publication.
- Photo preparation and generation return observed facts separately from public copy. Price differences, newly observed menu names/prices, and event details feed the existing confirmation inbox. Never silently overwrite store facts. Normalize menu names, validate amounts/dates, deduplicate equivalent facts while keeping distinct events, and avoid reintroducing resolved facts from the same source.
- Shorts failures/cancellation before completion do not spend points or guest allowance. A completed video is retained before settlement; settlement uses a stable, owner-bound request ID and is transactional/idempotent in existing tables. Retrying a lost settlement response does not regenerate or double charge. Final settlement cannot be mistaken for cancellable generation.
- Completed videos and receipts are saved in a separate browser cache before settlement. Recovery uses the persisted draft identity so store edits do not hide an existing artifact; its original content identity still controls whether it can be attached to the current post. An older recovered video remains viewable/downloadable but cannot be silently used with changed store information.
- Explicit free mode uses its signed guest identity even when a member session cookie remains. Pending cache reads and settlement work are pinned to the initiating account and draft.

## Validation

Regression tests cover provider selection and unavailable AI, member/guest prompt isolation, banned output, photo-to-home alerts and acknowledgement, plus failed/cancelled/duplicate shorts completion. Run focused tests before broad tests, typecheck and build. External provider success is not implied by mocked integration tests.

Browser recovery depends on retained browser storage. It does not guarantee recovery after a user clears site data or the browser evicts storage. There is no application expiry/cleanup of billing artifacts in this change. Member upload/save remains a separate operation after successful completion.
