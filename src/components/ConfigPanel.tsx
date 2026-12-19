/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import {
  PlatformConfig,
  ArtistProfile,
  ChangelogEntry,
  Artwork,
  DatabaseStats,
  SsoProviderStatus
} from "../types";
import {
  Check,
  Copy,
  User,
  Trash2,
  ShieldCheck,
  Plus,
  Save,
  X,
  BookOpen,
  RefreshCw,
  Download,
  Upload,
  Star,
  Image as ImageIcon,
  Settings,
  Activity,
  BadgeCheck,
  Lock
} from "lucide-react";

interface ConfigPanelProps {
  config: PlatformConfig;
  onUpdateConfig: (updated: PlatformConfig) => void;
  profiles: ArtistProfile[];
  artworks: Artwork[];
  onVerifyProfile: (id: string, verified: boolean) => void;
  onDeleteProfile: (id: string) => void;
  onUpdateProfile: (updated: ArtistProfile) => void;
  onAddProfile: (profile: ArtistProfile) => void;
  changelog: ChangelogEntry[];
  onUpdateChangelog: (updated: ChangelogEntry[]) => void;
  loadingTips: string[];
  onUpdateLoadingTips: (updated: string[]) => void;
  dbStats?: DatabaseStats | null;
  onUpgradeDb?: () => void;
  onDeleteArtwork?: (id: string) => void;
  onToggleFeatureArtwork?: (id: string) => void;
}

type AdminTab = "overview" | "sso" | "users" | "posts" | "updates";

export default function ConfigPanel({
  config,
  onUpdateConfig,
  profiles,
  artworks,
  onVerifyProfile,
  onDeleteProfile,
  onUpdateProfile,
  onAddProfile,
  changelog,
  onUpdateChangelog,
  dbStats,
  onUpgradeDb,
  onDeleteArtwork,
  onToggleFeatureArtwork
}: ConfigPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [providers, setProviders] = useState<SsoProviderStatus[]>([]);
  const [callbackUrl, setCallbackUrl] = useState(`${window.location.origin}/auth/callback`);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const [ssoProviderName, setSsoProviderName] = useState(config.ssoProviderName || "");
  const [ssoIssuerUrl, setSsoIssuerUrl] = useState(config.ssoIssuerUrl || "");
  const [ssoClientId, setSsoClientId] = useState(config.ssoClientId || "");
  const [onionAddress, setOnionAddress] = useState(config.onionAddress || "");
  const [allowPublicIndexing, setAllowPublicIndexing] = useState(config.allowPublicIndexing);
  const [savedConfig, setSavedConfig] = useState(false);

  const [telemetry, setTelemetry] = useState<any>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"artist" | "admin">("artist");

  const [resetPassUser, setResetPassUser] = useState<ArtistProfile | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState("");

  const [showNewLog, setShowNewLog] = useState(false);
  const [logVersion, setLogVersion] = useState(`v2.${changelog.length + 1}.0`);
  const [logTitle, setLogTitle] = useState("");
  const [logNotes, setLogNotes] = useState("");

  const fetchProviders = () => {
    fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.providers) setProviders(data.providers);
        if (data?.callbackUrl) setCallbackUrl(data.callbackUrl);
      })
      .catch(() => {});
  };

  const fetchTelemetry = () => {
    setTelemetryLoading(true);
    fetch("/api/admin/telemetry")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setTelemetry(data);
      })
      .catch(() => {})
      .finally(() => setTelemetryLoading(false));
  };

  useEffect(() => {
    fetchProviders();
    fetchTelemetry();
  }, []);

  const formatBytes = (bytes: number) => {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  };

  const formatUptime = (seconds: number) => {
    if (!seconds) return "0s";
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m ${seconds % 60}s`;
    return `${seconds}s`;
  };

  const notify = (type: "success" | "error", text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateConfig({
      ...config,
      ssoProviderName: ssoProviderName.trim(),
      ssoIssuerUrl: ssoIssuerUrl.trim(),
      ssoClientId: ssoClientId.trim(),
      onionAddress: onionAddress.trim(),
      allowPublicIndexing
    });
    setSavedConfig(true);
    setTimeout(() => {
      setSavedConfig(false);
      fetchProviders();
    }, 800);
  };

  const handleSystemAction = async (action: string) => {
    try {
      const res = await fetch("/api/admin/system-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");
      notify("success", data.message || "Done.");
      fetchTelemetry();
    } catch (err: any) {
      notify("error", err?.message || "Could not run action.");
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const raw = String(ev.target?.result || "");
        const parsed = JSON.parse(raw);
        if (!parsed.artworks || !parsed.profiles || !parsed.config) {
          notify("error", "Invalid backup file.");
          return;
        }
        const res = await fetch("/api/db-admin/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: raw
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Restore failed");
        notify("success", "Backup restored. Reloading...");
        setTimeout(() => window.location.reload(), 900);
      } catch (err: any) {
        notify("error", err?.message || "Could not restore backup.");
      }
    };
    reader.readAsText(file);
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim() || newPassword.length < 6) {
      notify("error", "Enter name, email, and a password (6+ characters).");
      return;
    }
    const cleanEmail = newEmail.trim().toLowerCase();
    onAddProfile({
      id: `artist_${cleanEmail}`,
      name: newName.trim(),
      handle: newName.trim().toLowerCase().replace(/[^a-z0-9]+/g, ""),
      email: cleanEmail,
      bio: "Sharing art on ArtForAll.",
      joinedDate: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      verified: true,
      emailVerified: true,
      role: newRole,
      password: newPassword,
      followers: [],
      following: []
    });
    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setNewRole("artist");
    setShowCreateUser(false);
    notify("success", "Account created.");
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPassUser || adminNewPassword.length < 6) {
      notify("error", "Password must be at least 6 characters.");
      return;
    }
    onUpdateProfile({ ...resetPassUser, password: adminNewPassword });
    setResetPassUser(null);
    setAdminNewPassword("");
    notify("success", `Password updated for ${resetPassUser.name}.`);
  };

  const handleAddChangelog = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = logNotes
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!logVersion.trim() || !logTitle.trim() || lines.length === 0) {
      notify("error", "Fill in version, title, and at least one note.");
      return;
    }
    onUpdateChangelog([
      {
        version: logVersion.trim(),
        date: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
        title: logTitle.trim(),
        changes: lines
      },
      ...changelog
    ]);
    setLogVersion(`v2.${changelog.length + 2}.0`);
    setLogTitle("");
    setLogNotes("");
    setShowNewLog(false);
    notify("success", "Update published.");
  };

  const copyCallback = () => {
    navigator.clipboard?.writeText(callbackUrl).catch(() => {});
    setCopiedCallback(true);
    setTimeout(() => setCopiedCallback(false), 1800);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in" id="config-panel-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Admin Console
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage sign-in providers, accounts, posts, and storage.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateUser(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer self-start"
        >
          <Plus className="w-4 h-4" />
          New account
        </button>
      </div>

      {/* Horizontal Tab Bar */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-px">
        {(
          [
            { id: "overview", label: "Overview", icon: Activity },
            { id: "sso", label: "Sign-in & SSO", icon: Settings },
            { id: "users", label: `Accounts (${profiles.length})`, icon: User },
            { id: "posts", label: `Posts (${artworks.length})`, icon: ImageIcon },
            { id: "updates", label: "Updates", icon: BookOpen }
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? "border-blue-600 text-slate-900 dark:text-white"
                  : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div
          className={`p-3 rounded-xl text-xs font-medium ${
            statusMessage.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300"
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Overview */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Accounts</p>
              <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {profiles.length}
              </p>
            </div>
            <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">2FA enabled</p>
              <p className="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                {profiles.filter((p) => p.totpEnabled).length}
              </p>
            </div>
            <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Published posts</p>
              <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {artworks.length}
              </p>
            </div>
            <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Storage used</p>
              <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {dbStats ? formatBytes(dbStats.totalSizeBytes) : "—"}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Storage & Backups */}
            <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Storage & backups
                </h2>
                {onUpgradeDb && (
                  <button
                    type="button"
                    onClick={onUpgradeDb}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Expand limit
                  </button>
                )}
              </div>
              {dbStats && (
                <div className="space-y-2">
                  <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    <span>{formatBytes(dbStats.totalSizeBytes)} used</span>
                    <span>{formatBytes(dbStats.maxStorageLimitBytes)} limit</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          (dbStats.totalSizeBytes / Math.max(1, dbStats.maxStorageLimitBytes)) * 100
                        )}%`
                      }}
                    />
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href="/api/db-admin/export"
                  download="artforall_backup.json"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold rounded-full"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export backup
                </a>
                <label className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-full cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="w-3.5 h-3.5" />
                  Restore backup
                  <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
                </label>
              </div>
            </div>

            {/* Server Status */}
            <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Server status
                </h2>
                <button
                  type="button"
                  onClick={fetchTelemetry}
                  className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Refresh status"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${telemetryLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
              {telemetry ? (
                <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-500 block">Uptime</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {formatUptime(telemetry.uptimeSeconds)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Memory</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {formatBytes(telemetry.memoryUsage?.heapUsedBytes || 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Runtime</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Node {telemetry.nodeVersion}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Platform</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {telemetry.platform}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Loading server info...</p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSystemAction("audit_security")}
                  className="px-3.5 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium cursor-pointer"
                >
                  Security check
                </button>
                <button
                  type="button"
                  onClick={() => handleSystemAction("clear_cache")}
                  className="px-3.5 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium cursor-pointer"
                >
                  Clear cache
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sign-in & Universal SSO */}
      {activeTab === "sso" && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Connected sign-in providers
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Add client IDs and secrets in Settings → Secrets to turn on any provider.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {providers.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{p.name}</p>
                    {p.issuer && <p className="text-xs text-slate-500 font-mono truncate">{p.issuer}</p>}
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      p.configured
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400"
                    }`}
                  >
                    {p.configured ? "Ready" : "Not configured"}
                  </span>
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  OAuth callback URL
                </span>
                <button
                  type="button"
                  onClick={copyCallback}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
                >
                  {copiedCallback ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCallback ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="text-xs font-mono break-all text-slate-900 dark:text-slate-200">
                {callbackUrl}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSaveConfig}
            className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Custom SSO / OpenID Connect server
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Connect Keycloak, Authentik, Authelia, Okta, Auth0, or Microsoft Entra. Store the client secret in Secrets as{" "}
                <code className="font-mono">SSO_CLIENT_SECRET</code>.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Button name
                </label>
                <input
                  type="text"
                  value={ssoProviderName}
                  onChange={(e) => setSsoProviderName(e.target.value)}
                  placeholder="e.g. Authentik, Okta, Company SSO"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Client ID
                </label>
                <input
                  type="text"
                  value={ssoClientId}
                  onChange={(e) => setSsoClientId(e.target.value)}
                  placeholder="your-client-id"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Issuer URL (HTTPS)
              </label>
              <input
                type="url"
                value={ssoIssuerUrl}
                onChange={(e) => setSsoIssuerUrl(e.target.value)}
                placeholder="https://auth.example.com/application/o/artforall/"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Optional .onion address
                </label>
                <input
                  type="text"
                  value={onionAddress}
                  onChange={(e) => setOnionAddress(e.target.value)}
                  placeholder="example.onion"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 self-end pb-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPublicIndexing}
                  onChange={(e) => setAllowPublicIndexing(e.target.checked)}
                  className="accent-blue-600"
                />
                Allow search engine indexing
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer"
              >
                {savedConfig ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                {savedConfig ? "Saved" : "Save settings"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Accounts */}
      {activeTab === "users" && (
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {profiles.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No accounts yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">User</th>
                    <th className="py-3 px-4 font-semibold">Role</th>
                    <th className="py-3 px-4 font-semibold">2FA</th>
                    <th className="py-3 px-4 font-semibold">Verified</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {profiles.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{p.name}</p>
                        <p className="text-slate-500">{p.email || p.id}</p>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={p.role || "artist"}
                          onChange={(e) =>
                            onUpdateProfile({ ...p, role: e.target.value as "artist" | "admin" })
                          }
                          className="bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg px-2 py-1 text-xs font-medium focus:outline-none"
                        >
                          <option value="artist">Artist</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            p.totpEnabled
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-slate-400"
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {p.totpEnabled ? "On" : "Off"}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onVerifyProfile(p.id, !p.verified)}
                          className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                            p.verified ? "text-blue-600 dark:text-blue-400" : "text-slate-400"
                          }`}
                        >
                          <BadgeCheck className="w-3.5 h-3.5" />
                          {p.verified ? "Verified" : "Verify"}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setResetPassUser(p)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Reset password"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProfile(p.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete account"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Posts */}
      {activeTab === "posts" && (
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          {artworks.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No posts yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {artworks.map((art) => (
                <div
                  key={art.id}
                  className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800"
                >
                  <img
                    src={art.imageUrl}
                    alt={art.title}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-lg object-cover bg-slate-100 dark:bg-slate-900 shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {art.title}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {art.artistName} · {art.likes?.length || 0} likes
                    </p>
                    <div className="flex items-center gap-3 pt-1 text-xs">
                      {onToggleFeatureArtwork && (
                        <button
                          type="button"
                          onClick={() => onToggleFeatureArtwork(art.id)}
                          className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                            art.featured
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${art.featured ? "fill-current" : ""}`} />
                          {art.featured ? "Featured" : "Feature"}
                        </button>
                      )}
                      {onDeleteArtwork && (
                        <button
                          type="button"
                          onClick={() => onDeleteArtwork(art.id)}
                          className="text-rose-600 dark:text-rose-400 font-medium hover:underline cursor-pointer ml-auto"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Updates */}
      {activeTab === "updates" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewLog(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold rounded-full cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Post update
            </button>
          </div>
          {changelog.map((entry, idx) => (
            <div
              key={`${entry.version}-${idx}`}
              className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {entry.version} · {entry.date}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateChangelog(changelog.filter((_, i) => i !== idx))}
                  className="text-xs text-rose-600 hover:underline cursor-pointer"
                >
                  Delete
                </button>
              </div>
              <p className="font-display font-bold text-sm text-slate-900 dark:text-white">
                {entry.title}
              </p>
              <ul className="list-disc pl-5 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                {entry.changes.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Create User Modal */}
      {showCreateUser && (
        <div className="fixed inset-0 z-[160] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateUser}
            className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
                New account
              </h4>
              <button type="button" onClick={() => setShowCreateUser(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Display name"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email address"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Temporary password (6+ chars)"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as "artist" | "admin")}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            >
              <option value="artist">Artist</option>
              <option value="admin">Admin</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="px-4 py-1.5 rounded-full text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full text-xs font-semibold bg-blue-600 text-white cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPassUser && (
        <div className="fixed inset-0 z-[160] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPassword}
            className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-2xl"
          >
            <h4 className="font-display font-bold text-sm text-slate-900 dark:text-white">
              Reset password for {resetPassUser.name}
            </h4>
            <input
              type="password"
              required
              minLength={6}
              value={adminNewPassword}
              onChange={(e) => setAdminNewPassword(e.target.value)}
              placeholder="New password (6+ chars)"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetPassUser(null)}
                className="px-4 py-1.5 rounded-full text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full text-xs font-semibold bg-blue-600 text-white cursor-pointer"
              >
                Update
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Update Modal */}
      {showNewLog && (
        <div className="fixed inset-0 z-[160] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddChangelog}
            className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl"
          >
            <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Post update
            </h4>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={logVersion}
                onChange={(e) => setLogVersion(e.target.value)}
                placeholder="v2.1.0"
                className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
              />
              <input
                type="text"
                required
                value={logTitle}
                onChange={(e) => setLogTitle(e.target.value)}
                placeholder="Title"
                className="col-span-2 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
              />
            </div>
            <textarea
              rows={4}
              required
              value={logNotes}
              onChange={(e) => setLogNotes(e.target.value)}
              placeholder="One bullet per line..."
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewLog(false)}
                className="px-4 py-1.5 rounded-full text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full text-xs font-semibold bg-blue-600 text-white cursor-pointer"
              >
                Publish
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
