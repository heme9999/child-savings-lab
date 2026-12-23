/**
 * JSON state store for monitor snapshots persisted on the orphan `monitor-state` branch.
 * Git checkout/commit/push is handled in the GitHub Actions workflow YAML; this module performs
 * schema initialization, atomic local JSON read/write, and bounded history pruning.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const POLICY_STATE_FILE = 'policy-snapshots.json';
export const GSC_STATE_FILE = 'gsc-history.json';

/**
 * Create an empty initial state object for Policy Radar.
 * @returns {object}
 */
export function createEmptyPolicyState() {
  return {
    schemaVersion: 1,
    initializedAt: null,
    lastRunAt: null,
    federalRegister: {
      seenDocumentNumbers: [],
      lastCheckedAt: null
    },
    targets: {}
  };
}

/**
 * Create an empty initial state object for GSC AI Monitor.
 * @returns {object}
 */
export function createEmptyGscState() {
  return {
    schemaVersion: 1,
    initializedAt: null,
    lastRunAt: null,
    siteUrl: null,
    lastWeeklyDigestDate: null,
    daily: {}
  };
}

/**
 * Read a JSON state file from `stateDir`, returning `fallbackFactory()` if missing.
 * Top-level keys missing from the stored file are filled from the fallback (forward-compatible schema).
 * A corrupt file throws (so a bad state never silently re-seeds and hides alerts).
 * @template T
 * @param {string} stateDir
 * @param {string} filename
 * @param {() => T} fallbackFactory
 * @returns {T}
 */
export function readStateFile(stateDir, filename, fallbackFactory) {
  const file = join(stateDir, filename);
  if (!existsSync(file)) return fallbackFactory();
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`State file ${filename} is not valid JSON; fix or delete it on the monitor-state branch.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`State file ${filename} must contain a JSON object.`);
  }
  return { ...fallbackFactory(), ...parsed };
}

/**
 * Write a JSON state file deterministically (pretty-printed with trailing newline) into `stateDir`.
 * Writes to a temp file and renames, so a crash never leaves a half-written state file.
 * @param {string} stateDir
 * @param {string} filename
 * @param {object} data
 * @returns {void}
 */
export function writeStateFile(stateDir, filename, data) {
  mkdirSync(stateDir, { recursive: true });
  const file = join(stateDir, filename);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}
