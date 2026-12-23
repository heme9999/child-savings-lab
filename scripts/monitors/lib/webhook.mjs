/**
 * Optional webhook notification formatter & sender (Discord, Slack, Feishu, Telegram, generic JSON).
 * Silently skips if NOTIFY_WEBHOOK_URL is unset. Never logs the webhook URL or secrets.
 */

/**
 * Detect webhook provider type from explicit override or URL prefix.
 * @param {string} webhookUrl
 * @param {string} [explicitType]
 * @returns {'discord' | 'slack' | 'feishu' | 'telegram' | 'generic'}
 */
export function detectWebhookType(webhookUrl, explicitType) {
  void webhookUrl;
  void explicitType;
  throw new Error('TODO(phase-2): implement detectWebhookType');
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
  void type;
  void event;
  void options;
  throw new Error('TODO(phase-2): implement formatWebhookPayload');
}

/**
 * Send webhook notification if `webhookUrl` is non-empty; otherwise return `{ sent: false, reason: 'unconfigured' }`.
 * @param {object} params
 * @param {string | undefined} params.webhookUrl
 * @param {string | undefined} [params.webhookType]
 * @param {{ severity: string, title: string, summary: string, url?: string }} params.event
 * @param {boolean} [params.dryRun=false]
 * @param {typeof fetch} [params.fetchImpl=globalThis.fetch]
 * @returns {Promise<{ sent: boolean, provider?: string, status?: number, reason?: string }>}
 */
export async function sendWebhookNotification(params) {
  void params;
  throw new Error('TODO(phase-2): implement sendWebhookNotification');
}
