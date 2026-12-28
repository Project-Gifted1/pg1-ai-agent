// The rules every lab prototype must pass, written by PG1 and not by the
// model that wrote the prototype. Runs in CI with no secrets and the network
// blocked (tests/prototype-<name>.test.mjs, and tests/prototypes.test.mjs
// for all of them).
import assert from 'node:assert/strict';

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

export function conformance(test, name, load) {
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
