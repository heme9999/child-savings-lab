# Automated Monitors (`policy-radar` & `gsc-ai-monitor`)

> Zero-cost, zero-site-impact monitoring on GitHub Actions. State snapshots persist on the orphan branch `monitor-state` and never commit to `main` or trigger the Cloudflare Pages production deploy.

## Overview

1. **Layer 1 — Official Policy Radar** (`.github/workflows/monitor-policy-radar.yml`, every 12 hours at `01:00` and `13:00` UTC + manual `workflow_dispatch`):
   - Queries Federal Register API (`documents.json` + `public-inspection-documents/current.json`) for IRS and Treasury filings.
   - Tracks core IRS Trump Accounts pages, FAQ, Form 4547 hub/instructions/PDF metadata, `trumpaccounts.gov`, White House releases (keyword-filtered), and IRS Newsroom (keyword-filtered) configured in `scripts/monitors/sources.json`.
   - Requires **no secrets** to run.
2. **Layer 2 — GSC Generative AI & Organic Traffic Monitor** (`.github/workflows/monitor-gsc-ai.yml`, daily at `15:00` UTC + manual `workflow_dispatch`):
   - Queries Google Search Console Search Analytics API (`scope: "overall"` and `scope: "generativeAi"`, `type: "web"`, `dimensions: ["date", "page"]`, Pacific Time window, `dataState: "final"`).
   - Evaluates 2-consecutive-day AI traffic drops, sitewide zero-impression outages, Route B / Dec 8 breakouts, and Monday weekly digests.
   - Exits `0` with a setup hint when `GSC_SERVICE_ACCOUNT_JSON` is not yet configured.

## Setting Up Google Search Console Credentials (Layer 2)

1. In Google Cloud Console, create (or select) a project and enable the **Google Search Console API**.
2. Go to **IAM & Admin → Service Accounts**, create a service account (e.g. `gsc-readonly-monitor`), no GCP project roles needed.
3. Under the service account's **Keys** tab, create a new **JSON** key and download it locally (never commit it to Git).
4. In **Google Search Console**, open the `sc-domain:childsavingslab.com` property → **Settings → Users and permissions → Add user**:
   - Paste the service account's `client_email` (`...@...iam.gserviceaccount.com`).
   - Grant **Restricted** (read-only) permission.
5. In GitHub (`Settings → Secrets and variables → Actions`), add the repository secrets below.

## GitHub Actions Secrets

| Secret name | Required | Description |
| --- | --- | --- |
| `GSC_SERVICE_ACCOUNT_JSON` | For Layer 2 | Raw contents of the downloaded Google Cloud service-account JSON key. |
| `GSC_SITE_URL` | Optional | Defaults to `sc-domain:childsavingslab.com`. Override (e.g. `https://childsavingslab.com/`) if using a URL-prefix property. |
| `NOTIFY_WEBHOOK_URL` | Optional | Webhook URL for HIGH/CRITICAL alerts and weekly digests (Discord, Slack, Feishu, Telegram Bot, or generic JSON). Unset = GitHub Issues only. |
| `NOTIFY_WEBHOOK_TYPE` | Optional | Explicit formatter override (`discord`, `slack`, `feishu`, `telegram`, `generic`). Auto-detected from URL prefix when omitted. |

## Local Dry-Run & Tests

```bash
# Run monitor unit tests only
npx vitest run scripts/monitors

# Dry-run Layer 1 (no GitHub Issues, no webhooks, local temp state)
node scripts/monitors/policy-radar.mjs --state-dir .monitor-state/state --dry-run

# Dry-run Layer 2 (prints setup hint and exits 0 if GSC_SERVICE_ACCOUNT_JSON is unset)
node scripts/monitors/gsc-ai-monitor.mjs --state-dir .monitor-state/state --dry-run
```
