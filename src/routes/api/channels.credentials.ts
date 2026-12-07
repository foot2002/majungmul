import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import {
  deleteChannelCredential,
  isChannelId,
  listChannelCredentials,
  saveChannelCredential,
} from "@/server/channel-credentials";
import { hasDatabaseUrl } from "@/server/db";

export const Route = createFileRoute("/api/channels/credentials")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
          const channels = await listChannelCredentials(user.id);
          return json({ ok: true, channels });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[channels.credentials GET]", message.includes("cipher") ? "decrypt failed" : message);
          return json({ ok: false, error: "채널 계정을 불러오지 못했어요" }, { status: 500 });
        }
      },
      PUT: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
          const body = (await request.json().catch(() => ({}))) as {
            channel?: string;
            loginId?: string;
            password?: string;
          };
          const channel = String(body.channel || "");
          if (!isChannelId(channel)) {
            return json({ ok: false, error: "채널을 확인해 주세요" }, { status: 400 });
          }
          const saved = await saveChannelCredential(
            user.id,
            channel,
            String(body.loginId || ""),
            String(body.password || ""),
          );
          return json({ ok: true, channel: saved });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.includes("입력해 주세요") || message.includes("이내로")) {
            return json({ ok: false, error: message }, { status: 400 });
          }
          if (message.startsWith("CHANNEL_CREDENTIAL_KEY")) {
            return json({ ok: false, error: "채널 계정 암호화 설정이 필요해요" }, { status: 503 });
          }
          console.error("[channels.credentials PUT]", "save failed");
          return json({ ok: false, error: "채널 계정을 저장하지 못했어요" }, { status: 500 });
        }
      },
      DELETE: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
          const body = (await request.json().catch(() => ({}))) as { channel?: string };
          const channel = String(body.channel || "");
          if (!isChannelId(channel)) {
            return json({ ok: false, error: "채널을 확인해 주세요" }, { status: 400 });
          }
          await deleteChannelCredential(user.id, channel);
          return json({ ok: true });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[channels.credentials DELETE]", message);
          return json({ ok: false, error: "채널 계정을 지우지 못했어요" }, { status: 500 });
        }
      },
    },
  },
});
