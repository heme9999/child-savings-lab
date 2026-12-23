/**
 * Optional webhook notification formatter & sender (Discord, Slack, Feishu, Telegram, generic JSON).
 * Silently skips if NOTIFY_WEBHOOK_URL is unset. Never logs the webhook URL or secrets.
 */

import { DEFAULT_USER_AGENT } from './http.mjs';

export const WEBHOOK_TYPES = ['discord', 'slack', 'feishu', 'telegram', 'generic'];

/**
 * Detect webhook provider type from explicit override or URL prefix.
 * @param {string} webhookUrl
 * @param {string} [explicitType]
 * @returns {'discord' | 'slack' | 'feishu' | 'telegram' | 'generic'}
 */
export function detectWebhookType(webhookUrl, explicitType) {
  const explicit = String(explicitType ?? '').trim().toLowerCase();
  if (WEBHOOK_TYPES.includes(explicit)) return /** @type {any} */ (explicit);
  let host = '';
  try {
    host = new URL(String(webhookUrl ?? '').trim()).hostname.toLowerCase();
  } catch {
    return 'generic';
  }
  if (host === 'discord.com' || host === 'discordapp.com' || host.endsWith('.discord.com')) return 'discord';
  if (host === 'hooks.slack.com') return 'slack';
  if (host === 'open.feishu.cn' || host === 'open.larksuite.com') return 'feishu';
  if (host === 'api.telegram.org') return 'telegram';
  return 'generic';
}

function clip(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Format a monitor alert/digest notification into the target webhook's JSON payload.
 * @param {'discord' | 'slack' | 'feishu' | 'telegram' | 'generic'} type
 * @param {{ severity: string, title: string, summary: string, url?: string }} event
 * @param {object} [options]
 * @param {string} [options.telegramChatId]
 * @returns {object}
 */
export function formatWebhookPayload(type, event, options = {}) {
  const header = `[${event.severity}] ${event.title}`;
  const text = [header, event.summary, event.url].filter(Boolean).join('\n');
  switch (type) {
    case 'discord':
      return { content: clip(text, 2000), allowed_mentions: { parse: [] } };
    case 'slack':
      return { text: clip(text, 3000) };
    case 'feishu':
      return { msg_type: 'text', content: { text: clip(text, 4000) } };
    case 'telegram':
      return { chat_id: options.telegramChatId, text: clip(text, 4096), disable_web_page_preview: true };
    default:
      return {
        source: 'childsavingslab-monitor',
        severity: event.severity,
        title: event.title,
        summary: event.summary,
        url: event.url ?? null,
        text: clip(text, 4000)
      };
  }
}

/**
 * Send webhook notification if `webhookUrl` is non-empty; otherwise return `{ sent: false, reason: 'unconfigured' }`.
 * For Telegram, the chat id is read from the URL's `chat_id` query parameter
 * (e.g. `https://api.telegram.org/bot<token>/sendMessage?chat_id=123`) or `params.telegramChatId`.
 * Never throws and never logs/returns the URL.
 * @param {object} params
 * @param {string | undefined} params.webhookUrl
 * @param {string | undefined} [params.webhookType]
 * @param {string | undefined} [params.telegramChatId]
 * @param {{ severity: string, title: string, summary: string, url?: string }} params.event
 * @param {boolean} [params.dryRun=false]
 * @param {typeof fetch} [params.fetchImpl=globalThis.fetch]
 * @returns {Promise<{ sent: boolean, provider?: string, status?: number, reason?: string }>}
 */
export async function sendWebhookNotification(params) {
  const { webhookUrl, webhookType, event, dryRun = false, fetchImpl = globalThis.fetch } = params;
  const url = String(webhookUrl ?? '').trim();
  if (!url) return { sent: false, reason: 'unconfigured' };
  const provider = detectWebhookType(url, webhookType);
  if (dryRun) return { sent: false, provider, reason: 'dry-run' };

  let telegramChatId = params.telegramChatId;
  if (provider === 'telegram' && !telegramChatId) {
    try {
      telegramChatId = new URL(url).searchParams.get('chat_id') ?? undefined;
    } catch {
      /* ignore */
    }
    if (!telegramChatId) return { sent: false, provider, reason: 'telegram-chat-id-missing' };
  }

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': DEFAULT_USER_AGENT },
      body: JSON.stringify(formatWebhookPayload(provider, event, { telegramChatId })),
      signal: AbortSignal.timeout(10_000)
    });
    return response.ok ? { sent: true, provider, status: response.status } : { sent: false, provider, status: response.status, reason: 'http-error' };
  } catch {
    return { sent: false, provider, reason: 'network-error' };
  }
}
