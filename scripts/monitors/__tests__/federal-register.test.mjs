import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildDocumentsQueryUrl,
  buildTermQuery,
  filterPublicInspection,
  findUnseenDocuments,
  normalizeDocument
} from '../lib/federal-register.mjs';

const sources = JSON.parse(readFileSync('scripts/monitors/sources.json', 'utf8'));
const fr = sources.federalRegister;

const rawDoc = {
  document_number: '2026-25927',
  title: 'Trump Accounts',
  type: 'Proposed Rule',
  abstract: 'This document contains proposed regulations under section 530A.',
  publication_date: '2026-12-18',
  html_url: 'https://www.federalregister.gov/documents/2026/12/18/2026-25927/trump-accounts',
  pdf_url: 'https://www.govinfo.gov/content/pkg/FR-2026-12-18/pdf/2026-25927.pdf',
  agencies: [{ raw_name: 'TREASURY', slug: 'treasury-department' }, { raw_name: 'IRS', slug: 'internal-revenue-service' }]
};

const piPayload = {
  count: 4,
  results: [
    {
      document_number: '2026-26001',
      title: 'Employer Contributions to Trump Accounts',
      type: 'Rule',
      agencies: [{ slug: 'internal-revenue-service' }],
      subject_1: 'Income Taxes',
      editorial_note: null,
      excerpts: null,
      publication_date: '2026-12-29',
      html_url: 'https://www.federalregister.gov/public-inspection/2026-26001',
      pdf_url: 'https://public-inspection.federalregister.gov/2026-26001.pdf'
    },
    {
      document_number: '2026-26002',
      title: 'Establishment of the Example Hills Viticultural Area',
      type: 'Proposed Rule',
      agencies: [{ slug: 'treasury-department' }, { slug: 'alcohol-and-tobacco-tax-and-trade-bureau' }],
      subject_1: 'Wine; 27 CFR part 9, section 9.128',
      excerpts: 'This proposed rule would establish an area of 128 square miles.',
      publication_date: '2026-12-29',
      html_url: 'https://www.federalregister.gov/public-inspection/2026-26002'
    },
    {
      document_number: '2026-26003',
      title: 'Trump Account Contribution Guidance',
      type: 'Notice',
      agencies: [{ slug: 'environmental-protection-agency' }],
      publication_date: '2026-12-29',
      html_url: 'https://www.federalregister.gov/public-inspection/2026-26003'
    },
    {
      document_number: '2026-26004',
      title: 'Request for Comments',
      type: 'Notice',
      agencies: [{ slug: 'internal-revenue-service' }],
      subject_1: 'Proposed collection; Form 4547',
      publication_date: '2026-12-30',
      html_url: 'https://www.federalregister.gov/public-inspection/2026-26004'
    }
  ]
};

describe('federal-register', () => {
  it('builds documents.json URL with IRS + Treasury agency slugs, pipe-OR term syntax, and 30-day gte date', () => {
    const url = new URL(buildDocumentsQueryUrl(fr, '2026-11-23', 50));
    expect(url.origin + url.pathname).toBe('https://www.federalregister.gov/api/v1/documents.json');
    expect(url.searchParams.getAll('conditions[agencies][]')).toEqual(['internal-revenue-service', 'treasury-department']);
    expect(url.searchParams.get('conditions[term]')).toBe('"Trump Account" | 530A | "Section 128" | "TD 10056" | "Form 4547"');
    expect(url.searchParams.get('conditions[term]')).not.toMatch(/\bOR\b/);
    expect(url.searchParams.get('conditions[publication_date][gte]')).toBe('2026-11-23');
    expect(url.searchParams.get('per_page')).toBe('50');
    expect(url.searchParams.get('order')).toBe('newest');
    expect(() => buildDocumentsQueryUrl(fr, '11/23/2026')).toThrow();
    expect(buildTermQuery(['530A'])).toBe('530A');
  });

  it('normalizes documents.json items into canonical records', () => {
    expect(normalizeDocument(rawDoc)).toEqual({
      documentNumber: '2026-25927',
      title: 'Trump Accounts',
      type: 'Proposed Rule',
      publicationDate: '2026-12-18',
      abstract: 'This document contains proposed regulations under section 530A.',
      htmlUrl: rawDoc.html_url,
      pdfUrl: rawDoc.pdf_url,
      agencies: ['treasury-department', 'internal-revenue-service'],
      source: 'documents'
    });
    const sparse = normalizeDocument({ document_number: '2026-1', title: '<em>X</em>', excerpts: '<span class="match">Trump Account</span> text' });
    expect(sparse.title).toBe('X');
    expect(sparse.abstract).toBe('Trump Account text');
    expect(sparse.pdfUrl).toBeNull();
  });

  it('filters public-inspection-documents/current.json by agency slug and keywords without requiring abstract', () => {
    const docs = filterPublicInspection(piPayload, fr.agencies, fr.keywords);
    expect(docs.map((d) => d.documentNumber)).toEqual(['2026-26001', '2026-26004']);
    expect(docs[0]).toMatchObject({ source: 'public-inspection', type: 'Rule', abstract: 'Income Taxes', publicationDate: '2026-12-29' });
    expect(docs[1].abstract).toBe('Proposed collection; Form 4547');
    expect(filterPublicInspection({}, fr.agencies, fr.keywords)).toEqual([]);
    expect(filterPublicInspection(null, fr.agencies, fr.keywords)).toEqual([]);
  });

  it('does not match unrelated Treasury documents when using scoped Section 128 keyword', () => {
    const docs = filterPublicInspection(piPayload, fr.agencies, ['Section 128']);
    expect(docs.map((d) => d.documentNumber)).not.toContain('2026-26002');
    // whereas the old bare keyword would have matched the viticultural-area notice
    expect(filterPublicInspection(piPayload, fr.agencies, ['128']).map((d) => d.documentNumber)).toContain('2026-26002');
  });

  it('deduplicates unseen document_number entries across published and public-inspection feeds', () => {
    const published = [normalizeDocument(rawDoc), normalizeDocument({ ...rawDoc, document_number: '2026-25926' })];
    const pi = filterPublicInspection(piPayload, fr.agencies, fr.keywords);
    const piDup = { ...pi[0], documentNumber: '2026-25927' };
    const { unseen, allDocumentNumbers } = findUnseenDocuments([...published, piDup, ...pi], ['2026-25926', '2025-00001']);
    expect(unseen.map((d) => d.documentNumber)).toEqual(['2026-25927', '2026-26001', '2026-26004']);
    expect(unseen[0].source).toBe('documents');
    expect(new Set(allDocumentNumbers)).toEqual(new Set(['2025-00001', '2026-25926', '2026-25927', '2026-26001', '2026-26004']));
    // second pass with the updated seen-list yields nothing new
    expect(findUnseenDocuments([...published, ...pi], allDocumentNumbers).unseen).toEqual([]);
  });
});
