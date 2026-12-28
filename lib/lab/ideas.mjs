// What makes a weekly idea worth the operator's time (lib/opportunities.mjs
// and the runner's scan). Three rules, decided by code, never by the model:
//
//   REAL DATA   an idea may only use the sources in IDEA_SOURCES. The model
//               names a source by its key; the name, address, licence and
//               terms come from here. Anything else is not cleared. (Until
//               28 Dec the scan accepted "https://pg1.ai/data/..." databases
//               the model made up, as PG1's "own data".)
//   NEW         an idea that covers only what PG1 already has, or what was
//               already proposed, is dropped, whatever it is called this
//               week. (The same MCP checker came back four times.)
//   WANTED      at least one piece of evidence PG1 can check itself: a count
//               in its own usage signals, or a result of the scan's search.

export const IDEA_SOURCES = Object.freeze({
  caller_input: { name: 'What the caller sends, checked with rules PG1 writes', url: null, licence_status: 'own_data', resale_terms_url: null, hosts: [], how: 'no outside request' },
  cisa_kev: { name: 'CISA Known Exploited Vulnerabilities catalog', url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', licence_status: 'public_domain', resale_terms_url: 'https://www.cisa.gov/sites/default/files/licenses/kev/license.txt', hosts: ['www.cisa.gov'], how: 'GET https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json' },
  nvd: { name: 'NIST National Vulnerability Database', url: 'https://nvd.nist.gov/', licence_status: 'public_domain', resale_terms_url: 'https://nvd.nist.gov/developers/terms-of-use', hosts: ['services.nvd.nist.gov'], how: 'GET https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=CVE-...' },
  osv: { name: 'OSV vulnerability database', url: 'https://osv.dev/', licence_status: 'resale_permitted', resale_terms_url: 'https://google.github.io/osv.dev/data/', hosts: ['api.osv.dev'], how: 'GET https://api.osv.dev/v1/vulns/<id>' }
});
export const IDEA_SOURCE_KEYS = Object.freeze(Object.keys(IDEA_SOURCES));

// A source as the model gave it (a key, or an object naming one) -> the
// catalogue's own entry, or an uncleared one.
export function resolveSource(d) {
  const raw = typeof d === 'string' ? d : (d && (d.key || d.name)) || '';
  const key = String(raw).trim().toLowerCase();
  const hit = Object.prototype.hasOwnProperty.call(IDEA_SOURCES, key) ? IDEA_SOURCES[key] : Object.values(IDEA_SOURCES).find((s) => s.name.toLowerCase() === key);
  if (hit) return { name: hit.name, url: hit.url, licence_status: hit.licence_status, resale_terms_url: hit.resale_terms_url };
  return null;
}
export function hostsFor(dataSources) {
  const out = new Set();
  for (const d of Array.isArray(dataSources) ? dataSources : []) {
    const s = Object.values(IDEA_SOURCES).find((x) => x.name === (d && d.name));
    if (s) for (const h of s.hosts) out.add(h);
  }
  return [...out];
}

// What an idea is about, in PG1's own words for it. Checked in the title and
// the problem; `covered` topics are ones a live PG1 tool already answers.
const TOPICS = [
  ['mcp_server', /\bmcp[ _-]?(?:server|endpoint|tool|manifest|schema)|mcp\b.*\b(?:server|tool)s?\b|tool (?:schema|description|definition)s?/i, false],
  ['wallet', /\bwallet|recipient|drainer|payout|destination address|(?:crypto|payment)[ _-]?(?:threat|address|recipient)/i, true],
  ['sanctions', /\bsanction|ofac\b/i, true],
  ['x402_endpoint', /\bx402[ _-]?(?:endpoint|url|service|seller|gateway|recipient)|micropayment|payment header/i, true],
  ['agent_card', /agent[ _-]?cards?\b|agent[ _-]?identity|peer spoof/i, true],
  ['agent_message', /agent[ _-]?message|skill\.md|pre-?read/i, true],
  ['prompt_injection', /prompt[ _-]?injection/i, true],
  ['package', /\b(?:npm|pypi|package|typosquat|dependenc)/i, true],
  ['repository', /\brepo(?:sitory)?\b|cloned project/i, true],
  ['swap', /\bswap\b|\bslippage/i, true],
  ['crypto_code', /crypto(?:graphy|graphic)?[ _-]?usage|weak (?:cipher|cryptography|hash)/i, true],
  ['domain', /\b(?:domain|hostname|phish|lookalike|url)[ _-]?(?:age|reputation|check|scan|risk)?\b/i, true],
  ['ip', /\bip[ _-](?:abuse|reputation|address)/i, true],
  ['cve', /\bcve\b|known vulnerabilit/i, true],
  ['threat_actor', /threat actor|\bapt\b group/i, true],
  ['scam_message', /\bscam (?:message|text|email|check)/i, true],
  ['contract', /smart[ _-]?contract|bytecode|honeypot|contract[ _-](?:risk|exploit)/i, false],
  ['command', /shell command|command injection|tool call payload|sandbox escape|dangerous command/i, false]
];
export function topicsOf(idea) {
  const title = String((idea && idea.title) || '').replace(/_/g, ' '); const problem = String((idea && idea.problem) || '');
  const inTitle = TOPICS.filter(([, re]) => re.test(title) || re.test(String((idea && idea.title) || ''))).map(([k]) => k);
  return inTitle.length ? inTitle : TOPICS.filter(([, re]) => re.test(problem)).map(([k]) => k);
}
export const COVERED_TOPICS = Object.freeze(TOPICS.filter((t) => t[2]).map((t) => t[0]));
const FILLER = new Set('check checker verify verifier validate validator scan scanner detect detector tool security risk threat agent ai pg1 server for and the of a an to by with inspector analyzer audit guard'.split(' '));
const words = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 2 && !FILLER.has(w)).map((w) => w.replace(/s$/, '')));

// Why an idea is not new, or null. past: [{ title, problem }].
export function notNew(idea, past = [], existingTools = []) {
  const t = topicsOf(idea);
  const uncovered = t.filter((k) => !COVERED_TOPICS.includes(k));
  if (t.length && !uncovered.length) return `PG1 already has this (${t.join(', ').replace(/_/g, ' ')})`;
  const w = words(idea.title);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (existingTools.some((n) => norm(n) === norm(idea.title))) return 'a tool with this name already exists';
  for (const p of past) {
    if (!p || !p.title) continue;
    const pt = topicsOf(p).filter((k) => !COVERED_TOPICS.includes(k));
    if (uncovered.length && uncovered.every((k) => pt.includes(k))) return `already proposed as "${String(p.title).slice(0, 60)}"`;
    const pw = words(p.title); const same = [...w].filter((x) => pw.has(x)).length;
    if (norm(p.title) === norm(idea.title) || (w.size && pw.size && same / Math.min(w.size, pw.size) >= 0.6 && same >= Math.min(2, w.size))) return `already proposed as "${String(p.title).slice(0, 60)}"`;
  }
  return null;
}

const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
// Each piece of evidence, checked: only a signal that is really there with a
// count above zero, or a search result that was really found, counts. The
// model's word alone never does. { items, demand (0-40) }.
export function verifyEvidence(evidence = [], signals = {}, search = []) {
  const s = signals || {}; const seen = new Set(); let demand = 0;
  const items = (Array.isArray(evidence) ? evidence : []).slice(0, 6).map((e) => {
    const signal = String((e && e.signal) || '').slice(0, 48); const detail = String((e && e.detail) == null ? '' : e.detail).replace(/[\u0000-\u001f]+/g, ' ').slice(0, 120); const d = norm(detail);
    let points = 0; let found = null; let url = null;
    if (signal === 'requested_unknown_tools') { const t = (s.requested_unknown_tools || []).find((x) => norm(x.name) === d && x.count > 0); if (t) { points = Math.min(20, 5 + t.count); found = `${t.name} was asked for ${t.count} times`; } }
    else if (signal === 'errors_returned') { const t = (s.errors_returned || []).find((x) => norm(x.tool) === d && /^adopt:/.test(x.verdict || '')); if (t) { points = 15; found = `${t.tool}: ${t.verdict}`; } }
    else if (signal === 'search') { const n = Number((/\d+/.exec(detail) || [])[0]); const r = (Array.isArray(search) ? search : []).find((x) => Number(x.n) === n); if (r) { points = 10; found = String(r.title).slice(0, 140); url = /^https:\/\//.test(String(r.url)) ? String(r.url).slice(0, 300) : null; } }
    const k = `${signal}:${signal === 'search' ? found : d}`;
    if (points && !seen.has(k)) { seen.add(k); demand += points; }
    return { signal, detail, verified: points > 0, found, ...(url ? { url } : {}) };
  }).filter((e) => e.signal);
  return { items, demand: Math.min(40, demand) };
}

// 0-100; 0 unless licence and margin are cleared and some demand was verified.
export function scoreIdea(p, demand) {
  if (!p || !p.licence_ok || !p.margin_ok || !(demand > 0)) return 0;
  const margin = 40 * Math.max(0, Math.min(1, (p.price_usd - p.run_cost_per_call_usd) / (p.price_usd || 1)));
  const simple = (p.data_sources || []).every((d) => d.name === IDEA_SOURCES.caller_input.name) ? 20 : 10;
  return Math.round((margin + demand + simple) * 10) / 10;
}

// What the scan searches for: two themes a week, in turn, each a plain query
// for the free search. Fixed text, so nothing a caller sent reaches a search.
export const SCAN_THEMES = Object.freeze([
  'AI agent tool poisoning attack', 'autonomous agent payment fraud', 'coding agent destructive shell command', 'browser agent hidden instructions',
  'AI agent memory poisoning', 'AI agent secret leakage logs', 'agent OAuth scope abuse', 'MCP tool description attack',
  'agent invoice fraud verification', 'AI agent data exfiltration markdown', 'agent smart contract approval risk', 'AI agent supply chain skill'
]);
export function scanThemes(now = Date.now()) {
  const week = Math.floor(now / (7 * 86400000)); const n = SCAN_THEMES.length;
  return [SCAN_THEMES[(week * 2) % n], SCAN_THEMES[(week * 2 + 1) % n]];
}
