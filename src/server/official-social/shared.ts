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
  constructor(
    message: string,
    public status = 400,
    public uncertain = false,
  ) {
    super(message);
  }
}
