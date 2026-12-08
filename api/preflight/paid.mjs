// Paid-only REST route for the preflight_check tool (1.27.1).
//
//   POST /api/preflight/paid  { action, target, chain?, ecosystem? }
//   GET  /api/preflight/paid?action=...&target=...
//
// The same check, price (0.006 USD via x402) and licence handling as
// /api/preflight (api/preflight.mjs), with one difference: this route never
// serves the 5/day free tier. A caller with no licence key always gets the
// 402 payment request, on its first call too. Marketplaces that list a paid
// API by calling the route unpaid and expecting a 402 (PayAPI Market) point
// here; /api/preflight keeps its free tier unchanged.
//
// A licence key (X-API-KEY) is honoured exactly as on /api/preflight:
// licensed callers, partner licences included, are served and never
// charged.

import { makePaidRestHandler } from '../preflight.mjs';
import { PREFLIGHT_TOOL } from '../../lib/preflight.mjs';
import { queryOf } from '../../lib/requestQuery.mjs';

export const config = { maxDuration: 20 };

function preflightArgs(req) {
  const src = req.method === 'GET' ? queryOf(req) : (req.body && typeof req.body === 'object' ? req.body : {});
  const pick = (k) => (typeof src[k] === 'string' ? src[k] : undefined);
  const out = { action: pick('action'), target: pick('target') };
  if (pick('chain')) out.chain = pick('chain');
  if (pick('ecosystem')) out.ecosystem = pick('ecosystem');
  return out.action && out.target ? out : null;
}

const handler = makePaidRestHandler({
  tool: PREFLIGHT_TOOL,
  endpoint: '/api/preflight/paid',
  argsFrom: preflightArgs,
  usage: 'action and target are required. Example: {"action":"pay","target":"0x...","chain":"base"}'
});

export default async function preflightPaidHandler(req, res) {
  // Opt this request out of the free tier (lib/freeTier.mjs reads
  // X-Free-Tier: 0), whatever the caller sent.
  req.headers = { ...(req.headers || {}), 'x-free-tier': '0' };
  return handler(req, res);
}
