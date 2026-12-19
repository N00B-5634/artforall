/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { X, Loader2, ShieldCheck, AlertCircle, Globe, ArrowLeft } from "lucide-react";
import { ArtistProfile, PlatformConfig, SsoProviderStatus } from "../types";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: PlatformConfig;
  profiles: ArtistProfile[];
  onLocalLogin: (
    email: string,
    name: string,
    role?: "admin" | "artist",
    profileData?: ArtistProfile
  ) => void;
  onRegisterUser: (profile: ArtistProfile) => void;
}

const PROVIDER_LABELS: Record<string, string> = {
  google: "Continue with Google",
  github: "Continue with GitHub",
  discord: "Continue with Discord",
  custom_oidc: "Continue with SSO"
};

export default function AuthModal({
  isOpen,
  onClose,
  config,
  onLocalLogin
}: AuthModalProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const [totpCode, setTotpCode] = useState("");

  const [providers, setProviders] = useState<SsoProviderStatus[]>([]);
  const [ssoLoading, setSsoLoading] = useState<string | null>(null);
  const [showMastodonInput, setShowMastodonInput] = useState(false);
  const [mastodonDomain, setMastodonDomain] = useState("mastodon.art");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setTwoFactorStep(false);
    setTotpCode("");

    fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.providers) setProviders(data.providers);
      })
      .catch(() => {});

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "OAUTH_AUTH_SUCCESS") {
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        popupRef.current = null;
        setSsoLoading(null);
        fetch("/api/auth/status", { credentials: "include" })
          .then((r) => r.json())
          .then((data) => {
            if (data?.connected && data.user) {
              const user = data.user as ArtistProfile;
              onLocalLogin(user.email || user.id, user.name, user.role || "artist", user);
              onClose();
            } else {
              setError("Could not finish sign-in. Please try again.");
            }
          })
          .catch(() => setError("Could not verify your session."));
      } else if (msg.type === "OAUTH_AUTH_ERROR") {
        setSsoLoading(null);
        setError(msg.error || "Sign-in was canceled or failed.");
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      if (pollRef.current) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [isOpen, onClose, onLocalLogin]);

  if (!isOpen) return null;

  const startSsoSignIn = async (providerId: SsoProviderStatus["id"]) => {
    setError(null);
    setSsoLoading(providerId);
    try {
      const res = await fetch(`/api/auth/url?provider=${encodeURIComponent(providerId)}`, {
        credentials: "include"
      });
      const data = await res.json();
      if (!res.ok || !data?.url) {
        setSsoLoading(null);
        setError(data?.error || "This sign-in option is not set up yet.");
        return;
      }

      const w = 520;
      const h = 640;
      const left = window.screenX + (window.outerWidth - w) / 2;
      const top = window.screenY + (window.outerHeight - h) / 2;
      const popup = window.open(
        data.url,
        "artforall_sso",
        `width=${w},height=${h},left=${left},top=${top},noopener=no`
      );
      if (!popup) {
        setSsoLoading(null);
        setError("Your browser blocked the sign-in window. Please allow popups for this site.");
        return;
      }
      popupRef.current = popup;

      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          popupRef.current = null;
          setSsoLoading(null);
          fetch("/api/auth/status", { credentials: "include" })
            .then((r) => r.json())
            .then((st) => {
              if (st?.connected && st.user) {
                const user = st.user as ArtistProfile;
                onLocalLogin(user.email || user.id, user.name, user.role || "artist", user);
                onClose();
              }
            })
            .catch(() => {});
        }
      }, 600);
    } catch {
      setSsoLoading(null);
      setError("Network error starting sign-in.");
    }
  };

  const startMastodonSignIn = async () => {
    const cleaned = mastodonDomain.trim();
    if (!cleaned) {
      setError("Enter your Mastodon server domain (for example, mastodon.art).");
      return;
    }
    setError(null);
    setSsoLoading("mastodon");
    try {
      const res = await fetch(
        `/api/federation/mastodon/url?domain=${encodeURIComponent(cleaned)}&mode=login`,
        { credentials: "include" }
      );
      const data = await res.json();
      if (!res.ok || !data?.url) {
        setSsoLoading(null);
        setError(data?.error || "Could not connect to that Mastodon server.");
        return;
      }
      const w = 520;
      const h = 680;
      const left = window.screenX + (window.outerWidth - w) / 2;
      const top = window.screenY + (window.outerHeight - h) / 2;
      const popup = window.open(
        data.url,
        "artforall_sso",
        `width=${w},height=${h},left=${left},top=${top}`
      );
      if (!popup) {
        setSsoLoading(null);
        setError("Your browser blocked the sign-in window. Please allow popups for this site.");
        return;
      }
      popupRef.current = popup;
      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          popupRef.current = null;
          setSsoLoading(null);
          fetch("/api/auth/status", { credentials: "include" })
            .then((r) => r.json())
            .then((st) => {
              if (st?.connected && st.user) {
                const user = st.user as ArtistProfile;
                onLocalLogin(user.email || user.id, user.name, user.role || "artist", user);
                onClose();
              }
            })
            .catch(() => {});
        }
      }, 600);
    } catch {
      setSsoLoading(null);
      setError("Network error starting Mastodon sign-in.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === "signup" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        mode === "signup"
          ? { name: name.trim(), email: email.trim(), password }
          : { email: email.trim(), password, code: twoFactorStep ? totpCode.trim() : undefined };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not sign in.");
        return;
      }
      if (data.requires2FA) {
        setTwoFactorStep(true);
        return;
      }
      if (data.user) {
        const user = data.user as ArtistProfile;
        onLocalLogin(user.email || user.id, user.name, user.role || "artist", user);
        setName("");
        setEmail("");
        setPassword("");
        setTotpCode("");
        setTwoFactorStep(false);
        onClose();
      }
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const configuredProviders = providers.filter((p) => p.configured);
  const customSsoConfigured = providers.some((p) => p.id === "custom_oidc" && p.configured);
  const showProviderButtons: SsoProviderStatus[] =
    configuredProviders.length > 0
      ? configuredProviders
      : [
          { id: "google", name: "Google", configured: false },
          { id: "github", name: "GitHub", configured: false },
          { id: "discord", name: "Discord", configured: false },
          ...(config.ssoIssuerUrl
            ? [
                {
                  id: "custom_oidc" as const,
                  name: config.ssoProviderName || "SSO",
                  configured: customSsoConfigured
                }
              ]
            : [])
        ];

  return (
    <div
      className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        id="auth-modal"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {twoFactorStep
                ? "Enter 2FA code"
                : mode === "signin"
                ? "Welcome back"
                : "Create your account"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {twoFactorStep
                ? "Enter the 6-digit code from your authenticator app or a recovery code."
                : "Share your art and connect with creators."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            aria-label="Close sign in"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Universal SSO Buttons */}
        {!twoFactorStep && (
          <div className="space-y-2.5">
            {showProviderButtons.map((provider) => {
              const label =
                provider.id === "custom_oidc"
                  ? `Continue with ${provider.name || config.ssoProviderName || "SSO"}`
                  : PROVIDER_LABELS[provider.id] || `Continue with ${provider.name}`;
              return (
                <button
                  key={provider.id}
                  type="button"
                  disabled={Boolean(ssoLoading)}
                  onClick={() => startSsoSignIn(provider.id)}
                  className="w-full py-2.5 px-4 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-sm font-medium text-slate-900 dark:text-white flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {ssoLoading === provider.id ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  ) : (
                    <ProviderGlyph id={provider.id} />
                  )}
                  <span>{label}</span>
                </button>
              );
            })}

            {/* Mastodon Sign-In (works on any instance automatically) */}
            {showMastodonInput ? (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <input
                  type="text"
                  value={mastodonDomain}
                  onChange={(e) => setMastodonDomain(e.target.value)}
                  placeholder="mastodon.art"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(ssoLoading)}
                    onClick={startMastodonSignIn}
                    className="flex-1 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {ssoLoading === "mastodon" ? "Opening..." : "Continue"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMastodonInput(false)}
                    className="px-3 py-2 rounded-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={Boolean(ssoLoading)}
                onClick={() => setShowMastodonInput(true)}
                className="w-full py-2.5 px-4 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-sm font-medium text-slate-900 dark:text-white flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Continue with Mastodon</span>
              </button>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white dark:bg-[#14171c] px-2.5 text-slate-400">or use email</span>
              </div>
            </div>
          </div>
        )}

        {/* Email/Password or 2FA Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          {twoFactorStep ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Two-factor security is enabled</span>
              </div>
              <input
                type="text"
                autoFocus
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456 or recovery code"
                className="w-full px-3.5 py-2.5 text-center font-mono text-sm tracking-widest bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => {
                  setTwoFactorStep(false);
                  setTotpCode("");
                  setError(null);
                }}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              {mode === "signup" && (
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Display name"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                />
              )}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              <input
                type="password"
                required
                minLength={mode === "signup" ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {twoFactorStep
                ? "Verify & sign in"
                : mode === "signin"
                ? "Sign in"
                : "Create account"}
            </span>
          </button>
        </form>

        {/* Toggle Mode */}
        {!twoFactorStep && (
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            {mode === "signin" ? "New to ArtForAll? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError(null);
              }}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {mode === "signin" ? "Create account" : "Sign in"}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

function ProviderGlyph({ id }: { id: SsoProviderStatus["id"] }) {
  if (id === "google") {
    return (
      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
        <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
      </svg>
    );
  }
  if (id === "github") {
    return (
      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.69-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.14 0 .31.21.66.79.55A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
      </svg>
    );
  }
  return <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
}
