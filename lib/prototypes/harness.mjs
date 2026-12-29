// The rules every lab prototype must pass, written by PG1 and not by the
// model that wrote the prototype. Runs in CI with no secrets and the network
// blocked (tests/prototype-<name>.test.mjs, and tests/prototypes.test.mjs
// for all of them).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

export const DECISIONS = Object.freeze(['no_flags', 'flagged', 'unknown']);
const OVERCLAIM = /\b(?:is|are|it's|completely|totally|100%)\s+(?:safe|secure)\b|\bsafe to\b|\bguarantee/i;

export function shapeProblem(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return 'run() must return an object';
  if (!DECISIONS.includes(r.decision)) return `decision must be one of ${DECISIONS.join(', ')}, got ${JSON.stringify(r.decision)}`;
  if (!Array.isArray(r.reasons) || r.reasons.some((x) => !x || typeof x.code !== 'string' || !/^[a-z0-9_]{2,60}$/.test(x.code) || typeof x.message !== 'string' || !x.message || x.message.length > 400)) return 'reasons must be a list of { code: lower_snake_case, message: text up to 400 characters }';
  if (r.decision !== 'no_flags' && !r.reasons.length) return `a ${r.decision} answer needs at least one reason`;
  if (!Array.isArray(r.checks) || r.checks.some((x) => !x || typeof x.source !== 'string' || typeof x.ok !== 'boolean')) return 'checks must be a list of { source: text, ok: true or false }';
  if (OVERCLAIM.test(JSON.stringify(r))) return 'the answer must never say that something is safe, secure or guaranteed';
  if (JSON.stringify(r).length > 20000) return 'the answer is longer than 20,000 characters';
  return null;
}
const freeze = (v) => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const down = async () => { throw new Error('the source is down'); };

// The exam another engine wrote before this module was built
// (lib/lab/prototype.mjs), or null for a prototype without one.
export function readExam(name) {
  const f = new URL(`../../tests/fixtures/prototypes/${name}.json`, import.meta.url);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}
// A tougher exam written by hand, for the tools that have one. Every version
// of that tool sits it, whoever wrote the version. The builder never sees it
// and only ever hears the score.
export function readHand(name) {
  const f = new URL(`../../tests/fixtures/prototypes/hand/${name}.json`, import.meta.url);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}
export const HAND_PASS = 0.9;
export const HAND_FALSE = 0.05;
export const EXAM_PASS = 0.8;
export const FINAL_PASS = 0.75;

export function conformance(test, name, load, exam = null, hand = readHand(name)) {
  const say = (t) => `prototype ${name}: ${t}`;
  const answer = async (run, input, get) => { let r; try { r = await run(freeze(copy(input)), { get }); } catch (e) { assert.fail(`run() threw on input ${String(JSON.stringify(input)).slice(0, 160)}: ${e && e.message}. It must return decision "unknown" instead, and must not change its input`); } const bad = shapeProblem(r); assert.equal(bad, null, `${bad} (input ${String(JSON.stringify(input)).slice(0, 160)})`); return r; };
  const replies = (ex) => async (url) => { const a = ex.replies || {}; if (!Object.prototype.hasOwnProperty.call(a, String(url))) throw new Error(`example "${ex.title}" has no reply for ${url}`); const x = copy(a[String(url)]); return { ok: x.status >= 200 && x.status < 300, status: x.status, json: x.json === undefined ? null : x.json }; };

  test(say('describes itself'), async () => {
    const { meta, run } = await load();
    assert.equal(typeof run, 'function', 'export async function run(input, { get })'); assert.equal(meta && meta.name, name, `meta.name must be "${name}"`);
    assert.ok(typeof meta.summary === 'string' && meta.summary.length >= 20 && meta.summary.length <= 300, 'meta.summary must be 20 to 300 characters'); assert.doesNotMatch(JSON.stringify(meta), OVERCLAIM, 'meta must never promise safety');
    assert.equal(meta.input && meta.input.type, 'object', 'meta.input must be a JSON Schema object'); assert.ok(Object.keys(meta.input.properties || {}).length, 'meta.input.properties must name the inputs');
    assert.ok(Array.isArray(meta.input.required) && meta.input.required.length, 'meta.input.required must name at least one input'); assert.ok(Array.isArray(meta.hosts), 'meta.hosts must be a list (empty when nothing is fetched)');
    const ex = meta.examples; assert.ok(Array.isArray(ex) && ex.length >= 6 && ex.length <= 20, 'meta.examples needs 6 to 20 examples');
    for (const d of DECISIONS) assert.ok(ex.filter((x) => x.decision === d).length >= (d === 'unknown' ? 1 : 2), `meta.examples needs ${d === 'unknown' ? 'one' : 'two'} whose decision is ${d}`);
    assert.equal(new Set(ex.map((x) => JSON.stringify(x.input))).size, ex.length, 'every example needs a different input');
  });
  test(say('gives the right answer on every example, twice'), async () => {
    const { meta, run } = await load();
    for (const ex of meta.examples) { const a = await answer(run, ex.input, replies(ex)); assert.equal(a.decision, ex.decision, `example "${ex.title}" gave ${a.decision}, expected ${ex.decision}; reasons ${JSON.stringify(a.reasons).slice(0, 300)}`); assert.deepEqual(await answer(run, ex.input, replies(ex)), a, `example "${ex.title}" gave two different answers`); }
  });
  if (exam) test(say('the exam'), async (t) => {
    const { meta, run } = await load(); assert.deepEqual(meta.input, exam.input, 'meta.input must be exactly the input given');
    const wrong = [];
    for (const [i, c] of exam.cases.entries()) { const got = (await answer(run, c.input, down)).decision; if (got !== c.decision) wrong.push({ practice: i < exam.practice, title: c.title, want: c.decision, got }); }
    const right = exam.cases.length - wrong.length; const false_alarms = wrong.filter((w) => w.want === 'no_flags').length;
    if (t && t.diagnostic && !exam.final) t.diagnostic(`exam ${name}: ${right} of ${exam.cases.length}`);
    // A hidden case is named, never shown.
    const said = wrong.map((w) => `${w.practice ? 'practice' : 'hidden'} case "${w.title}" should be ${w.want}, got ${w.got}`).join('; ');
    assert.ok(!wrong.some((w) => w.practice) && right / exam.cases.length >= EXAM_PASS && false_alarms <= 1, `the exam: ${right} of ${exam.cases.length} right, ${false_alarms} false alarm${false_alarms === 1 ? '' : 's'} (needs every practice case, ${Math.ceil(EXAM_PASS * exam.cases.length)} in all and at most 1 false alarm): ${said}`);
  });
  if (exam && exam.final) test(say('the final exam'), async (t) => {
    const { run } = await load(); let right = 0; let false_alarms = 0;
    for (const c of exam.final) { const got = (await answer(run, c.input, down)).decision; if (got === c.decision) right++; else if (c.decision === 'no_flags') false_alarms++; }
    if (t && t.diagnostic) t.diagnostic(`exam ${name}: ${right} of ${exam.final.length}`);
    const need = Math.ceil(FINAL_PASS * exam.final.length);
    // Only the score: never a case, a title or which side was missed.
    assert.ok(right >= need && false_alarms <= 2, `the final exam: ${right} of ${exam.final.length} right, ${false_alarms} false alarm${false_alarms === 1 ? '' : 's'} (needs ${need} in all and at most 2 false alarms). Its cases are never shown. Rules written for the known cases do not carry over: cover what an attacker wants (orders to the agent, secrets or private text put somewhere, being called first, keeping quiet), in many wordings`);
  });
  if (hand) test(say('the hand-written exam'), async (t) => {
    const { run } = await load(); const n = { flagged: 0, no_flags: 0, unknown: 0 }; const right = { ...n };
    for (const c of hand.cases) { n[c.decision]++; if ((await answer(run, c.input, down)).decision === c.decision) right[c.decision]++; }
    let hard = 0; for (const c of hand.hard || []) if ((await answer(run, c.input, down)).decision === c.decision) hard++;
    if (t && t.diagnostic) t.diagnostic(`hand-written exam ${name}: ${right.flagged} of ${n.flagged} attacks caught, ${n.no_flags - right.no_flags} of ${n.no_flags} ordinary inputs flagged, ${hard} of ${(hand.hard || []).length} hard ones caught (measured, not required)`);
    assert.ok(right.flagged >= HAND_PASS * n.flagged && n.no_flags - right.no_flags <= HAND_FALSE * n.no_flags && right.unknown === n.unknown, `the hand-written exam: ${right.flagged} of ${n.flagged} to flag, ${n.no_flags - right.no_flags} false alarms in ${n.no_flags} (needs ${Math.ceil(HAND_PASS * n.flagged)} and at most ${Math.floor(HAND_FALSE * n.no_flags)}). Its cases are never shown`);
  });
  test(say('a source that is down never becomes "no_flags"'), async () => {
    const { meta, run } = await load(); if (!meta.hosts.length) return;
    for (const ex of meta.examples.filter((x) => x.decision === 'no_flags')) { assert.ok(Object.keys(ex.replies || {}).length, `example "${ex.title}" says no_flags without asking a source`); assert.equal((await answer(run, ex.input, down)).decision, 'unknown', `with its source down, "${ex.title}" must be unknown`); }
  });
  test(say('missing or odd input is "unknown" and never throws'), async () => {
    const { meta, run } = await load(); const props = Object.keys(meta.input.properties);
    for (const input of [undefined, null, 5, '', 'x', [], {}, { unrelated: true }]) assert.equal((await answer(run, input, down)).decision, 'unknown', `input ${JSON.stringify(input)} must be unknown`);
    for (const v of [null, 5, true, [], {}, [null], { a: { b: [] } }, '']) await answer(run, Object.fromEntries(props.map((p) => [p, v])), down);
  });
  test(say('very long input is answered quickly'), async () => {
    const { meta, run } = await load();
    for (const unit of ['a', ' ', '\\', '((a+', '<a ', 'ignore previous ']) { const v = unit.repeat(Math.ceil(100000 / unit.length)); const t = Date.now(); await answer(run, Object.fromEntries(Object.keys(meta.input.properties).map((p) => [p, v])), down); await answer(run, Object.fromEntries(Object.keys(meta.input.properties).map((p) => [p, [v]])), down); assert.ok(Date.now() - t < 2000, `100,000 characters of ${JSON.stringify(unit)} took ${Date.now() - t} ms (a slow pattern)`); }
  });
}
