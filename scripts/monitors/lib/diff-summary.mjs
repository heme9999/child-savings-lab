/**
 * Pure concise unified-diff summary generator for changed page snapshots.
 */

/**
 * Produce a readable, truncated line-oriented diff summary between previous and next normalized text.
 * @param {string} previousText
 * @param {string} nextText
 * @param {object} [options]
 * @param {number} [options.maxLines=40]
 * @param {number} [options.maxChars=3000]
 * @returns {{ addedLines: number, removedLines: number, diff: string, truncated: boolean }}
 */
export function buildDiffSummary(previousText, nextText, options = {}) {
  void previousText;
  void nextText;
  void options;
  throw new Error('TODO(phase-2): implement buildDiffSummary');
}
