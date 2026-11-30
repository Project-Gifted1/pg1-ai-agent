// x402 pay-per-call settings for /api/ioc and the paid MCP tools, and the
// anonymous rate limits of the always-free MCP tools. The x402 handlers in
// api/chat.mjs and api/mcp.mjs and the rate limiters in api/mcp.mjs read
// these values, and so does the chat's licence-key answer
// (lib/secretGuard.mjs licenceKeyDirective), so what PG1 says about pricing
// and limits is always what the code actually enforces.

import { x402Version } from '@x402/core';
import { getDefaultAsset } from '@x402/evm';

export const X402_SCHEME = 'exact';
export const X402_PRICE = '$0.01';
export const X402_NETWORK = 'eip155:8453';
// The protocol version the x402 libraries speak.
export const X402_VERSION = x402Version;
// A money price ("$0.01") is settled in the network's default asset, as the
// exact EVM scheme resolves it.
export const X402_ASSET_SYMBOL = getDefaultAsset(X402_NETWORK).symbol;

const NETWORK_NAMES = Object.freeze({ 'eip155:8453': 'Base', 'eip155:84532': 'Base Sepolia' });
export const X402_NETWORK_NAME = NETWORK_NAMES[X402_NETWORK] || X402_NETWORK;

// The price as a number of US dollars (0.01), for revenue sums.
export function x402PriceUsd(price = X402_PRICE) {
  const n = Number(String(price).trim().replace(/^\$\s*/, ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

// THE STIX FEED (get_threat_indicators and GET /api/ioc) IS FREE until the
// pipeline fetches current CVEs: today it holds a handful of old NVD records
// (see tests/feed-description.test.mjs), not worth charging for. While
// PG1_FEED_PAID is off (the default) both are served to anyone with no 402
// and without spending the 5/day free tier. PG1_FEED_PAID=true makes them
// paid again (licence, free tier, then x402), with no code change - but the
// static discovery files must then list /api/ioc as paid again: add it back
// to public/.well-known/x402 and restore x-payment-info on /api/ioc in
// public/openapi.json (tests/feed-pricing.test.mjs checks they match the
// default). "true"/"1"/"yes"/"on" turns it on; it is read on every request
// (the tool description is fixed when the server starts).
export const FEED_PAID_ENV = 'PG1_FEED_PAID';

export function isFeedPaid(env = process.env) {
  return ['true', '1', 'yes', 'on'].includes(String(env[FEED_PAID_ENV] ?? '').trim().toLowerCase());
}

// The MCP tools that are always free (no licence, no x402). api/mcp.mjs
// gates on this list and /usage marks tools free or paid from it.
export const FREE_MCP_TOOLS = Object.freeze(['get_usage_status', 'check_wallet_sanctions', 'check_domain_age', 'check_hostname_reputation', 'check_wallet_age', 'check_ip_abuse', 'check_package']);
// The agent-economy checks (1.18.0+), also never charged per call:
// check_agent_message and check_repo_trap are free to start, with plans and
// pay-per-check over the free limit when PG1_PAID_CHECKS is on
// (lib/plans.mjs). api/mcp.mjs gates on this list and /usage labels them
// free (or "free + plans"), never "paid".
export const EDGE_FREE_TOOLS = Object.freeze(['check_x402_endpoint', 'check_agent_card', 'check_agent_message', 'check_repo_trap', 'check_swap_intent', 'check_crypto_usage', 'verify_result']);

// "$0.01" as "0.01 USD": text that reaches a chat reply never carries "$"
// followed by digits.
export function x402PriceText(price = X402_PRICE) {
  const amount = String(price).trim().replace(/^\$\s*/, '');
  return `${amount} USD`;
}

// Calls per window for a caller with no licence key.
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const DOMAIN_AGE_RATE_LIMIT_MAX = 60;
export const HOSTNAME_REPUTATION_RATE_LIMIT_MAX = 60;
export const WALLET_AGE_RATE_LIMIT_MAX = 60;
// check_ip_abuse (bring-your-own AbuseIPDB key): PG1's usual anonymous
// limit, on top of the customer's own AbuseIPDB quota.
export const IP_ABUSE_RATE_LIMIT_MAX = 60;
// check_package (1.17.0, pre-install package check): the same 60/hour as the other
// free checks that call an upstream.
export const PACKAGE_CHECK_RATE_LIMIT_MAX = 60;
// check_agent_message (1.21.0, pre-read check of an agent message or skill.md):
// the same 60/hour per caller as the other free checks.
export const AGENT_MESSAGE_RATE_LIMIT_MAX = 60;
// check_repo_trap (1.22.0, a downloaded project's file listing checked for the
// untrusted repo trap): the same 60/hour per caller.
export const REPO_TRAP_RATE_LIMIT_MAX = 60;
// check_wallet_sanctions over /api/a2a and /api/mcp (per IP). It reads a
// stored list, so the budget is higher than the checks that call an upstream.
export const WALLET_SANCTIONS_RATE_LIMIT_MAX = 120;

export function rateLimitWindowText(windowMs = RATE_LIMIT_WINDOW_MS) {
  if (windowMs === 60 * 60 * 1000) return 'hour';
  if (windowMs === 24 * 60 * 60 * 1000) return 'day';
  if (windowMs % 60000 === 0) return `${windowMs / 60000} minutes`;
  return `${windowMs / 1000} seconds`;
}
