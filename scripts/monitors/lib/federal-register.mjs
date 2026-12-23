/**
 * Federal Register API v1 query builders, parsers, keyword filters, and deduplication.
 *
 * Verified live against federalregister.gov/api/v1 (2026-12-23):
 * - documents.json accepts conditions[agencies][], conditions[term] (pipe `|` OR syntax),
 *   conditions[publication_date][gte], per_page, order=newest.
 * - public-inspection-documents/current.json returns all current PI items (no `abstract` field;
 *   filter locally by agencies[].slug + title/subject_1..3/excerpts/editorial_note).
 */

/**
 * Build the Federal Register `documents.json` query URL.
 * @param {object} config
 * @param {string} config.documentsEndpoint
 * @param {string[]} config.agencies
 * @param {string[]} config.keywords
 * @param {string} sinceDate - YYYY-MM-DD
 * @param {number} [perPage=50]
 * @returns {string}
 */
export function buildDocumentsQueryUrl(config, sinceDate, perPage = 50) {
  void config;
  void sinceDate;
  void perPage;
  throw new Error('TODO(phase-2): implement buildDocumentsQueryUrl');
}

/**
 * Normalize a raw Federal Register `documents.json` item into a canonical record.
 * @param {object} raw
 * @returns {{ documentNumber: string, title: string, type: string, publicationDate: string, abstract: string, htmlUrl: string, pdfUrl: string | null, agencies: string[], source: 'documents' }}
 */
export function normalizeDocument(raw) {
  void raw;
  throw new Error('TODO(phase-2): implement normalizeDocument');
}

/**
 * Filter and normalize `public-inspection-documents/current.json` results by agency slug and keywords.
 * @param {object} payload - Parsed JSON from current.json
 * @param {string[]} agencies - Allowed agency slugs
 * @param {string[]} keywords - Case-insensitive substring keywords
 * @returns {Array<{ documentNumber: string, title: string, type: string, publicationDate: string, abstract: string, htmlUrl: string, pdfUrl: string | null, agencies: string[], source: 'public-inspection' }>}
 */
export function filterPublicInspection(payload, agencies, keywords) {
  void payload;
  void agencies;
  void keywords;
  throw new Error('TODO(phase-2): implement filterPublicInspection');
}

/**
 * Deduplicate normalized Federal Register documents by `documentNumber` and return only unseen ones.
 * @param {Array<{ documentNumber: string }>} documents
 * @param {string[] | Set<string>} seenDocumentNumbers
 * @returns {{ unseen: Array<object>, allDocumentNumbers: string[] }}
 */
export function findUnseenDocuments(documents, seenDocumentNumbers) {
  void documents;
  void seenDocumentNumbers;
  throw new Error('TODO(phase-2): implement findUnseenDocuments');
}
