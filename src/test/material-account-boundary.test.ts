// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ query: vi.fn(async () => []), user: { id: "member-b" } }));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/server/auth", () => ({
  getUserFromRequest: async () => mock.user,
  json: Response.json,
}));
vi.mock("@/server/db", () => ({
  hasDatabaseUrl: () => true,
  getDb: () => Object.assign(mock.query, { json: (value: unknown) => value }),
}));
vi.mock("@/server/media-files", () => ({
  mediaFileService: () => ({ removeMaterial: mock.query }),
}));
import { Route } from "@/routes/api/shop.materials";

beforeEach(() => mock.query.mockClear());
async function save(expectedUserId?: string) {
  const handlers = (
    Route as unknown as {
      server: { handlers: { PUT(args: { request: Request }): Promise<Response> } };
    }
  ).server.handlers;
  return handlers.PUT({
    request: new Request("https://example.test/api/shop/materials", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "photo",
        data: { id: "photo", summary: "private photo" },
        expectedUserId,
      }),
    }),
  });
}
it("rejects a material write if the cookie now belongs to another account", async () => {
  expect((await save("member-a")).status).toBe(409);
  expect(mock.query).not.toHaveBeenCalled();
});
it.each(["member-b", undefined])("accepts an owned write (expected user %s)", async (owner) => {
  expect((await save(owner)).status).toBe(200);
  expect(mock.query).toHaveBeenCalledOnce();
  expect(mock.query.mock.calls[0]).toContain("member-b");
});
async function remove(expectedUserId: string) {
  const handlers = (
    Route as unknown as {
      server: { handlers: { DELETE(args: { request: Request }): Promise<Response> } };
    }
  ).server.handlers;
  return handlers.DELETE({
    request: new Request(
      `https://example.test/api/shop/materials?id=photo&expectedUserId=${expectedUserId}`,
      { method: "DELETE" },
    ),
  });
}
it("rejects a stale-tab deletion when another account owns the current cookie", async () => {
  expect((await remove("member-a")).status).toBe(409);
  expect(mock.query).not.toHaveBeenCalled();
});
it("deletes the selected material only under the expected owner", async () => {
  expect((await remove("member-b")).status).toBe(200);
  expect(mock.query).toHaveBeenCalledWith("member-b", "photo");
});
