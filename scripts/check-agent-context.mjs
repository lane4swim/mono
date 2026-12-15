#!/usr/bin/env node
// Prüft, dass CLAUDE.md (Kontextdatei für Coding-Agents) existiert und jedes
// dort genannte npm-Kommando tatsächlich als Skript im passenden
// package.json steht, und dass `npm run gate` alle Prüfschritte in der
// festgelegten Reihenfolge ausführt (Spezifikation Ch. 15.6, IU-131).
//
// Aufruf: node scripts/check-agent-context.mjs [ROOT]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATE_STEPS = ['npm run lint', 'npm test', 'typecheck', 'test:integration'];

// Liefert alle npm-Kommandos aus Inline-Code-Abschnitten (`…`) der Datei.
export function extractCommands(markdown) {
  const commands = [];
  for (const [, code] of markdown.matchAll(/`([^`]+)`/g)) {
    const cd = code.match(/^cd\s+([\w./-]+)\s+&&\s+(.*)$/);
    const dir = cd ? cd[1] : '.';
    const rest = cd ? cd[2] : code;
    let m;
    if (/^npm test\b/.test(rest)) {
      commands.push({ dir, script: 'test' });
    } else if ((m = rest.match(/^npm run ([\w:.-]+)(?:\s+(?:-w|--workspace)[= ]\s*([@\w/.-]+))?/))) {
      commands.push(m[2] ? { workspace: m[2], script: m[1] } : { dir, script: m[1] });
    }
  }
  return commands;
}

function readScripts(pkgPath) {
  if (!existsSync(pkgPath)) return null;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  return { name: pkg.name, scripts: pkg.scripts ?? {} };
}

function workspaceDirs(root) {
  const dirs = [];
  for (const group of ['apps', 'packages']) {
    const base = join(root, group);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base)) dirs.push(join(group, entry));
  }
  return dirs;
}

export function checkAgentContext(root) {
  const errors = [];
  const claudePath = join(root, 'CLAUDE.md');
  if (!existsSync(claudePath)) {
    errors.push('CLAUDE.md fehlt im Repository-Wurzelverzeichnis');
    return { errors };
  }
  const byName = new Map();
  for (const dir of workspaceDirs(root)) {
    const info = readScripts(join(root, dir, 'package.json'));
    if (info?.name) byName.set(info.name, info.scripts);
  }
  for (const cmd of extractCommands(readFileSync(claudePath, 'utf8'))) {
    const scripts = cmd.workspace
      ? byName.get(cmd.workspace)
      : readScripts(join(root, cmd.dir, 'package.json'))?.scripts;
    const where = cmd.workspace ?? cmd.dir;
    if (!scripts) errors.push(`CLAUDE.md nennt "${cmd.script}" in ${where}, dort gibt es kein package.json`);
    else if (!(cmd.script in scripts)) errors.push(`CLAUDE.md nennt "npm run ${cmd.script}" in ${where}, das Skript existiert nicht`);
  }
  const gate = readScripts(join(root, 'package.json'))?.scripts.gate;
  if (!gate) {
    errors.push('package.json: Skript "gate" fehlt');
  } else {
    const positions = GATE_STEPS.map((s) => gate.indexOf(s));
    const ordered = positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1]));
    if (!ordered || /;|\|\|/.test(gate)) {
      errors.push(`package.json: "gate" muss ${GATE_STEPS.join(' → ')} mit && verketten`);
    }
  }
  return { errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(fileURLToPath(import.meta.url), '..', '..'));
  const { errors } = checkAgentContext(root);
  for (const e of errors) console.error(`✗ ${e}`);
  if (errors.length) process.exit(1);
  console.log('CLAUDE.md und npm-Skripte sind konsistent.');
}
