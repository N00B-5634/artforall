/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from "node:crypto";

export type SsoProviderId = "google" | "github" | "discord" | "custom_oidc" | "mastodon";

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  provider: SsoProviderId;
  nonceHash: string;
  codeVerifier?: string;
  issuerUrl?: string;
  instanceDomain?: string;
  oauthMode?: "login" | "connect";
  expiresAt: number;
}

export interface ServerSessionEntry {
  profileId: string;
  provider: string;
  email?: string;
  name: string;
  role: "admin" | "artist";
  accessToken?: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __afaOauthPendingStates?: Map<string, PendingStateEntry>;
  __afaOauthSessions?: Map<string, ServerSessionEntry>;
};

const pendingStates = (globalStore.__afaOauthPendingStates ??= new Map());
const sessions = (globalStore.__afaOauthSessions ??= new Map());

export const STATE_COOKIE_NAME = "oauth_state_nonce";
export const SESSION_COOKIE_NAME = "oauth_session";

export function getAppUrl(): string {
  const raw = process.env["APP_URL"] || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  return originHeader === getExpectedOrigin();
}

export function getRedirectUri(callbackPath = "/auth/callback"): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function createOAuthState(
  provider: SsoProviderId,
  codeVerifier?: string,
  issuerUrl?: string,
  extra?: { instanceDomain?: string; oauthMode?: "login" | "connect" }
): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString("hex");
  const nonce = crypto.randomBytes(32).toString("hex");
  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    issuerUrl,
    instanceDomain: extra?.instanceDomain,
    oauthMode: extra?.oauthMode,
    expiresAt: now + STATE_TTL_MS
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): PendingStateEntry | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, "utf8");
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), "utf8");
  const match =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return match ? entry : null;
}

export function saveServerSession(
  sessionId: string,
  data: Omit<ServerSessionEntry, "expiresAt">
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, { ...data, expiresAt: now + SESSION_TTL_MS });
}

export function getServerSession(sessionId: string | undefined): ServerSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteServerSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

/**
 * Validates that a custom SSO/OIDC issuer URL uses HTTPS and does not target
 * loopback, link-local, or private RFC 1918 network ranges.
 */
export function isSafeIssuerUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (!storedHash || !password) return false;
  if (storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 3) return false;
    const [, salt, hex] = parts;
    const expected = Buffer.from(hex, "hex");
    const actual = crypto.scryptSync(password, salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  // Legacy SHA-256 client hash fallback (from older accounts)
  const expectedLegacy = Buffer.from(storedHash, "utf8");
  const actualLegacy = Buffer.from(
    crypto.createHash("sha256").update(password + "_afa_salt_v1").digest("hex"),
    "utf8"
  );
  return (
    expectedLegacy.length === actualLegacy.length &&
    crypto.timingSafeEqual(expectedLegacy, actualLegacy)
  );
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: "OAUTH_AUTH_SUCCESS" }
    : { type: "OAUTH_AUTH_ERROR", error: errorMessage || "Sign-in failed" };
  const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c");
  const statusText = success
    ? "Signed in! This window will close automatically."
    : "Sign-in did not complete. You can close this window and try again.";

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>ArtForAll Sign-In</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }
      p { font-size: 14px; font-weight: 500; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
