import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync(
  new URL('../.github/workflows/ci.yml', import.meta.url),
  'utf8',
);

describe('CI workflow', () => {
  it('runs on pull requests to main', () => {
    expect(workflow).toContain('pull_request');
    expect(workflow).toContain('main');
  });

  it('defines a job keyed ci on ubuntu-latest', () => {
    expect(workflow).toContain('ci:');
    expect(workflow).toContain('runs-on: ubuntu-latest');
  });

  it('pins Node 26 with full checkout history', () => {
    expect(workflow).toContain('node-version: 26');
    expect(workflow).toContain('fetch-depth: 0');
  });

  it('sets the test database name', () => {
    expect(workflow).toContain('FACTORY_DB_NAME: calvin_test');
  });

  it('runs gitleaks, npm ci, typecheck, then tests in that order', () => {
    const steps = [
      'gitleaks git --redact --exit-code 1',
      'npm ci',
      'npx tsc --noEmit',
      'npx vitest run',
    ];
    const positions = steps.map((step) => workflow.indexOf(step));
    for (const position of positions) {
      expect(position).toBeGreaterThanOrEqual(0);
    }
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('runs the browser tests after the other tests', () => {
    const tests = workflow.indexOf('npx vitest run');
    const browser = workflow.indexOf('sh scripts/verify-box/browser-test.sh');
    expect(browser).toBeGreaterThan(tests);
  });

  it('fails the job after 5 minutes', () => {
    expect(workflow).toContain('timeout-minutes: 5');
  });

  it('uses the gitleaks CLI, not gitleaks-action', () => {
    expect(workflow).not.toContain('gitleaks-action');
  });

  it('pins a gitleaks release that has the git command', () => {
    expect(workflow).toContain('gitleaks_8.21.2_linux_x64.tar.gz');
    expect(workflow).not.toContain('gitleaks_8.18');
    expect(workflow).toContain('GITLEAKS_VERBOSE: "true"');
  });

  it('uses no services and no secrets', () => {
    expect(workflow).not.toContain('services:');
    expect(workflow).not.toContain('secrets.');
  });
});
