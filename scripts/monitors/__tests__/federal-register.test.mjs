import { describe, it } from 'vitest';

describe('federal-register', () => {
  it.todo('builds documents.json URL with IRS + Treasury agency slugs, pipe-OR term syntax, and 30-day gte date');
  it.todo('normalizes documents.json items into canonical records');
  it.todo('filters public-inspection-documents/current.json by agency slug and keywords without requiring abstract');
  it.todo('does not match unrelated Treasury documents when using scoped Section 128 keyword');
  it.todo('deduplicates unseen document_number entries across published and public-inspection feeds');
});
