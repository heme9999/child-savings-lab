/**
 * Shared alert delivery: deduplicated GitHub Issue + optional webhook for HIGH/CRITICAL (or `notify: true`)
 * alerts, sent only when a new Issue is created (or would be, in dry-run) — duplicates stay quiet.
 */

import { reportIssueWithDedup } from './github-issues.mjs';
import { sendWebhookNotification } from './webhook.mjs';

/**
 * @typedef {object} MonitorAlert
 * @property {string} severity - CRITICAL | HIGH | MEDIUM | WARN | INFO | DIGEST
 * @property {string} label - GitHub label (monitor:*)
 * @property {string} title
 * @property {string} summary - short text for webhooks/logs
 * @property {string} body - Issue Markdown body (fingerprint marker is appended automatically)
 * @property {string} fingerprint - 64-hex SHA-256
 * @property {'skip' | 'comment'} [onDuplicate]
 * @property {string} [duplicateComment]
 * @property {string} [url]
 * @property {boolean} [notify] - force webhook regardless of severity (digests)
 */

/**
 * @param {MonitorAlert[]} alerts
 * @param {{ repo?: string, token?: string, deliveryDryRun: boolean, env: Record<string, string | undefined>, fetchImpl?: typeof fetch, log: (msg: string) => void }} ctx
 * @returns {Promise<Array<{ title: string, action: string, issueNumber?: number, webhook?: object }>>}
 */
export async function deliverAlerts(alerts, ctx) {
  const results = [];
  for (const alert of alerts) {
    const issue = await reportIssueWithDedup({
      repo: ctx.repo,
      token: ctx.token,
      label: alert.label,
      title: alert.title,
      body: alert.body,
      fingerprint: alert.fingerprint,
      onDuplicate: alert.onDuplicate ?? 'skip',
      duplicateComment: alert.duplicateComment,
      dryRun: ctx.deliveryDryRun,
      fetchImpl: ctx.fetchImpl
    });
    let webhook;
    if ((alert.severity === 'HIGH' || alert.severity === 'CRITICAL' || alert.notify) && (issue.action === 'created' || issue.action === 'dry-run')) {
      webhook = await sendWebhookNotification({
        webhookUrl: ctx.env.NOTIFY_WEBHOOK_URL,
        webhookType: ctx.env.NOTIFY_WEBHOOK_TYPE,
        event: { severity: alert.severity, title: alert.title, summary: alert.summary, url: issue.url ?? alert.url },
        dryRun: ctx.deliveryDryRun,
        fetchImpl: ctx.fetchImpl
      });
    }
    ctx.log(`  → [${alert.severity}] ${issue.action}${issue.issueNumber ? ` #${issue.issueNumber}` : ''}: ${alert.title}${webhook ? ` (webhook: ${webhook.sent ? 'sent' : webhook.reason})` : ''}`);
    if (ctx.deliveryDryRun && ctx.printBodies !== false) {
      const preview = alert.body.length > 1500 ? `${alert.body.slice(0, 1500)}\n…` : alert.body;
      ctx.log(preview.split('\n').map((l) => `      | ${l}`).join('\n'));
    }
    results.push({ title: alert.title, severity: alert.severity, label: alert.label, action: issue.action, issueNumber: issue.issueNumber, webhook });
  }
  return results;
}
