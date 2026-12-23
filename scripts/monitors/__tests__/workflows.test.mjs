import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ciWorkflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'), { uniqueKeys: true });
const policyWorkflow = parse(readFileSync('.github/workflows/monitor-policy-radar.yml', 'utf8'), { uniqueKeys: true });
const gscWorkflow = parse(readFileSync('.github/workflows/monitor-gsc-ai.yml', 'utf8'), { uniqueKeys: true });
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
});
