/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Artwork, ArtistProfile, ChangelogEntry, PlatformConfig } from "./types";

/**
 * Accounts listed here are always granted admin privileges when they sign in.
 * Edit this list to change default admins (or set the ADMIN_EMAIL env var).
 */
export const ADMIN_EMAILS: string[] = [
  "thepurpledragons12@gmail.com"
];

export const INITIAL_PROFILES: ArtistProfile[] = [];

export const INITIAL_ARTWORKS: Artwork[] = [];

export const DEFAULT_CONFIG: PlatformConfig = {
  ssoProviderName: "Custom SSO",
  ssoIssuerUrl: "",
  ssoClientId: "",
  keycloakAuthUrl: "",
  keycloakRealm: "",
  keycloakClientId: "",
  hostUrl: "",
  onionAddress: "",
  allowPublicIndexing: false,
  maxUploadSizeBytes: 8388608, // 8MB
  antiOcrScramblingIntensity: "medium"
};

export const PLATFORM_CHANGELOG: ChangelogEntry[] = [
  {
    version: "v2.1",
    date: "December 2026",
    title: "Stronger anti-AI shields, Open Source guide, and supporter packages",
    changes: [
      "Upgraded the image protector with a new Maximum strength level, multi-scale feature poisoning, spectral disruption, a hidden ownership tag inside every saved PNG, and an optional repeating anti-crop watermark.",
      "Added a new Developers section showing how to self-host your own open-source ArtForAll instance and connect instances together.",
      "Launched ArtForAll supporter donation packages to help keep the platform free, ad-free, and independent for artists.",
      "Updated all packages and security fixes across the platform."
    ]
  },
  {
    version: "v2.0",
    date: "December 2026",
    title: "A fresh social art feed and easy sign-in",
    changes: [
      "Rebuilt ArtForAll into a friendly social platform for artists with For You, Following, and Popular feeds, likes, reposts, replies, bookmarks, and dark mode.",
      "Added one-click lossless PNG conversion that removes photo metadata and protects artwork before you post.",
      "Added sign-in support for Google, GitHub, Discord, and any standard SSO provider."
    ]
  },
  {
    version: "v1.0",
    date: "June 2026",
    title: "Welcome to ArtForAll — our very first release",
    changes: [
      "Launched ArtForAll as a calm, ad-free home where artists can share work and get tipped directly without middlemen taking a cut.",
      "Added creator profiles with custom bio pages, galleries, and personal support links.",
      "Added username watermarks, private account mode, and password protection so artists stay in control of what they share.",
      "Added optional two-factor sign-in with an authenticator app and printable recovery codes for extra peace of mind.",
      "Added privacy-friendly browsing support for Tor / .onion visitors."
    ]
  }
];

export const FUN_LOADING_TIPS = [
  "Every upload is converted to a clean PNG with metadata stripped.",
  "You keep 100% of tips and commission payments.",
  "Follow your favorite artists to build your own chronological feed.",
  "Use the Protect tool anytime to cloak images before sharing anywhere online."
];
