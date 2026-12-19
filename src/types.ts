/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ArtComment {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  text: string;
  createdAt: string;
}

export interface ArtProtectionMeta {
  convertedToPng: boolean;
  metadataStripped: boolean;
  strength: "subtle" | "balanced" | "strong" | "maximum";
  layers: string[];
  originalFormat?: string;
  protectionScore?: number;
  signatureEmbedded?: boolean;
  algorithm?: "mi-fgsm" | "di-fgsm" | "pgd";
  mode?: "untargeted" | "targeted";
  epsilon?: number;
  psnrDb?: number;
  lpipsScore?: number;
  heldOutCosDrop?: number;
  jpegRobustCosDrop?: number;
}

export interface Artwork {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  artistHandle?: string;
  description: string;
  tags: string[];
  imageUrl: string; // Lossless poisoned PNG data URL or image URL
  price: number; // Optional support/commission price (0 = showcase only)
  monetaryAddress: string; // Artist's payout address or support link
  createdAt: string;
  featured?: boolean;
  // Social interaction fields
  likes?: string[];
  reposts?: string[];
  bookmarks?: string[];
  comments?: ArtComment[];
  protection?: ArtProtectionMeta;
  // Federation / remote community metadata
  isRemote?: boolean;
  remoteDomain?: string;
  remoteUrl?: string;
  remoteAvatarUrl?: string;
}

export interface ExternalSupportLinks {
  kofi?: string;
  paypalMe?: string;
  stripeLink?: string;
  patreon?: string;
  buymeacoffee?: string;
  customUrl?: string;
  customLabel?: string;
}

export interface CryptoWallets {
  xmr?: string;
  btc?: string;
  eth?: string;
}

export interface ArtistProfile {
  id: string;
  name: string;
  handle?: string;
  email?: string;
  avatarUrl?: string;
  bio: string;
  joinedDate: string;
  verified: boolean;
  role?: "admin" | "artist";
  password?: string;
  emailVerified?: boolean;
  verificationCode?: string;
  totpEnabled?: boolean;
  totpSecret?: string;
  backupCodes?: string[];
  isPrivate?: boolean;
  watermarkText?: string;
  authProvider?: string;
  followers?: string[];
  following?: string[];

  // External Support & Cryptocurrency Options
  supportLinks?: ExternalSupportLinks;
  cryptoWallets?: CryptoWallets;

  // Legacy / Direct Shorthand fallback
  monetaryMethod?: string;
  monetaryAddress?: string;
}

export interface DatabaseStats {
  totalSizeBytes: number;
  maxStorageLimitBytes: number;
  isReadOnly: boolean;
  percentageUsed: number;
}

export type UserSession =
  | { type: "guest" }
  | { type: "artist"; artist: ArtistProfile }
  | { type: "admin"; artist: ArtistProfile };

export interface SsoProviderStatus {
  id: "google" | "github" | "discord" | "custom_oidc" | "mastodon";
  name: string;
  configured: boolean;
  issuer?: string;
}

export interface PlatformConfig {
  // Universal OIDC / SSO settings (non-secret display & issuer settings)
  ssoProviderName?: string;
  ssoIssuerUrl?: string;
  ssoClientId?: string;
  // Legacy fields kept optional for backwards compatibility
  keycloakAuthUrl: string;
  keycloakRealm: string;
  keycloakClientId: string;
  hostUrl: string;
  onionAddress: string;
  allowPublicIndexing: boolean;
  maxUploadSizeBytes: number;
  antiOcrScramblingIntensity: "low" | "medium" | "high";
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  changes: string[];
}

export interface FederatedPeer {
  id: string;
  domain: string;
  name: string;
  software: string;
  version?: string;
  description?: string;
  usersCount?: number;
  postsCount?: number;
  status: "connected" | "unreachable";
  requiresAuth?: boolean;
  hasToken?: boolean;
  addedAt: string;
  lastSyncedAt?: string;
}

export interface RemoteActorPreview {
  acct: string;
  handle: string;
  domain: string;
  displayName: string;
  summary: string;
  avatarUrl?: string;
  profileUrl: string;
  actorId: string;
  inbox?: string;
  software?: string;
}

export interface MastodonConnectionSummary {
  domain: string;
  acct: string;
  displayName: string;
  avatarUrl?: string;
  profileUrl: string;
  authMethod: "oauth" | "token" | "env";
  connectedAt: string;
  scopes?: string;
}
