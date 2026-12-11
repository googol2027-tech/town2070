# TOWN 2070 — Cloudflare migration

This branch contains the isolated Cloudflare migration. The production `main` branch and the Vercel deployment remain unchanged.

## Architecture
- Workers Static Assets serves the existing site files.
- `worker.js` routes supported API requests to the existing handlers through a small Vercel-style request/response adapter.
- Cloudflare Node.js compatibility is enabled to preserve the existing Node-oriented API modules during the first migration stage.
- Secrets are configured as Cloudflare Worker secrets; never commit secret values.

## Deliberately disabled in this migration
- Citizen account / citizen management APIs
- Citizen messaging, city feed, and citizen interaction endpoints
- Gomoku endpoints and scheduled citizen publication

The citizen publication book content remains a preservation requirement and must be represented as a library work, not as an enabled citizen automation.

## First-stage supported API routes
- `/api/admin`
- `/api/inquiry`
- `/api/inquiry-lookup`
- `/api/service-usage`

This adapter is an initial compatibility layer, not a production-ready release. It must pass local and preview tests before deployment. Knowledge-file loading in `api/inquiry.js`, admin feature-surface cleanup, and the complete four-book catalog reconciliation remain follow-up tasks.
