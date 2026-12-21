import { expect, it, vi } from "vitest";
import { getDb } from "./db";
import { Route } from "@/routes/api/shop.state";
vi.mock("@/server/auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getUserFromRequest: vi.fn(async () => ({ id: "new-member" })),
}));
vi.mock("@/server/db", () => ({
  hasDatabaseUrl: () => true,
  getDb: vi.fn(() => {
    throw new Error("DB must not be accessed");
  }),
}));
it("rejects an old member tab's state before touching the new account database", async () => {
  const handler = (
    Route.options as unknown as {
      server: { handlers: { PUT: (ctx: { request: Request }) => Promise<Response> } };
    }
  ).server.handlers.PUT;
  const response = await handler({
    request: new Request("http://localhost/api/shop/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedUserId: "old-member", state: { posts: [] } }),
    }),
  });
  expect(response.status).toBe(409);
  expect(getDb).not.toHaveBeenCalled();
});
