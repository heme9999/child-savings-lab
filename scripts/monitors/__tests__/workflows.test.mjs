import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ciWorkflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'), { uniqueKeys: true });
const policyWorkflow = parse(readFileSync('.github/workflows/monitor-policy-radar.yml', 'utf8'), { uniqueKeys: true });
const gscWorkflow = parse(readFileSync('.github/workflows/monitor-gsc-ai.yml', 'utf8'), { uniqueKeys: true });
const indexNowWorkflow = parse(readFileSync('.github/workflows/monitor-indexnow.yml', 'utf8'), { uniqueKeys: true });
const sources = JSON.parse(readFileSync('scripts/monitors/sources.json', 'utf8'));

describe('monitor workflow safety and config invariants', () => {
  it('prevents monitor-only pushes to main and monitor-state pushes from triggering production deploy', () => {
    expect(ciWorkflow.on.push.branches).toEqual(['main']);
    expect(ciWorkflow.on.push['paths-ignore']).toEqual(
      expect.arrayContaining(['scripts/monitors/**', '.github/workflows/monitor-*.yml', 'docs/monitors.md'])
    );
    expect(ciWorkflow.on.pull_request).toBeNull();
  });

  it('grants explicit least-privilege permissions and never pushes to main in monitor workflows', () => {
    for (const [name, wf] of [['policy-radar', policyWorkflow], ['gsc-ai', gscWorkflow]]) {
      expect(wf.permissions, name).toEqual({ contents: 'write', issues: 'write' });
      const raw = JSON.stringify(wf);
      expect(raw, `${name} should use monitor-state`).toContain('refs/heads/monitor-state');
      expect(raw, `${name} must not push to main`).not.toContain('refs/heads/main');
      expect(raw, `${name} must not touch Cloudflare`).not.toContain('CLOUDFLARE_API_TOKEN');
    }
  });

  it('defines valid Federal Register config and non-empty official target URLs in sources.json', () => {
    expect(sources.federalRegister.agencies).toEqual(['internal-revenue-service', 'treasury-department']);
    expect(sources.targets.length).toBeGreaterThanOrEqual(6);
    for (const target of sources.targets) {
      expect(target.id).toMatch(/^[a-z0-9-]+$/);
      expect(() => new URL(target.url)).not.toThrow();
      expect(['page', 'links', 'pdf-meta']).toContain(target.mode);
      expect(Array.isArray(target.impactPages) && target.impactPages.length > 0).toBe(true);
    }
  });

  it('runs on the brief schedules with workflow_dispatch and a non-cancelling concurrency group', () => {
    expect(policyWorkflow.on.schedule).toEqual([{ cron: '0 1,13 * * *' }]);
    expect(gscWorkflow.on.schedule).toEqual([{ cron: '0 15 * * *' }]);
    expect(policyWorkflow.on).toHaveProperty('workflow_dispatch');
    expect(gscWorkflow.on).toHaveProperty('workflow_dispatch');
    // both write monitor-state → one shared, never-cancelled queue
    expect(policyWorkflow.concurrency).toEqual({ group: 'monitor-state', 'cancel-in-progress': false });
    expect(gscWorkflow.concurrency).toEqual({ group: 'monitor-state', 'cancel-in-progress': false });
    expect(indexNowWorkflow.concurrency).toEqual({ group: 'monitor-state', 'cancel-in-progress': false });
  });

  it('only ever pushes state to monitor-state and passes secrets via env, never inline', () => {
    for (const [name, wf] of [['policy-radar', policyWorkflow], ['gsc-ai', gscWorkflow]]) {
      const steps = Object.values(wf.jobs).flatMap((job) => job.steps);
      const checkout = steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout'));
      expect(checkout.with['persist-credentials'], name).toBe(false);
      const scripts = steps.map((s) => s.run ?? '').join('\n');
      const pushes = scripts.match(/git[^\n]*\bpush\b[^\n]*/g) ?? [];
      expect(pushes.length, name).toBeGreaterThan(0);
      for (const push of pushes) expect(push, name).toMatch(/push origin HEAD:refs\/heads\/monitor-state(?:; then)?$/);
      expect(scripts, name).not.toMatch(/secrets\./);
      expect(scripts, name).not.toMatch(/set -x/);
      expect(scripts, name).toContain('git add "$STATE_FILE"');
    }
    const policyRun = policyWorkflow.jobs['policy-radar'].steps.find((s) => String(s.run ?? '').includes('policy-radar.mjs'));
    expect(policyRun.env).toMatchObject({ GITHUB_TOKEN: '${{ github.token }}', NOTIFY_WEBHOOK_URL: '${{ secrets.NOTIFY_WEBHOOK_URL }}' });
    const gscRun = gscWorkflow.jobs['gsc-ai-monitor'].steps.find((s) => String(s.run ?? '').includes('gsc-ai-monitor.mjs'));
    expect(gscRun.env).toMatchObject({ GSC_SERVICE_ACCOUNT_JSON: '${{ secrets.GSC_SERVICE_ACCOUNT_JSON }}', GSC_SITE_URL: '${{ secrets.GSC_SITE_URL }}' });
  });

  it('keeps sources.json on the coordinator-approved keyword and target set', () => {
    expect(sources.federalRegister.keywords).toEqual(['Trump Account', '530A', 'Section 128', 'TD 10056', 'Form 4547']);
    expect(sources.federalRegister.keywords).not.toContain('128');
    const ids = sources.targets.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['irs-trump-accounts', 'irs-trump-faq', 'irs-form-4547-about', 'irs-form-4547-instructions', 'irs-form-4547-pdf', 'trumpaccounts-gov', 'whitehouse-releases', 'irs-newsroom']));
    expect(new Set(ids).size).toBe(ids.length);
    const siteSources = readFileSync('src/data/sources.ts', 'utf8');
    expect(siteSources).toContain(sources.targets.find((t) => t.id === 'irs-trump-accounts').url);
  });

  it('masks the derived base64 token before building any git auth header', () => {
    for (const [name, wf] of [['policy-radar', policyWorkflow], ['gsc-ai', gscWorkflow], ['indexnow', indexNowWorkflow]]) {
      const steps = Object.values(wf.jobs).flatMap((job) => job.steps).filter((s) => String(s.run ?? '').includes('GH_TOKEN'));
      expect(steps.length, name).toBe(2);
      for (const step of steps) {
        const lines = step.run.split('\n').map((l) => l.trim());
        const b64 = lines.findIndex((l) => l.startsWith('auth_b64=') && l.includes('base64'));
        const mask = lines.indexOf('echo "::add-mask::${auth_b64}"');
        const header = lines.indexOf('auth_header="AUTHORIZATION: basic ${auth_b64}"');
        expect(b64, `${name}: ${step.name}`).toBeGreaterThanOrEqual(0);
        expect(mask, `${name}: ${step.name}`).toBe(b64 + 1);
        expect(header, `${name}: ${step.name}`).toBe(mask + 1);
        expect(step.run, `${name}: ${step.name}`).not.toMatch(/basic \$\(/);
        expect(lines.findIndex((l) => l.includes('extraheader')), `${name}: ${step.name}`).toBeGreaterThan(header);
      }
    }
  });

  it('pushes state with a conflict-free reset-and-reapply loop (no shallow rebase)', () => {
    for (const [name, wf, file] of [['policy-radar', policyWorkflow, 'state/policy-snapshots.json'], ['gsc-ai', gscWorkflow, 'state/gsc-history.json'], ['indexnow', indexNowWorkflow, 'state/indexnow-state.json']]) {
      const push = Object.values(wf.jobs).flatMap((job) => job.steps).find((s) => s.name.startsWith('Commit and push'));
      expect(push.env.STATE_FILE, name).toBe(file);
      const run = push.run;
      expect(run, name).not.toMatch(/\brebase\b/);
      expect(run, name).toMatch(/cp "\$STATE_FILE" "\$saved"/);
      expect(run, name).toContain('RUNNER_TEMP');
      expect(run, name).toMatch(/for attempt in 1 2 3 4 5; do/);
      const order = ['fetch --depth=1 origin monitor-state', 'git reset --hard FETCH_HEAD', 'cp "$saved" "$STATE_FILE"', 'git add "$STATE_FILE"', 'git commit', 'push origin HEAD:refs/heads/monitor-state'].map((frag) => run.indexOf(frag));
      expect(order.every((i) => i >= 0), name).toBe(true);
      expect([...order].sort((a, b) => a - b), name).toEqual(order);
      expect(run, name).not.toContain('git add state/');
      expect(run, name).toContain('exit 1');
    }
  });
});
