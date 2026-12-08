// PG1 Agent Checks: turns the Actor input into PG1 tool calls and each
// answer into one dataset row. No Apify import here, so it can be tested
// with a stub fetch (tests/apify-agent-checks.test.mjs).

export const PG1_ENDPOINT = 'https://pg1-ai-agent.vercel.app/api/mcp';
export const MAX_CHECKS_PER_RUN = 500;

// One entry per kind of check: the PG1 tool and how a line of input becomes
// its arguments. A line that can't be turned into arguments is reported back
// as an input error and never charged.
export const CHECKS = Object.freeze({
  agentMessages: { tool: 'check_agent_message', args: (s) => (s.trim() ? { text: s.slice(0, 65536), kind: /^---|\bname:|^#\s/m.test(s) ? 'skill_md' : 'message' } : null), label: (s) => s.trim().slice(0, 80) },
  packages: {
    tool: 'check_package',
    args: (s) => {
      const m = /^(npm|pypi):((?:@[^/\s]+\/)?[^@\s]+)(?:@([^\s]+))?$/i.exec(s.trim());
      return m ? { ecosystem: m[1].toLowerCase(), name: m[2], ...(m[3] ? { version: m[3] } : {}) } : null;
    },
    label: (s) => s.trim()
  },
  wallets: { tool: 'check_wallet_sanctions', args: (s) => (/^[A-Za-z0-9]{20,128}$/.test(s.trim()) ? { address: s.trim() } : null), label: (s) => s.trim() },
  hostnames: { tool: 'check_hostname_reputation', args: (s) => { const h = s.trim().toLowerCase().replace(/\.$/, ''); return /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(h) && !/[/:\s]/.test(h) ? { hostname: h } : null; }, label: (s) => s.trim() },
  cves: { tool: 'get_cve_details', args: (s) => (/^CVE-\d{4}-\d{4,}$/i.test(s.trim()) ? { cve_id: s.trim().toUpperCase() } : null), label: (s) => s.trim().toUpperCase() },
  // An unsigned swap and the owner's instructions: an object (or its JSON
  // text) { transaction: "0x02...", intent: { chain_id, recipient,
  // min_amount_out, ... }, expected_sha256? }. PG1 decodes the raw bytes.
  swaps: { tool: 'check_swap_intent', objects: true, args: swapArgs, label: swapLabel }
});

function asSwap(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') { try { const o = JSON.parse(raw); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; } }
  return null;
}

function swapArgs(raw) {
  const o = asSwap(raw);
  if (!o || typeof o.transaction !== 'string' || !/^0x[0-9a-fA-F]{4,}$/.test(o.transaction.trim())) return null;
  const i = o.intent;
  if (!i || typeof i !== 'object' || Array.isArray(i) || i.chain_id == null) return null;
  // A swap names the recipient and the floor; an approval intent (approval:
  // true, or expected_spender / max_approval_amount) may leave them out.
  // Every intent field, the approval ones included, is passed on as given.
  const asksApproval = i.approval === true || (i.approval !== false && (i.expected_spender != null || i.max_approval_amount != null));
  if (!asksApproval && (!i.recipient || i.min_amount_out == null)) return null;
  return { transaction: o.transaction.trim(), intent: i, ...(typeof o.expected_sha256 === 'string' ? { expected_sha256: o.expected_sha256 } : {}) };
}

function swapLabel(raw) {
  const o = asSwap(raw);
  if (!o) return String(typeof raw === 'string' ? raw : '').trim().slice(0, 80) || 'swap';
  if (typeof o.id === 'string' && o.id.trim()) return o.id.trim().slice(0, 80);
  const tx = typeof o.transaction === 'string' ? o.transaction.trim() : '';
  const i = o.intent || {};
  return `swap ${tx.slice(0, 10)}…${i.chain_id != null ? ` on chain ${i.chain_id}` : ''}`;
}

const INPUT_HINT = {
  packages: 'use ecosystem:name or ecosystem:name@version, e.g. npm:lodash@4.17.21',
  wallets: 'not a wallet address',
  hostnames: 'use a bare hostname such as example.com (no https:// or path)',
  cves: 'use a CVE id such as CVE-2021-44228',
  agentMessages: 'empty text',
  swaps: 'give { "transaction": "0x02...", "intent": { "chain_id", "recipient", "min_amount_out", ... } } (for an approval: "approval": true instead of recipient and min_amount_out)'
};

// The list of checks a run will make, in input order, capped.
export function planChecks(input = {}) {
  const out = [];
  for (const [field, spec] of Object.entries(CHECKS)) {
    for (const raw of Array.isArray(input[field]) ? input[field] : []) {
      if (typeof raw !== 'string' && !(spec.objects && raw && typeof raw === 'object')) continue;
      out.push({ field, tool: spec.tool, target: spec.label(raw), arguments: spec.args(raw) });
      if (out.length >= MAX_CHECKS_PER_RUN) return out;
    }
  }
  return out;
}

// A short, honest one-line summary of a PG1 result (never "safe").
export function summarise(tool, r) {
  if (!r || typeof r !== 'object') return { verdict: null, summary: null };
  switch (tool) {
    case 'check_agent_message': {
      const f = Array.isArray(r.findings) ? r.findings : [];
      return { verdict: r.verdict ?? null, summary: r.summary || (f.length ? `${f.length} finding(s): ${[...new Set(f.map((x) => x.code))].slice(0, 3).join(', ')}` : 'No findings') };
    }
    case 'check_package': {
      if (r.exists === false) return { verdict: 'not_found', summary: 'No such package in the registry' };
      if (r.reported_malicious) return { verdict: 'reported_malicious', summary: `Reported malicious (${(r.malicious_reports || []).length} report(s))` };
      const young = Number.isFinite(r.age_days) && r.age_days < 30;
      return { verdict: young ? 'new_package' : 'no_findings', summary: `${r.canonical_name || r.name}${r.version_checked ? `@${r.version_checked}` : ''}${Number.isFinite(r.age_days) ? `, first published ${r.age_days} days ago` : ''}` };
    }
    case 'check_wallet_sanctions':
      return { verdict: r.listed ? 'listed' : 'not_listed', summary: r.listed ? `On a sanctions list (${(r.matches || []).length} match(es))` : 'Not on the sanctions lists checked' };
    case 'check_hostname_reputation':
      return { verdict: r.verdict ?? null, summary: r.verdict === 'not_listed' ? 'Not on the lists checked' : r.verdict === 'lookalike' ? 'Looks like a well-known brand' : (r.verdict || null) };
    case 'get_cve_details': {
      const kev = r.cisa_kev && r.cisa_kev.is_known_exploited;
      const cv = r.nvd && r.nvd.cvss_v3_score != null ? `CVSS ${r.nvd.cvss_v3_score}${r.nvd.severity ? ` ${r.nvd.severity}` : ''}` : null;
      return { verdict: kev ? 'known_exploited' : (r.nvd?.severity || null), summary: [cv, kev ? 'on the known exploited list' : null].filter(Boolean).join(', ') || (r.nvd?.description || '').slice(0, 160) || null };
    }
    case 'check_swap_intent': {
      const codes = [...new Set((Array.isArray(r.reasons) ? r.reasons : []).map((x) => x && x.code).filter(Boolean))];
      return { verdict: r.verdict ?? null, summary: r.verdict === 'matches_intent' ? 'Matches the owner\'s instructions on every field checked' : (codes.length ? codes.slice(0, 3).join(', ') : (r.summary || null)) };
    }
    default:
      return { verdict: null, summary: null };
  }
}

// Calls one PG1 tool over MCP (stateless JSON-RPC). Resolves to
// { ok, result?, error? }. ok is false for transport errors, tool errors and
// payment requests alike; only ok results are charged.
export async function callPg1(tool, args, { apiKey, fetchImpl = globalThis.fetch, endpoint = PG1_ENDPOINT, timeoutMs = 30000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(apiKey ? { 'X-API-KEY': apiKey } : {}), 'user-agent': 'pg1-agent-checks-apify/1.0' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      signal: ctl.signal
    });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch {
      const line = text.split('\n').find((l) => l.startsWith('data:'));
      if (line) { try { body = JSON.parse(line.slice(5)); } catch { /* fall through */ } }
    }
    if (!body) return { ok: false, error: `PG1 answered HTTP ${res.status} without a result` };
    if (body.error) return { ok: false, error: String(body.error.message || 'PG1 error').slice(0, 300) };
    const r = body.result || {};
    let data = r.structuredContent;
    if (!data && Array.isArray(r.content) && r.content[0]?.text) { try { data = JSON.parse(r.content[0].text); } catch { data = { text: r.content[0].text }; } }
    if (r.isError) return { ok: false, error: String((data && (data.error || data.message)) || 'The check could not run').slice(0, 300), result: data };
    return { ok: true, result: data ?? {} };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'PG1 did not answer in time' : String(e.message || e).slice(0, 300) };
  } finally {
    clearTimeout(t);
  }
}

// Runs every planned check, in order, at most `concurrency` at a time.
// onRow(row) is awaited for each finished check (push + charge in main.js);
// if it returns { stop: true } (the user's spending limit) no new check
// starts. Resolves to { done, charged, stopped }.
export async function runChecks(plan, { apiKey, fetchImpl, concurrency = 4, onRow }) {
  let next = 0; let stopped = false; let done = 0; let charged = 0;
  async function worker() {
    while (!stopped && next < plan.length) {
      const c = plan[next++];
      let row;
      if (!c.arguments) {
        row = { check: c.tool, target: c.target, ok: false, verdict: null, summary: null, error: `Input not understood: ${INPUT_HINT[c.field]}`, result: null };
      } else {
        const r = await callPg1(c.tool, c.arguments, { apiKey, fetchImpl });
        const s = r.ok ? summarise(c.tool, r.result) : { verdict: null, summary: null };
        row = { check: c.tool, target: c.target, ok: r.ok, ...s, error: r.ok ? null : r.error, result: r.result ?? null };
      }
      done += 1;
      const out = (await onRow(row)) || {};
      if (out.charged) charged += 1;
      if (out.stop) stopped = true;
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, plan.length)) }, worker));
  return { done, charged, stopped };
}
