# Deployment

Piltri runs on free tiers only: Cloudflare Pages (the site, its few server
routes, and the dataset's files), Supabase (accounts, Resources links, the
dataset manifest), GitHub Actions (deploys and the monthly data refresh).
The site left Vercel on 2026-11-28.

## Supabase

1. SQL Editor -> run `lib/supabase/schema.sql` (creates the Resources links
   table).
2. Storage -> New bucket `piltri-data`, **public**.
3. Project Settings -> API Keys: copy the project URL
   (`NEXT_PUBLIC_SUPABASE_URL`) and a **secret** key, `sb_secret_...`
   (`SUPABASE_SERVICE_ROLE_KEY` - server/pipeline only, never client-side).
   To rotate: create a new secret key, update it in `.env.local` and the
   GitHub secret, run "Deploy site", then delete the old one.

## Data

`npm run pipeline` (locally or via the GitHub workflow) builds and publishes
the dataset - see `pipeline/README.md`. The site can't build until at least
one dataset has been published. The dataset's files are served by the
Cloudflare Pages project `piltri-data` (https://piltri-data.pages.dev).

## The site (Cloudflare Pages project `piltri`)

- The pages are static files: `next.config.js` has `output: "export"`, and
  `npm run build` writes them to `out/`. Old-address redirects are in
  `public/_redirects`, response headers (noindex) in `public/_headers`.
- The server routes (`/api/...`: account deletion, admin, Resources links)
  are Cloudflare Pages Functions in `functions/api`, sharing
  `lib/cloudflare/functions.ts`. They read the project's secrets
  (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `ADMIN_PASSWORD`), which the deploy sets from the GitHub secrets.
- `.github/workflows/deploy-site.yml` ("Deploy site") builds and deploys on
  every push to `main`, by hand, and after each "Refresh dataset".
- Locally: `npm run dev` (no `/api` routes), or the real thing:
  `npm run build` then `npx wrangler pages dev out`, with the three secrets
  in a `.dev.vars` file (git-ignored).

## GitHub Actions secrets

`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `ADMIN_PASSWORD`, `CLOUDFLARE_API_TOKEN`
(permission: Cloudflare Pages - Edit), `CLOUDFLARE_ACCOUNT_ID` (Settings ->
Secrets and variables -> Actions).
`.github/workflows/refresh-dataset.yml` runs monthly and can be started by
hand from the Actions tab.
`.github/workflows/keep-supabase-awake.yml` reads one database row twice a
day: Supabase pauses a free project after a week without database reads,
and a paused project fails every site build.

## Domain

`piltri.me` - DNS at Hostinger. `www` is a CNAME to `piltri.pages.dev`,
added under Cloudflare -> Workers & Pages -> piltri -> Custom domains.

## Rollback

- Code: Cloudflare -> Workers & Pages -> piltri -> Deployments -> an
  earlier one -> "Rollback to this deployment".
- Data: the previous dataset version is kept in the bucket; re-upload its
  manifest as `v<schema>/manifest.json` (or run
  `npm run pipeline:publish <version>` for a locally built one) and run
  "Deploy site".
