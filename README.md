# ArtForAll

ArtForAll is an open-source, decentralized social art platform with built-in anti-AI PNG protection, direct creator support, universal SSO sign-in, and Mastodon/ActivityPub federation.

## Quick Start

```bash
bun install
cp .env.example .env
npm run build
npm start
```

The server listens on port `3000` by default (`http://localhost:3000`).

---

## Changing the Default Admin Account

Default admin emails are defined in **`src/data.ts`**:

```ts
export const ADMIN_EMAILS: string[] = [
  "thepurpledragons12@gmail.com"
];
```

Any user who signs in with an email listed in `ADMIN_EMAILS` (whether via email/password, Google, GitHub, Discord, Mastodon, or custom SSO) is automatically assigned the `admin` role on the server.

To change or add admins:

1. Edit `ADMIN_EMAILS` in `src/data.ts` and restart/rebuild the app, **or**
2. Set the `ADMIN_EMAIL` environment variable in `.env` (or **Settings > Secrets** in AI Studio). Both sources are checked together, case-insensitively.

---

## Connecting Mastodon & Outside Tokens (Fixing 401 Errors)

Many Mastodon, Pixelfed, and GoToSocial servers enable **Authorized Fetch** or restrict public API endpoints, returning **`401 Unauthorized`** to anonymous lookups and timeline syncs.

ArtForAll supports three ways to authenticate with Mastodon and other fediverse instances — all tokens and OAuth client secrets stay strictly on the server:

1. **One-click Mastodon OAuth (recommended)**  
   Open **Network → Connect Mastodon account**, enter your server domain (for example `mastodon.art`, `mastodon.social`, or `pixelfed.social`), and click **Connect with Mastodon**. ArtForAll automatically registers an OAuth app with your instance using `/auth/callback` and connects via a secure popup.
2. **Paste an access token per instance**  
   Under **Network → Connect Mastodon account → Use an access token instead**, paste a personal access token from your Mastodon app settings (`read:accounts`, `read:search`, `read:statuses`). ArtForAll verifies it server-side with `/api/v1/accounts/verify_credentials` and automatically attaches `Authorization: Bearer <token>` on future lookups and community syncs to that domain.
3. **Environment variables (server default)**  
   Set optional defaults in `.env` / **Settings > Secrets**:
   - `MASTODON_INSTANCE` (e.g. `mastodon.art`)
   - `MASTODON_ACCESS_TOKEN` (your read token)

---

## Universal SSO / OAuth Setup

Register these callback URLs in your OAuth provider (Google, GitHub, Discord, Keycloak, Authentik, Authelia, Okta, Auth0, etc.):

- `<YOUR_APP_URL>/auth/callback`

Configure matching variables in `.env` (see `.env.example` for the full list):

- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
- `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
- `SSO_PROVIDER_NAME`, `SSO_ISSUER_URL`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`

---

## Open Federation Endpoints

- `GET /.well-known/webfinger?resource=acct:<handle>@<domain>`
- `GET /.well-known/nodeinfo`
- `GET /api/nodeinfo/2.0`
- `GET /users/:handle` & `GET /users/:handle/outbox`
- `POST /users/:handle/inbox` & `POST /inbox`
- `GET /api/federation/info`, `GET /api/federation/peers`, `GET /api/federation/feed`

---

## License

Licensed under the Apache-2.0 / MIT compatible open-source terms documented in repository headers.
