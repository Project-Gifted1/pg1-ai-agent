// PG1 on a plain Node server: the same api/ handlers, public/ files and
// vercel.json rewrites and headers, without Vercel (Render, a VPS, a laptop).
//
//   PG1_ROLE=public    checks, paid checks, docs and discovery files only
//            (default)  (the operator chat and every operator route: 404)
//   PG1_ROLE=command   the operator's command centre only
//   PG1_ROLE=all       both, as on the original host
//   PORT               port to listen on (default 3000)
//   PG1_PUBLIC_URL     this host's https origin (lib/siteUrl.mjs)
//
// Client address: rate limits key on x-forwarded-for, which a caller can set.
// Here it is always REPLACED: with the host's own header when
// PG1_CLIENT_IP_HEADER names one (Render sets RENDER, then cf-connecting-ip),
// otherwise with the socket address. x-vercel-* request headers are dropped.
//
// Not served: api/hooks/* (webhooks for the original host), api/lib/* and the
// old modules that do not load. Cron routes work when called with CRON_SECRET;
// nothing here runs them on a timer.

import http from 'node:http';
import path from 'node:path';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_SITE_URL, SITE_ORIGIN } from '../lib/siteUrl.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
export const MAX_BODY_BYTES = 4.5 * 1024 * 1024; // the original host's limit
export const ROLES = Object.freeze(['public', 'command', 'all']);

// What PG1_ROLE=public answers. A new route is private until it is added here.
export const PUBLIC_API = Object.freeze([
  '/api/mcp', '/api/a2a', '/api/preflight', '/api/swap-intent', '/api/repo-trap', '/api/crypto-usage', '/api/watchlists',
  '/api/ioc/context', '/api/health', '/api/status', '/api/signing-key', '/api/playground', '/api/hosting-advisor',
  '/api/keys/signup', '/api/keys/rotate', '/api/keys/delete', '/api/keys/team', '/api/plans/subscribe',
  '/api/watchlists/recheck', '/api/sanctions/sync-eu'
]);
// /api/ioc is the chat module's own feed route, so it stays off "public".
export const PUBLIC_PAGES = Object.freeze(['about', 'brand', 'docs', 'fonts', 'keys', 'plans', 'playground', 'pricing', 'testsets', '.well-known',
  'favicon.svg', 'llms.txt', 'openapi.json', 'robots.txt', 'sitemap.xml', 'text-display.js']);
const SKIP = /^\/api\/(hooks|lib|protocols|deployment|diagnostics|monitoring|workers)(\/|$)/;

export function roleOf(env = process.env) {
  const r = String(env.PG1_ROLE || '').trim().toLowerCase();
  return ROLES.includes(r) ? r : 'public';
}

export function apiAllowed(role, route) {
  if (SKIP.test(route)) return false;
  if (role === 'all') return true;
  return role === 'public' ? PUBLIC_API.includes(route) : !PUBLIC_API.includes(route) || ['/api/health', '/api/status', '/api/signing-key'].includes(route);
}

export function listRoutes(dir = path.join(ROOT, 'api')) {
  const out = new Map();
  (function walk(d) {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(mjs|js)$/.test(f)) out.set('/' + path.relative(ROOT, p).split(path.sep).join('/').replace(/\.(mjs|js)$/, '').replace(/\/index$/, ''), p);
    }
  })(dir);
  return out;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.glb': 'model/gltf-binary', '.py': 'text/x-python; charset=utf-8' };
const TEXTUAL = new Set(['.html', '.json', '.txt', '.xml', '.webmanifest', '.md', '']);

// vercel.json header sources: plain paths, "(.*)" groups and one
// "/api/:path(<regex>)". The same patterns as a RegExp.
export function sourceToRegExp(source) {
  return new RegExp('^' + source.replace(/:[A-Za-z]+(?=\()/g, '').replace(/\.(?!\*)/g, '\\.') + '$');
}

export function loadHostConfig(file = path.join(ROOT, 'vercel.json')) {
  const v = JSON.parse(readFileSync(file, 'utf8'));
  return {
    rewrites: new Map((v.rewrites || []).map((r) => [r.source, r.destination])),
    headers: (v.headers || []).map((h) => ({ re: sourceToRegExp(h.source), headers: h.headers }))
  };
}

export function clientAddress(req, env = process.env) {
  const name = String(env.PG1_CLIENT_IP_HEADER || (env.RENDER ? 'cf-connecting-ip' : '')).trim().toLowerCase();
  const v = name ? String(req.headers[name] || '').split(',')[0].trim() : '';
  return v || (req.socket && req.socket.remoteAddress) || '';
}

function cleanHeaders(req, env) {
  for (const k of Object.keys(req.headers)) if (k.startsWith('x-vercel-')) delete req.headers[k];
  const ip = clientAddress(req, env);
  if (ip) req.headers['x-forwarded-for'] = ip; else delete req.headers['x-forwarded-for'];
  if (env.RENDER && /^[A-Za-z]{2}$/.test(String(req.headers['cf-ipcountry'] || ''))) req.headers['x-vercel-ip-country'] = req.headers['cf-ipcountry'].toUpperCase();
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

export function parseBody(buf, type) {
  if (!buf.length) return undefined;
  const t = String(type || '').split(';')[0].trim().toLowerCase();
  if (t === 'application/json' || t.endsWith('+json')) {
    try { return JSON.parse(buf.toString('utf8')); } catch (e) { throw Object.assign(new Error('invalid json'), { status: 400 }); }
  }
  if (t === 'application/x-www-form-urlencoded') return Object.fromEntries(new URLSearchParams(buf.toString('utf8')));
  if (t === 'application/octet-stream') return buf;
  return buf.toString('utf8');
}

function addHelpers(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(o));
    return res;
  };
  res.send = (x) => (x && typeof x === 'object' && !Buffer.isBuffer(x) ? res.json(x) : (res.end(x), res));
  res.redirect = (a, b) => { res.statusCode = b ? a : 307; res.setHeader('Location', b || a); res.end(); return res; };
}

function fail(res, status, error) {
  if (res.headersSent) return res.end();
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error }));
}

export function staticFile(pathname, role) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { return null; }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  // Normalise first, then apply the role: "/docs/..%2findex.html" is
  // "/index.html" and is judged as that.
  rel = path.posix.normalize('/' + rel);
  const first = rel.split('/')[1] || '';
  if (role === 'public' && !PUBLIC_PAGES.includes(first)) return null;
  let p = path.join(PUBLIC_DIR, rel);
  if (p !== PUBLIC_DIR && !p.startsWith(PUBLIC_DIR + path.sep)) return null;
  if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, 'index.html');
  return existsSync(p) && statSync(p).isFile() ? p : null;
}

function serveStatic(req, res, file) {
  const ext = path.extname(file).toLowerCase();
  if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
  if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  // Links in PG1's own text files follow PG1_PUBLIC_URL.
  if (SITE_ORIGIN !== DEFAULT_SITE_URL && TEXTUAL.has(ext)) {
    const text = readFileSync(file, 'utf8').replaceAll(DEFAULT_SITE_URL, SITE_ORIGIN);
    return res.end(req.method === 'HEAD' ? undefined : text);
  }
  res.setHeader('Content-Length', statSync(file).size);
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

export function createHandler({ env = process.env, role = roleOf(env), config = loadHostConfig(), routes = listRoutes(), log = console.error } = {}) {
  const loaded = new Map();
  const load = (route) => {
    if (!loaded.has(route)) loaded.set(route, import(pathToFileURL(routes.get(route)).href).then((m) => m.default));
    return loaded.get(route);
  };
  return async function handle(req, res) {
    addHelpers(res);
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) { return fail(res, 400, 'bad request'); }
    const asked = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    cleanHeaders(req, env);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const h of config.headers) if (h.re.test(asked) || h.re.test(url.pathname)) for (const { key, value } of h.headers) res.setHeader(key, value);
    if (asked === '/' && role === 'public') return res.redirect('/about');
    const route = config.rewrites.get(asked) || asked;
    if (route.startsWith('/api/')) {
      if (!routes.has(route) || !apiAllowed(role, route)) return fail(res, 404, 'not found');
      try {
        req.query = Object.fromEntries(url.searchParams);
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) req.body = parseBody(await readBody(req), req.headers['content-type']);
        const handler = await load(route);
        if (typeof handler !== 'function') return fail(res, 404, 'not found');
        await handler(req, res);
      } catch (e) {
        if (e && e.status) return fail(res, e.status, e.status === 413 ? 'request body too large' : 'invalid JSON body');
        log(`[server] ${route} failed: ${e && e.message}`);
        fail(res, 500, 'internal error');
      }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method not allowed');
    const file = staticFile(route, role);
    return file ? serveStatic(req, res, file) : fail(res, 404, 'not found');
  };
}

export function start({ port = Number(process.env.PORT) || 3000, ...opts } = {}) {
  const server = http.createServer(createHandler(opts));
  server.requestTimeout = 120000;
  server.listen(port, '0.0.0.0', () => console.log(`[server] PG1 listening on ${server.address().port}, role ${opts.role || roleOf()}, public address ${SITE_ORIGIN}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => server.close(() => process.exit(0)));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
