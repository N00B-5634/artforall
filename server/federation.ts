/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from "node:crypto";
import { Artwork, ArtistProfile } from "../src/types";
import { isSafeIssuerUrl } from "./oauthHelpers";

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

export interface ActorKeyPair {
  publicKeyPem: string;
  privateKeyPem: string;
}

export interface MastodonAppRegistration {
  domain: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  createdAt: string;
}

export interface MastodonConnection {
  domain: string;
  acct: string;
  displayName: string;
  avatarUrl?: string;
  profileUrl: string;
  accessToken: string;
  authMethod: "oauth" | "token" | "env";
  connectedAt: string;
  scopes?: string;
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

export function sanitizeMastodonConnection(conn: MastodonConnection): MastodonConnectionSummary {
  return {
    domain: conn.domain,
    acct: conn.acct,
    displayName: conn.displayName,
    avatarUrl: conn.avatarUrl,
    profileUrl: conn.profileUrl,
    authMethod: conn.authMethod,
    connectedAt: conn.connectedAt,
    scopes: conn.scopes
  };
}

class HttpStatusError extends Error {
  status: number;
  constructor(status: number, message?: string) {
    super(message || `Remote server returned ${status}`);
    this.status = status;
  }
}

export const MASTODON_OAUTH_SCOPE = "read:accounts read:search read:statuses";

const FETCH_TIMEOUT_MS = 7000;

/**
 * Strips HTML tags and decodes common entities from remote ActivityPub text
 * so remote posts are always stored and rendered as safe plain text.
 */
export function stripHtmlToPlainText(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim()
    .slice(0, 1200);
}

export function normalizeDomain(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^@/, "");
  if (!trimmed || trimmed.length > 253) return null;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(trimmed)) return null;
  if (trimmed === "localhost" || trimmed.endsWith(".local") || trimmed.endsWith(".internal")) return null;
  return trimmed;
}

export function getInstanceDomain(fallbackHost?: string): string {
  const configured = process.env["APP_URL"] || process.env["HOST_URL"];
  if (configured) {
    try {
      return new URL(configured).host;
    } catch {
      // ignore
    }
  }
  return fallbackHost || "localhost:3000";
}

export function getInstanceOrigin(fallbackHost?: string): string {
  const configured = process.env["APP_URL"] || process.env["HOST_URL"];
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // ignore
    }
  }
  const host = fallbackHost || "localhost:3000";
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

export function ensureActorKeyPair(existing?: ActorKeyPair): ActorKeyPair {
  if (existing?.publicKeyPem && existing?.privateKeyPem) return existing;
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" }
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

export function buildWebFingerResponse(profile: ArtistProfile, origin: string, domain: string) {
  const handle = profile.handle || profile.name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "artist";
  const actorUrl = `${origin}/users/${encodeURIComponent(handle)}`;
  return {
    subject: `acct:${handle}@${domain}`,
    aliases: [actorUrl, `${origin}/artists/${encodeURIComponent(profile.id)}`],
    links: [
      {
        rel: "self",
        type: "application/activity+json",
        href: actorUrl
      },
      {
        rel: "http://webfinger.net/rel/profile-page",
        type: "text/html",
        href: `${origin}/artists/${encodeURIComponent(profile.id)}`
      }
    ]
  };
}

export function buildNodeInfoDiscovery(origin: string) {
  return {
    links: [
      {
        rel: "http://nodeinfo.diaspora.software/ns/schema/2.0",
        href: `${origin}/api/nodeinfo/2.0`
      }
    ]
  };
}

export function buildNodeInfo20(usersCount: number, postsCount: number, instanceName = "ArtForAll") {
  return {
    version: "2.0",
    software: {
      name: "artforall",
      version: "2.2.0"
    },
    protocols: ["activitypub"],
    services: { inbound: [], outbound: [] },
    openRegistrations: true,
    usage: {
      users: {
        total: usersCount,
        activeMonth: usersCount,
        activeHalfyear: usersCount
      },
      localPosts: postsCount
    },
    metadata: {
      nodeName: instanceName,
      nodeDescription: "Open-source social art platform with built-in anti-AI protection and open federation."
    }
  };
}

export function buildActivityPubActor(
  profile: ArtistProfile,
  origin: string,
  publicKeyPem: string
) {
  const handle = profile.handle || profile.name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "artist";
  const actorUrl = `${origin}/users/${encodeURIComponent(handle)}`;
  return {
    "@context": [
      "https://www.w3.org/ns/activitystreams",
      "https://w3id.org/security/v1"
    ],
    id: actorUrl,
    type: "Person",
    preferredUsername: handle,
    name: profile.name,
    summary: stripHtmlToPlainText(profile.bio || "Sharing protected art on ArtForAll."),
    url: `${origin}/artists/${encodeURIComponent(profile.id)}`,
    inbox: `${actorUrl}/inbox`,
    outbox: `${actorUrl}/outbox`,
    followers: `${actorUrl}/followers`,
    following: `${actorUrl}/following`,
    manuallyApprovesFollowers: Boolean(profile.isPrivate),
    published: profile.joinedDate,
    ...(profile.avatarUrl
      ? {
          icon: {
            type: "Image",
            mediaType: "image/png",
            url: profile.avatarUrl
          }
        }
      : {}),
    publicKey: {
      id: `${actorUrl}#main-key`,
      owner: actorUrl,
      publicKeyPem
    }
  };
}

export function buildActivityPubNote(art: Artwork, origin: string) {
  const handle = art.artistHandle || art.artistName.toLowerCase().replace(/[^a-z0-9_]/g, "") || "artist";
  const actorUrl = `${origin}/users/${encodeURIComponent(handle)}`;
  const noteId = `${origin}/notes/${encodeURIComponent(art.id)}`;
  const safeImageUrl =
    art.imageUrl.startsWith("http://") || art.imageUrl.startsWith("https://")
      ? art.imageUrl
      : undefined;

  return {
    id: noteId,
    type: "Note",
    attributedTo: actorUrl,
    published: art.createdAt,
    url: `${origin}/artists/${encodeURIComponent(art.artistId)}`,
    to: ["https://www.w3.org/ns/activitystreams#Public"],
    content: `${art.title}${art.description ? `\n\n${art.description}` : ""}`,
    tag: (art.tags || []).map((t) => ({
      type: "Hashtag",
      href: `${origin}/search?q=${encodeURIComponent(t)}`,
      name: `#${t}`
    })),
    ...(safeImageUrl
      ? {
          attachment: [
            {
              type: "Image",
              mediaType: "image/png",
              url: safeImageUrl,
              name: art.title
            }
          ]
        }
      : {})
  };
}

async function safeJsonFetch(
  url: string,
  accept = "application/json",
  bearerToken?: string
): Promise<any> {
  if (!isSafeIssuerUrl(url)) {
    throw new Error("Remote address must be a valid public HTTPS URL.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: accept,
      "User-Agent": "ArtForAll/2.2 (+ActivityPub Federation)"
    };
    if (bearerToken) {
      headers["Authorization"] = `Bearer ${bearerToken}`;
    }
    const res = await fetch(url, {
      method: "GET",
      headers,
      redirect: "follow",
      signal: controller.signal
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new HttpStatusError(
          res.status,
          `This server requires authentication (${res.status}). Connect a Mastodon account or add an access token for it in Network settings.`
        );
      }
      throw new HttpStatusError(res.status, `Remote server returned ${res.status}`);
    }
    const text = await res.text();
    if (text.length > 2 * 1024 * 1024) {
      throw new Error("Remote response exceeded size limit.");
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

export function getEnvMastodonTokenForDomain(domain: string): string | undefined {
  const envToken = (process.env["MASTODON_ACCESS_TOKEN"] || "").trim();
  const envInstance = normalizeDomain(process.env["MASTODON_INSTANCE"] || "");
  if (!envToken) return undefined;
  if (!envInstance || envInstance === domain.toLowerCase()) {
    return envToken;
  }
  return undefined;
}

export function resolveBearerTokenForDomain(
  domain: string,
  connections: MastodonConnection[]
): string | undefined {
  const clean = domain.toLowerCase();
  const exact = connections.find((c) => c.domain.toLowerCase() === clean && c.accessToken);
  if (exact) return exact.accessToken;
  return getEnvMastodonTokenForDomain(clean);
}

/**
 * Dynamically registers ArtForAll as an OAuth 2.0 application on any
 * Mastodon / Pixelfed / Pleroma / GoToSocial instance.
 */
export async function registerMastodonApp(
  rawDomain: string,
  redirectUri: string,
  websiteUrl?: string
): Promise<MastodonAppRegistration> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    throw new Error("Please enter a valid Mastodon server domain (for example, mastodon.art).");
  }
  const url = `https://${domain}/api/v1/apps`;
  if (!isSafeIssuerUrl(url)) {
    throw new Error("Server domain must be a valid public HTTPS host.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "ArtForAll/2.2 (+ActivityPub Federation)"
      },
      body: new URLSearchParams({
        client_name: "ArtForAll",
        redirect_uris: redirectUri,
        scopes: MASTODON_OAUTH_SCOPE,
        website: websiteUrl || redirectUri.replace(/\/auth\/callback\/?$/, "")
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? `${domain} blocked automatic app sign-in (${res.status}). Use an access token instead.`
          : `Could not register with ${domain} (${res.status}). Check the domain or paste an access token.`
      );
    }

    const data = (await res.json()) as { client_id?: string; client_secret?: string };
    if (!data?.client_id || !data?.client_secret) {
      throw new Error(`${domain} did not return valid OAuth app credentials.`);
    }

    return {
      domain,
      clientId: data.client_id,
      clientSecret: data.client_secret,
      redirectUri,
      createdAt: new Date().toISOString()
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildMastodonAuthorizeUrl(
  domain: string,
  clientId: string,
  redirectUri: string,
  state: string,
  codeChallenge: string
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: MASTODON_OAUTH_SCOPE,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256"
  });
  return `https://${domain}/oauth/authorize?${params.toString()}`;
}

export async function exchangeMastodonCode(params: {
  domain: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier?: string;
}): Promise<{ accessToken: string; scope?: string }> {
  const url = `https://${params.domain}/oauth/token`;
  if (!isSafeIssuerUrl(url)) {
    throw new Error("Invalid Mastodon server URL.");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    code: params.code,
    scope: MASTODON_OAUTH_SCOPE
  });
  if (params.codeVerifier) {
    body.set("code_verifier", params.codeVerifier);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "ArtForAll/2.2 (+ActivityPub Federation)"
      },
      body,
      signal: controller.signal
    });
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || `Token exchange failed (${res.status})`);
    }
    return { accessToken: data.access_token, scope: data.scope };
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyMastodonToken(
  rawDomain: string,
  accessToken: string,
  authMethod: "oauth" | "token" | "env" = "token",
  scopes?: string
): Promise<MastodonConnection> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    throw new Error("Please enter a valid Mastodon server domain.");
  }
  const cleanToken = accessToken.trim();
  if (!cleanToken) {
    throw new Error("Please paste a valid access token.");
  }

  const acctData = await safeJsonFetch(
    `https://${domain}/api/v1/accounts/verify_credentials`,
    "application/json",
    cleanToken
  );

  const rawAcct = String(acctData?.acct || acctData?.username || "artist");
  const acct = rawAcct.includes("@") ? rawAcct : `${rawAcct}@${domain}`;
  const avatarUrl =
    typeof acctData?.avatar === "string" && acctData.avatar.startsWith("https://")
      ? acctData.avatar
      : undefined;
  const profileUrl =
    typeof acctData?.url === "string" && acctData.url.startsWith("https://")
      ? acctData.url
      : `https://${domain}/@${rawAcct.split("@")[0]}`;

  return {
    domain,
    acct,
    displayName: stripHtmlToPlainText(acctData?.display_name || acctData?.username || rawAcct).slice(0, 80),
    avatarUrl,
    profileUrl,
    accessToken: cleanToken,
    authMethod,
    connectedAt: new Date().toISOString(),
    scopes
  };
}

function mapMastodonStatusToArtwork(st: any, domain: string, nowIso: string): Artwork | null {
  const media = Array.isArray(st?.media_attachments)
    ? st.media_attachments.find(
        (m: any) => m?.type === "image" && typeof m?.url === "string" && m.url.startsWith("https://")
      )
    : null;
  if (!media || st?.sensitive) return null;
  const plain = stripHtmlToPlainText(st?.content || "");
  const acct = String(st?.account?.acct || st?.account?.username || "artist");
  return {
    id: `remote_${domain}_${st.id}`,
    title: plain.split("\n")[0]?.slice(0, 80) || "Shared artwork",
    artistId: `remote_${domain}_${st?.account?.id || acct}`,
    artistName: stripHtmlToPlainText(st?.account?.display_name || acct).slice(0, 60),
    artistHandle: acct.includes("@") ? acct : `${acct}@${domain}`,
    description: plain,
    tags: Array.isArray(st?.tags)
      ? st.tags
          .map((t: any) => String(t?.name || "").slice(0, 32))
          .filter(Boolean)
          .slice(0, 8)
      : [],
    imageUrl:
      media.preview_url && media.preview_url.startsWith("https://") ? media.preview_url : media.url,
    price: 0,
    monetaryAddress: "",
    createdAt: String(st?.created_at || nowIso),
    likes: [],
    reposts: [],
    bookmarks: [],
    comments: [],
    isRemote: true,
    remoteDomain: domain,
    remoteUrl:
      typeof st?.url === "string" && st.url.startsWith("https://") ? st.url : `https://${domain}`,
    remoteAvatarUrl:
      typeof st?.account?.avatar === "string" && st.account.avatar.startsWith("https://")
        ? st.account.avatar
        : undefined
  };
}

export async function syncMastodonTimeline(
  rawDomain: string,
  accessToken: string,
  source: "home" | "public" = "home"
): Promise<Artwork[]> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return [];
  const nowIso = new Date().toISOString();
  const endpoint =
    source === "home"
      ? `https://${domain}/api/v1/timelines/home?limit=30`
      : `https://${domain}/api/v1/timelines/public?local=true&only_media=true&limit=20`;

  const statuses = await safeJsonFetch(endpoint, "application/json", accessToken);
  if (!Array.isArray(statuses)) return [];
  const posts: Artwork[] = [];
  for (const st of statuses) {
    const mapped = mapMastodonStatusToArtwork(st, domain, nowIso);
    if (mapped) posts.push(mapped);
  }
  return posts;
}

/**
 * Resolves any @handle@domain across Mastodon, Pixelfed, Pleroma, or ArtForAll
 * using WebFinger + ActivityPub, automatically attaching stored Bearer tokens
 * and falling back to Mastodon's authenticated account lookup/search APIs when
 * a remote server enforces Authorized Fetch (401/403).
 */
export async function lookupRemoteHandle(
  rawHandle: string,
  connections: MastodonConnection[] = []
): Promise<RemoteActorPreview> {
  const cleaned = rawHandle.trim().replace(/^@/, "");
  const parts = cleaned.split("@");
  if (parts.length !== 2) {
    throw new Error("Enter a full handle like @artist@mastodon.social");
  }
  const handle = parts[0].trim();
  const domain = normalizeDomain(parts[1]);
  if (!handle || !/^[a-zA-Z0-9._-]+$/.test(handle) || !domain) {
    throw new Error("That handle or domain does not look valid.");
  }

  const targetToken = resolveBearerTokenForDomain(domain, connections);
  let lastAuthError: HttpStatusError | null = null;

  // 1. Try WebFinger + ActivityPub actor (with token if configured for target domain)
  try {
    const wfUrl = `https://${domain}/.well-known/webfinger?resource=${encodeURIComponent(`acct:${handle}@${domain}`)}`;
    const wf = await safeJsonFetch(wfUrl, "application/jrd+json, application/json", targetToken);

    const selfLink = Array.isArray(wf?.links)
      ? wf.links.find((l: any) => l?.rel === "self" && typeof l?.href === "string")
      : null;
    if (selfLink?.href) {
      const actor = await safeJsonFetch(
        selfLink.href,
        'application/activity+json, application/ld+json; profile="https://www.w3.org/ns/activitystreams", application/json',
        targetToken
      );

      const avatarUrl =
        typeof actor?.icon?.url === "string" && actor.icon.url.startsWith("https://")
          ? actor.icon.url
          : undefined;

      return {
        acct: `${actor?.preferredUsername || handle}@${domain}`,
        handle: String(actor?.preferredUsername || handle),
        domain,
        displayName: stripHtmlToPlainText(actor?.name || actor?.preferredUsername || handle),
        summary: stripHtmlToPlainText(actor?.summary || ""),
        avatarUrl,
        profileUrl:
          typeof actor?.url === "string" && actor.url.startsWith("https://")
            ? actor.url
            : `https://${domain}/@${handle}`,
        actorId: String(actor?.id || selfLink.href),
        inbox: typeof actor?.inbox === "string" ? actor.inbox : undefined
      };
    }
  } catch (err: any) {
    if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
      lastAuthError = err;
    }
  }

  // 2. Try Mastodon native lookup directly on the target domain
  try {
    const acc = await safeJsonFetch(
      `https://${domain}/api/v1/accounts/lookup?acct=${encodeURIComponent(handle)}`,
      "application/json",
      targetToken
    );
    if (acc?.username) {
      return {
        acct: `${acc.username}@${domain}`,
        handle: String(acc.username),
        domain,
        displayName: stripHtmlToPlainText(acc.display_name || acc.username),
        summary: stripHtmlToPlainText(acc.note || ""),
        avatarUrl:
          typeof acc.avatar === "string" && acc.avatar.startsWith("https://")
            ? acc.avatar
            : undefined,
        profileUrl:
          typeof acc.url === "string" && acc.url.startsWith("https://")
            ? acc.url
            : `https://${domain}/@${handle}`,
        actorId: String(acc.url || `https://${domain}/@${handle}`)
      };
    }
  } catch (err: any) {
    if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
      lastAuthError = err;
    }
  }

  // 3. Fallback: resolve via ANY connected Mastodon account (handles Authorized-Fetch 401!)
  const envFallbackDomain = normalizeDomain(process.env["MASTODON_INSTANCE"] || "");
  const envFallbackToken = (process.env["MASTODON_ACCESS_TOKEN"] || "").trim();
  const resolvers: Array<{ domain: string; token: string }> = connections.map((c) => ({
    domain: c.domain,
    token: c.accessToken
  }));
  if (envFallbackDomain && envFallbackToken) {
    resolvers.push({ domain: envFallbackDomain, token: envFallbackToken });
  }

  for (const resolver of resolvers) {
    try {
      const searchRes = await safeJsonFetch(
        `https://${resolver.domain}/api/v2/search?q=${encodeURIComponent(`${handle}@${domain}`)}&type=accounts&resolve=true&limit=1`,
        "application/json",
        resolver.token
      );
      const found = Array.isArray(searchRes?.accounts) ? searchRes.accounts[0] : null;
      if (found?.username) {
        const acct = String(found.acct || `${found.username}@${domain}`);
        return {
          acct: acct.includes("@") ? acct : `${acct}@${resolver.domain}`,
          handle: String(found.username),
          domain,
          displayName: stripHtmlToPlainText(found.display_name || found.username),
          summary: stripHtmlToPlainText(found.note || ""),
          avatarUrl:
            typeof found.avatar === "string" && found.avatar.startsWith("https://")
              ? found.avatar
              : undefined,
          profileUrl:
            typeof found.url === "string" && found.url.startsWith("https://")
              ? found.url
              : `https://${domain}/@${handle}`,
          actorId: String(found.url || `https://${domain}/@${handle}`)
        };
      }
    } catch {
      // try next connected resolver
    }
  }

  if (lastAuthError) {
    throw new Error(
      `${domain} requires sign-in (401/403). Connect a Mastodon account or paste an access token below to look up profiles there.`
    );
  }
  throw new Error(`Could not find @${handle} on ${domain}.`);
}

/**
 * Contacts a remote ArtForAll or fediverse instance via NodeInfo or Mastodon API
 * (automatically attaching a Bearer token when available) and syncs public art.
 */
export async function inspectAndSyncPeer(
  rawDomain: string,
  connections: MastodonConnection[] = [],
  overrideToken?: string
): Promise<{
  peer: FederatedPeer;
  posts: Artwork[];
}> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    throw new Error("Please enter a valid domain like art.example.com or mastodon.social");
  }

  const bearerToken = overrideToken?.trim() || resolveBearerTokenForDomain(domain, connections);
  const nowIso = new Date().toISOString();
  let name = domain;
  let software = "fediverse";
  let version: string | undefined;
  let description = "";
  let usersCount: number | undefined;
  let postsCount: number | undefined;
  let status: "connected" | "unreachable" = "unreachable";
  let requiresAuth = false;
  const syncedPosts: Artwork[] = [];

  try {
    const niDiscovery = await safeJsonFetch(
      `https://${domain}/.well-known/nodeinfo`,
      "application/json",
      bearerToken
    );
    const niLink = Array.isArray(niDiscovery?.links)
      ? niDiscovery.links.find((l: any) => typeof l?.href === "string")
      : null;

    if (niLink?.href) {
      const ni = await safeJsonFetch(niLink.href, "application/json", bearerToken);
      software = String(ni?.software?.name || "fediverse").toLowerCase();
      version = ni?.software?.version ? String(ni.software.version) : undefined;
      name = String(ni?.metadata?.nodeName || domain).slice(0, 80);
      description = stripHtmlToPlainText(ni?.metadata?.nodeDescription || "").slice(0, 220);
      usersCount = Number(ni?.usage?.users?.total);
      postsCount = Number(ni?.usage?.localPosts);
      if (Number.isNaN(usersCount)) usersCount = undefined;
      if (Number.isNaN(postsCount)) postsCount = undefined;
      status = "connected";
    }
  } catch (err: any) {
    if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
      requiresAuth = true;
    }
  }

  // Try Mastodon v2 then v1 instance API
  if (status !== "connected") {
    for (const instPath of ["/api/v2/instance", "/api/v1/instance"]) {
      try {
        const inst = await safeJsonFetch(`https://${domain}${instPath}`, "application/json", bearerToken);
        if (inst?.title || inst?.uri || inst?.domain) {
          name = String(inst.title || inst.domain || domain).slice(0, 80);
          description = stripHtmlToPlainText(
            inst.description || inst.short_description || ""
          ).slice(0, 220);
          usersCount =
            Number(inst?.usage?.users?.active_month ?? inst?.stats?.user_count) || undefined;
          postsCount = Number(inst?.stats?.status_count) || undefined;
          version = inst.version ? String(inst.version) : undefined;
          software = String(inst.version || "").toLowerCase().includes("pixelfed")
            ? "pixelfed"
            : "mastodon";
          status = "connected";
          requiresAuth = false;
          break;
        }
      } catch (err: any) {
        if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
          requiresAuth = true;
        }
      }
    }
  }

  // Sync recent public posts from peer ArtForAll instances
  if (software === "artforall") {
    try {
      const remoteArts = await safeJsonFetch(
        `https://${domain}/api/artworks`,
        "application/json",
        bearerToken
      );
      if (Array.isArray(remoteArts)) {
        for (const item of remoteArts.slice(0, 25)) {
          if (!item?.id || !item?.imageUrl || typeof item.imageUrl !== "string") continue;
          const safeImg =
            item.imageUrl.startsWith("https://") ||
            item.imageUrl.startsWith("data:image/png;base64,");
          if (!safeImg) continue;
          syncedPosts.push({
            id: `remote_${domain}_${item.id}`,
            title: stripHtmlToPlainText(item.title || "Untitled").slice(0, 120),
            artistId: `remote_${domain}_${item.artistId || "artist"}`,
            artistName: stripHtmlToPlainText(item.artistName || "Artist").slice(0, 60),
            artistHandle: `${item.artistHandle || "artist"}@${domain}`,
            description: stripHtmlToPlainText(item.description || ""),
            tags: Array.isArray(item.tags)
              ? item.tags.map((t: any) => String(t).slice(0, 32)).slice(0, 10)
              : [],
            imageUrl: item.imageUrl,
            price: Number(item.price) || 0,
            monetaryAddress: "",
            createdAt: String(item.createdAt || nowIso),
            likes: [],
            reposts: [],
            bookmarks: [],
            comments: [],
            protection: item.protection,
            isRemote: true,
            remoteDomain: domain,
            remoteUrl: `https://${domain}/artists/${encodeURIComponent(String(item.artistId || ""))}`
          });
        }
      }
    } catch (err: any) {
      if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
        requiresAuth = true;
      }
    }
  } else if (status === "connected" && (software === "mastodon" || software === "pixelfed")) {
    // Pull public local image posts (with token if available)
    let gotPosts = false;
    try {
      const statuses = await safeJsonFetch(
        `https://${domain}/api/v1/timelines/public?local=true&only_media=true&limit=15`,
        "application/json",
        bearerToken
      );
      if (Array.isArray(statuses)) {
        for (const st of statuses) {
          const mapped = mapMastodonStatusToArtwork(st, domain, nowIso);
          if (mapped) syncedPosts.push(mapped);
        }
        gotPosts = true;
      }
    } catch (err: any) {
      if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
        requiresAuth = true;
      }
    }

    // If public timeline requires auth and we have a connected token, pull home timeline image posts
    if (!gotPosts && bearerToken) {
      try {
        const homePosts = await syncMastodonTimeline(domain, bearerToken, "home");
        syncedPosts.push(...homePosts);
        if (homePosts.length > 0) requiresAuth = false;
      } catch {
        // leave empty
      }
    }
  }

  return {
    peer: {
      id: `peer_${domain}`,
      domain,
      name,
      software,
      version,
      description,
      usersCount,
      postsCount,
      status,
      requiresAuth: !bearerToken && requiresAuth,
      hasToken: Boolean(bearerToken),
      addedAt: nowIso,
      lastSyncedAt: status === "connected" ? nowIso : undefined
    },
    posts: syncedPosts
  };
}
