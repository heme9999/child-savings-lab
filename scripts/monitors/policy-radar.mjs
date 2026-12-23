#!/usr/bin/env node
/**
 * Layer 1 — Official Policy Radar CLI
 * Monitors Federal Register (documents + public inspection) and official policy URLs in sources.json.
 *
 * Usage:
 *   node scripts/monitors/policy-radar.mjs [--state-dir .monitor-state/state] [--dry-run] [--sources path]
 *
 * Behaviour:
 * - First run (no `initializedAt` in state) only seeds the baseline: no Issues, no webhooks.
 * - Later runs: unseen Federal Register documents, page text/revision changes, PDF metadata changes and
 *   new keyword-matched links → deduplicated `monitor:policy-change` Issues (+ optional webhook for HIGH).
 * - Fetch failures are logged; a `monitor:health` Issue is raised only after ≥ 4 consecutive failures.
 * - Alerts are delivered BEFORE state is written: if delivery fails the run exits non-zero, state is not
 *   committed, and the next run retries (fingerprint dedup prevents duplicates of what did get through).
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDiffSummary } from './lib/diff-summary.mjs';
import { buildDocumentsQueryUrl, filterPublicInspection, findUnseenDocuments, normalizeDocument } from './lib/federal-register.mjs';
import { computeFingerprint } from './lib/fingerprint.mjs';
import { deliverAlerts } from './lib/deliver.mjs';
import { cleanHtmlToText, extractMatchingLinks, extractRevision, sha256Hex } from './lib/html-cleaner.mjs';
import { fetchWithRetry } from './lib/http.mjs';
import { mapAffectedSitePages } from './lib/page-mapper.mjs';
import { POLICY_STATE_FILE, createEmptyPolicyState, readStateFile, writeStateFile } from './lib/state-store.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SOURCES_PATH = join(HERE, 'sources.json');
export const HEALTH_FAILURE_THRESHOLD = 4;
export const MAX_STORED_TEXT = 60_000;
export const MAX_SEEN_LINKS = 500;
export const MIN_PAGE_TEXT_CHARS = 200;
const SITE = 'https://childsavingslab.com';

/**
 * @param {string[]} argv
 * @returns {{ stateDir: string, dryRun: boolean, sourcesPath: string }}
 */
export function parseArgs(argv) {
  const out = { stateDir: '.monitor-state/state', dryRun: false, sourcesPath: DEFAULT_SOURCES_PATH };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--state-dir') out.stateDir = argv[++i];
    else if (arg.startsWith('--state-dir=')) out.stateDir = arg.slice('--state-dir='.length);
    else if (arg === '--sources') out.sourcesPath = argv[++i];
    else if (arg.startsWith('--sources=')) out.sourcesPath = arg.slice('--sources='.length);
  }
  return out;
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function siteLinks(pages) {
  return pages.length ? pages.map((p) => `- [${p}](${SITE}${p})`).join('\n') : '- (none mapped)';
}

function fenceSafe(text) {
  return text.replace(/```/g, 'ʼʼʼ');
}

function recordFailure(record, error, nowIso) {
  record.consecutiveFailures = (record.consecutiveFailures ?? 0) + 1;
  record.lastError = error;
  record.lastFailedAt = nowIso;
}

function recordSuccess(record, nowIso) {
  record.consecutiveFailures = 0;
  record.lastError = null;
  record.lastCheckedAt = nowIso;
}

function healthAlert(id, name, url, record) {
  return {
    kind: 'health',
    severity: 'WARN',
    label: 'monitor:health',
    title: `[Monitor health] ${name} failing (${record.consecutiveFailures} consecutive runs)`,
    summary: `${name} could not be fetched for ${record.consecutiveFailures} consecutive runs (last error: ${record.lastError}).`,
    body: [
      `**Target:** ${name}`,
      url ? `**URL:** ${url}` : null,
      `**Consecutive failed runs:** ${record.consecutiveFailures}`,
      `**Last error:** ${record.lastError}`,
      '',
      'Each run already retried twice with backoff. Check whether the URL moved, the site is blocking the monitor User-Agent, or the selector in `scripts/monitors/sources.json` needs an update. Close this Issue once resolved; it will not be re-opened while it stays open.'
    ]
      .filter((l) => l !== null)
      .join('\n'),
    fingerprint: computeFingerprint(['health', id]),
    onDuplicate: 'skip'
  };
}

async function fetchJson(url, deps) {
  const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' }, fetchImpl: deps.fetchImpl, sleepImpl: deps.sleepImpl });
  if (!res.ok) return { ok: false, error: res.error ?? `HTTP ${res.status}` };
  try {
    return { ok: true, json: JSON.parse(res.text) };
  } catch {
    return { ok: false, error: 'invalid JSON' };
  }
}

function frDocumentAlert(doc, config) {
  const pages = mapAffectedSitePages({ configuredPages: config.defaultImpactPages, title: doc.title, text: doc.abstract });
  const priority = (config.highPriorityTypes ?? []).some((t) => doc.type.toLowerCase().includes(t.toLowerCase()));
  const feed = doc.source === 'public-inspection' ? 'Public Inspection (not yet published)' : 'Published documents';
  return {
    kind: 'federal-register',
    severity: 'HIGH',
    label: 'monitor:policy-change',
    title: `[Policy radar] Federal Register ${doc.documentNumber}${doc.type ? ` (${doc.type})` : ''}: ${doc.title}`,
    summary: `${doc.type || 'Document'} ${doc.documentNumber} — ${doc.title} (${doc.publicationDate || 'date n/a'})`,
    url: doc.htmlUrl,
    body: [
      `**Severity:** HIGH${priority ? ` — ${doc.type}` : ''}`,
      `**Document number:** ${doc.documentNumber}`,
      `**Title:** ${doc.title}`,
      `**Type:** ${doc.type || 'n/a'}`,
      `**Publication date:** ${doc.publicationDate || 'n/a'}`,
      `**Agencies:** ${doc.agencies.join(', ') || 'n/a'}`,
      `**Feed:** ${feed}`,
      `**Official link:** ${doc.htmlUrl || 'n/a'}`,
      doc.pdfUrl ? `**PDF:** ${doc.pdfUrl}` : null,
      '',
      '### Abstract',
      '',
      doc.abstract || '_No abstract provided._',
      '',
      '### childsavingslab.com pages to re-check',
      '',
      siteLinks(pages)
    ]
      .filter((l) => l !== null)
      .join('\n'),
    fingerprint: computeFingerprint(['fr', doc.documentNumber]),
    onDuplicate: 'skip'
  };
}

async function runFederalRegister(state, sources, ctx) {
  const config = sources.federalRegister;
  const feeds = (state.federalRegister.feeds ??= {});
  const since = isoDate(new Date(ctx.now.getTime() - (config.lookbackDays ?? 30) * 86_400_000));
  const docs = [];
  const alerts = [];
  // A feed that has never succeeded has no baseline yet: stay silent until both feeds were seeded once.
  const frSeeding = ctx.seeding || !feeds.documents?.baselineAt || !feeds['public-inspection']?.baselineAt;

  const runFeed = async (id, name, url, extract) => {
    const record = (feeds[id] ??= { consecutiveFailures: 0, lastError: null });
    const res = await fetchJson(url, ctx);
    if (!res.ok) {
      recordFailure(record, res.error, ctx.nowIso);
      ctx.log(`  ✗ ${name}: ${res.error} (consecutive failures: ${record.consecutiveFailures})`);
      if (record.consecutiveFailures >= HEALTH_FAILURE_THRESHOLD) alerts.push(healthAlert(`fr-${id}`, name, url, record));
      return;
    }
    recordSuccess(record, ctx.nowIso);
    record.baselineAt ??= ctx.nowIso;
    const found = extract(res.json);
    ctx.log(`  ✓ ${name}: ${found.length} matching document(s)`);
    docs.push(...found);
  };

  await runFeed('documents', 'Federal Register documents', buildDocumentsQueryUrl(config, since, config.perPage ?? 50), (json) =>
    (Array.isArray(json?.results) ? json.results : []).map(normalizeDocument).filter((d) => d.documentNumber)
  );
  await runFeed('public-inspection', 'Federal Register public inspection', config.publicInspectionEndpoint, (json) =>
    filterPublicInspection(json, config.agencies, config.keywords).filter((d) => d.documentNumber)
  );

  const { unseen, allDocumentNumbers } = findUnseenDocuments(docs, state.federalRegister.seenDocumentNumbers);
  state.federalRegister.seenDocumentNumbers = allDocumentNumbers;
  state.federalRegister.lastCheckedAt = ctx.nowIso;
  if (!frSeeding) for (const doc of unseen) alerts.push(frDocumentAlert(doc, config));
  else if (unseen.length) ctx.log(`  · seeded ${unseen.length} Federal Register document number(s)`);
  return alerts;
}

function pageChangeAlert(target, prev, next, diff) {
  const pages = mapAffectedSitePages({ configuredPages: target.impactPages, title: target.name, text: diff?.diff ?? '' });
  const revisionChanged = (prev.revision ?? null) !== (next.revision ?? null);
  const lines = [
    `**Source:** ${target.name}`,
    `**URL:** ${target.url}`,
    `**Severity:** ${target.severity ?? 'HIGH'}`,
    revisionChanged ? `**Revision:** \`${prev.revision ?? 'none'}\` → \`${next.revision ?? 'none'}\`` : `**Revision:** \`${next.revision ?? 'n/a'}\` (unchanged)`,
    `**Previous check:** ${prev.lastCheckedAt ?? 'n/a'}`
  ];
  if (diff) {
    lines.push(`**Lines:** +${diff.addedLines} / −${diff.removedLines}`, '', '### Diff summary', '', '```diff', fenceSafe(diff.diff || '(whitespace/ordering only)'), '```');
  }
  if (target.mode === 'pdf-meta') {
    lines.push('', '### PDF metadata', '', `- Last-Modified: \`${prev.pdfMeta?.lastModified ?? 'n/a'}\` → \`${next.pdfMeta?.lastModified ?? 'n/a'}\``, `- Content-Length: \`${prev.pdfMeta?.contentLength ?? 'n/a'}\` → \`${next.pdfMeta?.contentLength ?? 'n/a'}\``);
  }
  lines.push('', '### childsavingslab.com pages to re-check', '', siteLinks(pages));
  const what = target.mode === 'pdf-meta' ? 'file metadata changed' : revisionChanged ? `revision ${prev.revision ?? 'none'} → ${next.revision ?? 'none'}` : 'content changed';
  return {
    kind: 'page',
    severity: target.severity ?? 'HIGH',
    label: 'monitor:policy-change',
    title: `[Policy radar] ${target.name}: ${what}`,
    summary: `${target.name}: ${what}${diff ? ` (+${diff.addedLines}/−${diff.removedLines} lines)` : ''}`,
    url: target.url,
    body: lines.join('\n'),
    fingerprint: computeFingerprint(['page', target.id, next.sha256, next.revision ?? '']),
    onDuplicate: 'skip'
  };
}

function newLinksAlert(target, links) {
  const pages = mapAffectedSitePages({ configuredPages: target.impactPages, title: target.name, text: links.map((l) => l.title).join('\n') });
  return {
    kind: 'links',
    severity: target.severity ?? 'MEDIUM',
    label: 'monitor:policy-change',
    title: `[Policy radar] ${target.name}: ${links.length} new matching item(s)`,
    summary: links.map((l) => `${l.title || l.href}`).join('\n'),
    url: links[0]?.href ?? target.url,
    body: [
      `**Source:** ${target.name}`,
      `**List URL:** ${target.url}`,
      `**Keywords:** ${(target.includeKeywords ?? []).join(', ')}`,
      '',
      '### New items',
      '',
      ...links.map((l) => `- [${l.title || l.href}](${l.href})`),
      '',
      '### childsavingslab.com pages to re-check',
      '',
      siteLinks(pages)
    ].join('\n'),
    fingerprint: computeFingerprint(['link', target.id, ...links.map((l) => l.href).sort()]),
    onDuplicate: 'skip'
  };
}

async function checkTarget(target, state, ctx) {
  const prev = state.targets[target.id] ?? null;
  const record = {
    url: target.url,
    mode: target.mode,
    sha256: prev?.sha256 ?? null,
    revision: prev?.revision ?? null,
    lastText: prev?.lastText ?? '',
    matchedLinks: prev?.matchedLinks ?? [],
    seenLinkUrls: prev?.seenLinkUrls ?? [],
    pdfMeta: prev?.pdfMeta ?? null,
    lastCheckedAt: prev?.lastCheckedAt ?? null,
    lastChangedAt: prev?.lastChangedAt ?? null,
    consecutiveFailures: prev?.consecutiveFailures ?? 0,
    lastError: prev?.lastError ?? null
  };
  state.targets[target.id] = record;
  const alerts = [];
  const hasBaseline = Boolean(prev?.sha256) && !ctx.seeding;

  const fail = (error) => {
    recordFailure(record, error, ctx.nowIso);
    ctx.log(`  ✗ ${target.id}: ${error} (consecutive failures: ${record.consecutiveFailures})`);
    if (record.consecutiveFailures >= HEALTH_FAILURE_THRESHOLD) alerts.push(healthAlert(target.id, target.name, target.url, record));
    return alerts;
  };

  const res = await fetchWithRetry(target.url, {
    method: target.mode === 'pdf-meta' ? 'HEAD' : 'GET',
    fetchImpl: ctx.fetchImpl,
    sleepImpl: ctx.sleepImpl
  });
  if (!res.ok) return fail(res.error ?? `HTTP ${res.status}`);

  if (target.mode === 'pdf-meta') {
    // ETag is deliberately ignored: CDN edge nodes can serve different ETags for identical files.
    const pdfMeta = { lastModified: res.headers.get('last-modified'), contentLength: res.headers.get('content-length') };
    if (!pdfMeta.lastModified && !pdfMeta.contentLength) return fail('missing Last-Modified/Content-Length headers');
    const sha256 = sha256Hex(JSON.stringify(pdfMeta));
    if (hasBaseline && sha256 !== prev.sha256) {
      alerts.push(pageChangeAlert(target, prev, { sha256, revision: null, pdfMeta }, null));
      record.lastChangedAt = ctx.nowIso;
    }
    Object.assign(record, { sha256, pdfMeta });
    recordSuccess(record, ctx.nowIso);
    ctx.log(`  ✓ ${target.id}: Last-Modified ${pdfMeta.lastModified ?? 'n/a'}, ${pdfMeta.contentLength ?? '?'} bytes`);
    return alerts;
  }

  if (target.mode === 'links') {
    const links = extractMatchingLinks(res.text, res.url || target.url, target.includeKeywords ?? [], {
      selectorHint: target.selector,
      stripSelectors: target.stripSelectors
    });
    const seen = new Set(record.seenLinkUrls);
    const fresh = links.filter((l) => !seen.has(l.href));
    // Alert only on hrefs never seen before, so items sliding off page 1 never trigger false positives.
    if (prev?.sha256 && !ctx.seeding && fresh.length) {
      alerts.push(newLinksAlert(target, fresh));
      record.lastChangedAt = ctx.nowIso;
    }
    record.seenLinkUrls = [...record.seenLinkUrls, ...fresh.map((l) => l.href)].slice(-MAX_SEEN_LINKS);
    record.matchedLinks = links;
    record.sha256 = sha256Hex(JSON.stringify(links));
    recordSuccess(record, ctx.nowIso);
    ctx.log(`  ✓ ${target.id}: ${links.length} matching link(s), ${fresh.length} new`);
    return alerts;
  }

  const text = cleanHtmlToText(res.text, { selectorHint: target.selector, stripSelectors: target.stripSelectors });
  if (text.length < MIN_PAGE_TEXT_CHARS) return fail(`main content too short (${text.length} chars; selector or block page?)`);
  const revision = extractRevision(res.text, target.trackRevisionPattern, { selector: target.revisionSelector });
  const sha256 = sha256Hex(text);
  if (hasBaseline && (sha256 !== prev.sha256 || (prev.revision ?? null) !== (revision ?? null))) {
    const diff = buildDiffSummary(prev.lastText ?? '', text, { maxLines: 40, maxChars: 3000 });
    alerts.push(pageChangeAlert(target, prev, { sha256, revision }, diff));
    record.lastChangedAt = ctx.nowIso;
  }
  Object.assign(record, { sha256, revision, lastText: text.slice(0, MAX_STORED_TEXT) });
  recordSuccess(record, ctx.nowIso);
  ctx.log(`  ✓ ${target.id}: ${text.length} chars, revision ${revision ?? 'n/a'}, sha ${sha256.slice(0, 12)}`);
  return alerts;
}

/**
 * Run the policy radar once.
 * @param {object} [options]
 * @param {string} [options.stateDir]
 * @param {boolean} [options.dryRun]
 * @param {object} [options.sources] - parsed sources.json (defaults to the bundled file)
 * @param {Record<string, string | undefined>} [options.env]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {(ms: number) => Promise<void>} [options.sleepImpl]
 * @param {Date} [options.now]
 * @param {(msg: string) => void} [options.log]
 * @returns {Promise<{ seeded: boolean, alerts: Array<object>, deliveries: Array<object>, failures: number }>}
 */
export async function runPolicyRadar(options = {}) {
  const {
    stateDir = '.monitor-state/state',
    dryRun = false,
    sources = JSON.parse(readFileSync(DEFAULT_SOURCES_PATH, 'utf8')),
    env = process.env,
    fetchImpl = globalThis.fetch,
    sleepImpl,
    now = new Date(),
    log = console.log
  } = options;

  const state = readStateFile(stateDir, POLICY_STATE_FILE, createEmptyPolicyState);
  state.federalRegister ??= { seenDocumentNumbers: [], lastCheckedAt: null };
  state.targets ??= {};
  const seeding = !state.initializedAt;
  const token = env.GITHUB_TOKEN?.trim();
  const repo = env.GITHUB_REPOSITORY?.trim();
  let deliveryDryRun = dryRun;
  if (!dryRun && (!token || !repo)) {
    log('GITHUB_TOKEN / GITHUB_REPOSITORY not set — alerts will be printed only (dry-run delivery).');
    deliveryDryRun = true;
  }
  const ctx = { now, nowIso: now.toISOString(), seeding, fetchImpl, sleepImpl, log, env, token, repo, deliveryDryRun };

  log(`Policy radar ${seeding ? '(first run: seeding baseline, no alerts)' : ''}${dryRun ? ' [dry-run]' : ''}`.trim());
  log('Federal Register:');
  const alerts = await runFederalRegister(state, sources, ctx);
  log('Official targets:');
  for (const target of sources.targets) alerts.push(...(await checkTarget(target, state, ctx)));

  const failures =
    Object.values(state.targets).filter((t) => t.lastFailedAt === ctx.nowIso).length +
    Object.values(state.federalRegister.feeds ?? {}).filter((f) => f.lastFailedAt === ctx.nowIso).length;

  // Seeding never creates change alerts (health alerts cannot reach the threshold on run 1 either).
  const toDeliver = seeding ? alerts.filter((a) => a.kind === 'health') : alerts;
  log(toDeliver.length ? `Alerts (${toDeliver.length}):` : 'No changes detected.');
  const deliveries = await deliverAlerts(toDeliver, ctx);

  if (seeding) state.initializedAt = ctx.nowIso;
  state.lastRunAt = ctx.nowIso;
  writeStateFile(stateDir, POLICY_STATE_FILE, state);
  log(`State written: ${join(stateDir, POLICY_STATE_FILE)} (${failures} fetch failure(s) this run)`);
  return { seeded: seeding, alerts: toDeliver, deliveries, failures };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = args.dryRun || process.env.MONITOR_DRY_RUN === 'true';
  runPolicyRadar({ stateDir: args.stateDir, dryRun, sources: JSON.parse(readFileSync(args.sourcesPath, 'utf8')) }).then(
    () => process.exit(0),
    (error) => {
      console.error(`policy-radar failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  );
}
