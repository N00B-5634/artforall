/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import {
  Globe,
  Search,
  RefreshCw,
  Trash2,
  ExternalLink,
  Copy,
  Check,
  UserPlus,
  UserCheck,
  Plus,
  ArrowRight,
  KeyRound,
  Link2,
  Loader2,
  Unlink
} from "lucide-react";
import {
  FederatedPeer,
  MastodonConnectionSummary,
  RemoteActorPreview,
  UserSession
} from "../types";
import UserAvatar from "./UserAvatar";
import { useNavigate } from "react-router-dom";

interface FederationInfo {
  domain: string;
  origin: string;
  usersCount: number;
  postsCount: number;
  peersCount: number;
  remotePostsCount: number;
  handleExample: string;
  remoteFollows: RemoteActorPreview[];
  mastodonConnections?: MastodonConnectionSummary[];
  envMastodonConfigured?: boolean;
}

interface NetworkViewProps {
  userSession: UserSession;
  onOpenAuthModal: () => void;
  onFederationChanged?: () => void;
}

const SUGGESTED_COMMUNITIES = [
  { domain: "mastodon.social", label: "Mastodon" },
  { domain: "pixelfed.social", label: "Pixelfed" },
  { domain: "mastodon.art", label: "Mastodon.art" }
];

function formatRelativeTime(iso?: string): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default function NetworkView({
  userSession,
  onOpenAuthModal,
  onFederationChanged
}: NetworkViewProps) {
  const navigate = useNavigate();
  const [info, setInfo] = useState<FederationInfo | null>(null);
  const [peers, setPeers] = useState<FederatedPeer[]>([]);
  const [remoteFollows, setRemoteFollows] = useState<RemoteActorPreview[]>([]);
  const [mastodonConnections, setMastodonConnections] = useState<MastodonConnectionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Connect Mastodon account (OAuth popup or outside token)
  const [mastoDomain, setMastoDomain] = useState("mastodon.art");
  const [mastoToken, setMastoToken] = useState("");
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [mastoBusy, setMastoBusy] = useState(false);
  const [mastoSyncingDomain, setMastoSyncingDomain] = useState<string | null>(null);
  const [mastoError, setMastoError] = useState<string | null>(null);
  const [mastoNotice, setMastoNotice] = useState<string | null>(null);
  const mastoSectionRef = useRef<HTMLElement>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  // Remote handle lookup
  const [lookupInput, setLookupInput] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<{
    actor: RemoteActorPreview;
    isFollowing: boolean;
  } | null>(null);

  // Add community domain
  const [domainInput, setDomainInput] = useState("");
  const [peerTokenInput, setPeerTokenInput] = useState("");
  const [showPeerToken, setShowPeerToken] = useState(false);
  const [addingPeer, setAddingPeer] = useState(false);
  const [peerError, setPeerError] = useState<string | null>(null);
  const [peerNotice, setPeerNotice] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const [copiedHandle, setCopiedHandle] = useState(false);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const loadData = async () => {
    try {
      const [infoRes, peersRes] = await Promise.all([
        fetch("/api/federation/info"),
        fetch("/api/federation/peers")
      ]);
      if (infoRes.ok) {
        const data = (await infoRes.json()) as FederationInfo;
        setInfo(data);
        setRemoteFollows(Array.isArray(data.remoteFollows) ? data.remoteFollows : []);
        setMastodonConnections(
          Array.isArray(data.mastodonConnections) ? data.mastodonConnections : []
        );
      }
      if (peersRes.ok) {
        const list = (await peersRes.json()) as FederatedPeer[];
        setPeers(Array.isArray(list) ? list : []);
      }
    } catch {
      // keep calm empty state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
        stopPolling();
        popupRef.current = null;
        setMastoBusy(false);
        setMastoError(null);
        setMastoNotice("Mastodon account connected. Your feed has been synced.");
        setTimeout(() => setMastoNotice(null), 4000);
        loadData();
        onFederationChanged?.();
      } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
        stopPolling();
        popupRef.current = null;
        setMastoBusy(false);
        setMastoError(event.data.error || "Could not finish Mastodon sign-in.");
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flashPeerNotice = (msg: string) => {
    setPeerNotice(msg);
    setTimeout(() => setPeerNotice(null), 3600);
  };

  const myHandle =
    userSession.type !== "guest"
      ? `@${userSession.artist.handle || userSession.artist.name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "artist"}@${info?.domain || window.location.host}`
      : null;

  const handleCopyMyHandle = () => {
    if (!myHandle) return;
    navigator.clipboard?.writeText(myHandle).catch(() => {});
    setCopiedHandle(true);
    setTimeout(() => setCopiedHandle(false), 1800);
  };

  const handleConnectMastodonOAuth = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = mastoDomain.trim();
    if (!cleaned) {
      setMastoError("Enter your Mastodon server domain (for example, mastodon.art).");
      return;
    }
    setMastoBusy(true);
    setMastoError(null);
    setMastoNotice(null);
    try {
      const res = await fetch(
        `/api/federation/mastodon/url?domain=${encodeURIComponent(cleaned)}&mode=connect`,
        { credentials: "include" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        setMastoBusy(false);
        setMastoError(
          data?.error ||
            "Could not open Mastodon sign-in for that server. Try pasting an access token below."
        );
        return;
      }

      const w = 520;
      const h = 680;
      const left = window.screenX + (window.outerWidth - w) / 2;
      const top = window.screenY + (window.outerHeight - h) / 2;
      const popup = window.open(
        data.url,
        "artforall_mastodon_oauth",
        `width=${w},height=${h},left=${left},top=${top}`
      );
      if (!popup) {
        setMastoBusy(false);
        setMastoError("Your browser blocked the sign-in popup. Please allow popups and try again.");
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setMastoBusy(false);
        await loadData();
        onFederationChanged?.();
      }, 600);
    } catch {
      setMastoBusy(false);
      setMastoError("Could not reach that server right now.");
    }
  };

  const handleSaveMastodonToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mastoDomain.trim() || !mastoToken.trim()) {
      setMastoError("Enter both your server domain and access token.");
      return;
    }
    setMastoBusy(true);
    setMastoError(null);
    setMastoNotice(null);
    try {
      const res = await fetch("/api/federation/mastodon/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: mastoDomain.trim(),
          accessToken: mastoToken.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMastoError(data?.error || "Could not verify that access token.");
      } else {
        setMastoToken("");
        setShowTokenInput(false);
        await loadData();
        onFederationChanged?.();
        const synced = Number(data?.syncedPostsCount) || 0;
        setMastoNotice(
          synced > 0
            ? `Connected @${data.connection?.acct} and pulled ${synced} image posts.`
            : `Connected @${data.connection?.acct}. Requests to ${data.connection?.domain} will now authenticate automatically.`
        );
        setTimeout(() => setMastoNotice(null), 4500);
      }
    } catch {
      setMastoError("Could not verify that token right now.");
    } finally {
      setMastoBusy(false);
    }
  };

  const handleSyncMastodonHome = async (domain: string) => {
    setMastoSyncingDomain(domain);
    setMastoError(null);
    try {
      const res = await fetch("/api/federation/mastodon/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain, source: "home" })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        onFederationChanged?.();
        await loadData();
        const count = Number(data?.syncedPostsCount) || 0;
        setMastoNotice(
          count > 0
            ? `Refreshed ${domain} — ${count} artwork posts synced.`
            : `Checked ${domain} — no new image posts right now.`
        );
        setTimeout(() => setMastoNotice(null), 3500);
      } else {
        setMastoError(data?.error || "Could not refresh posts right now.");
      }
    } catch {
      setMastoError("Could not refresh posts right now.");
    } finally {
      setMastoSyncingDomain(null);
    }
  };

  const handleDisconnectMastodon = async (domain: string) => {
    try {
      const res = await fetch(
        `/api/federation/mastodon/connections/${encodeURIComponent(domain)}`,
        { method: "DELETE", credentials: "include" }
      );
      if (res.ok) {
        await loadData();
        setMastoNotice(`Disconnected ${domain}.`);
        setTimeout(() => setMastoNotice(null), 2600);
      }
    } catch {
      // ignore
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = lookupInput.trim();
    if (!cleaned) return;
    setLookupBusy(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await fetch(`/api/federation/lookup?handle=${encodeURIComponent(cleaned)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLookupError(data.error || "Could not find that account.");
      } else {
        setLookupResult({ actor: data.actor, isFollowing: Boolean(data.isFollowing) });
      }
    } catch {
      setLookupError("Could not reach that community right now.");
    } finally {
      setLookupBusy(false);
    }
  };

  const handleToggleFollowRemote = async (actor: RemoteActorPreview) => {
    try {
      const res = await fetch("/api/federation/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setRemoteFollows(Array.isArray(data.remoteFollows) ? data.remoteFollows : []);
        if (lookupResult?.actor.actorId === actor.actorId) {
          setLookupResult({ ...lookupResult, isFollowing: Boolean(data.following) });
        }
      }
    } catch {
      // ignore
    }
  };

  const handleConnectDomain = async (domainToAdd: string) => {
    const cleaned = domainToAdd.trim();
    if (!cleaned) return;
    setAddingPeer(true);
    setPeerError(null);
    try {
      const res = await fetch("/api/federation/peers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: cleaned,
          accessToken: peerTokenInput.trim() || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPeerError(data.error || "Could not connect to that community.");
      } else {
        setDomainInput("");
        setPeerTokenInput("");
        setShowPeerToken(false);
        await loadData();
        onFederationChanged?.();
        const synced = Number(data.syncedPostsCount) || 0;
        if (data.peer?.requiresAuth) {
          flashPeerNotice(
            `Connected to ${data.peer.domain}, but it requires sign-in (401) for posts. Connect your account above to unlock its feed.`
          );
        } else {
          flashPeerNotice(
            data.peer?.status === "connected"
              ? synced > 0
                ? `Connected to ${data.peer.domain} and added ${synced} recent posts.`
                : `Connected to ${data.peer.domain}.`
              : `Added ${data.peer?.domain || cleaned}, though it did not respond just now.`
          );
        }
      }
    } catch {
      setPeerError("Could not reach that community right now.");
    } finally {
      setAddingPeer(false);
    }
  };

  const handleSyncPeer = async (peer: FederatedPeer) => {
    setSyncingId(peer.id);
    setPeerError(null);
    try {
      const res = await fetch(`/api/federation/peers/${encodeURIComponent(peer.id)}/sync`, {
        method: "POST"
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await loadData();
        onFederationChanged?.();
        const synced = Number(data.syncedPostsCount) || 0;
        if (data.peer?.requiresAuth) {
          flashPeerNotice(
            `${peer.domain} asked for sign-in (401). Connect a Mastodon account or add a token above.`
          );
        } else {
          flashPeerNotice(
            synced > 0
              ? `Refreshed ${peer.domain} — ${synced} posts synced.`
              : `Checked ${peer.domain} — up to date.`
          );
        }
      } else {
        setPeerError(data.error || "Sync failed.");
      }
    } catch {
      setPeerError("Could not sync right now.");
    } finally {
      setSyncingId(null);
    }
  };

  const handleRemovePeer = async (peer: FederatedPeer) => {
    try {
      const res = await fetch(`/api/federation/peers/${encodeURIComponent(peer.id)}`, {
        method: "DELETE"
      });
      if (res.ok) {
        setPeers((prev) => prev.filter((p) => p.id !== peer.id));
        onFederationChanged?.();
        loadData();
      }
    } catch {
      // ignore
    }
  };

  const jumpToConnectAuth = (domain: string) => {
    setMastoDomain(domain);
    setShowTokenInput(true);
    mastoSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-fade-in" id="network-view">
      {/* Calm Header */}
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Open network
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
          ArtForAll works across independent communities. Connect your Mastodon account, follow creators on Pixelfed, or link other ArtForAll galleries — all in one calm feed.
        </p>
      </div>

      {/* Your Handle Card */}
      <section className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {myHandle ? "Your shareable handle" : "Join the open network"}
          </p>
          {myHandle ? (
            <>
              <p className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
                {myHandle}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Anyone on Mastodon or Pixelfed can search this handle to find your public profile.
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-base font-bold text-slate-900 dark:text-white">
                Claim your own handle that travels anywhere
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                One free account with built-in anti-AI protection and open reach across the fediverse.
              </p>
            </>
          )}
        </div>

        {myHandle ? (
          <button
            type="button"
            onClick={handleCopyMyHandle}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer shrink-0"
          >
            {copiedHandle ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedHandle ? "Copied" : "Copy handle"}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <span>Sign up free</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </section>

      {/* Connect Mastodon Account (fixes 401 on Authorized-Fetch servers) */}
      <section
        ref={mastoSectionRef}
        className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4"
        id="connect-mastodon-card"
      >
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Connect Mastodon account</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Some Mastodon servers ask for sign-in before sharing profiles or timelines (which causes 401 errors). Connect once and ArtForAll handles authentication safely on the server.
          </p>
        </div>

        {/* Connected Accounts List */}
        {mastodonConnections.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">
            {mastodonConnections.map((conn) => (
              <div
                key={conn.domain}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar name={conn.displayName} avatarUrl={conn.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {conn.displayName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{conn.acct} ·{" "}
                      {conn.authMethod === "oauth"
                        ? "Connected"
                        : conn.authMethod === "env"
                          ? "Server token"
                          : "Access token"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSyncMastodonHome(conn.domain)}
                    disabled={mastoSyncingDomain === conn.domain}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${mastoSyncingDomain === conn.domain ? "animate-spin" : ""}`}
                    />
                    <span>Sync feed</span>
                  </button>
                  {conn.authMethod !== "env" && (
                    <button
                      type="button"
                      onClick={() => handleDisconnectMastodon(conn.domain)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* OAuth Popup Form */}
        <form onSubmit={handleConnectMastodonOAuth} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Globe className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={mastoDomain}
              onChange={(e) => setMastoDomain(e.target.value)}
              placeholder="mastodon.art"
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={mastoBusy || !mastoDomain.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            {mastoBusy && !showTokenInput && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Connect with Mastodon</span>
          </button>
        </form>

        {/* Outside Access Token Toggle */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setShowTokenInput((v) => !v);
              setMastoError(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{showTokenInput ? "Hide access token option" : "Use an access token instead"}</span>
          </button>

          {showTokenInput && (
            <form
              onSubmit={handleSaveMastodonToken}
              className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
            >
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Paste a personal read token from your server&apos;s app settings (<span className="font-medium">read:accounts</span>, <span className="font-medium">read:search</span>, <span className="font-medium">read:statuses</span>). It is verified and kept strictly on the server.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={mastoToken}
                  onChange={(e) => setMastoToken(e.target.value)}
                  placeholder="Paste access token for the domain above"
                  autoComplete="off"
                  className="flex-1 px-3.5 py-2 text-sm bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={mastoBusy || !mastoToken.trim() || !mastoDomain.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  {mastoBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save & verify</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {mastoError && <p className="text-xs text-rose-600 dark:text-rose-400">{mastoError}</p>}
        {mastoNotice && <p className="text-xs text-emerald-600 dark:text-emerald-400">{mastoNotice}</p>}
      </section>

      {/* Find Someone Anywhere */}
      <section className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Find an artist anywhere
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Paste a full handle like <span className="font-medium text-slate-700 dark:text-slate-300">@artist@mastodon.art</span> to look up their profile live.
          </p>
        </div>

        <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="@handle@domain.com"
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={lookupBusy || !lookupInput.trim()}
            className="px-5 py-2.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer shrink-0"
          >
            {lookupBusy ? "Searching..." : "Look up"}
          </button>
        </form>

        {lookupError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{lookupError}</p>
        )}

        {lookupResult && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-3 min-w-0">
              <UserAvatar
                name={lookupResult.actor.displayName}
                avatarUrl={lookupResult.actor.avatarUrl}
                size="md"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {lookupResult.actor.displayName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  @{lookupResult.actor.acct}
                </p>
                {lookupResult.actor.summary && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed pt-0.5">
                    {lookupResult.actor.summary}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lookupResult.actor.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span>Open</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() => handleToggleFollowRemote(lookupResult.actor)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  lookupResult.isFollowing
                    ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    : "bg-blue-600 hover:bg-blue-700 text-white"
                }`}
              >
                {lookupResult.isFollowing ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Following</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Follow</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Connected Communities */}
      <section className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Connected communities
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add a community to bring its public art posts straight into your Network feed tab.
            </p>
          </div>
          {info && (
            <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
              {peers.filter((p) => p.status === "connected").length} connected · {info.remotePostsCount} posts
            </p>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConnectDomain(domainInput);
          }}
          className="space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="mastodon.art or art.example.com"
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={addingPeer || !domainInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingPeer ? "Connecting..." : "Connect"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPeerToken((v) => !v)}
            className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            {showPeerToken ? "Hide optional token" : "Add optional access token for this server"}
          </button>

          {showPeerToken && (
            <input
              type="password"
              value={peerTokenInput}
              onChange={(e) => setPeerTokenInput(e.target.value)}
              placeholder="Optional Bearer token (saved securely on server)"
              autoComplete="off"
              className="w-full px-4 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          )}
        </form>

        {/* Quiet Quick Suggestions */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
          <span>Quick try:</span>
          {SUGGESTED_COMMUNITIES.map((s) => {
            const already = peers.some((p) => p.domain === s.domain);
            return (
              <button
                key={s.domain}
                type="button"
                disabled={already || addingPeer}
                onClick={() => handleConnectDomain(s.domain)}
                className="font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
              >
                {already ? `${s.label} (added)` : s.label}
              </button>
            );
          })}
        </div>

        {peerError && <p className="text-xs text-rose-600 dark:text-rose-400">{peerError}</p>}
        {peerNotice && <p className="text-xs text-emerald-600 dark:text-emerald-400">{peerNotice}</p>}

        {/* Connected List */}
        {loading ? (
          <p className="text-xs text-slate-500 py-4">Loading communities...</p>
        ) : peers.length === 0 ? (
          <div className="py-8 text-center border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No communities connected yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add a domain above to pull in public artwork from across the open web.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
            {peers.map((peer) => (
              <div
                key={peer.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                      {peer.name}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {peer.domain}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {peer.status === "connected" ? "Connected" : "Unreachable"}
                    {peer.hasToken ? " · Authenticated" : ""}
                    {peer.requiresAuth ? " · Sign-in required (401)" : ""}
                    {typeof peer.usersCount === "number"
                      ? ` · ${peer.usersCount.toLocaleString()} people`
                      : ""}
                    {typeof peer.postsCount === "number"
                      ? ` · ${peer.postsCount.toLocaleString()} posts`
                      : ""}
                    {peer.lastSyncedAt ? ` · synced ${formatRelativeTime(peer.lastSyncedAt)}` : ""}
                  </p>
                  {peer.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-1">
                      {peer.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {peer.requiresAuth && (
                    <button
                      type="button"
                      onClick={() => jumpToConnectAuth(peer.domain)}
                      className="px-3 py-1.5 rounded-full text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors cursor-pointer"
                    >
                      Add sign-in
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSyncPeer(peer)}
                    disabled={syncingId === peer.id}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingId === peer.id ? "animate-spin" : ""}`} />
                    <span>Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePeer(peer)}
                    className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                    title="Disconnect community"
                    aria-label="Disconnect community"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Followed Remote Accounts */}
      {remoteFollows.length > 0 && (
        <section className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Following across the web
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">{remoteFollows.length}</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {remoteFollows.map((actor) => (
              <div key={actor.actorId} className="py-3 flex items-center justify-between gap-3">
                <a
                  href={actor.profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 min-w-0 group"
                >
                  <UserAvatar name={actor.displayName} avatarUrl={actor.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white group-hover:underline truncate">
                      {actor.displayName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">@{actor.acct}</p>
                  </div>
                </a>
                <button
                  type="button"
                  onClick={() => handleToggleFollowRemote(actor)}
                  className="px-3 py-1 rounded-full text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
                >
                  Unfollow
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quiet link for self-hosters */}
      <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
        Want to run your own community server and link it here?{" "}
        <button
          type="button"
          onClick={() => navigate("/developers")}
          className="text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer"
        >
          Read the Open Source guide
        </button>
        .
      </p>
    </div>
  );
}
