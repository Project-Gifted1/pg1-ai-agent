/**
 * The public integration guide at /docs/crypto-alert-bot is discoverable
 * from the agent-facing discovery files: an "Integration guides" section in
 * public/llms.txt and externalDocs in public/openapi.json. (The A2A agent
 * card's documentationUrl now points to /docs/agents, for the A2A Registry.) No release goes with this: server.json and the
 * MCP tool definitions stay byte-identical to the 1.14.0 release (pinned
 * below by hash), and no version moves. The 1.15.0 licensing release has
 * since moved the versions and hashes pinned here (see
 * tests/source-policy.test.mjs for exactly what changed).
 *
 * Run with: node --test tests/integration-guide-discovery.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOC_PAGES } from '../scripts/build-docs.mjs';
import { PROVIDER_NAME_RE } from '../lib/playground.mjs';
// Definition drift is checked on TOOL_DEFINITIONS (every defined tool, switched
// off or not): a tool hidden by a flag (PG1_ALERTS) keeps its definition.
import { TOOL_DEFINITIONS as TOOLS } from '../api/mcp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const BASE_URL = 'https://pg1-ai-agent.vercel.app';
const GUIDE_URL = `${BASE_URL}/docs/crypto-alert-bot`;
const LLMS = read('public/llms.txt');
const CARD = JSON.parse(read('public/.well-known/agent-card.json'));
const OPENAPI = JSON.parse(read('public/openapi.json'));
const VERCEL = JSON.parse(read('vercel.json'));

// Same list as tests/docs-pages.test.mjs, plus the bot's chat platform:
// none may appear in the text added for the guide.
const FORBIDDEN_NAMES = /ofac|treasury|metamask|eth-phishing-detect|rdap|alchemy|supabase|gumroad|alienvault|mitre|gemini|google|anthropic|claude|openai|gpt-|vercel|coinbase|\bllm\b|\bmodel\b|cloudflare|uptimerobot|telegram/i;
const noVendorNames = (label, text) => {
  const scrubbed = text.split('https://pg1-ai-agent.vercel.app').join('');
  const hit = scrubbed.match(PROVIDER_NAME_RE) || scrubbed.match(FORBIDDEN_NAMES);
  assert.equal(hit, null, `${label}: ${hit && hit[0]}`);
};

function llmsSection(heading) {
  const m = LLMS.match(new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return m && m[1];
}

test('the guide URL is the live, committed /docs page', () => {
  const page = DOC_PAGES.find((p) => `${BASE_URL}${p.route}` === GUIDE_URL);
  assert.ok(page, `${GUIDE_URL} is not a page scripts/build-docs.mjs publishes`);
  const html = read(page.output);
  assert.match(html, new RegExp(`<link rel="canonical" href="${GUIDE_URL}">`));
  const rewrite = VERCEL.rewrites.find((r) => r.source === page.route);
  assert.ok(rewrite, `vercel.json has no rewrite for ${page.route}`);
  assert.equal(`public${rewrite.destination}`, page.output);
});

test('llms.txt has a short "Integration guides" section linking the guide', () => {
  const section = llmsSection('Integration guides');
  assert.ok(section, 'llms.txt is missing "## Integration guides"');
  const links = [...section.matchAll(/\]\((https?:[^)]+)\)/g)].map((m) => m[1]);
  assert.deepEqual(links, [GUIDE_URL]);
  assert.ok(section.trim().split('\n').length <= 3, 'keep the section short');
  noVendorNames('llms.txt Integration guides', section);
});

test('agent card documentationUrl points to the agent docs (A2A Registry); the version is unchanged', () => {
  assert.equal(CARD.documentationUrl, `${BASE_URL}/docs/agents`);
  assert.equal(CARD.version, '1.26.1');
  assert.doesNotMatch(CARD.description, /docs\/crypto-alert-bot/, 'the spec field carries the link; the description stays as is');
});

test('openapi.json externalDocs points to the guide', () => {
  assert.equal(OPENAPI.externalDocs.url, GUIDE_URL);
  assert.equal(typeof OPENAPI.externalDocs.description, 'string');
  noVendorNames('openapi.json externalDocs', OPENAPI.externalDocs.description);
  assert.equal(OPENAPI.info.version, '1.26.1');
});

// 1.23.0: package.json follows the release version (it had stayed at 1.0.3).
test('package and server versions are the 1.24.0 release', () => {
  assert.equal(JSON.parse(read('package.json')).version, '1.26.1');
  assert.equal(JSON.parse(read('server.json')).version, '1.26.1');
});

// 1.17.0 (check_package) changes server.json's version and description;
// everything else is byte-identical to the 1.15.0 release.
const SERVER_DESCRIPTION_1_15 = 'Threat intel for AI agents: IOCs, CVEs (EPSS/KEV), wallet sanctions and age, domain and URL checks.';
// Phase 2 dropped "IOCs": the feed holds only NVD CVE records since the
// licensing gate (tests/feed-description.test.mjs).
const SERVER_DESCRIPTION_1_17 = 'Threat intel for AI agents: CVEs, wallet sanctions/age, domain, IP abuse and package checks.';
const SERVER_DESCRIPTION_1_18 = 'Preflight for AI agents, signed: one call; wallet, domain, IP abuse, package checks and CVEs.';

test('server.json is byte-identical to the 1.15.0 release except the version (1.18.0) and description', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'server.json'), 'utf8');
  // 1.18.0 (P8) leads with preflight; 1.17.0's description is kept above for the record.
  assert.equal(JSON.parse(raw).description, SERVER_DESCRIPTION_1_18);
  assert.ok(SERVER_DESCRIPTION_1_17);
  const reverted = raw.replace('"version": "1.26.1"', '"version": "1.15.0"').replace(SERVER_DESCRIPTION_1_18, SERVER_DESCRIPTION_1_15);
  assert.equal(sha256(reverted), 'f0888cac3c000b2a8e6beded4cdfdbf8426c044ba787f48f2f57245df42d4137');
});

test('server.json description: within the Registry\'s 100-character limit, names package and IP abuse checks, no feed or vendor names', () => {
  const { description } = JSON.parse(read('server.json'));
  assert.ok(description.length <= 100, `${description.length} characters`);
  assert.match(description, /package checks/);
  assert.match(description, /IP abuse/);
  assert.doesNotMatch(description, /EPSS|KEV|NVD|OTX|OFAC|AbuseIPDB|OSV|MetaMask|RDAP|npm|PyPI|feed/i);
});

test('MCP tool names, descriptions and schemas are identical to the 1.15.0 release (plus check_ip_abuse, 1.16.0, check_package, 1.17.0, and the licensing gate\'s three indicator-source descriptions)', () => {
  // P8 (1.18.0) added four tools at the front; the older list is unchanged.
  const LEGACY = TOOLS.filter((t) => !['preflight_check', 'check_x402_endpoint', 'check_agent_card', 'check_agent_message', 'check_repo_trap', 'check_swap_intent', 'check_crypto_usage', 'verify_result', 'hosting_advisor'].includes(t.name));
  assert.equal(LEGACY.length, 16);
  assert.equal(LEGACY[14].name, 'check_ip_abuse');
  assert.equal(LEGACY[15].name, 'check_package');
  // 1.26.1 names no payment provider: "Gumroad license" became "PG1
  // license" (and "a Gumroad X-API-KEY license" "a PG1 license key in
  // X-API-KEY"). Mapping just that wording back gives the 1.15.0 hash, so
  // nothing else in these tools changed.
  const legacyJson = JSON.stringify(LEGACY.slice(0, 14));
  assert.doesNotMatch(legacyJson, /gumroad/i);
  const providerNamed = legacyJson.replace(/a PG1 license key in X-API-KEY\)/g, 'a Gumroad X-API-KEY license)').replace(/PG1 license (key|status)/g, 'Gumroad license $1');
  assert.equal(sha256(providerNamed), '5c06eafdfaaac4464ed1a498998d692a1747d7abbcaafb26347b66c1607a8f0a');
  assert.equal(sha256(legacyJson), 'a969b3ff878e3305e0fc013c1c685d406c55ef1baadd1521d5e1c5c883708d4f');
});
