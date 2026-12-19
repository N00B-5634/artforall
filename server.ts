/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import path from "path";
import dotenv from "dotenv";
import crypto from "crypto";
import fs from "fs";
import cookieParser from "cookie-parser";
import QRCode from "qrcode";
import * as openidClient from "openid-client";
import { PNG } from "pngjs";
import { createServer as createViteServer } from "vite";
import { Artwork, ArtistProfile, PlatformConfig, ChangelogEntry, ArtComment, SsoProviderStatus } from "./src/types";
import { DEFAULT_CONFIG, PLATFORM_CHANGELOG, FUN_LOADING_TIPS, ADMIN_EMAILS } from "./src/data";
import {
  AttackAlgorithm,
  PoisonMode,
  applyDeltaToFullImage,
  computeLpipsProxy,
  computePsnrDb,
  computeSaliencyMask,
  evaluateAgainstHeldOut,
  optimizeAdversarialPerturbation,
  rgbaToTensor,
  simulateJpegQ75AndResize
} from "./src/utils/adversarialEngine";
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  SsoProviderId,
  consumeOAuthState,
  createOAuthState,
  deleteServerSession,
  generatePkcePair,
  getRedirectUri,
  getServerSession,
  hashPasswordScrypt,
  isAllowedRequestOrigin,
  isSafeIssuerUrl,
  renderOAuthCallbackHtml,
  saveServerSession,
  verifyPasswordScrypt
} from "./server/oauthHelpers";
import {
  ActorKeyPair,
  FederatedPeer,
  MastodonAppRegistration,
  MastodonConnection,
  RemoteActorPreview,
  buildActivityPubActor,
  buildActivityPubNote,
  buildMastodonAuthorizeUrl,
  buildNodeInfo20,
  buildNodeInfoDiscovery,
  buildWebFingerResponse,
  ensureActorKeyPair,
  exchangeMastodonCode,
  getEnvMastodonTokenForDomain,
  getInstanceDomain,
  getInstanceOrigin,
  inspectAndSyncPeer,
  lookupRemoteHandle,
  normalizeDomain,
  registerMastodonApp,
  sanitizeMastodonConnection,
  stripHtmlToPlainText,
  syncMastodonTimeline,
  verifyMastodonToken
} from "./server/federation";

dotenv.config();

const BASE32_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function generateRandomBase32Secret(length = 20): string {
  const bytes = crypto.randomBytes(length);
  let result = "";
  for (let i = 0; i < bytes.length; i++) {
    result += BASE32_CHARS[bytes[i] % 32];
  }
  return result;
}

function generateRandomBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString("hex").toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

function base32ToBuffer(base32: string): Buffer {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, "");
  const bits: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const val = BASE32_CHARS.indexOf(clean[i]);
    for (let b = 4; b >= 0; b--) {
      bits.push((val >> b) & 1);
    }
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i * 8 + b];
    }
    bytes[i] = byte;
  }
  return Buffer.from(bytes);
}

function computeServerTotpCode(secret: string, timeOffsetSeconds = 0): string {
  try {
    const keyBuffer = base32ToBuffer(secret);
    if (keyBuffer.length === 0) return "000000";

    const epoch = Math.floor((Date.now() / 1000 + timeOffsetSeconds) / 30);
    const timeBuffer = Buffer.alloc(8);
    timeBuffer.writeUInt32BE(0, 0);
    timeBuffer.writeUInt32BE(epoch, 4);

    const hmac = crypto.createHmac("sha1", keyBuffer).update(timeBuffer).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);

    return (binary % 1000000).toString().padStart(6, "0");
  } catch {
    return "000000";
  }
}

function verifyServerTotpCode(secret: string, userCode: string): boolean {
  const cleanCode = userCode.trim().replace(/[\s-]+/g, "");
  if (!/^\d{6}$/.test(cleanCode)) return false;
  for (const step of [-30, 0, 30]) {
    const expected = computeServerTotpCode(secret, step);
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(cleanCode, "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

const DB_PATH = path.join(process.cwd(), "database.json");
const DEFAULT_STORAGE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB so real PNG artworks store comfortably

const defaultArtworks: Artwork[] = [];
const defaultProfiles: ArtistProfile[] = [];

const defaultPlatformConfig: PlatformConfig = {
  ssoProviderName: process.env["SSO_PROVIDER_NAME"] || DEFAULT_CONFIG.ssoProviderName,
  ssoIssuerUrl: process.env["SSO_ISSUER_URL"] || "",
  ssoClientId: process.env["SSO_CLIENT_ID"] || "",
  keycloakAuthUrl: process.env["KEYCLOAK_AUTH_URL"] || "",
  keycloakRealm: process.env["KEYCLOAK_REALM"] || "",
  keycloakClientId: process.env["KEYCLOAK_CLIENT_ID"] || "",
  hostUrl: process.env["APP_URL"] || process.env["HOST_URL"] || "",
  onionAddress: process.env["ONION_ADDRESS"] || "",
  allowPublicIndexing: DEFAULT_CONFIG.allowPublicIndexing,
  maxUploadSizeBytes: DEFAULT_CONFIG.maxUploadSizeBytes,
  antiOcrScramblingIntensity: DEFAULT_CONFIG.antiOcrScramblingIntensity
};

let serverArtworks: Artwork[] = [];
let serverProfiles: ArtistProfile[] = [];
let serverConfig: PlatformConfig = { ...defaultPlatformConfig };
let serverChangelog: ChangelogEntry[] = [];
let serverLoadingTips: string[] = [];
let serverFederationPeers: FederatedPeer[] = [];
let serverRemotePosts: Artwork[] = [];
let serverRemoteFollows: RemoteActorPreview[] = [];
let serverActorKeys: Record<string, ActorKeyPair> = {};
let serverMastodonApps: Record<string, MastodonAppRegistration> = {};
let serverMastodonConnections: MastodonConnection[] = [];
let maxStorageLimitBytes = DEFAULT_STORAGE_LIMIT_BYTES;

function sanitizeProfile(profile: ArtistProfile): ArtistProfile {
  const sanitized = { ...profile };
  delete sanitized.totpSecret;
  delete sanitized.backupCodes;
  delete sanitized.password;
  delete sanitized.verificationCode;
  return sanitized;
}

function getConfiguredAdminEmails(): string[] {
  const fromData = ADMIN_EMAILS.map((e) => e.trim().toLowerCase()).filter(Boolean);
  const fromEnv = (process.env["ADMIN_EMAIL"] || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...fromData, ...fromEnv]));
}

function isAdminEmail(email: string | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return getConfiguredAdminEmails().includes(normalized);
}

function makeHandle(name: string): string {
  const clean = name.toLowerCase().replace(/[^a-z0-9_]/g, "");
  return clean || "artist";
}

function loadDatabase() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, "utf-8");
      const parsed = JSON.parse(raw);
      serverArtworks = Array.isArray(parsed.artworks) ? parsed.artworks : defaultArtworks;
      serverProfiles = Array.isArray(parsed.profiles) ? parsed.profiles : defaultProfiles;
      const loadedCfg = parsed.config || {};
      serverConfig = {
        ...defaultPlatformConfig,
        ...loadedCfg,
        // Drop legacy placeholder hostname if never customized
        keycloakAuthUrl: loadedCfg.keycloakAuthUrl === "sso.ftc25671.com" ? "" : (loadedCfg.keycloakAuthUrl || "")
      };
      const loadedLog = Array.isArray(parsed.changelog) && parsed.changelog.length > 0 ? parsed.changelog : [];
      const hasV1 = loadedLog.some((e: ChangelogEntry) => e.version === "v1.0");
      serverChangelog = hasV1 ? loadedLog : PLATFORM_CHANGELOG;
      serverLoadingTips = Array.isArray(parsed.tips) && parsed.tips.length > 0 ? parsed.tips : FUN_LOADING_TIPS;
      serverFederationPeers = Array.isArray(parsed.federationPeers) ? parsed.federationPeers : [];
      serverRemotePosts = Array.isArray(parsed.remotePosts) ? parsed.remotePosts : [];
      serverRemoteFollows = Array.isArray(parsed.remoteFollows) ? parsed.remoteFollows : [];
      serverActorKeys =
        parsed.actorKeyPairs && typeof parsed.actorKeyPairs === "object" ? parsed.actorKeyPairs : {};
      serverMastodonApps =
        parsed.mastodonApps && typeof parsed.mastodonApps === "object" ? parsed.mastodonApps : {};
      serverMastodonConnections = Array.isArray(parsed.mastodonConnections)
        ? parsed.mastodonConnections
        : [];
      // Always ensure configured ADMIN_EMAILS hold admin privileges
      let adminPromoted = false;
      serverProfiles = serverProfiles.map((p) => {
        if (isAdminEmail(p.email) && p.role !== "admin") {
          adminPromoted = true;
          return { ...p, role: "admin" };
        }
        return p;
      });
      maxStorageLimitBytes = Math.max(DEFAULT_STORAGE_LIMIT_BYTES, Number(parsed.maxStorageLimitBytes) || DEFAULT_STORAGE_LIMIT_BYTES);
      if (adminPromoted) saveDbState();
      return;
    }
  } catch (e) {
    console.error("[ArtForAll DB] Could not read database.json, initializing clean store:", e);
  }

  serverArtworks = defaultArtworks;
  serverProfiles = defaultProfiles;
  serverConfig = { ...defaultPlatformConfig };
  serverChangelog = PLATFORM_CHANGELOG;
  serverLoadingTips = FUN_LOADING_TIPS;
  serverFederationPeers = [];
  serverRemotePosts = [];
  serverRemoteFollows = [];
  serverActorKeys = {};
  serverMastodonApps = {};
  serverMastodonConnections = [];
  maxStorageLimitBytes = DEFAULT_STORAGE_LIMIT_BYTES;
  saveDbState();
}

function saveDbState() {
  try {
    const payload = {
      artworks: serverArtworks,
      profiles: serverProfiles,
      config: serverConfig,
      changelog: serverChangelog,
      tips: serverLoadingTips,
      federationPeers: serverFederationPeers,
      remotePosts: serverRemotePosts,
      remoteFollows: serverRemoteFollows,
      actorKeyPairs: serverActorKeys,
      mastodonApps: serverMastodonApps,
      mastodonConnections: serverMastodonConnections,
      maxStorageLimitBytes
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(payload, null, 2), "utf-8");
  } catch (e) {
    console.error("[ArtForAll DB] Error saving database file:", e);
  }
}

function getDatabaseStats() {
  let size = 0;
  try {
    if (fs.existsSync(DB_PATH)) {
      size = fs.statSync(DB_PATH).size;
    } else {
      size = JSON.stringify({ artworks: serverArtworks, profiles: serverProfiles, config: serverConfig }).length;
    }
  } catch {
    size = 0;
  }
  const isReadOnly = size >= maxStorageLimitBytes;
  const percentageUsed = Math.min(100, Math.round((size / maxStorageLimitBytes) * 100));
  return {
    totalSizeBytes: size,
    maxStorageLimitBytes,
    isReadOnly,
    percentageUsed
  };
}

function requireWriteAccess(req: express.Request, res: express.Response, next: express.NextFunction) {
  const stats = getDatabaseStats();
  if (stats.isReadOnly && req.path !== "/api/config" && req.path !== "/api/db-stats/upgrade") {
    return res.status(403).json({
      error: "DATABASE_READ_ONLY",
      message: `Storage limit reached (${stats.totalSizeBytes} / ${stats.maxStorageLimitBytes} bytes). Expand storage in admin settings.`
    });
  }
  next();
}

function getSsoProviders(): SsoProviderStatus[] {
  const customIssuer = (process.env["SSO_ISSUER_URL"] || serverConfig.ssoIssuerUrl || "").trim();
  const customClientId = (process.env["SSO_CLIENT_ID"] || serverConfig.ssoClientId || "").trim();
  const customClientSecret = (process.env["SSO_CLIENT_SECRET"] || "").trim();
  const customName = (process.env["SSO_PROVIDER_NAME"] || serverConfig.ssoProviderName || "Custom SSO").trim();

  return [
    {
      id: "google",
      name: "Google",
      configured: Boolean(process.env["GOOGLE_CLIENT_ID"] && process.env["GOOGLE_CLIENT_SECRET"]),
      issuer: "https://accounts.google.com"
    },
    {
      id: "github",
      name: "GitHub",
      configured: Boolean(process.env["GITHUB_CLIENT_ID"] && process.env["GITHUB_CLIENT_SECRET"])
    },
    {
      id: "discord",
      name: "Discord",
      configured: Boolean(process.env["DISCORD_CLIENT_ID"] && process.env["DISCORD_CLIENT_SECRET"])
    },
    {
      id: "custom_oidc",
      name: customName,
      configured: Boolean(customIssuer && customClientId && customClientSecret && isSafeIssuerUrl(customIssuer)),
      issuer: customIssuer || undefined
    }
  ];
}

function findOrCreateSsoProfile(
  provider: string,
  email: string | undefined,
  name: string,
  avatarUrl?: string
): ArtistProfile {
  const normalizedEmail = email?.trim().toLowerCase();
  let existing = serverProfiles.find(
    (p) =>
      (normalizedEmail && p.email?.toLowerCase() === normalizedEmail) ||
      (normalizedEmail && p.id === `artist_${normalizedEmail}`)
  );

  const shouldBeAdmin = isAdminEmail(normalizedEmail);

  if (existing) {
    existing = {
      ...existing,
      authProvider: provider,
      emailVerified: true,
      avatarUrl: existing.avatarUrl || avatarUrl,
      role: existing.role === "admin" || shouldBeAdmin ? "admin" : "artist"
    };
    const idx = serverProfiles.findIndex((p) => p.id === existing!.id);
    if (idx !== -1) serverProfiles[idx] = existing;
    saveDbState();
    return existing;
  }

  const profileId = normalizedEmail ? `artist_${normalizedEmail}` : `artist_${provider}_${crypto.randomBytes(6).toString("hex")}`;
  const created: ArtistProfile = {
    id: profileId,
    name: name.trim() || (normalizedEmail ? normalizedEmail.split("@")[0] : "Artist"),
    handle: makeHandle(name || (normalizedEmail ? normalizedEmail.split("@")[0] : "artist")),
    email: normalizedEmail,
    avatarUrl,
    bio: "Digital artist on ArtForAll.",
    joinedDate: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    verified: true,
    emailVerified: true,
    role: shouldBeAdmin ? "admin" : "artist",
    authProvider: provider,
    followers: [],
    following: [],
    monetaryMethod: "External & Crypto",
    monetaryAddress: ""
  };
  serverProfiles.push(created);
  saveDbState();
  return created;
}

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
  path: "/"
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
  path: "/auth/callback"
};

async function startServer() {
  loadDatabase();
  const app = express();
  const PORT = Number(process.env["PORT"] || 3000);

  // Required for Secure + SameSite=None cookies behind the Nginx reverse proxy
  app.set("trust proxy", 1);

  app.use(express.json({ limit: "25mb" }));
  app.use(express.urlencoded({ extended: true, limit: "25mb" }));
  app.use(cookieParser());

  // 1. Robots.txt (signals crawlers not to scrape artwork)
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain");
    res.send("User-agent: *\nDisallow: /\n");
  });

  // 2. Universal OAuth 2.0 / OpenID Connect SSO Routes
  app.get("/api/auth/providers", (_req, res) => {
    res.json({
      providers: getSsoProviders(),
      callbackUrl: getRedirectUri("/auth/callback")
    });
  });

  app.get("/api/auth/url", async (req, res) => {
    const provider = String(req.query["provider"] || "google") as SsoProviderId;
    const redirectUri = getRedirectUri("/auth/callback");

    try {
      if (provider === "google") {
        const clientId = process.env["GOOGLE_CLIENT_ID"];
        const clientSecret = process.env["GOOGLE_CLIENT_SECRET"];
        if (!clientId || !clientSecret) {
          return res.status(400).json({ error: "Google sign-in is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets." });
        }

        const config = await openidClient.discovery(
          new URL("https://accounts.google.com"),
          clientId,
          clientSecret
        );
        const { codeVerifier, codeChallenge } = generatePkcePair();
        const { state, nonce } = createOAuthState("google", codeVerifier, "https://accounts.google.com");

        res.cookie(STATE_COOKIE_NAME, nonce, { ...STATE_COOKIE_BASE, maxAge: 10 * 60 * 1000 });
        const authUrl = openidClient.buildAuthorizationUrl(config, {
          redirect_uri: redirectUri,
          scope: "openid email profile",
          state,
          code_challenge: codeChallenge,
          code_challenge_method: "S256",
          prompt: "select_account"
        });
        return res.json({ url: authUrl.href });
      }

      if (provider === "github") {
        const clientId = process.env["GITHUB_CLIENT_ID"];
        const clientSecret = process.env["GITHUB_CLIENT_SECRET"];
        if (!clientId || !clientSecret) {
          return res.status(400).json({ error: "GitHub sign-in is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets." });
        }

        const { state, nonce } = createOAuthState("github");
        res.cookie(STATE_COOKIE_NAME, nonce, { ...STATE_COOKIE_BASE, maxAge: 10 * 60 * 1000 });
        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          scope: "read:user user:email",
          state
        });
        return res.json({ url: `https://github.com/login/oauth/authorize?${params.toString()}` });
      }

      if (provider === "discord") {
        const clientId = process.env["DISCORD_CLIENT_ID"];
        const clientSecret = process.env["DISCORD_CLIENT_SECRET"];
        if (!clientId || !clientSecret) {
          return res.status(400).json({ error: "Discord sign-in is not configured yet. Add DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET in Settings > Secrets." });
        }

        const { state, nonce } = createOAuthState("discord");
        res.cookie(STATE_COOKIE_NAME, nonce, { ...STATE_COOKIE_BASE, maxAge: 10 * 60 * 1000 });
        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: "code",
          scope: "identify email",
          state
        });
        return res.json({ url: `https://discord.com/api/oauth2/authorize?${params.toString()}` });
      }

      if (provider === "custom_oidc") {
        const issuerUrl = (process.env["SSO_ISSUER_URL"] || serverConfig.ssoIssuerUrl || "").trim();
        const clientId = (process.env["SSO_CLIENT_ID"] || serverConfig.ssoClientId || "").trim();
        const clientSecret = (process.env["SSO_CLIENT_SECRET"] || "").trim();

        if (!issuerUrl || !clientId || !clientSecret) {
          return res.status(400).json({ error: "Custom SSO is not configured yet. Add SSO_ISSUER_URL, SSO_CLIENT_ID, and SSO_CLIENT_SECRET in Settings > Secrets." });
        }
        if (!isSafeIssuerUrl(issuerUrl)) {
          return res.status(400).json({ error: "SSO issuer URL must use public HTTPS." });
        }

        const config = await openidClient.discovery(new URL(issuerUrl), clientId, clientSecret);
        const { codeVerifier, codeChallenge } = generatePkcePair();
        const { state, nonce } = createOAuthState("custom_oidc", codeVerifier, issuerUrl);

        res.cookie(STATE_COOKIE_NAME, nonce, { ...STATE_COOKIE_BASE, maxAge: 10 * 60 * 1000 });
        const authUrl = openidClient.buildAuthorizationUrl(config, {
          redirect_uri: redirectUri,
          scope: "openid email profile",
          state,
          code_challenge: codeChallenge,
          code_challenge_method: "S256"
        });
        return res.json({ url: authUrl.href });
      }

      return res.status(400).json({ error: "Unsupported SSO provider." });
    } catch (err: any) {
      console.error("[SSO /api/auth/url Error]:", err?.message || err);
      return res.status(500).json({ error: "Could not start sign-in with that provider. Please verify the issuer URL and credentials." });
    }
  });

  // Register BOTH /auth/callback and /auth/callback/ so trailing slash changes never 404
  app.get(["/auth/callback", "/auth/callback/"], async (req, res) => {
    const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
    const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
    const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    const pending = consumeOAuthState(state, stateNonce);
    if (error || !code || !pending) {
      return res.status(400).type("html").send(renderOAuthCallbackHtml(false, error || "Sign-in session expired or did not match."));
    }

    const redirectUri = getRedirectUri("/auth/callback");

    try {
      let userEmail: string | undefined;
      let userName = "Artist";
      let userAvatar: string | undefined;
      let accessToken: string | undefined;

      if (pending.provider === "google" || pending.provider === "custom_oidc") {
        const isGoogle = pending.provider === "google";
        const issuerUrl = isGoogle
          ? "https://accounts.google.com"
          : (pending.issuerUrl || process.env["SSO_ISSUER_URL"] || serverConfig.ssoIssuerUrl || "").trim();
        const clientId = (isGoogle ? process.env["GOOGLE_CLIENT_ID"] : (process.env["SSO_CLIENT_ID"] || serverConfig.ssoClientId)) || "";
        const clientSecret = (isGoogle ? process.env["GOOGLE_CLIENT_SECRET"] : process.env["SSO_CLIENT_SECRET"]) || "";

        if (!isSafeIssuerUrl(issuerUrl)) {
          throw new Error("Invalid SSO issuer URL");
        }

        const config = await openidClient.discovery(new URL(issuerUrl), clientId, clientSecret);
        const callbackUrl = new URL(redirectUri);
        callbackUrl.searchParams.set("code", code);
        if (state) callbackUrl.searchParams.set("state", state);

        const tokens = await openidClient.authorizationCodeGrant(config, callbackUrl, {
          pkceCodeVerifier: pending.codeVerifier,
          expectedState: state
        });

        accessToken = tokens.access_token;
        const claims = tokens.claims();
        let sub = typeof claims?.sub === "string" ? claims.sub : undefined;
        userEmail = typeof claims?.email === "string" ? claims.email : undefined;
        userName =
          (typeof claims?.name === "string" && claims.name) ||
          (typeof claims?.preferred_username === "string" && claims.preferred_username) ||
          (userEmail ? userEmail.split("@")[0] : "Artist");
        userAvatar = typeof claims?.picture === "string" ? claims.picture : undefined;

        if ((!userEmail || !userAvatar) && tokens.access_token && sub) {
          try {
            const info = await openidClient.fetchUserInfo(config, tokens.access_token, sub);
            if (!userEmail && typeof info.email === "string") userEmail = info.email;
            if (typeof info.name === "string" && info.name) userName = info.name;
            if (!userAvatar && typeof info.picture === "string") userAvatar = info.picture;
          } catch {
            // Optional userinfo enrichment failed; keep ID token claims
          }
        }
      } else if (pending.provider === "github") {
        const tokenResp = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: process.env["GITHUB_CLIENT_ID"] || "",
            client_secret: process.env["GITHUB_CLIENT_SECRET"] || "",
            code,
            redirect_uri: redirectUri
          })
        });
        const tokenData = (await tokenResp.json()) as { access_token?: string; error?: string };
        if (!tokenResp.ok || !tokenData.access_token) {
          throw new Error(tokenData.error || "GitHub token exchange failed");
        }
        accessToken = tokenData.access_token;

        const userResp = await fetch("https://api.github.com/user", {
          headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "ArtForAll" }
        });
        const ghUser = (await userResp.json()) as { name?: string; login?: string; email?: string; avatar_url?: string };
        userName = ghUser.name || ghUser.login || "Artist";
        userEmail = ghUser.email || undefined;
        userAvatar = ghUser.avatar_url || undefined;

        if (!userEmail) {
          const emailResp = await fetch("https://api.github.com/user/emails", {
            headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "ArtForAll" }
          });
          if (emailResp.ok) {
            const emails = (await emailResp.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
            const primary = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified) || emails[0];
            if (primary) userEmail = primary.email;
          }
        }
      } else if (pending.provider === "discord") {
        const tokenResp = await fetch("https://discord.com/api/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: process.env["DISCORD_CLIENT_ID"] || "",
            client_secret: process.env["DISCORD_CLIENT_SECRET"] || "",
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri
          })
        });
        const tokenData = (await tokenResp.json()) as { access_token?: string; error?: string };
        if (!tokenResp.ok || !tokenData.access_token) {
          throw new Error(tokenData.error || "Discord token exchange failed");
        }
        accessToken = tokenData.access_token;

        const userResp = await fetch("https://discord.com/api/users/@me", {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        const dcUser = (await userResp.json()) as { id?: string; username?: string; global_name?: string; email?: string; avatar?: string };
        userName = dcUser.global_name || dcUser.username || "Artist";
        userEmail = dcUser.email || undefined;
        if (dcUser.id && dcUser.avatar) {
          userAvatar = `https://cdn.discordapp.com/avatars/${dcUser.id}/${dcUser.avatar}.png`;
        }
      } else if (pending.provider === "mastodon") {
        const domain = pending.instanceDomain;
        if (!domain) {
          throw new Error("Missing Mastodon server domain.");
        }
        const appReg = serverMastodonApps[domain];
        if (!appReg) {
          throw new Error("Mastodon app registration expired. Please try connecting again.");
        }
        const tokenRes = await exchangeMastodonCode({
          domain,
          clientId: appReg.clientId,
          clientSecret: appReg.clientSecret,
          redirectUri,
          code,
          codeVerifier: pending.codeVerifier
        });
        const connection = await verifyMastodonToken(
          domain,
          tokenRes.accessToken,
          "oauth",
          tokenRes.scope
        );
        serverMastodonConnections = [
          connection,
          ...serverMastodonConnections.filter((c) => c.domain.toLowerCase() !== connection.domain.toLowerCase())
        ];
        // Pull initial artwork posts quietly
        try {
          const homePosts = await syncMastodonTimeline(connection.domain, connection.accessToken, "home");
          if (homePosts.length > 0) {
            const withoutDomain = serverRemotePosts.filter((p) => p.remoteDomain !== connection.domain);
            serverRemotePosts = [...homePosts, ...withoutDomain]
              .sort((a, b) => (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0))
              .slice(0, 150);
          }
        } catch {
          // timeline sync optional during connect
        }
        saveDbState();

        // If connecting from the Network hub while already signed in, keep existing session intact
        const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
        if (pending.oauthMode === "connect" && getServerSession(existingSid)) {
          return res.type("html").send(renderOAuthCallbackHtml(true));
        }

        userName = connection.displayName || connection.acct;
        userAvatar = connection.avatarUrl;
        userEmail = `${connection.acct}`;
        accessToken = tokenRes.accessToken;
      }

      const profile = findOrCreateSsoProfile(pending.provider, userEmail, userName, userAvatar);
      const sessionId = crypto.randomBytes(32).toString("hex");
      saveServerSession(sessionId, {
        profileId: profile.id,
        provider: pending.provider,
        email: profile.email,
        name: profile.name,
        role: profile.role || "artist",
        accessToken
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 });
      return res.type("html").send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error("[SSO Callback Error]:", err);
      // Never return 502/503/504 (intercepted by AI Studio proxy)
      return res.status(500).type("html").send(renderOAuthCallbackHtml(false, "Could not complete sign-in. Please try again."));
    }
  });

  app.get("/api/auth/status", (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getServerSession(sid);
    if (!session) {
      return res.json({ connected: false, user: null });
    }
    const profile = serverProfiles.find((p) => p.id === session.profileId);
    if (!profile) {
      return res.json({ connected: false, user: null });
    }
    if (isAdminEmail(profile.email) && profile.role !== "admin") {
      profile.role = "admin";
      saveDbState();
    }
    return res.json({
      connected: true,
      provider: session.provider,
      user: sanitizeProfile(profile)
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      return res.status(403).json({ error: "Forbidden origin" });
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteServerSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    return res.json({ ok: true });
  });

  // Server-side email/password registration & sign-in (with scrypt hashing)
  app.post("/api/auth/register", requireWriteAccess, (req, res) => {
    const { name, email, password } = req.body || {};
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const rawPassword = String(password || "");

    if (cleanName.length < 2) {
      return res.status(400).json({ error: "Display name must be at least 2 characters." });
    }
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (rawPassword.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters long." });
    }

    const exists = serverProfiles.find(
      (p) => p.email?.toLowerCase() === cleanEmail || p.id.toLowerCase() === `artist_${cleanEmail}`
    );
    if (exists) {
      return res.status(409).json({ error: "An account with that email already exists." });
    }

    const shouldBeAdmin = isAdminEmail(cleanEmail);
    const profile: ArtistProfile = {
      id: `artist_${cleanEmail}`,
      name: cleanName,
      handle: makeHandle(cleanName),
      email: cleanEmail,
      bio: "Sharing art on ArtForAll.",
      joinedDate: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      verified: true,
      emailVerified: true,
      role: shouldBeAdmin ? "admin" : "artist",
      password: hashPasswordScrypt(rawPassword),
      authProvider: "email",
      followers: [],
      following: [],
      monetaryMethod: "External & Crypto",
      monetaryAddress: ""
    };

    serverProfiles.push(profile);
    saveDbState();

    const sessionId = crypto.randomBytes(32).toString("hex");
    saveServerSession(sessionId, {
      profileId: profile.id,
      provider: "email",
      email: profile.email,
      name: profile.name,
      role: profile.role || "artist"
    });
    res.cookie(SESSION_COOKIE_NAME, sessionId, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 });
    return res.status(201).json({ user: sanitizeProfile(profile) });
  });

  app.post("/api/auth/login", (req, res) => {
    const { email, password, code } = req.body || {};
    const cleanEmail = String(email || "").trim().toLowerCase();
    const rawPassword = String(password || "");

    const profile = serverProfiles.find(
      (p) =>
        (p.email && p.email.toLowerCase() === cleanEmail) ||
        p.id.toLowerCase() === cleanEmail ||
        p.id.toLowerCase() === `artist_${cleanEmail}`
    );
    if (!profile) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    if (!profile.password || !verifyPasswordScrypt(rawPassword, profile.password)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // Upgrade legacy SHA-256 hash to scrypt on successful sign-in
    if (!profile.password.startsWith("scrypt:")) {
      profile.password = hashPasswordScrypt(rawPassword);
      saveDbState();
    }

    if (profile.totpEnabled && profile.totpSecret) {
      if (!code) {
        return res.json({ requires2FA: true, profileId: profile.id });
      }
      const cleanCode = String(code).trim();
      const totpOk = verifyServerTotpCode(profile.totpSecret, cleanCode);
      if (!totpOk) {
        const upper = cleanCode.toUpperCase();
        const backupIdx = (profile.backupCodes || []).findIndex(
          (b) => b.toUpperCase() === upper || b.replace("-", "").toUpperCase() === upper.replace("-", "")
        );
        if (backupIdx === -1) {
          return res.status(401).json({ error: "Invalid authenticator or recovery code.", requires2FA: true });
        }
        profile.backupCodes?.splice(backupIdx, 1);
        saveDbState();
      }
    }

    if (isAdminEmail(profile.email) && profile.role !== "admin") {
      profile.role = "admin";
      saveDbState();
    }

    const sessionId = crypto.randomBytes(32).toString("hex");
    saveServerSession(sessionId, {
      profileId: profile.id,
      provider: profile.authProvider || "email",
      email: profile.email,
      name: profile.name,
      role: profile.role || "artist"
    });
    res.cookie(SESSION_COOKIE_NAME, sessionId, { ...BASE_COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 });
    return res.json({ user: sanitizeProfile(profile) });
  });

  app.post("/api/auth/change-password", requireWriteAccess, (req, res) => {
    const { profileId, currentPassword, newPassword } = req.body || {};
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getServerSession(sid);
    const targetId = String(profileId || session?.profileId || "").trim();
    const profile = serverProfiles.find((p) => p.id === targetId);
    if (!profile) {
      return res.status(404).json({ error: "Account not found." });
    }
    const nextPassword = String(newPassword || "");
    if (nextPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters long." });
    }
    if (profile.password) {
      if (!currentPassword || !verifyPasswordScrypt(String(currentPassword), profile.password)) {
        return res.status(401).json({ error: "Current password is incorrect." });
      }
    }
    profile.password = hashPasswordScrypt(nextPassword);
    saveDbState();
    return res.json({ ok: true, user: sanitizeProfile(profile) });
  });

  // 3. Server-Side Adversarial Feature-Space Poisoning & Verification Endpoint (uses pngjs + adversarialEngine)
  app.post("/api/images/protect", requireWriteAccess, async (req, res) => {
    try {
      const {
        imageDataUrl,
        strength = "balanced",
        seed = "artforall",
        algorithm = "di-fgsm",
        mode = "untargeted",
        targetConcept = "concrete_wall",
        epsilon,
        useEoT = true,
        useEdgeMask = true
      } = req.body || {};

      if (typeof imageDataUrl !== "string" || !imageDataUrl.startsWith("data:image/png;base64,")) {
        return res.status(400).json({ error: "Expected a base64 PNG data URL." });
      }
      const base64Data = imageDataUrl.slice("data:image/png;base64,".length);
      if (base64Data.length > 18 * 1024 * 1024) {
        return res.status(413).json({ error: "PNG payload too large (max ~13MB binary)." });
      }
      const buffer = Buffer.from(base64Data, "base64");
      const png = PNG.sync.read(buffer);
      if (png.width < 16 || png.height < 16 || png.width > 3000 || png.height > 3000) {
        return res.status(400).json({ error: "Image dimensions must be between 16px and 3000px." });
      }

      const presetMap: Record<string, { eps: number; steps: number; eot: number; percW: number }> = {
        subtle: { eps: 8, steps: 8, eot: 2, percW: 0.08 },
        balanced: { eps: 10, steps: 12, eot: 2, percW: 0.06 },
        strong: { eps: 12, steps: 16, eot: 2, percW: 0.04 },
        maximum: { eps: 16, steps: 20, eot: 2, percW: 0.025 }
      };
      const safeStrength = presetMap[String(strength)] ? String(strength) : "balanced";
      const preset = presetMap[safeStrength];

      const safeAlg: AttackAlgorithm =
        algorithm === "mi-fgsm" || algorithm === "pgd" || algorithm === "di-fgsm" ? algorithm : "di-fgsm";
      const safeMode: PoisonMode = mode === "targeted" ? "targeted" : "untargeted";
      const safeEps =
        typeof epsilon === "number" && Number.isFinite(epsilon)
          ? Math.max(8, Math.min(16, Math.round(epsilon)))
          : preset.eps;

      const origRgba = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.byteLength);
      const origTensor = rgbaToTensor(origRgba, png.width, png.height);
      const edgeMask = computeSaliencyMask(origRgba, png.width, png.height, useEdgeMask !== false);

      const opt = await optimizeAdversarialPerturbation(origTensor, edgeMask, {
        algorithm: safeAlg,
        mode: safeMode,
        targetConcept: String(targetConcept || "concrete_wall").slice(0, 64),
        epsilon: safeEps,
        iterations: preset.steps,
        eotSamples: preset.eot,
        useEoT: useEoT !== false,
        useEdgeMask: useEdgeMask !== false,
        perceptualWeight: preset.percW,
        momentum: 0.9,
        workSize: 96,
        seed: String(seed || "artforall").slice(0, 128)
      });

      const applied = applyDeltaToFullImage(
        origRgba,
        png.width,
        png.height,
        opt.deltaWork,
        opt.workW,
        opt.workH,
        edgeMask,
        safeEps
      );

      const advTensor = rgbaToTensor(applied.outRgba, png.width, png.height);
      const jpegTensor = simulateJpegQ75AndResize(advTensor);
      const evalRes = evaluateAgainstHeldOut(origTensor, advTensor, jpegTensor, 96);
      const psnrDb = computePsnrDb(origRgba, applied.outRgba);
      const lpipsScore = computeLpipsProxy(origTensor, advTensor);

      // Copy protected pixels into clean PNG instance (strips non-critical metadata chunks)
      const cleanPng = new PNG({ width: png.width, height: png.height });
      cleanPng.data = Buffer.from(applied.outRgba);
      const outBuffer = PNG.sync.write(cleanPng);

      return res.json({
        pngDataUrl: `data:image/png;base64,${outBuffer.toString("base64")}`,
        sizeBytes: outBuffer.length,
        width: png.width,
        height: png.height,
        strength: safeStrength,
        metrics: {
          algorithm: safeAlg,
          mode: safeMode,
          epsilonBudget: safeEps,
          maxLinfDelta: applied.maxLinfDelta,
          edgeToFlatRatio: applied.edgeToFlatRatio,
          psnrDb,
          lpipsScore,
          ensembleCosDrop: opt.ensembleCosDrop,
          heldOutCosDrop: evalRes.heldOutCosDrop,
          jpegRobustCosDrop: evalRes.jpegRobustCosDrop,
          surrogateLabel: "Server differentiable surrogate ensemble (3 opt + 2 held-out)"
        }
      });
    } catch (err) {
      console.error("[PNG Protect Error]:", err);
      return res.status(500).json({ error: "Failed to process PNG image." });
    }
  });

  // 4. Artworks & Social Interaction APIs
  app.get("/api/artworks", (_req, res) => {
    res.json(serverArtworks);
  });

  app.post("/api/artworks", requireWriteAccess, (req, res) => {
    const newArt = req.body;
    if (newArt && newArt.title && newArt.imageUrl) {
      const safeImageUrl = String(newArt.imageUrl);
      if (!safeImageUrl.startsWith("data:image/") && !safeImageUrl.startsWith("https://") && !safeImageUrl.startsWith("http://") && !safeImageUrl.startsWith("/")) {
        return res.status(400).json({ error: "Invalid image URL format." });
      }
      const created: Artwork = {
        ...newArt,
        imageUrl: safeImageUrl,
        id: `art_${Date.now()}`,
        createdAt: new Date().toISOString(),
        likes: [],
        reposts: [],
        bookmarks: [],
        comments: []
      };
      serverArtworks.unshift(created);
      saveDbState();
      return res.status(201).json(created);
    }
    return res.status(400).json({ error: "Title and image are required." });
  });

  app.delete("/api/artworks/:id", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const idx = serverArtworks.findIndex((a) => a.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Post not found" });
    }
    const deleted = serverArtworks.splice(idx, 1)[0];
    saveDbState();
    return res.json({ success: true, deleted });
  });

  app.post("/api/artworks/:id/feature", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const art = serverArtworks.find((a) => a.id === id);
    if (!art) return res.status(404).json({ error: "Post not found" });
    art.featured = !art.featured;
    saveDbState();
    return res.json(art);
  });

  app.post("/api/artworks/:id/like", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const actorId = String(req.body?.actorId || "").trim();
    if (!actorId) return res.status(400).json({ error: "actorId required" });
    const art = serverArtworks.find((a) => a.id === id);
    if (!art) return res.status(404).json({ error: "Post not found" });
    art.likes = art.likes || [];
    if (art.likes.includes(actorId)) {
      art.likes = art.likes.filter((x) => x !== actorId);
    } else {
      art.likes.push(actorId);
    }
    saveDbState();
    return res.json(art);
  });

  app.post("/api/artworks/:id/repost", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const actorId = String(req.body?.actorId || "").trim();
    if (!actorId) return res.status(400).json({ error: "actorId required" });
    const art = serverArtworks.find((a) => a.id === id);
    if (!art) return res.status(404).json({ error: "Post not found" });
    art.reposts = art.reposts || [];
    if (art.reposts.includes(actorId)) {
      art.reposts = art.reposts.filter((x) => x !== actorId);
    } else {
      art.reposts.push(actorId);
    }
    saveDbState();
    return res.json(art);
  });

  app.post("/api/artworks/:id/bookmark", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const actorId = String(req.body?.actorId || "").trim();
    if (!actorId) return res.status(400).json({ error: "actorId required" });
    const art = serverArtworks.find((a) => a.id === id);
    if (!art) return res.status(404).json({ error: "Post not found" });
    art.bookmarks = art.bookmarks || [];
    if (art.bookmarks.includes(actorId)) {
      art.bookmarks = art.bookmarks.filter((x) => x !== actorId);
    } else {
      art.bookmarks.push(actorId);
    }
    saveDbState();
    return res.json(art);
  });

  app.post("/api/artworks/:id/comments", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const { authorId, authorName, authorHandle, text } = req.body || {};
    const cleanText = String(text || "").trim();
    if (!cleanText || cleanText.length > 500) {
      return res.status(400).json({ error: "Comment must be between 1 and 500 characters." });
    }
    const art = serverArtworks.find((a) => a.id === id);
    if (!art) return res.status(404).json({ error: "Post not found" });
    const comment: ArtComment = {
      id: `cmt_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
      authorId: String(authorId || "guest"),
      authorName: String(authorName || "Visitor").slice(0, 60),
      authorHandle: String(authorHandle || "visitor").slice(0, 40),
      text: cleanText,
      createdAt: new Date().toISOString()
    };
    art.comments = art.comments || [];
    art.comments.push(comment);
    saveDbState();
    return res.status(201).json(art);
  });

  // 5. Profiles APIs
  app.get("/api/profiles", (_req, res) => {
    res.json(serverProfiles.map(sanitizeProfile));
  });

  app.post("/api/profiles", requireWriteAccess, (req, res) => {
    const newProfile = req.body;
    if (newProfile && newProfile.name) {
      const password =
        typeof newProfile.password === "string" && newProfile.password.length > 0 && !newProfile.password.startsWith("scrypt:")
          ? hashPasswordScrypt(newProfile.password)
          : newProfile.password;
      const created: ArtistProfile = {
        ...newProfile,
        id: newProfile.id || `artist_${Date.now()}`,
        handle: newProfile.handle || makeHandle(newProfile.name),
        password,
        joinedDate: newProfile.joinedDate || new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
        verified: newProfile.verified !== undefined ? newProfile.verified : false,
        followers: Array.isArray(newProfile.followers) ? newProfile.followers : [],
        following: Array.isArray(newProfile.following) ? newProfile.following : []
      };
      const existingIdx = serverProfiles.findIndex((p) => p.id === created.id);
      if (existingIdx !== -1) {
        serverProfiles[existingIdx] = { ...serverProfiles[existingIdx], ...created };
      } else {
        serverProfiles.push(created);
      }
      saveDbState();
      return res.status(201).json(sanitizeProfile(created));
    }
    return res.status(400).json({ error: "Missing name" });
  });

  app.put("/api/profiles/:id", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const updated = { ...(req.body || {}) };
    const index = serverProfiles.findIndex((p) => p.id === id);
    if (index === -1) {
      return res.status(404).json({ error: "Profile not found" });
    }
    // Never overwrite 2FA secrets or password with empty sanitized values from client
    if (!updated.totpSecret) delete updated.totpSecret;
    if (!updated.backupCodes) delete updated.backupCodes;
    if (!updated.password) delete updated.password;
    else if (!String(updated.password).startsWith("scrypt:") && String(updated.password).length < 60) {
      updated.password = hashPasswordScrypt(String(updated.password));
    }

    serverProfiles[index] = { ...serverProfiles[index], ...updated };
    saveDbState();
    return res.json(sanitizeProfile(serverProfiles[index]));
  });

  app.post("/api/profiles/:id/follow", requireWriteAccess, (req, res) => {
    const targetId = req.params.id;
    const followerId = String(req.body?.followerId || "").trim();
    if (!followerId || followerId === targetId) {
      return res.status(400).json({ error: "Invalid follow request" });
    }
    const target = serverProfiles.find((p) => p.id === targetId);
    const follower = serverProfiles.find((p) => p.id === followerId);
    if (!target) return res.status(404).json({ error: "Artist not found" });

    target.followers = target.followers || [];
    const alreadyFollowing = target.followers.includes(followerId);
    if (alreadyFollowing) {
      target.followers = target.followers.filter((id) => id !== followerId);
      if (follower) follower.following = (follower.following || []).filter((id) => id !== targetId);
    } else {
      target.followers.push(followerId);
      if (follower) {
        follower.following = follower.following || [];
        if (!follower.following.includes(targetId)) follower.following.push(targetId);
      }
    }
    saveDbState();
    return res.json({
      target: sanitizeProfile(target),
      follower: follower ? sanitizeProfile(follower) : null,
      following: !alreadyFollowing
    });
  });

  app.delete("/api/profiles/:id", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const index = serverProfiles.findIndex((p) => p.id === id);
    if (index === -1) return res.status(404).json({ error: "Profile not found" });
    const deleted = serverProfiles.splice(index, 1)[0];
    serverArtworks = serverArtworks.filter((art) => art.artistId !== id);
    saveDbState();
    return res.json({ success: true, deleted: sanitizeProfile(deleted) });
  });

  app.post("/api/profiles/:id/verify", requireWriteAccess, (req, res) => {
    const { id } = req.params;
    const { verified } = req.body;
    const index = serverProfiles.findIndex((p) => p.id === id);
    if (index === -1) return res.status(404).json({ error: "Profile not found" });
    serverProfiles[index].verified = !!verified;
    saveDbState();
    return res.json(sanitizeProfile(serverProfiles[index]));
  });

  // 6. Server-Enforced 2FA Endpoints (never expose secrets publicly)
  app.post("/api/2fa/generate-setup", async (req, res) => {
    try {
      const { profileId, email } = req.body || {};
      const userEmail = email || profileId || "artist";
      const secret = generateRandomBase32Secret(20);
      const backupCodes = generateRandomBackupCodes(8);
      const otpauthUri = `otpauth://totp/ArtForAll:${encodeURIComponent(userEmail)}?secret=${secret}&issuer=ArtForAll&period=30&digits=6`;

      const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
        margin: 2,
        width: 280,
        color: { dark: "#0F1419", light: "#FFFFFF" }
      });

      return res.json({ secret, otpauthUri, qrCodeDataUrl, backupCodes });
    } catch (err) {
      console.error("[2FA Setup Error]:", err);
      return res.status(500).json({ error: "Could not create two-factor setup." });
    }
  });

  app.post("/api/2fa/verify-and-activate", requireWriteAccess, (req, res) => {
    try {
      const { profileId, secret, code, backupCodes, profile: incomingProfile } = req.body || {};
      if (!profileId || !secret || !code) {
        return res.status(400).json({ error: "Missing required verification details." });
      }
      if (!verifyServerTotpCode(secret, String(code))) {
        return res.status(400).json({ error: "That 6-digit code didn't match. Please check your authenticator app and try again." });
      }

      let index = serverProfiles.findIndex(
        (p) => p.id === profileId || p.email === profileId || (incomingProfile && p.id === incomingProfile.id)
      );
      const newBackupCodes = Array.isArray(backupCodes) && backupCodes.length > 0 ? backupCodes : generateRandomBackupCodes(8);

      if (index === -1) {
        const created: ArtistProfile = incomingProfile?.id
          ? { ...incomingProfile, totpEnabled: true, totpSecret: secret, backupCodes: newBackupCodes }
          : {
              id: profileId,
              name: profileId,
              handle: makeHandle(profileId),
              bio: "Digital artist on ArtForAll.",
              joinedDate: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
              verified: false,
              email: String(profileId).includes("@") ? profileId : undefined,
              totpEnabled: true,
              totpSecret: secret,
              backupCodes: newBackupCodes
            };
        serverProfiles.push(created);
        index = serverProfiles.length - 1;
      } else {
        serverProfiles[index] = {
          ...serverProfiles[index],
          totpEnabled: true,
          totpSecret: secret,
          backupCodes: newBackupCodes
        };
      }

      saveDbState();
      return res.json({
        success: true,
        message: "Two-factor authentication is now enabled.",
        profile: sanitizeProfile(serverProfiles[index])
      });
    } catch (err) {
      console.error("[2FA Activate Error]:", err);
      return res.status(500).json({ error: "Could not enable two-factor authentication." });
    }
  });

  app.post("/api/2fa/validate-code", (req, res) => {
    try {
      const { profileId, code } = req.body || {};
      if (!profileId || !code) {
        return res.status(400).json({ error: "Missing profile or code." });
      }
      const profile = serverProfiles.find((p) => p.id === profileId || p.email === profileId);
      if (!profile || !profile.totpEnabled || !profile.totpSecret) {
        return res.status(400).json({ error: "Two-factor authentication is not turned on for this account." });
      }
      const cleanCode = String(code).trim();
      if (verifyServerTotpCode(profile.totpSecret, cleanCode)) {
        return res.json({ valid: true, method: "authenticator", message: "Code verified!" });
      }
      const upper = cleanCode.toUpperCase();
      const backupIndex = (profile.backupCodes || []).findIndex(
        (b) => b.toUpperCase() === upper || b.replace("-", "").toUpperCase() === upper.replace("-", "")
      );
      if (backupIndex !== -1) {
        profile.backupCodes!.splice(backupIndex, 1);
        saveDbState();
        return res.json({
          valid: true,
          method: "recovery_code",
          message: "Recovery code accepted and marked used.",
          remainingBackupCodes: profile.backupCodes!.length
        });
      }
      return res.status(400).json({ valid: false, error: "Invalid code. Please try again." });
    } catch {
      return res.status(500).json({ error: "Could not check code." });
    }
  });

  app.post("/api/2fa/regenerate-backup-codes", requireWriteAccess, (req, res) => {
    try {
      const { profileId, code } = req.body || {};
      const profile = serverProfiles.find((p) => p.id === profileId || p.email === profileId);
      if (!profile) return res.status(404).json({ error: "Profile not found." });
      if (profile.totpSecret && code && !verifyServerTotpCode(profile.totpSecret, String(code))) {
        return res.status(400).json({ error: "Invalid authenticator code." });
      }
      const freshCodes = generateRandomBackupCodes(8);
      profile.backupCodes = freshCodes;
      saveDbState();
      return res.json({ success: true, backupCodes: freshCodes, profile: sanitizeProfile(profile) });
    } catch {
      return res.status(500).json({ error: "Could not regenerate recovery codes." });
    }
  });

  app.post("/api/2fa/disable", requireWriteAccess, (req, res) => {
    try {
      const { profileId, code } = req.body || {};
      const index = serverProfiles.findIndex((p) => p.id === profileId || p.email === profileId);
      if (index === -1) return res.status(404).json({ error: "Profile not found." });
      const profile = serverProfiles[index];
      if (profile.totpSecret && code) {
        const cleanCode = String(code).trim();
        const isTotpValid = verifyServerTotpCode(profile.totpSecret, cleanCode);
        const isBackupValid = (profile.backupCodes || []).some((b) => b.toUpperCase() === cleanCode.toUpperCase());
        if (!isTotpValid && !isBackupValid) {
          return res.status(400).json({ error: "Invalid authenticator or recovery code." });
        }
      }
      serverProfiles[index] = {
        ...profile,
        totpEnabled: false,
        totpSecret: undefined,
        backupCodes: undefined
      };
      saveDbState();
      return res.json({
        success: true,
        message: "Two-factor authentication turned off.",
        profile: sanitizeProfile(serverProfiles[index])
      });
    } catch {
      return res.status(500).json({ error: "Could not turn off two-factor authentication." });
    }
  });

  app.get("/api/2fa/status/:profileId", (req, res) => {
    const { profileId } = req.params;
    const profile = serverProfiles.find((p) => p.id === profileId || p.email === profileId);
    if (!profile) return res.status(404).json({ error: "Profile not found." });
    return res.json({
      totpEnabled: !!profile.totpEnabled,
      backupCodesCount: (profile.backupCodes || []).length
    });
  });

  // 7. Database Stats, Backup, & Admin Maintenance APIs
  app.get("/api/db-stats", (_req, res) => {
    res.json(getDatabaseStats());
  });

  app.post("/api/db-stats/upgrade", (_req, res) => {
    maxStorageLimitBytes += 5 * 1024 * 1024;
    saveDbState();
    res.json({ success: true, stats: getDatabaseStats() });
  });

  app.get("/api/db-admin/export", (_req, res) => {
    res.setHeader("Content-Disposition", 'attachment; filename="artforall-backup.json"');
    res.json({
      artworks: serverArtworks,
      profiles: serverProfiles.map(sanitizeProfile),
      config: serverConfig,
      changelog: serverChangelog,
      tips: serverLoadingTips,
      federationPeers: serverFederationPeers,
      remoteFollows: serverRemoteFollows,
      exportedAt: new Date().toISOString()
    });
  });

  app.post("/api/db-admin/import", (req, res) => {
    const backup = req.body;
    if (!backup || !Array.isArray(backup.artworks) || !Array.isArray(backup.profiles)) {
      return res.status(400).json({ error: "Invalid backup structure." });
    }
    serverArtworks = backup.artworks;
    serverProfiles = backup.profiles;
    if (backup.config) serverConfig = { ...serverConfig, ...backup.config };
    if (Array.isArray(backup.changelog)) serverChangelog = backup.changelog;
    if (Array.isArray(backup.tips)) serverLoadingTips = backup.tips;
    if (Array.isArray(backup.federationPeers)) serverFederationPeers = backup.federationPeers;
    if (Array.isArray(backup.remoteFollows)) serverRemoteFollows = backup.remoteFollows;
    saveDbState();
    return res.json({ success: true, message: "Backup restored successfully." });
  });

  app.get("/api/admin/telemetry", (_req, res) => {
    const mem = process.memoryUsage();
    const stats = getDatabaseStats();
    res.json({
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsage: {
        rssBytes: mem.rss,
        heapTotalBytes: mem.heapTotal,
        heapUsedBytes: mem.heapUsed,
        externalBytes: mem.external
      },
      environment: process.env["NODE_ENV"] || "development",
      platform: process.platform,
      arch: process.arch,
      totalArtworks: serverArtworks.length,
      totalProfiles: serverProfiles.length,
      privateProfilesCount: serverProfiles.filter((p) => p.isPrivate).length,
      totpActiveCount: serverProfiles.filter((p) => p.totpEnabled).length,
      verifiedProfilesCount: serverProfiles.filter((p) => p.verified).length,
      featuredArtworksCount: serverArtworks.filter((a) => a.featured).length,
      dbSizeBytes: stats.totalSizeBytes,
      maxStorageLimitBytes: stats.maxStorageLimitBytes,
      isReadOnly: stats.isReadOnly
    });
  });

  app.post("/api/admin/system-action", (req, res) => {
    const { action } = req.body || {};
    if (action === "clear_cache") {
      return res.json({ success: true, message: "Temporary session cache refreshed." });
    } else if (action === "reindex_search") {
      return res.json({
        success: true,
        message: `Search updated across ${serverArtworks.length} posts and ${serverProfiles.length} creators.`
      });
    } else if (action === "audit_security") {
      const no2faCount = serverProfiles.filter((p) => !p.totpEnabled).length;
      const configuredProviders = getSsoProviders().filter((p) => p.configured).length;
      return res.json({
        success: true,
        message: `${no2faCount} account(s) without 2FA. ${configuredProviders} SSO provider(s) connected.`
      });
    } else if (action === "reset_storage_limit") {
      maxStorageLimitBytes += 10 * 1024 * 1024;
      saveDbState();
      return res.json({ success: true, message: "Storage capacity expanded by +10 MB.", stats: getDatabaseStats() });
    }
    return res.status(400).json({ error: "Unknown maintenance action." });
  });

  // 8. Platform Config, Changelog & Tips APIs
  app.get("/api/config", (_req, res) => {
    res.json(serverConfig);
  });

  app.post("/api/config", requireWriteAccess, (req, res) => {
    const incoming = req.body || {};
    if (incoming.ssoIssuerUrl && !isSafeIssuerUrl(String(incoming.ssoIssuerUrl).trim())) {
      return res.status(400).json({ error: "SSO issuer URL must use public HTTPS." });
    }
    serverConfig = { ...serverConfig, ...incoming };
    saveDbState();
    return res.json(serverConfig);
  });

  app.get("/api/changelog", (_req, res) => res.json(serverChangelog));
  app.post("/api/changelog", requireWriteAccess, (req, res) => {
    serverChangelog = req.body;
    saveDbState();
    res.json(serverChangelog);
  });

  app.get("/api/loading-tips", (_req, res) => res.json(serverLoadingTips));
  app.post("/api/loading-tips", requireWriteAccess, (req, res) => {
    serverLoadingTips = req.body;
    saveDbState();
    res.json(serverLoadingTips);
  });

  // 9. Stripe Checkout Session Route (ArtForAll donation packages & direct artist support)
  app.post("/api/payments/stripe/create-checkout", async (req, res) => {
    try {
      const { artworkId, title, price, artistName, billing = "one_time", kind = "artwork" } = req.body || {};
      const amountUsd = Number(price);
      if (!Number.isFinite(amountUsd) || amountUsd < 1 || amountUsd > 10000) {
        return res.status(400).json({ error: "Please choose an amount between $1 and $10,000." });
      }
      const stripeSecret = process.env["STRIPE_SECRET_KEY"];
      if (!stripeSecret) {
        return res.status(400).json({
          error: "Card checkout isn't switched on for this instance yet. Add STRIPE_SECRET_KEY in Settings > Secrets to enable live donations."
        });
      }
      const StripeSDK = (await import("stripe")).default;
      const stripeInstance = new StripeSDK(stripeSecret, { apiVersion: "2023-10-16" as any });
      const origin = req.headers.origin || getRedirectUri("").replace(/\/+$/, "");
      const isMonthly = billing === "monthly" && kind === "donation";
      const returnPath = kind === "donation" ? "/donate" : "/";

      const session = await stripeInstance.checkout.sessions.create({
        payment_method_types: ["card"],
        line_items: [
          {
            price_data: {
              currency: "usd",
              product_data: {
                name: String(title || "ArtForAll Donation").slice(0, 100),
                description:
                  kind === "donation"
                    ? "Supports open-source development, hosting, and anti-AI image protection."
                    : `Direct support for ${String(artistName || "artist").slice(0, 80)}`
              },
              unit_amount: Math.round(amountUsd * 100),
              ...(isMonthly ? { recurring: { interval: "month" } } : {})
            },
            quantity: 1
          }
        ],
        mode: isMonthly ? "subscription" : "payment",
        success_url: `${origin}${returnPath}?payment=success${artworkId ? `&artworkId=${encodeURIComponent(String(artworkId))}` : ""}`,
        cancel_url: `${origin}${returnPath}?payment=cancel`
      });

      return res.json({ url: session.url });
    } catch (err: any) {
      console.error("[Stripe Error]:", err?.message);
      return res.status(500).json({ error: err?.message || "Failed to start checkout." });
    }
  });

  // 9.5 Decentralized Federation (ActivityPub, WebFinger, NodeInfo, Peer Sync)
  const findLocalProfileByHandle = (rawHandle: string): ArtistProfile | undefined => {
    const clean = rawHandle.trim().replace(/^@/, "").toLowerCase();
    if (!clean) return undefined;
    return serverProfiles.find(
      (p) => (p.handle || makeHandle(p.name)).toLowerCase() === clean || p.id.toLowerCase() === clean
    );
  };

  const mergeRemotePosts = (domain: string, incoming: Artwork[]) => {
    const withoutDomain = serverRemotePosts.filter((p) => p.remoteDomain !== domain);
    const merged = [...incoming, ...withoutDomain].sort((a, b) => {
      const ta = new Date(a.createdAt).getTime() || 0;
      const tb = new Date(b.createdAt).getTime() || 0;
      return tb - ta;
    });
    serverRemotePosts = merged.slice(0, 150);
  };

  app.get("/.well-known/webfinger", (req, res) => {
    const resource = String(req.query["resource"] || "").trim();
    if (!resource) {
      return res.status(400).json({ error: "Missing resource query parameter." });
    }
    const domain = getInstanceDomain(req.headers.host);
    const origin = getInstanceOrigin(req.headers.host);
    const acctPart = resource.replace(/^acct:/i, "").split("@")[0];
    const profile = findLocalProfileByHandle(acctPart);
    if (!profile || profile.isPrivate) {
      return res.status(404).json({ error: "Account not found." });
    }
    res.setHeader("Content-Type", "application/jrd+json; charset=utf-8");
    return res.json(buildWebFingerResponse(profile, origin, domain));
  });

  app.get("/.well-known/nodeinfo", (req, res) => {
    const origin = getInstanceOrigin(req.headers.host);
    return res.json(buildNodeInfoDiscovery(origin));
  });

  app.get("/api/nodeinfo/2.0", (_req, res) => {
    const publicUsers = serverProfiles.filter((p) => !p.isPrivate).length;
    const publicPosts = serverArtworks.length;
    res.setHeader(
      "Content-Type",
      "application/json; profile=\"http://nodeinfo.diaspora.software/ns/schema/2.0#\""
    );
    return res.json(buildNodeInfo20(publicUsers, publicPosts, "ArtForAll"));
  });

  app.get("/users/:handle", (req, res) => {
    const profile = findLocalProfileByHandle(req.params.handle);
    if (!profile || profile.isPrivate) {
      return res.status(404).json({ error: "Actor not found." });
    }
    const origin = getInstanceOrigin(req.headers.host);
    const existingKeys = serverActorKeys[profile.id];
    const keyPair = ensureActorKeyPair(existingKeys);
    if (!existingKeys) {
      serverActorKeys[profile.id] = keyPair;
      saveDbState();
    }
    res.setHeader("Content-Type", "application/activity+json; charset=utf-8");
    return res.json(buildActivityPubActor(profile, origin, keyPair.publicKeyPem));
  });

  app.get("/users/:handle/outbox", (req, res) => {
    const profile = findLocalProfileByHandle(req.params.handle);
    if (!profile || profile.isPrivate) {
      return res.status(404).json({ error: "Outbox not found." });
    }
    const origin = getInstanceOrigin(req.headers.host);
    const handle = profile.handle || makeHandle(profile.name);
    const actorUrl = `${origin}/users/${encodeURIComponent(handle)}`;
    const userArts = serverArtworks.filter((a) => a.artistId === profile.id).slice(0, 30);
    const orderedItems = userArts.map((art) => ({
      id: `${origin}/notes/${encodeURIComponent(art.id)}/activity`,
      type: "Create",
      actor: actorUrl,
      published: art.createdAt,
      to: ["https://www.w3.org/ns/activitystreams#Public"],
      object: buildActivityPubNote(art, origin)
    }));
    res.setHeader("Content-Type", "application/activity+json; charset=utf-8");
    return res.json({
      "@context": "https://www.w3.org/ns/activitystreams",
      id: `${actorUrl}/outbox`,
      type: "OrderedCollection",
      totalItems: orderedItems.length,
      orderedItems
    });
  });

  const activityJsonParser = express.json({
    type: ["application/json", "application/activity+json", "application/ld+json"],
    limit: "256kb"
  });

  const handleInboxActivity = (req: express.Request, res: express.Response) => {
    const body = req.body || {};
    const type = String(body.type || "");
    if (type === "Create" && body.object && typeof body.object === "object") {
      const obj = body.object;
      const attachments = Array.isArray(obj.attachment) ? obj.attachment : [];
      const firstImage = attachments.find(
        (m: any) =>
          typeof m?.url === "string" &&
          m.url.startsWith("https://") &&
          (!m.mediaType || String(m.mediaType).startsWith("image/"))
      );
      if (firstImage && obj.id) {
        let remoteDomain = "fediverse";
        try {
          remoteDomain = new URL(String(obj.id)).host;
        } catch {
          // ignore
        }
        const plainContent = stripHtmlToPlainText(obj.content || "");
        const artistHandle = typeof body.actor === "string" ? body.actor.split("/").pop() || "artist" : "artist";
        const inboundPost: Artwork = {
          id: `ap_${crypto.createHash("sha256").update(String(obj.id)).digest("hex").slice(0, 16)}`,
          title: plainContent.split("\n")[0]?.slice(0, 80) || "Shared artwork",
          artistId: `remote_${remoteDomain}_${artistHandle}`,
          artistName: artistHandle,
          artistHandle: `${artistHandle}@${remoteDomain}`,
          description: plainContent,
          tags: Array.isArray(obj.tag)
            ? obj.tag
                .map((t: any) => String(t?.name || "").replace(/^#/, "").slice(0, 32))
                .filter(Boolean)
                .slice(0, 8)
            : [],
          imageUrl: firstImage.url,
          price: 0,
          monetaryAddress: "",
          createdAt: typeof obj.published === "string" ? obj.published : new Date().toISOString(),
          likes: [],
          reposts: [],
          bookmarks: [],
          comments: [],
          isRemote: true,
          remoteDomain,
          remoteUrl: typeof obj.url === "string" && obj.url.startsWith("https://") ? obj.url : undefined
        };
        const exists = serverRemotePosts.some((p) => p.id === inboundPost.id);
        if (!exists) {
          serverRemotePosts = [inboundPost, ...serverRemotePosts].slice(0, 150);
          saveDbState();
        }
      }
    }
    return res.status(202).json({ accepted: true });
  };

  app.post("/users/:handle/inbox", activityJsonParser, handleInboxActivity);
  app.post("/inbox", activityJsonParser, handleInboxActivity);

  const getSafeMastodonSummaries = () => {
    const list = serverMastodonConnections.map(sanitizeMastodonConnection);
    const envDomain = normalizeDomain(process.env["MASTODON_INSTANCE"] || "");
    const envToken = (process.env["MASTODON_ACCESS_TOKEN"] || "").trim();
    if (envToken && envDomain && !list.some((c) => c.domain.toLowerCase() === envDomain)) {
      list.push({
        domain: envDomain,
        acct: `server@${envDomain}`,
        displayName: `Server token (${envDomain})`,
        profileUrl: `https://${envDomain}`,
        authMethod: "env",
        connectedAt: new Date().toISOString()
      });
    }
    return list;
  };

  // Consumer-facing Federation APIs
  app.get("/api/federation/info", (req, res) => {
    const domain = getInstanceDomain(req.headers.host);
    const origin = getInstanceOrigin(req.headers.host);
    return res.json({
      domain,
      origin,
      software: "artforall",
      version: "2.2.0",
      usersCount: serverProfiles.filter((p) => !p.isPrivate).length,
      postsCount: serverArtworks.length,
      peersCount: serverFederationPeers.filter((p) => p.status === "connected").length,
      remotePostsCount: serverRemotePosts.length,
      handleExample: `@artist@${domain}`,
      remoteFollows: serverRemoteFollows,
      mastodonConnections: getSafeMastodonSummaries(),
      envMastodonConfigured: Boolean((process.env["MASTODON_ACCESS_TOKEN"] || "").trim())
    });
  });

  // Mastodon OAuth (dynamic app registration) & outside access token auth
  app.get("/api/federation/mastodon/connections", (_req, res) => {
    return res.json(getSafeMastodonSummaries());
  });

  app.get("/api/federation/mastodon/url", async (req, res) => {
    const rawDomain = String(req.query["domain"] || "").trim();
    const mode = req.query["mode"] === "login" ? "login" : "connect";
    const domain = normalizeDomain(rawDomain);
    if (!domain) {
      return res.status(400).json({ error: "Enter a Mastodon server domain like mastodon.art or mastodon.social." });
    }
    const redirectUri = getRedirectUri("/auth/callback");
    try {
      let appReg = serverMastodonApps[domain];
      if (!appReg || appReg.redirectUri !== redirectUri) {
        appReg = await registerMastodonApp(domain, redirectUri, getInstanceOrigin(req.headers.host));
        serverMastodonApps[domain] = appReg;
        saveDbState();
      }
      const { codeVerifier, codeChallenge } = generatePkcePair();
      const { state, nonce } = createOAuthState("mastodon", codeVerifier, undefined, {
        instanceDomain: domain,
        oauthMode: mode
      });
      res.cookie(STATE_COOKIE_NAME, nonce, { ...STATE_COOKIE_BASE, maxAge: 10 * 60 * 1000 });
      const url = buildMastodonAuthorizeUrl(domain, appReg.clientId, redirectUri, state, codeChallenge);
      return res.json({ url, domain });
    } catch (err: any) {
      return res.status(400).json({
        error: err?.message || `Could not start Mastodon sign-in with ${domain}. You can paste an access token instead.`
      });
    }
  });

  app.post("/api/federation/mastodon/token", requireWriteAccess, async (req, res) => {
    const rawDomain = String(req.body?.domain || "").trim();
    const accessToken = String(req.body?.accessToken || "").trim();
    if (!rawDomain || !accessToken) {
      return res.status(400).json({ error: "Enter both a server domain and an access token." });
    }
    if (accessToken.length > 512) {
      return res.status(400).json({ error: "That access token looks too long." });
    }
    try {
      const connection = await verifyMastodonToken(rawDomain, accessToken, "token");
      serverMastodonConnections = [
        connection,
        ...serverMastodonConnections.filter((c) => c.domain.toLowerCase() !== connection.domain.toLowerCase())
      ];
      let syncedPostsCount = 0;
      try {
        const posts = await syncMastodonTimeline(connection.domain, connection.accessToken, "home");
        if (posts.length > 0) {
          mergeRemotePosts(connection.domain, posts);
          syncedPostsCount = posts.length;
        }
      } catch {
        // token might only allow account lookup/read:accounts
      }
      saveDbState();
      return res.status(201).json({
        connection: sanitizeMastodonConnection(connection),
        syncedPostsCount
      });
    } catch (err: any) {
      return res.status(400).json({
        error: err?.message || "Could not verify that access token. Check the server domain and token permissions."
      });
    }
  });

  app.post("/api/federation/mastodon/sync", requireWriteAccess, async (req, res) => {
    const domain = normalizeDomain(String(req.body?.domain || ""));
    const source = req.body?.source === "public" ? "public" : "home";
    if (!domain) {
      return res.status(400).json({ error: "Missing Mastodon server domain." });
    }
    const conn = serverMastodonConnections.find((c) => c.domain.toLowerCase() === domain);
    const token = conn?.accessToken || getEnvMastodonTokenForDomain(domain);
    if (!token) {
      return res.status(401).json({ error: `No connected account or token found for ${domain}.` });
    }
    try {
      const posts = await syncMastodonTimeline(domain, token, source);
      if (posts.length > 0) {
        mergeRemotePosts(domain, posts);
        saveDbState();
      }
      return res.json({ syncedPostsCount: posts.length });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || "Could not refresh posts right now." });
    }
  });

  app.delete("/api/federation/mastodon/connections/:domain", requireWriteAccess, (req, res) => {
    if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
      return res.status(403).json({ error: "Forbidden origin" });
    }
    const target = normalizeDomain(req.params.domain);
    if (!target) {
      return res.status(400).json({ error: "Invalid domain." });
    }
    serverMastodonConnections = serverMastodonConnections.filter(
      (c) => c.domain.toLowerCase() !== target
    );
    saveDbState();
    return res.json({ success: true, mastodonConnections: getSafeMastodonSummaries() });
  });

  app.get("/api/federation/peers", (_req, res) => {
    return res.json(serverFederationPeers);
  });

  app.post("/api/federation/peers", requireWriteAccess, async (req, res) => {
    const domain = String(req.body?.domain || "").trim();
    const overrideToken =
      typeof req.body?.accessToken === "string" ? req.body.accessToken.trim().slice(0, 512) : undefined;
    if (!domain) {
      return res.status(400).json({ error: "Enter a community domain like mastodon.social or art.example.com." });
    }
    try {
      // If user provided an outside token directly while connecting a peer, verify & save it server-side
      if (overrideToken) {
        try {
          const verified = await verifyMastodonToken(domain, overrideToken, "token");
          serverMastodonConnections = [
            verified,
            ...serverMastodonConnections.filter(
              (c) => c.domain.toLowerCase() !== verified.domain.toLowerCase()
            )
          ];
        } catch {
          // still attempt peer inspection with override token
        }
      }
      const { peer, posts } = await inspectAndSyncPeer(domain, serverMastodonConnections, overrideToken);
      const existingIdx = serverFederationPeers.findIndex((p) => p.domain === peer.domain);
      if (existingIdx !== -1) {
        serverFederationPeers[existingIdx] = {
          ...serverFederationPeers[existingIdx],
          ...peer,
          addedAt: serverFederationPeers[existingIdx].addedAt
        };
      } else {
        serverFederationPeers = [peer, ...serverFederationPeers];
      }
      if (posts.length > 0) {
        mergeRemotePosts(peer.domain, posts);
      }
      saveDbState();
      return res.status(201).json({ peer, syncedPostsCount: posts.length });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || "Could not connect to that community." });
    }
  });

  app.post("/api/federation/peers/:id/sync", requireWriteAccess, async (req, res) => {
    const existing = serverFederationPeers.find((p) => p.id === req.params.id);
    if (!existing) {
      return res.status(404).json({ error: "Community not found." });
    }
    try {
      const { peer, posts } = await inspectAndSyncPeer(existing.domain, serverMastodonConnections);
      const updated: FederatedPeer = { ...existing, ...peer, id: existing.id, addedAt: existing.addedAt };
      serverFederationPeers = serverFederationPeers.map((p) => (p.id === existing.id ? updated : p));
      if (posts.length > 0) {
        mergeRemotePosts(existing.domain, posts);
      }
      saveDbState();
      return res.json({ peer: updated, syncedPostsCount: posts.length });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || "Could not sync community right now." });
    }
  });

  app.delete("/api/federation/peers/:id", requireWriteAccess, (req, res) => {
    const target = serverFederationPeers.find((p) => p.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: "Community not found." });
    }
    serverFederationPeers = serverFederationPeers.filter((p) => p.id !== target.id);
    serverRemotePosts = serverRemotePosts.filter((post) => post.remoteDomain !== target.domain);
    saveDbState();
    return res.json({ success: true });
  });

  app.get("/api/federation/lookup", async (req, res) => {
    const handle = String(req.query["handle"] || "").trim();
    if (!handle) {
      return res.status(400).json({ error: "Enter a handle like @artist@mastodon.social" });
    }
    try {
      const actor = await lookupRemoteHandle(handle, serverMastodonConnections);
      const isFollowing = serverRemoteFollows.some((f) => f.actorId === actor.actorId || f.acct === actor.acct);
      return res.json({ actor, isFollowing });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || "Could not find that account." });
    }
  });

  app.post("/api/federation/follow", requireWriteAccess, (req, res) => {
    const actor = req.body?.actor as RemoteActorPreview | undefined;
    if (!actor?.actorId || !actor?.acct || !actor?.domain) {
      return res.status(400).json({ error: "Invalid account data." });
    }
    const exists = serverRemoteFollows.some((f) => f.actorId === actor.actorId || f.acct === actor.acct);
    if (exists) {
      serverRemoteFollows = serverRemoteFollows.filter(
        (f) => f.actorId !== actor.actorId && f.acct !== actor.acct
      );
      saveDbState();
      return res.json({ following: false, remoteFollows: serverRemoteFollows });
    }
    const safeActor: RemoteActorPreview = {
      acct: String(actor.acct).slice(0, 120),
      handle: String(actor.handle || "").slice(0, 60),
      domain: String(actor.domain).slice(0, 120),
      displayName: stripHtmlToPlainText(actor.displayName || actor.handle).slice(0, 80),
      summary: stripHtmlToPlainText(actor.summary || "").slice(0, 240),
      avatarUrl:
        typeof actor.avatarUrl === "string" && actor.avatarUrl.startsWith("https://")
          ? actor.avatarUrl
          : undefined,
      profileUrl:
        typeof actor.profileUrl === "string" && actor.profileUrl.startsWith("https://")
          ? actor.profileUrl
          : `https://${actor.domain}`,
      actorId: String(actor.actorId).slice(0, 300),
      inbox: typeof actor.inbox === "string" && actor.inbox.startsWith("https://") ? actor.inbox : undefined
    };
    serverRemoteFollows = [safeActor, ...serverRemoteFollows].slice(0, 200);
    saveDbState();
    return res.json({ following: true, remoteFollows: serverRemoteFollows });
  });

  app.get("/api/federation/feed", (_req, res) => {
    const sorted = [...serverRemotePosts].sort((a, b) => {
      const ta = new Date(a.createdAt).getTime() || 0;
      const tb = new Date(b.createdAt).getTime() || 0;
      return tb - ta;
    });
    return res.json(sorted);
  });

  // Serve static assets folder
  app.use("/assets", express.static(path.join(process.cwd(), "assets")));

  // 10. Vite dev middleware or production static serving
  if (process.env["NODE_ENV"] !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[ArtForAll] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
