/**
 * Every merged lab prototype still follows PG1's rules (lib/prototypes).
 * Run with: node --test tests/prototypes.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PROTOTYPES } from '../lib/prototypes/index.mjs';
import { conformance, readExam } from '../lib/prototypes/harness.mjs';
import { checkPrototypeCode } from '../lib/lab/prototype.mjs';
import { IDEA_SOURCES } from '../lib/lab/ideas.mjs';

const OWN = new Set(['index.mjs', 'run.mjs', 'harness.mjs', 'child.mjs']);
test('every prototype file is listed, and its code passes the safety check', () => {
  const files = readdirSync(new URL('../lib/prototypes/', import.meta.url)).filter((f) => !OWN.has(f));
  assert.deepEqual(files.map((f) => f.replace(/\.mjs$/, '')).sort(), Object.keys(PROTOTYPES).sort());
  const hosts = Object.values(IDEA_SOURCES).flatMap((s) => s.hosts);
  for (const f of files) { const r = checkPrototypeCode(readFileSync(new URL(`../lib/prototypes/${f}`, import.meta.url), 'utf8'), { name: f.replace(/\.mjs$/, ''), hosts }); assert.equal(r.ok, true, r.reason); }
});
for (const [name, load] of Object.entries(PROTOTYPES)) conformance(test, name, load, readExam(name));
