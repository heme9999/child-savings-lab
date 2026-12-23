import { describe, it } from 'vitest';

describe('webhook', () => {
  it.todo('auto-detects discord, slack, feishu, telegram, and generic webhook types from URL prefixes');
  it.todo('honors explicit NOTIFY_WEBHOOK_TYPE override over URL detection');
  it.todo('formats valid JSON payloads for each supported webhook provider');
  it.todo('skips silently when NOTIFY_WEBHOOK_URL is unset or empty');
});
