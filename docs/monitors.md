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

## Alert Rules & Delivery

| Monitor | Condition | Severity | Label | Webhook |
| --- | --- | --- | --- | --- |
| Policy radar | Unseen Federal Register `document_number` (published or public inspection) | HIGH | `monitor:policy-change` | yes |
| Policy radar | IRS / TrumpAccounts.gov page main-text or revision change (with diff + pages to re-check) | HIGH | `monitor:policy-change` | yes |
| Policy radar | Form 4547 PDF `Last-Modified` / `Content-Length` change | HIGH | `monitor:policy-change` | yes |
| Policy radar | New keyword-matched link on White House / IRS Newsroom lists | MEDIUM | `monitor:policy-change` | no |
| Policy radar | A target failed ≥ 4 consecutive runs (each run retries twice with backoff) | WARN | `monitor:health` | no |
| GSC | No overall rows for T-2..T-5 while earlier days had impressions, or a known-complete day reported with 0 impressions | CRITICAL | `monitor:gsc-alert` | yes |
| GSC | `/forms/form-4547-guide/` AI impressions ≥ 40% below their trailing 7-day average on both latest complete days (baselines ≥ 100/day) | HIGH | `monitor:gsc-alert` | yes |
| GSC | Sitewide AI impressions ≥ 45% below trailing 7-day average on both latest complete days | HIGH | `monitor:gsc-alert` | yes |
| GSC | Route B / Dec 8 page with latest-complete-day AI impressions ≥ 100 and ≥ 2× its previous-7-day average | INFO | listed in digest | no |
| GSC | Monday (Pacific Time) weekly digest, or `force_digest` | DIGEST | `monitor:weekly-digest` | yes |

- **Latest complete day:** Search Console's final data can lag more than 2 days. Each run sends a small freshness probe (`dataState: "all"`, `dimensions: ["date"]`) and uses the documented `metadata.first_incomplete_date`: latest complete = min(T-2, first incomplete − 1), stepping back while the final data has no rows yet. Without that field, it uses the newest date with any final rows (capped at T-2). The 2 alert days + 7 baseline days shift back accordingly (logged), so a late T-2 never reads as zero traffic. Empty rows on a complete day still mean 0.
- **Quiet by default:** no change → state is updated silently; no Issue, no notification.
- **First run seeds only:** with no prior `policy-snapshots.json`, the radar records the baseline and opens nothing.
- **Dedup:** every Issue body carries `<!-- monitor-fingerprint: <sha256> -->`. Before opening an Issue the monitor lists open Issues with the same label; a match is skipped (policy/health/digest) or gets a dated comment (GSC incidents). Webhooks fire only when a new Issue is opened. GSC incident fingerprints are not dated, so an ongoing drop stays one Issue — close it when resolved.
- **Delivery before state:** if creating an Issue fails, the run exits non-zero and the state is not committed; the next run retries and fingerprint dedup prevents duplicates.
- **AI vs classic:** AI = `scope: "generativeAi"` (AI Overviews + AI Mode); Classic = `max(0, overall − AI)`. Sitewide figures are sums over pages (`dimensions: ["date","page"]`), so they can differ slightly from the property total shown in the Search Console UI.

## State (`monitor-state` branch)

The workflows check out (or create) the orphan branch `monitor-state` into `.monitor-state/` and commit `state/policy-snapshots.json` and `state/gsc-history.json` back to it. Nothing is ever committed to `main`, and `ci.yml` only runs for `main`, so state commits can never deploy the site. To reset a monitor, delete its file on `monitor-state` (the policy radar will re-seed silently).

## IndexNow submitter (`monitor-indexnow.yml`)

Weekly (Mondays `06:00` UTC) plus manual `workflow_dispatch`. **Manual runs are dry runs by default**: untick `dry_run` to submit. Protocol: https://www.indexnow.org/documentation (read 2026-12-29). No secrets; the key is public by design and lives in `public/7fb756f70bf783456f8efb39c54fc615.txt` and `scripts/monitors/lib/indexnow.mjs`. The Google Indexing API is not used.

1. Verifies `https://childsavingslab.com/<key>.txt` returns 200, `text/plain`, exactly the key. Otherwise it fails and submits nothing.
2. Reads the live sitemap (URL → `lastmod`; `lastmod` moves only on visible content changes, see `content-manifest.json`).
3. **First non-dry run:** records every URL + `lastmod` in `state/indexnow-state.json` on `monitor-state` and submits nothing.
4. Later runs: URLs whose `lastmod` differs from the last accepted submission, or that are new, are fetched live (no redirect following). Only those that return 200, are not `noindex` (meta or `X-Robots-Tag`), are self-canonical and on `https://childsavingslab.com` are POSTed once to `https://api.indexnow.org/indexnow` (shared with all IndexNow engines). Nothing changed → nothing is sent and no state commit.
5. State is written only after a 200 or 202. On 400, 403, 422, 429 (logs `Retry-After`), any other status or a timeout the job fails and records nothing, so the URLs stay pending. Ineligible changed URLs are logged and also stay pending. URLs that leave the sitemap are dropped from state, not submitted.

To reset, delete `state/indexnow-state.json` on `monitor-state`; the next non-dry run re-records a baseline. Local dry run: `node scripts/monitors/indexnow.mjs --state-dir "$(mktemp -d)" --dry-run`.

## Local Dry-Run & Tests

`--dry-run` (or `MONITOR_DRY_RUN=true`) never creates Issues or sends webhooks; it prints what would be filed and still writes state to `--state-dir`.

```bash
# Run monitor unit tests only (all network calls are mocked)
npx vitest run scripts/monitors

# Dry-run Layer 1 against the live sources with throwaway state (run twice: first seeds, second compares)
STATE=$(mktemp -d)
node scripts/monitors/policy-radar.mjs --state-dir "$STATE" --dry-run
node scripts/monitors/policy-radar.mjs --state-dir "$STATE" --dry-run

# Dry-run Layer 2 (prints setup hint and exits 0 if GSC_SERVICE_ACCOUNT_JSON is unset)
node scripts/monitors/gsc-ai-monitor.mjs --state-dir "$STATE" --dry-run

# With credentials, locally (never commit the key file):
GSC_SERVICE_ACCOUNT_JSON="$(cat ~/keys/gsc-monitor.json)" node scripts/monitors/gsc-ai-monitor.mjs --state-dir "$STATE" --dry-run --force-digest
```

## Adding or changing sources

Edit `scripts/monitors/sources.json`. `mode: "page"` hashes the cleaned text of `selector` (nav/header/footer/scripts/forms and `stripSelectors` removed) and tracks `revisionSelector` / `trackRevisionPattern`; `mode: "links"` alerts only on never-seen links whose text or URL matches `includeKeywords`; `mode: "pdf-meta"` sends a `HEAD` request and compares `Last-Modified` + `Content-Length`. A new target is seeded silently on its first successful fetch.
