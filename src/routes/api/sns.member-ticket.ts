import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import { issueMemberTicket, redeemMemberTicket } from "@/server/sns-member-ticket";

export async function handleMemberTicket(request: Request) {
  const reply = (data: unknown, status = 200) =>
    json(data, { status, headers: { "Cache-Control": "no-store" } });
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return reply({ error: "JSON 요청이 필요해요." }, 415);
    const raw = await request.text();
    if (raw.length > 2048) return reply({ error: "요청이 너무 커요." }, 413);
    const body = JSON.parse(raw);
    if (body.action === "redeem") {
      const member = typeof body.ticket === "string" ? redeemMemberTicket(body.ticket) : null;
      return member
        ? reply(member)
        : reply({ error: "회원 연결이 만료됐어요. 다시 연결해 주세요." }, 401);
    }
    const url = new URL(request.url);
    // EC2 terminates TLS in Nginx and forwards to loopback HTTP. Nginx overwrites
    // X-Forwarded-Proto; keep the request host/port instead of trusting forwarded hosts.
    const protocol = request.headers.get("x-forwarded-proto");
    if (protocol === "https" || protocol === "http") url.protocol = `${protocol}:`;
    const origin = url.origin;
    if (body.action !== "issue" || request.headers.get("origin") !== origin)
      return reply({ error: "잘못된 연결 요청이에요." }, 403);
    const user = await getUserFromRequest(request);
    if (!user) return reply({ error: "마중물에 다시 로그인해 주세요." }, 401);
    return reply({ ticket: issueMemberTicket(user.id, origin) });
  } catch {
    return reply(
      { error: "회원 정보를 확인하지 못했어요. 로그인 및 DB 연결을 확인해 주세요." },
      503,
    );
  }
}

export const Route = createFileRoute("/api/sns/member-ticket")({
  server: { handlers: { POST: ({ request }) => handleMemberTicket(request) } },
});
