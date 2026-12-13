# TOWN 2070 — Cloudflare migration

This branch contains the isolated Cloudflare migration. The production `main` branch and the Vercel deployment remain unchanged.

## Official Cloudflare address
- Public site: `https://town2070.figured.workers.dev/`
- Administrator page: `https://town2070.figured.workers.dev/admin/` (administrator authentication required; do not share credentials).
- The account-level `workers.dev` subdomain is `figured`; the Worker name remains `town2070`.

## Architecture
- Workers Static Assets serves the existing site files and book JSON documents.
- Cloudflare D1 is the target database for application records.
- No R2 bucket or paid object-storage subscription is required for the current static book catalog.
- Secrets are configured as Cloudflare Worker secrets; never commit secret values.

## Preserved publication assets
- The static book catalog contains four works:
  - `town2070-philosophy-history-001` — 동서양 철학사
  - `town2070-education-mathematics-001` — 교육 수학
  - `town2070-big-history-001` — 빅히스토리
  - `library-singularity-after-2070` — 특이점 이후의 세상
- The citizen publication `publication-first-issue-2070` — 도시를 기록하는 사람들 — is preserved as a separate static JSON document.
- The three pre-existing book JSON files remain unchanged. The fourth book and publication were exported from Supabase into new static files; the original Supabase records were not modified.
- The static catalog is not yet wired into the public archive UI. That integration is a remaining migration task.

## Deliberately disabled in this migration
- Citizen account / citizen management APIs
- Citizen messaging, city feed, citizen interaction and automated citizen publication endpoints
- Gomoku endpoints

The citizen publication's editorial content remains preserved as a static archive document; no citizen automation is enabled.

## D1 baseline
- D1 database binding: `DB`
- Initial schema migration: `migrations/0001_initial_schema.sql`
- The migration defines settings, archive comments/recommendations, inquiries, inquiry logs and request rate-limit tables.
- The baseline schema has been created in the Cloudflare D1 database and verified. Public banner/timeline settings and three archive recommendation rows were copied. Legacy inquiry records were not copied. The legacy archive comment table contained zero rows at migration time.

## Current API status
- Public inquiry submission (`/api/inquiry`) and private inquiry lookup/deletion (`/api/inquiry-lookup`) now use D1 directly, PBKDF2 password hashes, D1-backed request throttling and the existing content moderation rules.
- Public archive settings (banner and 24 timeline entries) were copied read-only from Supabase into `app_settings`; `/api/admin?action=public` now reads D1 and attaches the static citizen publication JSON. Citizen account/profile/relationship data is deliberately excluded.
- Archive recommendations now use D1. The three existing Supabase recommendations were copied into D1 without modifying the original rows.
- Public archive comments now use D1 with visitor UUID identity, visitor-owned edit/delete, page-level replies, private comments and moderation. Existing Supabase archive comment count was zero at migration time. Administrator comment review/status/delete routes now use D1.
- Administrator settings GET/PUT now use D1 and static repository-backed book/publication files. The admin UI hides citizen automation, citizen account management, event/news management, Supabase/Vercel usage panels and image upload controls. The public UI hides citizen profiles, citizen chat, event feeds and relationship pages; the archive and inquiry surfaces remain; the citizen-oriented city simulation is hidden. Static image assets remain repository-backed; R2 is not enabled. The static asset ignore list also excludes server source, environment files and SQL migration files.
- Administrator inquiry listing, AI logs, moderation logs, AI re-check, edit, reply, status change and deletion are routed to D1 through the existing administrator session cookie.
- Worker runtime now imports only D1-native handlers. The legacy Vercel/Supabase API source files remain in the repository for the untouched `main` branch history but are not imported by the Cloudflare Worker. The Cloudflare branch retains the Google GenAI SDK dependency used by `api/inquiry-d1.js` for Gemini-powered inquiry answers; the Gemini API key is supplied through the `GEMINI_API_KEY` Worker Secret.
- Administrator login/logout/session verification run in the Worker using the existing `town2070_admin` HMAC cookie format and `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` Worker Secret bindings. Cloudflare currently lists these secret bindings; their values remain private and were not retrieved.
- R2 remains deferred. Static books and current images can be served as Workers Static Assets.

## Release rule
Do not switch production traffic or remove the Vercel/Supabase originals until D1 schema, all four books, citizen publication content, public archive rendering, inquiry flows and required comments have been migrated and verified.

## Deployment and required secrets
- The Cloudflare Worker is active at `https://town2070.figured.workers.dev/`. Cloudflare reports the account-level subdomain as `figured` and the Worker name as `town2070`.
- The deployed Worker has the `ASSETS` and `DB` bindings. Cloudflare Worker settings list secret bindings named `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, and `GEMINI_API_KEY`. Secret values were not retrieved or exposed. End-to-end validation of public pages, administrator login, and Gemini inquiry responses must still be performed before declaring the migration fully verified.
- Keep the existing Vercel production site as the live public site until the latest Worker build is deployed and its public archive, comments, recommendations, administrator access and inquiry flow are tested end to end.
