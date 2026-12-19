/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import {
  X,
  User,
  Wallet,
  ShieldCheck,
  Lock,
  AlertCircle,
  CheckCircle2,
  Sliders,
  Loader2
} from "lucide-react";
import { ArtistProfile } from "../types";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeProfile: ArtistProfile;
  onUpdateProfile: (updated: ArtistProfile) => void;
  onRerunSetupWizard: () => void;
  onOpenTwoFactorModal?: () => void;
  onDeleteAccount?: () => void;
}

export default function SettingsModal({
  isOpen,
  onClose,
  activeProfile,
  onUpdateProfile,
  onRerunSetupWizard,
  onOpenTwoFactorModal,
  onDeleteAccount
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"profile" | "payout" | "security">("profile");

  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [watermarkText, setWatermarkText] = useState("");

  const [kofi, setKofi] = useState("");
  const [paypalMe, setPaypalMe] = useState("");
  const [stripeLink, setStripeLink] = useState("");
  const [patreon, setPatreon] = useState("");
  const [buymeacoffee, setBuymeacoffee] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [cryptoXmr, setCryptoXmr] = useState("");
  const [cryptoBtc, setCryptoBtc] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (activeProfile && isOpen) {
      setName(activeProfile.name || "");
      setBio(activeProfile.bio || "");
      setIsPrivate(Boolean(activeProfile.isPrivate));
      setWatermarkText(activeProfile.watermarkText || "");
      setKofi(activeProfile.supportLinks?.kofi || "");
      setPaypalMe(activeProfile.supportLinks?.paypalMe || "");
      setStripeLink(activeProfile.supportLinks?.stripeLink || "");
      setPatreon(activeProfile.supportLinks?.patreon || "");
      setBuymeacoffee(activeProfile.supportLinks?.buymeacoffee || "");
      setCustomUrl(activeProfile.supportLinks?.customUrl || "");
      setCustomLabel(activeProfile.supportLinks?.customLabel || "");
      setCryptoXmr(activeProfile.cryptoWallets?.xmr || activeProfile.monetaryAddress || "");
      setCryptoBtc(activeProfile.cryptoWallets?.btc || "");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setShowDeleteConfirm(false);
      setDeleteConfirmInput("");
      setMessage(null);
    }
  }, [activeProfile, isOpen]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setMessage({ type: "error", text: "Display name cannot be empty." });
      return;
    }

    onUpdateProfile({
      ...activeProfile,
      name: name.trim(),
      bio: bio.trim(),
      isPrivate,
      watermarkText: watermarkText.trim(),
      monetaryAddress: cryptoXmr.trim() || activeProfile.monetaryAddress || "",
      supportLinks: {
        kofi: kofi.trim(),
        paypalMe: paypalMe.trim(),
        stripeLink: stripeLink.trim(),
        patreon: patreon.trim(),
        buymeacoffee: buymeacoffee.trim(),
        customUrl: customUrl.trim(),
        customLabel: customLabel.trim()
      },
      cryptoWallets: {
        ...activeProfile.cryptoWallets,
        xmr: cryptoXmr.trim(),
        btc: cryptoBtc.trim()
      }
    });
    setMessage({ type: "success", text: "Changes saved." });
    setTimeout(() => setMessage(null), 2500);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (newPassword.length < 6) {
      setMessage({ type: "error", text: "New password must be at least 6 characters." });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setMessage({ type: "error", text: "New passwords do not match." });
      return;
    }

    setChangingPassword(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          profileId: activeProfile.id,
          currentPassword,
          newPassword
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: "error", text: data?.error || "Could not update password." });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setMessage({ type: "success", text: "Password updated." });
    } catch {
      setMessage({ type: "error", text: "Network error updating password." });
    } finally {
      setChangingPassword(false);
    }
  };

  const handle =
    activeProfile.handle || activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, "");

  return (
    <div
      className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full shadow-2xl flex flex-col md:flex-row overflow-hidden my-8 max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
        id="settings-modal-content"
      >
        {/* Sidebar */}
        <div className="bg-slate-50 dark:bg-[#0f1317] md:w-52 p-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex md:flex-col gap-1 shrink-0 overflow-x-auto">
          <h3 className="hidden md:block font-display font-bold text-sm text-slate-900 dark:text-white px-3 mb-2">
            Settings
          </h3>
          {(
            [
              { id: "profile", label: "Profile", icon: User },
              { id: "payout", label: "Tips & Links", icon: Wallet },
              { id: "security", label: "Security", icon: ShieldCheck }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setMessage(null);
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onClose();
              onRerunSetupWizard();
            }}
            className="hidden md:flex mt-auto items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Sliders className="w-4 h-4 shrink-0" />
            <span>Profile setup</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 p-5 sm:p-6 overflow-y-auto space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
              {activeTab === "profile" && "Profile & Privacy"}
              {activeTab === "payout" && "Tips & Support Links"}
              {activeTab === "security" && "Security & Account"}
            </h4>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              aria-label="Close settings"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {message && (
            <div
              className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                message.type === "success"
                  ? "bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300"
                  : "bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300"
              }`}
            >
              {message.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{message.text}</span>
            </div>
          )}

          {activeTab === "profile" && (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Display name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Bio
                </label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell people what you like to draw..."
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Watermark text
                </label>
                <input
                  type="text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  placeholder={`@${handle}`}
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Added to the corner when you protect or post an image.
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                    Private account
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Hide your profile and posts from the public feed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPrivate(!isPrivate)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    isPrivate ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                      isPrivate ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer"
                >
                  Save changes
                </button>
              </div>
            </form>
          )}

          {activeTab === "payout" && (
            <form onSubmit={handleSave} className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add optional links so fans can tip or support your work directly.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="url"
                  value={kofi}
                  onChange={(e) => setKofi(e.target.value)}
                  placeholder="Ko-fi URL"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="url"
                  value={paypalMe}
                  onChange={(e) => setPaypalMe(e.target.value)}
                  placeholder="PayPal.Me URL"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="url"
                  value={stripeLink}
                  onChange={(e) => setStripeLink(e.target.value)}
                  placeholder="Stripe payment link"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="url"
                  value={patreon}
                  onChange={(e) => setPatreon(e.target.value)}
                  placeholder="Patreon URL"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="url"
                  value={buymeacoffee}
                  onChange={(e) => setBuymeacoffee(e.target.value)}
                  placeholder="Buy Me a Coffee URL"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="url"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="Custom link URL"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Optional wallet addresses
                </p>
                <input
                  type="text"
                  value={cryptoXmr}
                  onChange={(e) => setCryptoXmr(e.target.value)}
                  placeholder="Monero (XMR) address"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  value={cryptoBtc}
                  onChange={(e) => setCryptoBtc(e.target.value)}
                  placeholder="Bitcoin (BTC) address"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full cursor-pointer"
                >
                  Save links
                </button>
              </div>
            </form>
          )}

          {activeTab === "security" && (
            <div className="space-y-5">
              {/* Two-Factor */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Two-factor authentication
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeProfile.totpEnabled
                      ? "Protected with an authenticator app."
                      : "Add an extra sign-in check to keep your account safe."}
                  </p>
                </div>
                {onOpenTwoFactorModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTwoFactorModal();
                    }}
                    className="px-4 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold rounded-full cursor-pointer shrink-0"
                  >
                    {activeProfile.totpEnabled ? "Manage" : "Set up"}
                  </button>
                )}
              </div>

              {/* Password Change (Server Verified) */}
              <form
                onSubmit={handleChangePassword}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Change password
                </p>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password (leave blank if you signed up with SSO)"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-full cursor-pointer"
                  >
                    {changingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Update password
                  </button>
                </div>
              </form>

              {/* Delete Account */}
              {onDeleteAccount && (
                <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                      Delete account
                    </p>
                    <p className="text-[11px] text-rose-600/90 dark:text-rose-300/80 mt-0.5">
                      Permanently remove your profile and all posted artwork.
                    </p>
                  </div>
                  {!showDeleteConfirm ? (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-full cursor-pointer"
                    >
                      Delete account
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={deleteConfirmInput}
                        onChange={(e) => setDeleteConfirmInput(e.target.value)}
                        placeholder="Type DELETE to confirm"
                        className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#14171c] border border-rose-300 dark:border-rose-800 rounded-xl text-slate-900 dark:text-white focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowDeleteConfirm(false);
                            setDeleteConfirmInput("");
                          }}
                          className="px-3.5 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-full cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={deleteConfirmInput !== "DELETE"}
                          onClick={() => {
                            onClose();
                            onDeleteAccount();
                          }}
                          className="px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-40 text-white text-xs font-semibold rounded-full cursor-pointer"
                        >
                          Permanently delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
