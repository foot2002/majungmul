import { beforeEach, expect, it, vi } from "vitest";
import { getUserFromRequest } from "./auth";
import { redeemMemberTicket } from "./sns-member-ticket";
import { handleMemberTicket } from "@/routes/api/sns.member-ticket";

vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getUserFromRequest: vi.fn(),
}));
beforeEach(() => {
  vi.mocked(getUserFromRequest).mockReset();
  vi.mocked(getUserFromRequest).mockResolvedValue({
    id: "fixture-member",
    email: "member@example.com",
    name: "테스트",
    grade: "member",
  });
});
const issue = (url: string, headers: Record<string, string>) =>
  handleMemberTicket(
    new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ action: "issue" }),
    }),
  );

it("issues an HTTPS member ticket behind the loopback Nginx proxy", async () => {
  const origin = "https://16.208.56.91:8443";
  const response = await issue("http://16.208.56.91:8443/api/sns/member-ticket", {
    Origin: origin,
    "X-Forwarded-Proto": "https",
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const { ticket } = await response.json();
  expect(redeemMemberTicket(ticket)).toEqual({ userId: "fixture-member", origin });
  expect(redeemMemberTicket(ticket)).toBeNull();
});

it.each(["http://localhost:5180", "https://16.208.56.91:8443"])(
  "preserves direct-request origins: %s",
  async (origin) => {
    expect((await issue(`${origin}/api/sns/member-ticket`, { Origin: origin })).status).toBe(200);
  },
);

const rejectedOrigins: Record<string, string>[] = [
  { Origin: "https://other.example", "X-Forwarded-Proto": "https" },
  { Origin: "https://16.208.56.91", "X-Forwarded-Proto": "https" },
  { Origin: "https://16.208.56.91:8443", "X-Forwarded-Proto": "https,http" },
  {
    Origin: "https://other.example",
    "X-Forwarded-Proto": "https",
    "X-Forwarded-Host": "other.example",
  },
];
it.each(rejectedOrigins)(
  "rejects a mismatched origin or ambiguous proxy header: %j",
  async (headers) => {
    expect((await issue("http://16.208.56.91:8443/api/sns/member-ticket", headers)).status).toBe(
      403,
    );
    expect(getUserFromRequest).not.toHaveBeenCalled();
  },
);

it("still requires an authenticated member after matching the HTTPS origin", async () => {
  vi.mocked(getUserFromRequest).mockResolvedValue(null);
  expect(
    (
      await issue("http://16.208.56.91:8443/api/sns/member-ticket", {
        Origin: "https://16.208.56.91:8443",
        "X-Forwarded-Proto": "https",
      })
    ).status,
  ).toBe(401);
});
