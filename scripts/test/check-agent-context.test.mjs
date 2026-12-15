// TC-129: Agent-Kontextdatei und Gate-Skript (IU-131).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAgentContext, extractCommands } from '../check-agent-context.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function fixture(claudeMd, rootScripts = {}, apiScripts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-ctx-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: rootScripts }));
  mkdirSync(join(dir, 'apps', 'api'), { recursive: true });
  writeFileSync(join(dir, 'apps', 'api', 'package.json'), JSON.stringify({ name: '@lane1/api', scripts: apiScripts }));
  if (claudeMd !== null) writeFileSync(join(dir, 'CLAUDE.md'), claudeMd);
  return dir;
}

test('repository CLAUDE.md is consistent with package.json scripts', () => {
  assert.deepEqual(checkAgentContext(repoRoot).errors, []);
});

test('missing CLAUDE.md is an error', () => {
  const errors = checkAgentContext(fixture(null, { gate: 'x' })).errors;
  assert.ok(errors.some((e) => e.includes('CLAUDE.md')));
});

test('a listed command without matching script is an error', () => {
  const dir = fixture('Run `npm run nope` and `cd apps/api && npm run typecheck`.', { gate: 'x' }, {});
  const errors = checkAgentContext(dir).errors;
  assert.ok(errors.some((e) => e.includes('nope')));
  assert.ok(errors.some((e) => e.includes('typecheck')));
});

test('commands are resolved against root and workspace scripts', () => {
  assert.deepEqual(
    extractCommands('`npm test` · `npm run lint` · `cd apps/api && npm run typecheck` · `npm run seed -w @lane1/api`'),
    [
      { dir: '.', script: 'test' },
      { dir: '.', script: 'lint' },
      { dir: 'apps/api', script: 'typecheck' },
      { workspace: '@lane1/api', script: 'seed' },
    ],
  );
});

test('gate runs lint, unit tests, API typecheck and integration tests in this order and stops on failure', () => {
  const errors = checkAgentContext(fixture('`npm run gate`', { gate: 'npm test && npm run lint' })).errors;
  assert.ok(errors.some((e) => e.includes('gate')));
  const gate = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).scripts.gate;
  const order = ['npm run lint', 'npm test', 'typecheck', 'test:integration'].map((s) => gate.indexOf(s));
  assert.ok(order.every((i) => i >= 0), `gate misses a step: ${gate}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(!gate.includes(';') && !gate.includes('||'), 'steps must be chained with &&');
});
