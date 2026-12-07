import { randomBytes } from "node:crypto";

// Short-lived, single-use capabilities. No SNS passwords or new DB schema.
const tickets = new Map<string, { userId: string; origin: string; expires: number }>();
export function issueMemberTicket(userId: string, origin: string, now = Date.now()) {
  for (const [key, value] of tickets) if (value.expires <= now) tickets.delete(key);
  if (tickets.size >= 1000) throw new Error("연결 요청이 많아요. 잠시 후 다시 연결해 주세요.");
  const ticket = randomBytes(32).toString("hex");
  tickets.set(ticket, { userId, origin, expires: now + 60_000 });
  return ticket;
}
export function redeemMemberTicket(ticket: string, now = Date.now()) {
  const value = tickets.get(ticket);
  tickets.delete(ticket);
  return value && value.expires > now ? { userId: value.userId, origin: value.origin } : null;
}
