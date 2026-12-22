import {
  officialOAuthErrorMessage,
  type OfficialOAuthErrorCode,
} from "@/lib/sns/official-oauth-errors";

export const PLATFORMS = ["instagram", "threads", "facebook", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];
export type ProviderConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  graphVersion: string;
  instagramConfigId?: string;
};
export type Account = { id: string; name: string; accessToken?: string };
export type Tokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  accounts: Account[];
  selectedAccountId?: string;
  instagramLogin?: "unified";
  clientBusinessId?: string;
};
export type ProviderMedia = { url: string; mimeType: string; bytes?: Uint8Array };
export type PublishInput = {
  title: string;
  text: string;
  media: ProviderMedia[];
  madeForKids?: boolean;
  alteredContent?: boolean;
};
export type Publication = { id: string; url: string };
export class SocialError extends Error {
  providerFailure?: { httpStatus: number; code?: number; subcode?: number };
  constructor(
    message: string,
    public status = 400,
    public uncertain = false,
  ) {
    super(message);
  }
}

/** Contains only an allowlisted reason and numeric diagnostics, never the original error. */
export class SocialOAuthError extends SocialError {
  constructor(
    public reason: OfficialOAuthErrorCode,
    error?: unknown,
  ) {
    super(officialOAuthErrorMessage(reason), error instanceof SocialError ? error.status : 502);
    if (error instanceof SocialError && error.providerFailure)
      this.providerFailure = error.providerFailure;
  }
}
