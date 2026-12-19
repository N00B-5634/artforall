/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { Heart, ShieldCheck, Server, Code2, Check, Loader2, AlertCircle } from "lucide-react";
import { useSearchParams } from "react-router-dom";

interface DonationTier {
  id: string;
  name: string;
  monthly: number;
  oneTime: number;
  tagline: string;
  perks: string[];
  highlight?: boolean;
}

const TIERS: DonationTier[] = [
  {
    id: "sketch",
    name: "Sketch Supporter",
    monthly: 5,
    oneTime: 15,
    tagline: "Keep the lights on and the feed ad-free.",
    perks: [
      "Covers lossless PNG storage for dozens of artists",
      "Keeps ArtForAll free with zero tracking or ads",
      "Funds ongoing open-source maintenance"
    ]
  },
  {
    id: "studio",
    name: "Studio Backer",
    monthly: 15,
    oneTime: 45,
    tagline: "Power stronger anti-AI image protections.",
    highlight: true,
    perks: [
      "Directly funds stronger Nightshade/Glaze/Mist-style shielding",
      "Covers high-bandwidth PNG delivery for growing galleries",
      "Helps publish guides for self-hosted artist servers"
    ]
  },
  {
    id: "patron",
    name: "Patron of Artists",
    monthly: 35,
    oneTime: 120,
    tagline: "Protect independent art across the entire network.",
    perks: [
      "Supports community instances and Tor .onion hosting",
      "Funds security audits, 2FA, and privacy engineering",
      "Keeps ArtForAll independent from venture funding or AI deals"
    ]
  }
];

export default function DonateView() {
  const [searchParams] = useSearchParams();
  const [billing, setBilling] = useState<"monthly" | "one_time">("monthly");
  const [customAmount, setCustomAmount] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    const payment = searchParams.get("payment");
    if (payment === "success") {
      setStatusMsg({
        type: "success",
        text: "Thank you so much for supporting ArtForAll and keeping independent art protected!"
      });
    } else if (payment === "cancel") {
      setStatusMsg({
        type: "info",
        text: "Checkout was canceled — no charge was made."
      });
    }
  }, [searchParams]);

  const startCheckout = async (id: string, title: string, amount: number) => {
    if (!Number.isFinite(amount) || amount < 1) {
      setStatusMsg({ type: "error", text: "Please enter a donation amount of at least $1." });
      return;
    }
    setLoadingId(id);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/payments/stripe/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "donation",
          billing,
          title,
          price: amount,
          artistName: "ArtForAll"
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.url) {
        setStatusMsg({
          type: "error",
          text: data?.error || "Card checkout is not available right now."
        });
        return;
      }
      window.location.assign(data.url);
    } catch {
      setStatusMsg({ type: "error", text: "Could not reach the server to start checkout." });
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-fade-in" id="donate-view">
      {/* Hero */}
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 tracking-wide uppercase">
          Community Funded · Open Source
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
          Keep ArtForAll free & protected from AI scraping
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          We never sell ads, never sell your data, and never train AI on your artwork. Every donation goes straight into hosting lossless images, hardening anti-AI shields, and keeping our open-source code moving forward.
        </p>

        {/* Billing Toggle */}
        <div className="pt-2 flex justify-center">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-full">
            <button
              type="button"
              onClick={() => setBilling("monthly")}
              className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                billing === "monthly"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling("one_time")}
              className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                billing === "one_time"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              One-time
            </button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`max-w-xl mx-auto p-3.5 rounded-xl text-xs font-medium flex items-start gap-2 ${
            statusMsg.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300"
              : statusMsg.type === "error"
              ? "bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300"
              : "bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Packages */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
        {TIERS.map((tier) => {
          const amount = billing === "monthly" ? tier.monthly : tier.oneTime;
          const isLoading = loadingId === tier.id;
          return (
            <div
              key={tier.id}
              className={`rounded-2xl p-6 flex flex-col gap-5 border transition-colors ${
                tier.highlight
                  ? "bg-slate-900 dark:bg-blue-600/15 border-slate-900 dark:border-blue-500/60 text-white"
                  : "bg-white dark:bg-[#14171c] border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold">{tier.name}</h2>
                  {tier.highlight && (
                    <span className="text-[11px] font-semibold text-amber-300 dark:text-blue-300">
                      Most popular
                    </span>
                  )}
                </div>
                <p
                  className={`text-xs ${
                    tier.highlight ? "text-slate-300" : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {tier.tagline}
                </p>
              </div>

              <div className="flex items-baseline gap-1 tabular-nums">
                <span className="font-display text-4xl font-extrabold">${amount}</span>
                <span
                  className={`text-xs ${
                    tier.highlight ? "text-slate-300" : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {billing === "monthly" ? "/ month" : "once"}
                </span>
              </div>

              <ul className="space-y-2.5 text-xs flex-1">
                {tier.perks.map((perk, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    <Check
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        tier.highlight ? "text-emerald-400" : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    />
                    <span className={tier.highlight ? "text-slate-200" : "text-slate-700 dark:text-slate-300"}>
                      {perk}
                    </span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={Boolean(loadingId)}
                onClick={() =>
                  startCheckout(
                    tier.id,
                    `ArtForAll — ${tier.name} (${billing === "monthly" ? "Monthly" : "One-time"})`,
                    amount
                  )
                }
                className={`w-full py-2.5 rounded-full text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  tier.highlight
                    ? "bg-blue-600 hover:bg-blue-500 text-white"
                    : "bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90"
                }`}
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Heart className="w-4 h-4" />
                )}
                <span>Donate ${amount}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Custom Amount */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          startCheckout(
            "custom",
            `ArtForAll — Custom Donation (${billing === "monthly" ? "Monthly" : "One-time"})`,
            Number(customAmount)
          );
        }}
        className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 max-w-2xl mx-auto"
      >
        <div className="space-y-0.5">
          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Give a custom amount
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every dollar helps keep independent art safe online.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">$</span>
            <input
              type="number"
              min="1"
              max="10000"
              step="1"
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
              placeholder="25"
              className="w-28 pl-7 pr-3 py-2 text-sm font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 tabular-nums"
            />
          </div>
          <button
            type="submit"
            disabled={Boolean(loadingId) || !customAmount}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer shrink-0"
          >
            {loadingId === "custom" ? "Opening..." : "Support"}
          </button>
        </div>
      </form>

      {/* Where donations go */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <p><strong className="text-slate-900 dark:text-white">Anti-AI protection:</strong> Stronger image cloaking, ownership tags, and metadata stripping.</p>
        </div>
        <div className="flex items-start gap-2.5">
          <Server className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <p><strong className="text-slate-900 dark:text-white">Servers & storage:</strong> Fast hosting for lossless PNG uploads and Tor onion privacy.</p>
        </div>
        <div className="flex items-start gap-2.5">
          <Code2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <p><strong className="text-slate-900 dark:text-white">Open source:</strong> Documentation, security updates, and tools for self-hosters.</p>
        </div>
      </div>
    </div>
  );
}
