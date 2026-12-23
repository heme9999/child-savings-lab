/**
 * JSON state store for monitor snapshots persisted on the orphan `monitor-state` branch.
 * Git checkout/commit/push is handled in the GitHub Actions workflow YAML; this module performs
 * schema initialization, atomic local JSON read/write, and bounded history pruning.
 */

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
 * @template T
 * @param {string} stateDir
 * @param {string} filename
 * @param {() => T} fallbackFactory
 * @returns {T}
 */
export function readStateFile(stateDir, filename, fallbackFactory) {
  void stateDir;
  void filename;
  void fallbackFactory;
  throw new Error('TODO(phase-2): implement readStateFile');
}

/**
 * Write a JSON state file deterministically (pretty-printed with trailing newline) into `stateDir`.
 * @param {string} stateDir
 * @param {string} filename
 * @param {object} data
 * @returns {void}
 */
export function writeStateFile(stateDir, filename, data) {
  void stateDir;
  void filename;
  void data;
  throw new Error('TODO(phase-2): implement writeStateFile');
}
