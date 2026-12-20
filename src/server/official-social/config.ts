import { homedir } from "node:os";
import { join } from "node:path";
import { developmentEnvironment } from "@/lib/ai/environment.server";
import { credentialKey, resolveCredentialSecret } from "../channel-credentials";
import { PLATFORMS, type Platform, type ProviderConfig } from "./shared";

export type OfficialConfig = {
  root: string;
  origin: string | null;
  key: Buffer | null;
  providers: Partial<Record<Platform, ProviderConfig>>;
};

export function officialEnvironment(): Record<string, string | undefined> {
  return { ...developmentEnvironment(process.cwd()), ...process.env };
}

export function officialRoot(environment = officialEnvironment()): string {
  return (
    environment["SNS_OFFICIAL_ROOT"]?.trim() ||
    (environment["STATE_DIRECTORY"]
      ? join(environment["STATE_DIRECTORY"].split(":")[0]!, "official-social")
      : join(homedir(), ".majungmul-official-dev"))
  );
}

export function officialConfig(environment = officialEnvironment()): OfficialConfig {
  let origin: string | null = null;
  try {
    const url = new URL(environment["SNS_OAUTH_ORIGIN"] || "");
    if (
      (url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    )
      origin = url.origin;
  } catch {
    /* Missing or invalid origin is shown as setup required. */
  }
  const configuredSecret =
    environment["CHANNEL_CREDENTIAL_KEY"]?.trim() || environment["SESSION_SECRET"]?.trim();
  const secret = configuredSecret ? resolveCredentialSecret(environment) : "";
  const key = secret ? credentialKey(secret) : null;
  const providers: OfficialConfig["providers"] = {};
  const graphVersion = environment["SNS_GRAPH_VERSION"]?.trim() || "v27.0";
  if (origin && /^v\d+\.\d+$/.test(graphVersion)) {
    for (const platform of PLATFORMS) {
      const prefix = platform === "youtube" ? "GOOGLE" : platform.toUpperCase();
      const clientId = environment[`${prefix}_CLIENT_ID`]?.trim();
      const clientSecret = environment[`${prefix}_CLIENT_SECRET`]?.trim();
      const instagramConfigId =
        platform === "instagram" ? environment["INSTAGRAM_CONFIG_ID"]?.trim() : undefined;
      if (instagramConfigId && !/^\d+$/.test(instagramConfigId)) continue;
      if (clientId && clientSecret)
        providers[platform] = {
          clientId,
          clientSecret,
          graphVersion,
          redirectUri: `${origin}/api/sns/official?callback=${platform}`,
          ...(instagramConfigId ? { instagramConfigId } : {}),
        };
    }
  }
  return { root: officialRoot(environment), origin, key, providers };
}
