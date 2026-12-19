/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Code2, Server, Link2, ShieldCheck, Copy, Check, ArrowRight, Terminal } from "lucide-react";
import { UserSession } from "../types";

interface DevelopersViewProps {
  userSession: UserSession;
  onOpenAuthModal: () => void;
}

const SELF_HOST_SNIPPET = `# 1. Clone the open-source repository
git clone https://github.com/artforall-org/artforall.git
cd artforall

# 2. Install packages (Bun or npm)
bun install

# 3. Configure environment variables
cp .env.example .env
# Add your Google / GitHub / Discord / custom SSO keys & ADMIN_EMAIL

# 4. Build and run your own instance on port 3000
npm run build
npm start`;

const CONNECT_INSTANCES_SNIPPET = `# .env for connecting multiple ArtForAll instances via shared SSO
APP_URL=https://art.yourdomain.com
SSO_PROVIDER_NAME="ArtForAll Network"
SSO_ISSUER_URL=https://auth.yourdomain.com/application/o/artforall/
SSO_CLIENT_ID=your-client-id
SSO_CLIENT_SECRET=your-client-secret

# Optional: expose over Tor hidden service
ONION_ADDRESS=yourlongv3address.onion`;

const API_SNIPPET = `# Federation discovery (WebFinger, NodeInfo 2.0, ActivityPub)
curl "https://art.yourdomain.com/.well-known/webfinger?resource=acct:artist@art.yourdomain.com"
curl https://art.yourdomain.com/.well-known/nodeinfo
curl https://art.yourdomain.com/api/nodeinfo/2.0
curl https://art.yourdomain.com/users/artist
curl https://art.yourdomain.com/users/artist/outbox

# Peer communities & federated feed
curl https://art.yourdomain.com/api/federation/info
curl https://art.yourdomain.com/api/federation/peers
curl https://art.yourdomain.com/api/federation/feed

# Read public artworks or profiles from any instance
curl https://art.yourdomain.com/api/artworks
curl https://art.yourdomain.com/api/profiles

# Run server-side adversarial protection (returns lossless PNG + metrics)
curl -X POST https://art.yourdomain.com/api/images/protect \\
  -H "Content-Type: application/json" \\
  -d '{"imageDataUrl":"data:image/png;base64,...","algorithm":"di-fgsm","epsilon":12,"mode":"untargeted","useEoT":true,"useEdgeMask":true}'

# GPU PyTorch pipeline (real CLIP ViT-L/14, SigLIP, SD VAE, DiffJPEG, LPIPS, DINOv2 eval)
python scripts/adversarial_poison.py input.jpg protected.png \\
  --algorithm di-fgsm --epsilon 12 --steps 60 --eot 4 --mode untargeted`;

function CopyBlock({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800">
        <span className="text-xs font-medium text-slate-300 inline-flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-emerald-400" />
          {title}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="p-4 text-xs font-mono leading-relaxed overflow-x-auto text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function DevelopersView({ userSession, onOpenAuthModal }: DevelopersViewProps) {
  const callbackUrl = `${window.location.origin}/auth/callback`;

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-fade-in" id="developers-view">
      {/* Header */}
      <div className="space-y-3">
        <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 tracking-wide uppercase">
          Open Source · MIT License
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
          Build with & self-host ArtForAll
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          ArtForAll is <strong>100% Open Source</strong>. Run your own community art space, link multiple instances together with shared OpenID Connect SSO, and help keep artist-owned platforms alive.
        </p>
      </div>

      {/* Sign Up Callout */}
      <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            New here? Join our main community first
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Create a free artist account to test posting, image protection, 2FA, and SSO before launching your own server.
          </p>
        </div>
        {userSession.type === "guest" && (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer shrink-0 self-start sm:self-center"
          >
            <span>Sign up free</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <Code2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">Open Source</h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Audit every line of code, inspect our anti-AI pixel filters, fork it for your studio, or contribute improvements.
          </p>
        </div>

        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <Server className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">Self-host anywhere</h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Single Node.js + Express server with Vite build. Deploy on a VPS, home server, Docker container, or Tor hidden service.
          </p>
        </div>

        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <Link2 className="w-5 h-5 text-rose-600 dark:text-rose-400" />
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">Connect instances</h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Link separate community galleries together using one shared OpenID Connect identity provider (Authentik, Keycloak, Authelia, Okta, or Auth0).
          </p>
        </div>
      </div>

      {/* Step 1: Self-Hosting */}
      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            1. Host your own instance
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Requirements: Node.js 20+ (or Bun), a domain with HTTPS, and a few environment variables.
          </p>
        </div>
        <CopyBlock title="Quick start (Terminal)" code={SELF_HOST_SNIPPET} />
      </section>

      {/* Step 2: Connecting Instances */}
      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            2. Connect instances & shared SSO
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Point multiple ArtForAll servers at the same OpenID Connect issuer so artists can sign into any connected gallery with one account. Register each server's callback URL in your SSO provider:
          </p>
          <p className="text-xs font-mono bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-800 dark:text-slate-200 break-all">
            {callbackUrl}
          </p>
        </div>
        <CopyBlock title=".env configuration for connected instances" code={CONNECT_INSTANCES_SNIPPET} />
      </section>

      {/* Step 3: API Endpoints */}
      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            3. Instance API endpoints
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Use these JSON endpoints to sync public directories, check provider health, or run lossless PNG protection from external tools.
          </p>
        </div>
        <CopyBlock title="Public & protection endpoints" code={API_SNIPPET} />
      </section>

      {/* Security Checklist */}
      <section className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-slate-900 dark:text-white">
          <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h2 className="font-display text-base font-bold">Checklist before going live</h2>
        </div>
        <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400 list-disc pl-5 leading-relaxed">
          <li>Serve your instance behind HTTPS (Caddy, Nginx, or Cloudflare Tunnel) so OAuth cookies stay protected.</li>
          <li>Keep all client secrets inside server environment variables — never commit <code className="font-mono text-xs">.env</code> to Git.</li>
          <li>Set <code className="font-mono text-xs">ADMIN_EMAIL</code> so your first SSO sign-in receives admin access automatically.</li>
          <li>Back up <code className="font-mono text-xs">database.json</code> regularly (or use the one-click export in Admin Console).</li>
        </ul>
      </section>
    </div>
  );
}
