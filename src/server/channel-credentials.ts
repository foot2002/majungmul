import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { developmentEnvironment } from "@/lib/ai/environment.server";
import { getDb } from "./db";

export const CHANNEL_IDS = ["blog", "insta", "shorts", "threads", "facebook", "daangn", "place"] as const;
export type ChannelId = (typeof CHANNEL_IDS)[number];

const LOGIN_MAX = 120;
const PASSWORD_MAX = 200;

export type ChannelCredentialView = {
  loginId: string;
  hasPassword: true;
};

export function isChannelId(value: string): value is ChannelId {
  return (CHANNEL_IDS as readonly string[]).includes(value);
}

export function credentialKey(secret: string) {
  const raw = secret.trim();
  const decoded = Buffer.from(raw, "base64");
  if (decoded.length === 32 && raw.length >= 43) return decoded;
  return createHash("sha256").update(raw).digest();
}

export function resolveCredentialSecret(env: Record<string, string | undefined> = process.env) {
  const dedicated = env["CHANNEL_CREDENTIAL_KEY"]?.trim();
  if (dedicated) return dedicated;
  const session = env["SESSION_SECRET"]?.trim();
  if (session) return `majungmul-channel:${session}`;
  try {
    const file = developmentEnvironment(process.cwd());
    if (file["CHANNEL_CREDENTIAL_KEY"]) return file["CHANNEL_CREDENTIAL_KEY"];
    if (file["SESSION_SECRET"]) return `majungmul-channel:${file["SESSION_SECRET"]}`;
  } catch {
    // local env file is optional outside development
  }
  return "";
}

export function encryptSecret(plain: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${data.toString("base64")}`;
}

export function decryptSecret(payload: string, key: Buffer) {
  const [version, ivB64, tagB64, dataB64] = payload.split(":");
  if (version !== "v1" || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("channel credential cipher is invalid");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}

export function toPublicCredential(loginId: string): ChannelCredentialView {
  return { loginId, hasPassword: true };
}

let tableReady: Promise<void> | null = null;

export function ensureChannelCredentialTable() {
  if (!tableReady) {
    const db = getDb();
    tableReady = db`
      create table if not exists channel_credentials (
        user_id uuid not null references users(id) on delete cascade,
        channel text not null,
        login_cipher text not null,
        password_cipher text not null,
        updated_at timestamptz not null default now(),
        primary key (user_id, channel)
      )
    `.then(() => undefined).catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

function keyOrThrow() {
  const secret = resolveCredentialSecret();
  if (!secret) {
    throw new Error("CHANNEL_CREDENTIAL_KEY missing");
  }
  return credentialKey(secret);
}

export async function listChannelCredentials(userId: string) {
  await ensureChannelCredentialTable();
  const db = getDb();
  const key = keyOrThrow();
  const rows = await db`
    select channel, login_cipher
    from channel_credentials
    where user_id = ${userId}::uuid
  `;
  const channels: Record<string, ChannelCredentialView> = {};
  for (const row of rows) {
    const channel = String(row["channel"] || "");
    if (!isChannelId(channel)) continue;
    channels[channel] = toPublicCredential(decryptSecret(String(row["login_cipher"]), key));
  }
  return channels;
}

export async function saveChannelCredential(userId: string, channel: ChannelId, loginId: string, password: string) {
  const login = loginId.trim();
  if (!login || login.length > LOGIN_MAX) {
    throw new Error("아이디를 120자 이내로 입력해 주세요");
  }
  await ensureChannelCredentialTable();
  const db = getDb();
  const key = keyOrThrow();
  const existing = await db`
    select password_cipher
    from channel_credentials
    where user_id = ${userId}::uuid and channel = ${channel}
    limit 1
  `;
  const nextPassword = password || (existing[0] ? decryptSecret(String(existing[0]["password_cipher"]), key) : "");
  if (!nextPassword || nextPassword.length > PASSWORD_MAX) {
    throw new Error(password ? "비밀번호는 200자 이내로 입력해 주세요" : "비밀번호를 입력해 주세요");
  }
  const loginCipher = encryptSecret(login, key);
  const passwordCipher = encryptSecret(nextPassword, key);
  await db`
    insert into channel_credentials (user_id, channel, login_cipher, password_cipher, updated_at)
    values (${userId}::uuid, ${channel}, ${loginCipher}, ${passwordCipher}, now())
    on conflict (user_id, channel) do update
      set login_cipher = excluded.login_cipher,
          password_cipher = excluded.password_cipher,
          updated_at = now()
  `;
  return toPublicCredential(login);
}

export async function deleteChannelCredential(userId: string, channel: ChannelId) {
  await ensureChannelCredentialTable();
  const db = getDb();
  await db`
    delete from channel_credentials
    where user_id = ${userId}::uuid and channel = ${channel}
  `;
}
