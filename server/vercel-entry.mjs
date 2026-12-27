// The host's free plan refuses a release with more than 12 server functions.
// The routes that need their own process (the chat, MCP, A2A, the video render
// and the three signed webhooks) stay on their own; every other api/ route is
// answered by this one function (vercel.json builds and rewrites). The
// handlers are unchanged and each is loaded only when first asked for.
//
// A route not in this list is a 404: internal helpers (api/lib) and old
// modules without a handler are no longer addresses on the web.
// tests/vercel-functions.test.mjs holds the list and vercel.json together.

export const config = { maxDuration: 300 };

export const ROUTES = Object.freeze({
  '/api/autonomous/tick': () => import('../api/autonomous/tick.mjs'),
  '/api/crypto-usage': () => import('../api/crypto-usage.mjs'),
  '/api/defense-feed': () => import('../api/defense-feed.mjs'),
  '/api/diagnostics/system-status-check': () => import('../api/diagnostics/system-status-check.js'),
  '/api/errors': () => import('../api/errors.mjs'),
  '/api/errors/cleanup': () => import('../api/errors/cleanup.mjs'),
  '/api/feeds/ioc': () => import('../api/feeds/ioc.js'),
  '/api/flags/monitor': () => import('../api/flags/monitor.mjs'),
  '/api/handoffs': () => import('../api/handoffs.mjs'),
  '/api/health': () => import('../api/health.mjs'),
  '/api/heartbeat/pulse': () => import('../api/heartbeat/pulse.js'),
  '/api/home-context': () => import('../api/home-context.mjs'),
  '/api/hosting-advisor': () => import('../api/hosting-advisor.mjs'),
  '/api/ioc': () => import('../api/ioc.js'),
  '/api/ioc/context': () => import('../api/ioc/context.js'),
  '/api/keys/delete': () => import('../api/keys/delete.mjs'),
  '/api/keys/rotate': () => import('../api/keys/rotate.mjs'),
  '/api/keys/signup': () => import('../api/keys/signup.mjs'),
  '/api/keys/team': () => import('../api/keys/team.mjs'),
  '/api/operator/daily': () => import('../api/operator/daily.mjs'),
  '/api/opportunities/weekly': () => import('../api/opportunities/weekly.mjs'),
  '/api/place': () => import('../api/place.mjs'),
  '/api/plans/subscribe': () => import('../api/plans/subscribe.mjs'),
  '/api/playground': () => import('../api/playground.mjs'),
  '/api/preflight': () => import('../api/preflight.mjs'),
  '/api/repo-trap': () => import('../api/repo-trap.mjs'),
  '/api/sanctions/sync-eu': () => import('../api/sanctions/sync-eu.mjs'),
  '/api/sandbox': () => import('../api/sandbox.mjs'),
  '/api/sandbox/mcp': () => import('../api/sandbox/mcp.mjs'),
  '/api/security': () => import('../api/security.mjs'),
  '/api/signing-key': () => import('../api/signing-key.mjs'),
  '/api/status-audit': () => import('../api/status-audit.js'),
  '/api/status': () => import('../api/status.mjs'),
  '/api/swap-intent': () => import('../api/swap-intent.mjs'),
  '/api/threads': () => import('../api/threads.mjs'),
  '/api/watches': () => import('../api/watches.mjs'),
  '/api/watches/sync': () => import('../api/watches/sync.mjs'),
  '/api/watchlists': () => import('../api/watchlists.mjs'),
  '/api/watchlists/recheck': () => import('../api/watchlists/recheck.mjs')
});

// The route a request asks for, or null. Only exact names in ROUTES pass.
export function routeOf(url) {
  let p;
  try { p = new URL(String(url || ''), 'http://localhost').pathname; } catch (e) { return null; }
  p = p.replace(/\/+$/, '').replace(/\.(?:mjs|js)$/, '');
  if (ALIASES[p]) p = ALIASES[p];
  return Object.hasOwn(ROUTES, p) ? p : null;
}
const ALIASES = Object.freeze(Object.assign(Object.create(null), {
  '/status': '/api/status', '/.well-known/pg1-signing-key': '/api/signing-key', '/.well-known/jwks.json': '/api/signing-key'
}));

export default async function handler(req, res) {
  const route = routeOf(req.url);
  if (!route) return res.status(404).json({ error: 'not found' });
  const mod = await ROUTES[route]();
  return mod.default(req, res);
}
