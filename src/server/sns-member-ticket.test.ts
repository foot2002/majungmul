import { expect, it } from "vitest";
import { issueMemberTicket, redeemMemberTicket } from "./sns-member-ticket";

it("member tickets bind the authenticated UUID and origin and can be redeemed only once", () => {
  const ticket = issueMemberTicket("user-uuid", "https://app.example.com", 1000);
  expect(ticket).toMatch(/^[a-f0-9]{64}$/);
  expect(redeemMemberTicket(ticket, 1001)).toEqual({
    userId: "user-uuid",
    origin: "https://app.example.com",
  });
  expect(redeemMemberTicket(ticket, 1002)).toBeNull();
});
it("expired and guessed tickets cannot identify a member", () => {
  const ticket = issueMemberTicket("user", "http://localhost:5180", 1000);
  expect(redeemMemberTicket(ticket, 61_001)).toBeNull();
  expect(redeemMemberTicket("guessed", 1001)).toBeNull();
});
