#!/usr/bin/env node
/**
 * IndexNow submitter.
 *
 * Usage:
 *   node scripts/monitors/indexnow.mjs [--state-dir .monitor-state/state] [--dry-run]
 *
 * Behaviour:
 * - Verifies the live key file, then reads the live sitemap (URL -> lastmod; lastmod moves only on visible
 *   content changes, see content-manifest.json).
 * - First run (no `initializedAt` in state): records every current URL + lastmod as the baseline and submits nothing.
 * - Later runs: URLs whose lastmod differs from the last accepted submission (new pages included) are checked
 *   live (HTTP 200 without redirect, indexable, self-canonical, on https://childsavingslab.com) and the eligible
 *   ones are POSTed once. Nothing changed -> nothing is sent and the state file is not touched.
 * - State changes only after IndexNow answers 200 or 202. Any other answer, or a timeout, exits non-zero and
 *   records nothing, so every changed URL stays pending for the next run.
 * - `--dry-run` (or INDEXNOW_DRY_RUN=true) prints what would happen and never submits or writes state.
 */

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStateFile, writeStateFile } from './lib/state-store.mjs';
import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_STATE_FILE,
  changedUrls,
  createEmptyIndexNowState,
  ineligibleReason,
  readLiveSitemap,
  submit,
  verifyKeyFile
} from './lib/indexnow.mjs';

export function parseArgs(argv) {
  const out = { stateDir: '.monitor-state/state', dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--state-dir') out.stateDir = argv[++i];
    else if (arg.startsWith('--state-dir=')) out.stateDir = arg.slice('--state-dir='.length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

export async function runIndexNow({ stateDir, dryRun = false, fetchImpl = globalThis.fetch, now = new Date(), log = console.log }) {
  const nowIso = now.toISOString();
  const mode = dryRun ? '[dry run] ' : '';

  const key = await verifyKeyFile({ fetchImpl });
  if (!key.ok) throw new Error(`Live key file check failed: ${key.reason}. Nothing was submitted.`);
  log(`${mode}Live key file verified.`);

  const sitemap = await readLiveSitemap({ fetchImpl });
  log(`${mode}Live sitemap: ${sitemap.size} URLs.`);

  const state = readStateFile(stateDir, INDEXNOW_STATE_FILE, createEmptyIndexNowState);
  if (!state.submitted || typeof state.submitted !== 'object') throw new Error(`${INDEXNOW_STATE_FILE}: "submitted" must be an object.`);

  if (!state.initializedAt) {
    const baseline = { ...createEmptyIndexNowState(), initializedAt: nowIso, submitted: Object.fromEntries([...sitemap.entries()].sort(([a], [b]) => a.localeCompare(b))) };
    if (dryRun) log(`${mode}First run: would record a baseline of ${sitemap.size} URLs and submit nothing.`);
    else {
      writeStateFile(stateDir, INDEXNOW_STATE_FILE, baseline);
      log(`First run: recorded a baseline of ${sitemap.size} URLs. Nothing was submitted.`);
    }
    return { outcome: 'baseline', submitted: [], pending: [], skipped: [] };
  }

  const removed = Object.keys(state.submitted).filter((url) => !sitemap.has(url));
  for (const url of removed) delete state.submitted[url];
  const changed = changedUrls(sitemap, state);

  const eligible = [];
  const skipped = [];
  for (const url of changed) {
    const reason = await ineligibleReason(url, { fetchImpl });
    if (reason) skipped.push({ url, reason });
    else eligible.push(url);
  }
  for (const url of removed) log(`${mode}No longer in sitemap (dropped from state, not submitted): ${url}`);
  for (const { url, reason } of skipped) log(`${mode}Changed but not eligible, left pending: ${url} (${reason})`);

  if (!eligible.length) {
    log(`${mode}${changed.length ? 'No eligible changed URLs' : 'No new or changed URLs'}; nothing sent.`);
    if (removed.length && !dryRun) writeStateFile(stateDir, INDEXNOW_STATE_FILE, state);
    return { outcome: 'nothing', submitted: [], pending: skipped.map((s) => s.url), skipped };
  }

  for (const url of eligible) log(`${mode}${dryRun ? 'Would submit' : 'Submitting'}: ${url} (lastmod ${sitemap.get(url) || 'none'})`);
  if (dryRun) {
    log(`${mode}${eligible.length} URL(s) would be sent to ${INDEXNOW_ENDPOINT}. Nothing was sent and state was not written.`);
    return { outcome: 'dry-run', submitted: [], pending: eligible.concat(skipped.map((s) => s.url)), skipped };
  }

  const result = await submit(eligible, { fetchImpl });
  if (!result.accepted) throw new Error(result.message);
  for (const url of eligible) state.submitted[url] = sitemap.get(url);
  state.submitted = Object.fromEntries(Object.entries(state.submitted).sort(([a], [b]) => a.localeCompare(b)));
  state.lastSubmittedAt = nowIso;
  writeStateFile(stateDir, INDEXNOW_STATE_FILE, state);
  log(`IndexNow ${result.message}: ${eligible.length} URL(s). State written: ${join(stateDir, INDEXNOW_STATE_FILE)}`);
  return { outcome: 'submitted', status: result.status, submitted: eligible, pending: skipped.map((s) => s.url), skipped };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = args.dryRun || process.env.INDEXNOW_DRY_RUN === 'true';
  runIndexNow({ stateDir: args.stateDir, dryRun }).then(
    () => process.exit(0),
    (error) => {
      console.error(`indexnow failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  );
}
