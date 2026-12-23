/**
 * Federal Register API v1 query builders, parsers, keyword filters, and deduplication.
 *
 * Verified live against federalregister.gov/api/v1 (2026-12-23):
 * - documents.json accepts conditions[agencies][], conditions[term] (pipe `|` OR syntax),
 *   conditions[publication_date][gte], per_page, order=newest.
 * - public-inspection-documents/current.json returns all current PI items (no `abstract` field;
 *   filter locally by agencies[].slug + title/subject_1..3/excerpts/editorial_note).
 */

import { matchesAnyKeyword } from './html-cleaner.mjs';

export const MAX_SEEN_DOCUMENTS = 2000;

/**
 * Build the Federal Register boolean term: multi-word keywords are quoted, joined with ` | `.
 * @param {string[]} keywords
 * @returns {string}
 */
export function buildTermQuery(keywords) {
  return keywords.map((k) => (/\s/.test(k.trim()) ? `"${k.trim()}"` : k.trim())).join(' | ');
}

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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sinceDate)) throw new Error(`Invalid sinceDate: ${sinceDate}`);
  const params = new URLSearchParams();
  for (const agency of config.agencies) params.append('conditions[agencies][]', agency);
  params.set('conditions[term]', buildTermQuery(config.keywords));
  params.set('conditions[publication_date][gte]', sinceDate);
  params.set('per_page', String(perPage));
  params.set('order', 'newest');
  return `${config.documentsEndpoint}?${params.toString()}`;
}

function stripTags(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function agencySlugs(agencies) {
  return (Array.isArray(agencies) ? agencies : [])
    .map((a) => (typeof a === 'string' ? a : a?.slug ?? a?.raw_name ?? a?.name ?? ''))
    .filter(Boolean);
}

/**
 * Normalize a raw Federal Register `documents.json` item into a canonical record.
 * @param {object} raw
 * @returns {{ documentNumber: string, title: string, type: string, publicationDate: string, abstract: string, htmlUrl: string, pdfUrl: string | null, agencies: string[], source: 'documents' }}
 */
export function normalizeDocument(raw) {
  return {
    documentNumber: String(raw?.document_number ?? '').trim(),
    title: stripTags(raw?.title),
    type: String(raw?.type ?? ''),
    publicationDate: String(raw?.publication_date ?? ''),
    abstract: stripTags(raw?.abstract || raw?.excerpts || ''),
    htmlUrl: String(raw?.html_url ?? ''),
    pdfUrl: raw?.pdf_url ?? null,
    agencies: agencySlugs(raw?.agencies),
    source: 'documents'
  };
}

/**
 * Filter and normalize `public-inspection-documents/current.json` results by agency slug and keywords.
 * Keyword matching is case-insensitive and whole-word (so `Section 128` never matches a bare `128`).
 * @param {object} payload - Parsed JSON from current.json
 * @param {string[]} agencies - Allowed agency slugs
 * @param {string[]} keywords
 * @returns {Array<{ documentNumber: string, title: string, type: string, publicationDate: string, abstract: string, htmlUrl: string, pdfUrl: string | null, agencies: string[], source: 'public-inspection' }>}
 */
export function filterPublicInspection(payload, agencies, keywords) {
  const allowed = new Set(agencies);
  const results = Array.isArray(payload?.results) ? payload.results : [];
  const out = [];
  for (const raw of results) {
    const slugs = agencySlugs(raw?.agencies);
    if (!slugs.some((s) => allowed.has(s))) continue;
    const fields = [raw?.title, raw?.subject_1, raw?.subject_2, raw?.subject_3, raw?.excerpts, raw?.editorial_note]
      .map(stripTags)
      .filter(Boolean);
    if (!matchesAnyKeyword(fields.join('\n'), keywords)) continue;
    const subjects = [raw?.subject_1, raw?.subject_2, raw?.subject_3].map(stripTags).filter(Boolean).join(' — ');
    out.push({
      documentNumber: String(raw?.document_number ?? '').trim(),
      title: stripTags(raw?.title) || subjects,
      type: String(raw?.type ?? ''),
      publicationDate: String(raw?.publication_date ?? raw?.filed_at ?? '').slice(0, 10),
      abstract: stripTags(raw?.excerpts) || stripTags(raw?.editorial_note) || subjects,
      htmlUrl: String(raw?.html_url ?? ''),
      pdfUrl: raw?.pdf_url ?? null,
      agencies: slugs,
      source: 'public-inspection'
    });
  }
  return out;
}

/**
 * Deduplicate normalized Federal Register documents by `documentNumber` and return only unseen ones.
 * `allDocumentNumbers` is the updated seen-list (previous + current, newest kept when capped).
 * @param {Array<{ documentNumber: string }>} documents
 * @param {string[] | Set<string>} seenDocumentNumbers
 * @returns {{ unseen: Array<object>, allDocumentNumbers: string[] }}
 */
export function findUnseenDocuments(documents, seenDocumentNumbers) {
  const seen = new Set(seenDocumentNumbers ?? []);
  const batch = new Set();
  const unseen = [];
  for (const doc of documents ?? []) {
    const id = doc?.documentNumber;
    if (!id || batch.has(id)) continue;
    batch.add(id);
    if (!seen.has(id)) unseen.push(doc);
  }
  const all = [...new Set([...(seenDocumentNumbers ?? []), ...batch])];
  return { unseen, allDocumentNumbers: all.slice(-MAX_SEEN_DOCUMENTS) };
}
