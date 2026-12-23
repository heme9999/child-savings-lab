/**
 * Pure mapper from changed official sources or Federal Register documents to childsavingslab.com pages to re-check.
 */

/**
 * Infer affected childsavingslab.com paths from a Federal Register document or changed source text.
 * @param {object} input
 * @param {string[]} [input.configuredPages]
 * @param {string} [input.title]
 * @param {string} [input.text]
 * @returns {string[]} Deduplicated sorted list of site paths (e.g. "/forms/form-4547-guide/")
 */
export function mapAffectedSitePages(input) {
  void input;
  throw new Error('TODO(phase-2): implement mapAffectedSitePages');
}
