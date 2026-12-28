// Runs a prototype for the operator, in its own locked-down process
// (child.mjs). Its data comes through get(): GET, to the hosts its approved
// data source has, no redirects, 8 s, 6 MB, JSON.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { safeFetch } from '../netGuard.mjs';
import { IDEA_SOURCES } from '../lab/ideas.mjs';
import { PROTOTYPES } from './index.mjs';
import { shapeProblem } from './harness.mjs';

const KNOWN_HOSTS = new Set(Object.values(IDEA_SOURCES).flatMap((s) => s.hosts));
export const MAX_BYTES = 6 * 1024 * 1024;

export function createGet({ hosts = [], fetchImpl, lookup, maxCalls = 5 } = {}) {
  const allowed = new Set(hosts.filter((h) => KNOWN_HOSTS.has(h))); let calls = 0;
  return async (url) => {
    let u; try { u = new URL(String(url)); } catch (e) { throw new Error('not a valid address'); }
    if (u.protocol !== 'https:' || !allowed.has(u.hostname) || u.username || u.port) throw new Error('that address is not one of this prototype\'s approved sources');
    if (++calls > maxCalls) throw new Error('too many requests');
    const res = await safeFetch(u.toString(), { method: 'GET', headers: { Accept: 'application/json', 'User-Agent': 'PG1-prototype/1.0' } }, { ...(fetchImpl ? { fetchImpl } : {}), ...(lookup ? { lookup } : {}), timeoutMs: 8000 });
    if (Number(res.headers && res.headers.get && res.headers.get('content-length')) > MAX_BYTES) throw new Error('the answer is too large');
    const text = await res.text(); if (text.length > MAX_BYTES) throw new Error('the answer is too large');
    let json = null; try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { ok: !!res.ok, status: res.status, json };
  };
}

// The module never loads in PG1's own process. It runs in a separate one with
// an empty environment (no key to read) and Node's permission model on: it
// can read this lib folder and nothing else, write nothing, and start nothing.
// The word scan (lib/lab/prototype.mjs) is a first layer that clever code
// could get past; this is the wall. A run that hangs is stopped.
export const RUN_MS = 15000;
const HERE = fileURLToPath(new URL('.', import.meta.url));
const unknown = () => ({ decision: 'unknown', reasons: [{ code: 'could_not_run', message: 'The prototype stopped before it had an answer.' }], checks: [] });

export function inChild(message, { timeoutMs = RUN_MS, listPath = null } = {}) {
  return new Promise((resolve) => {
    const libDir = dirname(HERE.replace(/[\\/]$/, ''));
    const child = spawn(process.execPath, ['--permission', `--allow-fs-read=${libDir}/*`, ...(listPath ? [`--allow-fs-read=${dirname(listPath)}/*`] : []), '--max-old-space-size=128', join(HERE, 'child.mjs')], { env: {}, cwd: libDir, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = ''; let settled = false;
    const end = (v) => { if (settled) return; settled = true; clearTimeout(timer); child.kill('SIGKILL'); resolve(v); };
    const timer = setTimeout(() => end(null), timeoutMs);
    child.on('error', () => end(null)); child.stdin.on('error', () => {});
    child.stdout.on('data', (d) => { out += d; if (out.length > 100000) end(null); });
    child.on('close', () => { try { end(JSON.parse(out)); } catch (e) { end(null); } });
    child.stdin.end(JSON.stringify({ ...message, listPath }));
  });
}

// { summary, example } for the list, or null.
export async function describePrototype(name, o = {}) {
  if (!Object.prototype.hasOwnProperty.call(o.list || PROTOTYPES, name)) return null;
  const r = await inChild({ name, mode: 'describe' }, o);
  return r && typeof r.summary === 'string' ? { summary: r.summary.slice(0, 300), example: r.example === undefined ? {} : r.example } : { summary: 'No description.', example: {} };
}
export async function runPrototype(name, input, o = {}) {
  if (!Object.prototype.hasOwnProperty.call(o.list || PROTOTYPES, name)) return null;
  const r = await inChild({ name, mode: 'run', input }, o);
  return shapeProblem(r) ? unknown() : { decision: r.decision, reasons: r.reasons.map((x) => ({ code: x.code, message: x.message })), checks: r.checks.map((x) => ({ source: x.source.slice(0, 120), ok: x.ok })) };
}
