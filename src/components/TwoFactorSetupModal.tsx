/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import {
  X,
  ShieldCheck,
  ShieldAlert,
  QrCode,
  Key,
  Copy,
  Check,
  Download,
  RefreshCw,
  Lock,
  Unlock,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Clock,
  ExternalLink,
  Shield,
  Smartphone
} from "lucide-react";
import { ArtistProfile } from "../types";

interface TwoFactorSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeProfile: ArtistProfile | null;
  onUpdateProfile: (updatedProfile: ArtistProfile) => void;
}

export default function TwoFactorSetupModal({
  isOpen,
  onClose,
  activeProfile,
  onUpdateProfile
}: TwoFactorSetupModalProps) {
  // Wizard steps when setting up: 1 = Scan QR, 2 = Backup Codes, 3 = Verify & Activate
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // 2FA Setup state received from server
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState("");
  const [serverSuccess, setServerSuccess] = useState("");

  const [secret, setSecret] = useState("");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);

  // Form Inputs
  const [verificationCode, setVerificationCode] = useState("");
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [backupCodesAcknowledged, setBackupCodesAcknowledged] = useState(false);
  const [showSecretInActiveView, setShowSecretInActiveView] = useState(false);

  // Live 30s TOTP timer countdown
  const [secondsRemaining, setSecondsRemaining] = useState(30);

  // Server Live Validation Test (when 2FA is active)
  const [testCodeInput, setTestCodeInput] = useState("");
  const [testResult, setTestResult] = useState<{
    valid: boolean;
    method?: string;
    message?: string;
    remainingBackupCodes?: number;
  } | null>(null);
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState("");

  // Disable 2FA modal state
  const [isDisabling, setIsDisabling] = useState(false);
  const [disableCodeInput, setDisableCodeInput] = useState("");

  useEffect(() => {
    if (isOpen && activeProfile) {
      resetModalState();
      // If 2FA is not enabled, request a fresh setup package from the server
      if (!activeProfile.totpEnabled) {
        initiateServerSetupPackage();
      }
    }
  }, [isOpen, activeProfile]);

  // Update 30-second TOTP cycle countdown
  useEffect(() => {
    let interval: any;
    if (isOpen) {
      const updateTimer = () => {
        const nowSec = Math.floor(Date.now() / 1000);
        const rem = 30 - (nowSec % 30);
        setSecondsRemaining(rem);
      };

      updateTimer();
      interval = setInterval(updateTimer, 1000);
    }
    return () => clearInterval(interval);
  }, [isOpen]);

  const resetModalState = () => {
    setStep(1);
    setServerError("");
    setServerSuccess("");
    setVerificationCode("");
    setCopiedSecret(false);
    setCopiedCodes(false);
    setBackupCodesAcknowledged(false);
    setTestCodeInput("");
    setTestResult(null);
    setTestError("");
    setIsDisabling(false);
    setDisableCodeInput("");
  };

  // Fetch setup package from real server API `/api/2fa/generate-setup`
  const initiateServerSetupPackage = async () => {
    if (!activeProfile) return;
    setLoading(true);
    setServerError("");
    try {
      const res = await fetch("/api/2fa/generate-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: activeProfile.id,
          email: activeProfile.email || activeProfile.id,
          profile: activeProfile
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate server 2FA package.");
      }
      setSecret(data.secret);
      setQrCodeDataUrl(data.qrCodeDataUrl);
      setOtpauthUri(data.otpauthUri);
      setBackupCodes(data.backupCodes || []);
    } catch (err: any) {
      setServerError(err.message || "Could not connect to server 2FA generator.");
    } finally {
      setLoading(false);
    }
  };

  // Handle Copy Secret
  const handleCopySecret = () => {
    const secToCopy = secret || activeProfile?.totpSecret || "";
    navigator.clipboard.writeText(secToCopy);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  // Handle Copy Backup Codes
  const handleCopyBackupCodes = () => {
    const codesToCopy = backupCodes.length > 0 ? backupCodes : activeProfile?.backupCodes || [];
    navigator.clipboard.writeText(codesToCopy.join("\n"));
    setCopiedCodes(true);
    setTimeout(() => setCopiedCodes(false), 2000);
  };

  // Handle Download Backup Codes File
  const handleDownloadBackupCodes = () => {
    const codesToDownload = backupCodes.length > 0 ? backupCodes : activeProfile?.backupCodes || [];
    const fileContent = `=====================================================
ART FOR ALL (AFA) - EMERGENCY 2FA RECOVERY CODES
Account ID: ${activeProfile?.id || "Artist Profile"}
Email: ${activeProfile?.email || "N/A"}
Generated: ${new Date().toLocaleString()}
=====================================================

These emergency recovery codes allow access if you lose 
your 2FA authenticator device. Each code can be used ONLY ONCE.

RECOVERY CODES:
${codesToDownload.map((c, i) => `${i + 1}. ${c}`).join("\n")}

IMPORTANT: Store this document in a safe, encrypted location.
=====================================================`;

    const blob = new Blob([fileContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `afa_2fa_recovery_codes_${activeProfile?.id || "user"}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Verify and Activate 2FA on Server
  const handleVerifyAndActivateOnServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    setServerError("");
    setServerSuccess("");

    const code = verificationCode.trim();
    if (!code || code.length !== 6) {
      setServerError("Please enter a valid 6-digit authenticator code.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/2fa/verify-and-activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: activeProfile.id,
          profile: activeProfile,
          secret,
          code,
          backupCodes
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Server verification failed.");
      }

      setServerSuccess("2FA successfully verified and activated!");
      if (data.profile) {
        onUpdateProfile(data.profile);
      }
      setTimeout(() => {
        setServerSuccess("");
      }, 3000);
    } catch (err: any) {
      setServerError(err.message || "Failed to verify 2FA code with server.");
    } finally {
      setLoading(false);
    }
  };

  // Live Server Validation Test (when 2FA is active)
  const handleTestServerValidation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    setTestError("");
    setTestResult(null);

    const code = testCodeInput.trim();
    if (!code) {
      setTestError("Please enter a 6-digit TOTP code or backup code to test.");
      return;
    }

    setTestLoading(true);
    try {
      const res = await fetch("/api/2fa/validate-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: activeProfile.id,
          profile: activeProfile,
          code
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Server rejected 2FA validation code.");
      }

      setTestResult(data);
      if (data.method === "backup_code" && activeProfile) {
        // Refresh local status if backup code was consumed
        fetch2FaStatus();
      }
    } catch (err: any) {
      setTestError(err.message || "Server verification failed.");
    } finally {
      setTestLoading(false);
    }
  };

  // Regenerate Backup Codes on Server
  const handleRegenerateBackupCodes = async () => {
    if (!activeProfile) return;
    setLoading(true);
    setServerError("");
    try {
      const res = await fetch("/api/2fa/regenerate-backup-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          profileId: activeProfile.id,
          profile: activeProfile 
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to regenerate backup codes.");
      }
      setBackupCodes(data.backupCodes || []);
      if (data.profile) {
        onUpdateProfile(data.profile);
      }
      setServerSuccess("Fresh emergency recovery codes generated and saved!");
      setTimeout(() => setServerSuccess(""), 4000);
    } catch (err: any) {
      setServerError(err.message || "Failed to regenerate backup codes.");
    } finally {
      setLoading(false);
    }
  };

  // Disable 2FA Protection on Server
  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    setServerError("");
    setLoading(true);
    try {
      const res = await fetch("/api/2fa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: activeProfile.id,
          profile: activeProfile,
          code: disableCodeInput.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to disable 2FA on server.");
      }

      if (data.profile) {
        onUpdateProfile(data.profile);
      }
      setIsDisabling(false);
      onClose();
    } catch (err: any) {
      setServerError(err.message || "Error disabling 2FA protection.");
    } finally {
      setLoading(false);
    }
  };

  const fetch2FaStatus = async () => {
    if (!activeProfile) return;
    try {
      const res = await fetch(`/api/2fa/status/${encodeURIComponent(activeProfile.id)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.backupCodes) {
          setBackupCodes(data.backupCodes);
        }
      }
    } catch (e) {
      // ignore
    }
  };

  if (!isOpen) return null;

  const isTotpActive = !!activeProfile?.totpEnabled;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-8">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-5 bg-slate-900 text-white border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                Two-Factor Authentication
                <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Active Security
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Two-step verification and emergency recovery management
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {/* Server Global Error / Success Notifications */}
          {serverError && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-start space-x-3 text-rose-600 dark:text-rose-400 text-sm animate-shake">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold">Server Action Failed</p>
                <p className="text-xs mt-0.5 opacity-90">{serverError}</p>
              </div>
            </div>
          )}

          {serverSuccess && (
            <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start space-x-3 text-emerald-600 dark:text-emerald-400 text-sm animate-fade-in">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold font-sans">Server Security Confirmed</p>
                <p className="text-xs mt-0.5 opacity-90">{serverSuccess}</p>
              </div>
            </div>
          )}

          {/* SECTION A: IF 2FA IS ALREADY ACTIVE ON SERVER */}
          {isTotpActive ? (
            <div className="space-y-6">
              {/* Active Security Card */}
              <div className="p-5 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent border border-emerald-500/30 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center space-x-4">
                  <div className="w-12 h-12 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/20 shrink-0">
                    <ShieldCheck className="w-7 h-7" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        2FA Protection is ACTIVE
                      </h3>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping mr-1.5"></span>
                        Active on Server
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Account <span className="font-mono text-emerald-600 dark:text-emerald-400">{activeProfile?.email || activeProfile?.id}</span> is protected by TOTP authenticator & server key verification.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setIsDisabling(true)}
                  className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0"
                >
                  <Unlock className="w-4 h-4" />
                  Disable 2FA
                </button>
              </div>

              {/* Server Live Code Audit Verification Card */}
              <div className="p-5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Smartphone className="w-5 h-5 text-indigo-500" />
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Test Live Server Code Check
                    </h4>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    Cycle step ends in {secondsRemaining}s
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Enter your current 6-digit authenticator code or single-use recovery code to verify that the server checks it live against your registered key.
                </p>

                <form onSubmit={handleTestServerValidation} className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      maxLength={12}
                      value={testCodeInput}
                      onChange={(e) => setTestCodeInput(e.target.value)}
                      placeholder="e.g. 123456 or A1B2-C3D4"
                      className="w-full px-4 py-2.5 font-mono text-sm tracking-widest bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={testLoading || !testCodeInput.trim()}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 flex items-center gap-2 shrink-0"
                  >
                    {testLoading ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        Check Server
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>

                {testError && (
                  <div className="p-3 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{testError}</span>
                  </div>
                )}

                {testResult && (
                  <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl space-y-1">
                    <div className="flex items-center gap-2 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      Server Verified: {testResult.message}
                    </div>
                    <p className="text-[11px] opacity-80 pl-6">
                      Verification Method: <span className="font-mono font-semibold uppercase">{testResult.method}</span>
                    </p>
                  </div>
                )}
              </div>

              {/* Secret Key & Emergency Backup Recovery Codes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Base32 Secret Key viewer */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Key className="w-4 h-4 text-amber-500" />
                      Secret Key Constant
                    </span>
                    <button
                      onClick={() => setShowSecretInActiveView(!showSecretInActiveView)}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                    >
                      {showSecretInActiveView ? "Hide Secret" : "Reveal Secret"}
                    </button>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between">
                    <code className="text-xs font-mono tracking-wider font-semibold text-slate-800 dark:text-slate-200">
                      {showSecretInActiveView
                        ? activeProfile?.totpSecret || "N/A"
                        : "•••• •••• •••• ••••"}
                    </code>
                    <button
                      onClick={handleCopySecret}
                      className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-md"
                      title="Copy Secret Key"
                    >
                      {copiedSecret ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Emergency Recovery Codes count */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Lock className="w-4 h-4 text-indigo-500" />
                      Emergency Recovery Codes
                    </span>
                    <span className="text-[11px] font-mono bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full font-bold">
                      {(activeProfile?.backupCodes || backupCodes).length} Unused
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handleCopyBackupCodes}
                      className="flex-1 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors flex items-center justify-center gap-1.5"
                    >
                      {copiedCodes ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy Codes
                    </button>
                    <button
                      onClick={handleDownloadBackupCodes}
                      className="py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors flex items-center justify-center gap-1.5"
                      title="Download text backup file"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                    </button>
                    <button
                      onClick={handleRegenerateBackupCodes}
                      disabled={loading}
                      className="py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 transition-colors flex items-center justify-center gap-1.5"
                      title="Regenerate single-use backup codes"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Recovery Codes List */}
              <div className="p-4 bg-slate-900 text-white rounded-2xl space-y-3">
                <p className="text-xs font-bold tracking-wide text-slate-400 uppercase">
                  Single-Use Server Recovery Codes List
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs text-emerald-400">
                  {(activeProfile?.backupCodes || backupCodes).map((code, idx) => (
                    <div
                      key={idx}
                      className="p-2 bg-slate-800/80 border border-slate-700/60 rounded-lg text-center font-bold tracking-widest select-all"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>

              {/* Disable Confirmation Form */}
              {isDisabling && (
                <div className="p-5 bg-rose-500/10 border border-rose-500/30 rounded-2xl space-y-4 animate-fade-in">
                  <div className="flex items-center space-x-2 text-rose-600 dark:text-rose-400 font-bold text-sm">
                    <ShieldAlert className="w-5 h-5" />
                    <span>Confirm Disabling Two-Factor Authentication</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Disabling 2FA will remove server TOTP verification from your account. Please confirm by entering your current 6-digit TOTP authenticator code or backup code.
                  </p>
                  <form onSubmit={handleDisable2FA} className="flex gap-2">
                    <input
                      type="text"
                      maxLength={12}
                      value={disableCodeInput}
                      onChange={(e) => setDisableCodeInput(e.target.value)}
                      placeholder="Enter 2FA Code"
                      className="flex-1 px-4 py-2 font-mono text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      Confirm Disable
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDisabling(false)}
                      className="px-4 py-2 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </form>
                </div>
              )}
            </div>
          ) : (
            /* SECTION B: WIZARD SETUP FLOW (IF 2FA IS NOT ENABLED) */
            <div className="space-y-6">
              {/* Step Navigation Dots */}
              <div className="flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center space-x-2">
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                      step === 1
                        ? "bg-indigo-600 text-white"
                        : step > 1
                        ? "bg-emerald-500 text-white"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    1
                  </span>
                  <span className={`text-xs font-bold ${step === 1 ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500"}`}>
                    Scan QR Code
                  </span>
                </div>

                <div className="w-8 h-0.5 bg-slate-200 dark:bg-slate-700" />

                <div className="flex items-center space-x-2">
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                      step === 2
                        ? "bg-indigo-600 text-white"
                        : step > 2
                        ? "bg-emerald-500 text-white"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    2
                  </span>
                  <span className={`text-xs font-bold ${step === 2 ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500"}`}>
                    Backup Codes
                  </span>
                </div>

                <div className="w-8 h-0.5 bg-slate-200 dark:bg-slate-700" />

                <div className="flex items-center space-x-2">
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                      step === 3
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    3
                  </span>
                  <span className={`text-xs font-bold ${step === 3 ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500"}`}>
                    Server Activation
                  </span>
                </div>
              </div>

              {/* STEP 1: SCAN QR CODE */}
              {step === 1 && (
                <div className="space-y-5 animate-fade-in">
                  <div className="text-center space-y-1">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center justify-center gap-2">
                      <QrCode className="w-5 h-5 text-indigo-500" />
                      Step 1: Scan QR Code with Authenticator App
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Open Google Authenticator, Authy, Bitwarden, 1Password, or 2FAS and scan this code.
                    </p>
                  </div>

                  {/* QR Code display card */}
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-6 p-6 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <div className="p-3 bg-white rounded-2xl shadow-md border border-slate-200 shrink-0">
                      {loading ? (
                        <div className="w-48 h-48 flex items-center justify-center text-slate-400">
                          <RefreshCw className="w-8 h-8 animate-spin" />
                        </div>
                      ) : qrCodeDataUrl ? (
                        <img
                          src={qrCodeDataUrl}
                          alt="2FA TOTP QR Code"
                          className="w-48 h-48 object-contain rounded-lg"
                        />
                      ) : (
                        <div className="w-48 h-48 flex items-center justify-center text-rose-500 text-xs text-center p-4">
                          Failed to load QR code
                        </div>
                      )}
                    </div>

                    <div className="space-y-4 max-w-xs text-left">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          Or enter secret key manually:
                        </label>
                        <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl flex items-center justify-between">
                          <code className="text-xs font-mono font-bold tracking-wider text-indigo-600 dark:text-indigo-400 select-all">
                            {secret ? secret.match(/.{1,4}/g)?.join(" ") : "LOADING..."}
                          </code>
                          <button
                            onClick={handleCopySecret}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md"
                            title="Copy Secret Key"
                          >
                            {copiedSecret ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-500 space-y-1">
                        <p className="font-semibold text-slate-700 dark:text-slate-300">Compatible Authenticator Apps:</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          <li>Google Authenticator</li>
                          <li>Authy / Twilio</li>
                          <li>1Password / Bitwarden</li>
                          <li>2FAS / YubiKey TOTP</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => setStep(2)}
                      disabled={!secret}
                      className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 flex items-center gap-2"
                    >
                      Next: Backup Codes
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: SAVE RECOVERY CODES */}
              {step === 2 && (
                <div className="space-y-5 animate-fade-in">
                  <div className="text-center space-y-1">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center justify-center gap-2">
                      <Key className="w-5 h-5 text-amber-500" />
                      Step 2: Save Emergency Recovery Codes
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      These single-use emergency recovery codes guarantee access if you lose your device.
                    </p>
                  </div>

                  {/* Backup codes card */}
                  <div className="p-5 bg-slate-900 text-white rounded-2xl space-y-4 shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        8 Single-Use Recovery Codes
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            handleCopyBackupCodes();
                            setBackupCodesAcknowledged(true);
                          }}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedCodes ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedCodes ? "Copied!" : "Copy All"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleDownloadBackupCodes();
                            setBackupCodesAcknowledged(true);
                          }}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download .txt
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-sm">
                      {backupCodes.map((code, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 bg-slate-800/90 border border-slate-700 rounded-xl text-center font-bold tracking-widest text-emerald-400 select-all"
                        >
                          {code}
                        </div>
                      ))}
                    </div>

                    <label className="flex items-center gap-2.5 pt-2 border-t border-slate-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={backupCodesAcknowledged}
                        onChange={(e) => setBackupCodesAcknowledged(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-slate-900"
                      />
                      <span className="text-xs text-slate-300">
                        I have copied or downloaded my recovery codes to a secure location
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="px-5 py-2.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      disabled={!backupCodesAcknowledged}
                      className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                    >
                      Next: Verify Code
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: VERIFY & ACTIVATE */}
              {step === 3 && (
                <div className="space-y-5 animate-fade-in">
                  <div className="text-center space-y-1">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center justify-center gap-2">
                      <Lock className="w-5 h-5 text-emerald-500" />
                      Step 3: Verify Authenticator Code
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Enter the 6-digit passcode currently shown in your authenticator app to enable 2FA on your account.
                    </p>
                  </div>

                  <form onSubmit={handleVerifyAndActivateOnServer} className="space-y-5 max-w-sm mx-auto">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          6-Digit Authenticator Code
                        </label>
                        <span className="text-[11px] font-mono text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-indigo-500" />
                          Time remaining: {secondsRemaining}s
                        </span>
                      </div>

                      <div className="relative">
                        <input
                          type="text"
                          maxLength={6}
                          autoFocus
                          value={verificationCode}
                          onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ""))}
                          placeholder="000000"
                          className="w-full px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] font-bold bg-slate-50 dark:bg-slate-800/80 border-2 border-indigo-500/40 focus:border-indigo-600 rounded-2xl focus:outline-none focus:ring-4 focus:ring-indigo-500/10 text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    {/* 30s Countdown Progress Bar */}
                    <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-indigo-600 h-full transition-all duration-1000 ease-linear"
                        style={{ width: `${(secondsRemaining / 30) * 100}%` }}
                      />
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="px-4 py-3 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        Back
                      </button>
                      <button
                        type="submit"
                        disabled={loading || verificationCode.length !== 6}
                        className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-emerald-600/20 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {loading ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            Enable 2FA
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center space-x-2">
            <Lock className="w-3.5 h-3.5 text-emerald-500" />
            <span>Protected with Two-Factor Security</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
