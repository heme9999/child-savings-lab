#!/usr/bin/env node
/**
 * Layer 2 — GSC Generative AI + Classic Search Traffic Monitor CLI
 *
 * Usage:
 *   node scripts/monitors/gsc-ai-monitor.mjs [--state-dir .monitor-state/state] [--dry-run] [--force-digest]
 *
 * Graceful degradation:
 *   If GSC_SERVICE_ACCOUNT_JSON is unset or empty, prints a concise setup hint and exits 0.
 */

import { fileURLToPath } from 'node:url';

export async function runGscAiMonitor(options = {}) {
  void options;
  throw new Error('TODO(phase-2): implement runGscAiMonitor');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.error('gsc-ai-monitor.mjs is a Phase 1 scaffold stub; implement in Phase 2.');
  process.exit(1);
}
