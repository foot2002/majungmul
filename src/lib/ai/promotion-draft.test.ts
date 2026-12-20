import { describe, expect, it } from "vitest";
import { beginPromotionDraft, resetPromotionDraftClaims } from "./promotion-image-service.server";

describe("one promotion image per post", () => {
  it("allows a retry after failure and blocks a second success", () => {
    resetPromotionDraftClaims();
    const first = beginPromotionDraft("post-1");
    expect(first.ok).toBe(true);
    if (first.ok) first.finish(false);
    const retry = beginPromotionDraft("post-1");
    expect(retry.ok).toBe(true);
    if (retry.ok) retry.finish(true);
    const again = beginPromotionDraft("post-1");
    expect(again.ok).toBe(false);
    const other = beginPromotionDraft("post-2");
    expect(other.ok).toBe(true);
  });
});
