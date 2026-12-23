import { describe, expect, it, vi } from 'vitest';
import { detectWebhookType, formatWebhookPayload, sendWebhookNotification } from '../lib/webhook.mjs';

const event = { severity: 'HIGH', title: 'Form 4547 revised', summary: 'Revision 12/2025 → 12/2026', url: 'https://github.com/o/r/issues/1' };

describe('webhook', () => {
  it('auto-detects discord, slack, feishu, telegram, and generic webhook types from URL prefixes', () => {
    expect(detectWebhookType('https://discord.com/api/webhooks/1/abc')).toBe('discord');
    expect(detectWebhookType('https://discordapp.com/api/webhooks/1/abc')).toBe('discord');
    expect(detectWebhookType('https://hooks.slack.com/services/T/B/X')).toBe('slack');
    expect(detectWebhookType('https://open.feishu.cn/open-apis/bot/v2/hook/x')).toBe('feishu');
    expect(detectWebhookType('https://open.larksuite.com/open-apis/bot/v2/hook/x')).toBe('feishu');
    expect(detectWebhookType('https://api.telegram.org/bot123:abc/sendMessage?chat_id=42')).toBe('telegram');
    expect(detectWebhookType('https://example.com/hook')).toBe('generic');
    expect(detectWebhookType('https://hooks.slack.com.evil.example/x')).toBe('generic');
    expect(detectWebhookType('not a url')).toBe('generic');
  });

  it('honors explicit NOTIFY_WEBHOOK_TYPE override over URL detection', () => {
    expect(detectWebhookType('https://example.com/hook', 'Slack')).toBe('slack');
    expect(detectWebhookType('https://discord.com/api/webhooks/1/abc', 'generic')).toBe('generic');
    expect(detectWebhookType('https://discord.com/api/webhooks/1/abc', 'bogus')).toBe('discord');
  });

  it('formats valid JSON payloads for each supported webhook provider', () => {
    const text = '[HIGH] Form 4547 revised\nRevision 12/2025 → 12/2026\nhttps://github.com/o/r/issues/1';
    expect(formatWebhookPayload('discord', event)).toEqual({ content: text, allowed_mentions: { parse: [] } });
    expect(formatWebhookPayload('slack', event)).toEqual({ text });
    expect(formatWebhookPayload('feishu', event)).toEqual({ msg_type: 'text', content: { text } });
    expect(formatWebhookPayload('telegram', event, { telegramChatId: '42' })).toEqual({ chat_id: '42', text, disable_web_page_preview: true });
    expect(formatWebhookPayload('generic', event)).toMatchObject({ source: 'childsavingslab-monitor', severity: 'HIGH', title: event.title, url: event.url });
    const long = formatWebhookPayload('discord', { ...event, summary: 'x'.repeat(5000) });
    expect(long.content.length).toBeLessThanOrEqual(2000);
    for (const type of ['discord', 'slack', 'feishu', 'telegram', 'generic']) expect(() => JSON.stringify(formatWebhookPayload(type, event))).not.toThrow();
  });

  it('skips silently when NOTIFY_WEBHOOK_URL is unset or empty', async () => {
    const fetchImpl = vi.fn();
    for (const webhookUrl of [undefined, '', '  ']) {
      await expect(sendWebhookNotification({ webhookUrl, event, fetchImpl })).resolves.toEqual({ sent: false, reason: 'unconfigured' });
    }
    await expect(sendWebhookNotification({ webhookUrl: 'https://hooks.slack.com/services/x', event, fetchImpl, dryRun: true })).resolves.toEqual({
      sent: false,
      provider: 'slack',
      reason: 'dry-run'
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('posts JSON, reads the Telegram chat_id from the URL, and never throws or returns the URL', async () => {
    const fetchImpl = vi.fn(async () => new Response('ok', { status: 200 }));
    const url = 'https://api.telegram.org/botSECRET/sendMessage?chat_id=42';
    const result = await sendWebhookNotification({ webhookUrl: url, event, fetchImpl });
    expect(result).toEqual({ sent: true, provider: 'telegram', status: 200 });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).chat_id).toBe('42');
    expect(JSON.stringify(result)).not.toContain('SECRET');
    const broken = async () => {
      throw new Error(`boom ${url}`);
    };
    const failed = await sendWebhookNotification({ webhookUrl: 'https://example.com/h', event, fetchImpl: broken });
    expect(failed).toEqual({ sent: false, provider: 'generic', reason: 'network-error' });
    const noChat = await sendWebhookNotification({ webhookUrl: 'https://api.telegram.org/botX/sendMessage', event, fetchImpl });
    expect(noChat.reason).toBe('telegram-chat-id-missing');
  });
});
