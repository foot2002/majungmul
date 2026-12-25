import { describe, expect, it } from "vitest";
import { quoteRefundAmount, remainingRatio } from "./refund-quote";

describe("refund quote from remaining service counts", () => {
  it("averages remaining post and shorts ratios", () => {
    expect(remainingRatio(30, 15, 4, 4)).toBe((0.5 + 1) / 2);
  });

  it("uses remaining shorts only for a topup", () => {
    expect(remainingRatio(0, 0, 5, 3)).toBe(0.6);
    expect(quoteRefundAmount({
      amount: 9900,
      canceledAmount: 0,
      postsLimit: 0,
      postsRemaining: 0,
      shortsLimit: 5,
      shortsRemaining: 3,
    }).suggestedAmount).toBe(Math.floor(9900 * 0.6));
  });

  it("fills the unused value and caps it at the cancellable balance", () => {
    const quote = quoteRefundAmount({
      amount: 27500,
      canceledAmount: 20000,
      postsLimit: 30,
      postsRemaining: 30,
      shortsLimit: 4,
      shortsRemaining: 4,
    });
    expect(quote.unusedValue).toBe(27500);
    expect(quote.suggestedAmount).toBe(7500);
  });

  it("returns zero when nothing remains", () => {
    expect(quoteRefundAmount({
      amount: 27500,
      canceledAmount: 0,
      postsLimit: 30,
      postsRemaining: 0,
      shortsLimit: 4,
      shortsRemaining: 0,
    }).suggestedAmount).toBe(0);
  });
});
