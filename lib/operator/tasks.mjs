// Findings from the reports become tasks with their evidence (the counts),
// and PG1 acts on them (lib/operator/tick.mjs moves them along):
//
//   fix, improve  a lab code experiment opens a PR; if it qualifies as low
//                 risk (lib/operator/merge.mjs) PG1 merges it itself and
//                 watches the deploy, otherwise it waits for approval
//   new           research and a prototype in the lab, then a PR for the
//                 operator's approval (never merged automatically). A weekly
//                 idea (evidence.opportunity_id) is asked about first: the
//                 card starts the build, and the build ends in the merge card
//   listing,      PG1 prepares everything (listing text and steps; the price
//   pricing       with the 1.5x worst-case cost check) and puts an approval
//                 button in the next report
//
// One task per finding (finding_key is unique), so a finding seen again
// next day is not acted on twice. Approving runs the item under its own
// APPROVAL action (code:merge, directory:register, pricing:change) with
// approved: true, and is logged. Nothing approves itself: only the
// signed-in operator's decision (decideTask, actor 'operator') does, and an
// item not decided in APPROVAL_TTL_MS expires and is reported.

import { authorize, autonomyMode, logAutonomy, TIERS, tierOf } from '../autonomy.mjs';
import { X402_PRICE, x402PriceUsd } from '../x402Config.mjs';
import { priceCoversCost, minimumPrice, MIN_PRICE_MULTIPLIER } from '../pricing.mjs';
import { PG1_VERSION } from '../identity.mjs';
import { ERROR_FAULT } from '../usageStats.mjs';
import { specVerdict, verdictLine } from '../lab/specCheck.mjs';
import { withPrefix } from '../textDisplay.mjs';
import { resolveStaleListings, publishListing } from './listing.mjs';
import { ideaKey, createOpportunityStore, startPrototype } from '../opportunities.mjs';

export const APPROVAL_TTL_MS = 7 * 24 * 3600000;
export const FIX_MIN_ERRORS = 5;
export const IMPROVE_MIN_CALLER_ERRORS = 10;
export const NEW_MIN_REAL = 3;
export const PRICING_MIN_402 = 20;
export const MAX_NEW_TASKS_PER_RUN = 5;
// The action an approval runs, per task kind.
export const APPROVAL_ACTIONS = Object.freeze({ fix: 'code:merge', improve: 'code:merge', new: 'code:merge', listing: 'directory:register', pricing: 'pricing:change' });

const isoWeek = (ms) => {
  const d = new Date(ms);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y) / 86400000 + 1) / 7)).padStart(2, '0')}`;
};
const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9:._/-]+/g, '-').slice(0, 120);

// Findings from a daily report's data.
export function dailyFindings(data) {
  const out = [];
  const l = data.last24;
  if (l && l.ok) {
    for (const c of (l.errors.breakdown || [])) {
      if ((c.fault || ERROR_FAULT[c.type]) !== 'pg1' || Number(c.real) < FIX_MIN_ERRORS) continue;
      out.push({ kind: 'fix', key: key(`fix:${c.tool}:${c.type}:${String(data.to).slice(0, 10)}`), title: `Fix ${c.tool}: ${c.real} ${c.type} errors for real callers in 24 hours`, evidence: { tool: c.tool, type: c.type, route: c.route, real_errors: Number(c.real), probe_errors: Number(c.probe) || 0, window: '24h' } });
    }
  }
  return out;
}

// Findings from a weekly report's data.
export function weeklyFindings(data, { stats = null } = {}) {
  const out = [];
  const week = isoWeek(data.now);
  const d = data.demand;
  if (d && d.ok) {
    for (const t of d.unknown_tools) if (Number(t.real) >= NEW_MIN_REAL && /^[\w./-]{2,64}$/.test(t.name)) out.push({ kind: 'new', key: key(`new:tool:${t.name}`), title: `New tool asked for: ${t.name} (${t.real} real calls in 7 days)`, evidence: { requested_tool: t.name, real: Number(t.real), probe: Number(t.probe), window: '7d' } });
    for (const m of d.unknown_methods) if (Number(m.real) >= NEW_MIN_REAL && m.method !== 'other' && /^[\w./-]{2,40}$/.test(m.method)) out.push({ kind: 'new', key: key(`new:method:${m.method}`), title: `New MCP method asked for: ${m.method} (${m.real} real requests in 7 days)`, evidence: { method: m.method, real: Number(m.real), probe: Number(m.probe), window: '7d' } });
  }
  const errs = data.errors;
  if (errs) {
    for (const c of (errs.breakdown || [])) {
      if ((c.fault || ERROR_FAULT[c.type]) !== 'caller' || Number(c.real) < IMPROVE_MIN_CALLER_ERRORS) continue;
      // Don't chase correct behaviour (lib/lab/specCheck.mjs): an error that
      // is the right answer under its spec is a note in the report, never a
      // "fix"; a real, adopted spec method PG1 does not answer is a new task.
      const method = /^\(.+\)$/.test(String(c.tool || '')) ? String(c.tool).slice(1, -1) : null;
      const v = specVerdict({ type: c.type, method, endpoint: c.route || '/api/mcp' });
      if (v.correct === true && !v.messageOnly) { out.push({ kind: 'note', key: key(`note:${c.tool}:${c.type}:${week}`), title: verdictLine(v, { count: Number(c.real), label: `${method || c.tool} ${c.type}` }), evidence: { tool: c.tool, type: c.type, real: Number(c.real), window: '7d', source: v.source } }); continue; }
      if (v.correct === false && v.adopt) { out.push({ kind: 'new', key: key(`new:method:${v.adopt.method}`), title: `Support ${v.adopt.method} (${v.adopt.spec}): ${c.real} real callers asked for it in 7 days`, evidence: { method: v.adopt.method, spec: v.adopt.spec, source: v.adopt.source, change: v.adopt.change, real: Number(c.real), window: '7d' } }); continue; }
      out.push({ kind: 'improve', key: key(`improve:${c.tool}:${c.type}:${week}`), title: `Improve ${c.tool}: ${c.real} ${c.type} answers to real callers in 7 days (clearer inputs and messages)`, evidence: { tool: c.tool, type: c.type, real: Number(c.real), window: '7d' } });
    }
  }
  const r = data.discovery && data.discovery.registry;
  if (r && r.ok && !r.matches) out.push({ kind: 'listing', key: key(`listing:mcp-registry:${r.live}`), title: r.listed ? `MCP registry lists ${r.listed}; live is ${r.live}` : `Not listed in the MCP registry (live ${r.live})`, evidence: { listed: r.listed, live: r.live } });
  const f = data.funnel;
  if (f && f.ok && Number(f.payment_requests) >= PRICING_MIN_402 && Number(f.payments_settled) === 0) out.push({ kind: 'pricing', key: key(`pricing:402-unsettled:${week}`), title: `${f.payment_requests} payment requests, none settled in 7 days: review the price`, evidence: { payment_requests: Number(f.payment_requests), payments_settled: 0, callers_hit_free_limit: Number(f.callers_hit_free_limit) || 0, window: '7d' } });
  // A proposed tool is not a pricing item: until 28 Dec approving one only
  // wrote a price down and nothing was ever built. It is asked about as
  // "Build a prototype" instead (ideaCard, lib/operator/run.mjs).
  return out;
}

// The price with the 1.5x worst-case cost check. worstCaseUsd null: not
// known, so it cannot be approved.
export function pricingProposal({ priceUsd, worstCaseUsd }) {
  const known = Number.isFinite(worstCaseUsd) && worstCaseUsd >= 0;
  const ok = known && priceCoversCost(priceUsd, worstCaseUsd);
  return {
    price_usd: priceUsd,
    worst_case_cost_usd: known ? worstCaseUsd : null,
    min_price_usd: known ? minimumPrice(worstCaseUsd) : null,
    check: known ? `${ok ? 'meets' : 'does NOT meet'} the ${MIN_PRICE_MULTIPLIER}x worst-case cost rule (minimum ${minimumPrice(worstCaseUsd)} USD)` : 'worst-case cost per call is not known (PG1_PAID_CALL_WORST_CASE_USD), so the 1.5x check cannot run',
    ok
  };
}

// What a listing or pricing task asks the operator to approve.
export function prepareApproval(f, { env = process.env } = {}) {
  if (f.kind === 'listing') {
    return {
      action: 'directory:register', approvable: true,
      reason: `Listing out of date: ${f.evidence.listed ? `registry has ${f.evidence.listed}` : 'not listed'}, live is ${f.evidence.live}.`,
      listing_text: `PG1 threat intelligence MCP server, version ${PG1_VERSION}: wallet, domain, package and agent-message checks for AI agents, with x402 pay-per-call.`,
      steps: ['Approve: PG1 runs the publish-mcp workflow on main, which publishes server.json to the MCP registry.', 'PG1 checks the registry version in the next weekly report.'],
      workflow: 'publish-mcp.yml'
    };
  }
  if (f.kind === 'pricing') {
    const proposalPrice = f.evidence.price_usd;
    const priceUsd = Number.isFinite(proposalPrice) ? proposalPrice : x402PriceUsd(X402_PRICE);
    const worst = f.evidence.run_cost_per_call_usd != null ? Number(f.evidence.run_cost_per_call_usd) : Number(env.PG1_PAID_CALL_WORST_CASE_USD);
    const p = pricingProposal({ priceUsd, worstCaseUsd: Number.isFinite(worst) ? worst : null });
    // A price for a PROPOSED tool (from an opportunity scan) has no code to
    // change yet: approving records the price for when the tool is built.
    const proposal = f.evidence && f.evidence.opportunity_id != null;
    const steps = proposal
      ? ['Approve: PG1 records this price for the proposed tool. No code changes now; the price applies when the tool is built, and that build comes back to you for approval.']
      : ['Approve: PG1 opens a lab PR that sets the price; it is never merged automatically (pricing code), so it comes back to you.'];
    return { action: 'pricing:change', approvable: p.ok, reason: `${f.title}. Price ${priceUsd} USD: ${p.check}.`, pricing: p, ...(proposal ? { proposal: true } : {}), steps };
  }
  return { action: APPROVAL_ACTIONS[f.kind] || 'code:merge', approvable: true, reason: f.title };
}

// The first of an idea's two cards.
export function ideaCard(o, now = Date.now()) {
  const why = (o.evidence || []).filter((e) => e.verified).map((e) => e.found)[0] || '';
  return {
    finding_key: ideaKey(o.id), kind: 'new', title: `Build a prototype: ${o.title}`.slice(0, 200), evidence: { opportunity_id: o.id, score: Number(o.score) }, status: 'needs_approval', approval_requested_at: new Date(now).toISOString(),
    approval: { action: 'opportunity:prototype', approvable: true, reason: String(o.problem || '').slice(0, 400), found: why, steps: ['Approve: PG1 builds it in the lab and tests it on its own, trying again when a test fails.', 'It comes back once, as a second card, to merge. Nothing is live, priced or listed before that, and a merged prototype is for you only.'] }
  };
}

// Turns findings into tasks and starts the work. startLab({ kind, goal,
// input, action }) -> { ok, id, reply } (lib/lab/chat.mjs
// startLabExperiment). Never throws.
export async function actOnFindings({ findings, opStore, env = process.env, audit, startLab, now = Date.now() }) {
  // Notes ("correct behaviour, no change") are report lines, never actions: kept whatever the gate says.
  const out = { created: 0, started: 0, approvals: 0, skipped: 0, refused: null, notes: findings.filter((f) => f.kind === 'note').map((f) => f.title) };
  const gate = authorize('task:act', { actor: 'pg1', mode: autonomyMode(env) });
  if (!gate.allowed) {
    await logAutonomy(audit, { action: 'task:act', decision: gate.decision, mode: autonomyMode(env), detail: gate.reason });
    out.refused = gate.reason;
    return out;
  }
  let made = 0;
  for (const f of findings) {
    // A note ("correct behaviour, no change") goes in the report, never becomes a task.
    if (f.kind === 'note') continue;
    if (made >= MAX_NEW_TASKS_PER_RUN) break;
    let existing = null;
    try { existing = await opStore.taskByKey(f.key); } catch (e) { existing = null; }
    if (existing) { out.skipped++; continue; }
    const base = { finding_key: f.key, kind: f.kind, title: f.title, evidence: f.evidence };
    if (f.kind === 'listing' || f.kind === 'pricing') {
      await opStore.addTask({ ...base, status: 'needs_approval', approval: prepareApproval(f, { env }), approval_requested_at: new Date(now).toISOString() });
      await logAutonomy(audit, { action: APPROVAL_ACTIONS[f.kind], decision: 'needs_approval', mode: autonomyMode(env), detail: f.title });
      out.created++; out.approvals++; made++;
      continue;
    }
    const task = await opStore.addTask({ ...base, status: 'open' });
    out.created++; made++;
    const started = await startTaskLab({ task, startLab });
    if (started.ok) { await opStore.updateTask(task.id, { status: 'lab_running', experiment_id: started.id, detail: started.reply }); out.started++; }
    else await opStore.updateTask(task.id, { detail: `lab not started: ${started.reply || 'unknown'}` });
  }
  await logAutonomy(audit, { action: 'task:act', decision: 'allowed', mode: autonomyMode(env), outcome: 'done', detail: `${out.created} tasks, ${out.started} lab experiments, ${out.approvals} approvals` });
  return out;
}

export function labGoalFor(task) {
  const ev = JSON.stringify(task.evidence || {}).slice(0, 400);
  if (task.kind === 'fix') return { kind: 'code', action: 'lab:dispatch', goal: `${withPrefix('Fix', task.title)}. Find the cause of these errors and patch it with a test that reproduces it. Keep the change small; do not touch MCP tool names, inputs or outputs, SQL, env vars, pricing, payment, x402, licence or signing code. Evidence: ${ev}` };
  if (task.kind === 'improve') return { kind: 'code', action: 'lab:dispatch', goal: `${withPrefix('Improve', task.title)}. Make the inputs and error messages clearer, with tests. Keep the change small; do not change MCP tool names, inputs or output shapes, SQL, env vars, pricing, payment, x402, licence or signing code. Evidence: ${ev}` };
  // A spec method PG1 should answer: the change is named, from the spec.
  if (task.kind === 'new' && task.evidence && task.evidence.spec && task.evidence.method) return { kind: 'code', action: 'opportunity:prototype', goal: `Support ${task.evidence.method} (${task.evidence.spec}): ${task.evidence.change}. Keep the existing methods unchanged, add tests, and open a PR for the operator's approval. Source: ${task.evidence.source}. Evidence: ${ev}` };
  return { kind: 'code', action: 'opportunity:prototype', goal: `${withPrefix('Research and prototype', task.title)}. Research what callers expect from it, then build a prototype behind a feature flag with tests, and open a PR for the operator's approval. Do not launch, price or publish it. Evidence: ${ev}` };
}

async function startTaskLab({ task, startLab }) {
  const g = labGoalFor(task);
  try {
    const r = await startLab({ kind: g.kind, goal: g.goal.slice(0, 1000), input: { notes: `operator task ${task.id}`, operator_task_id: task.id }, action: g.action });
    return r && r.ok ? { ok: true, id: r.id, reply: String(r.reply || '').slice(0, 300) } : { ok: false, reply: String((r && r.reply) || 'not started').slice(0, 300) };
  } catch (e) {
    return { ok: false, reply: 'the lab could not be reached' };
  }
}

// The operator's decision on a task. Only actor 'operator' may decide:
// nothing PG1 runs can approve its own item.
export class SelfApprovalRefused extends Error {}

export async function decideTask({ id, decision, actor, opStore, env = process.env, fetchImpl = globalThis.fetch, audit, gh = null, startLab = null, mergeApproved = null, now = Date.now(), listingDeps = null, oppStore = null }) {
  if (actor !== 'operator') throw new SelfApprovalRefused('Only the signed-in operator can approve or decline an item.');
  const task = await opStore.getTask(id);
  if (!task || task.status !== 'needs_approval') return { ok: false, message: 'That item is not waiting for a decision.' };
  // A listing approval is checked live first: if the registry already lists
  // the live version, it is closed as "resolved, nothing to publish" and
  // nothing is approved or declined (lib/operator/listing.mjs).
  if (task.kind === 'listing') {
    const closed = await resolveStaleListings({ opStore, fetchImpl, ids: [task.id], now, audit, env, ...(listingDeps || {}) });
    if (closed.length) return { ok: true, decision: 'resolved', message: closed[0].detail };
  }
  const ideas = () => oppStore || createOpportunityStore({ supUrl: audit && audit.supUrl, supKey: audit && audit.supKey, fetchImpl });
  const a = task.approval || {};
  const action = a.action || APPROVAL_ACTIONS[task.kind] || 'code:merge';
  if (decision !== 'approve') {
    await opStore.updateTask(task.id, { status: 'declined', decided_at: new Date(now).toISOString() });
    // A declined idea is closed, so it is not asked about again.
    if (task.evidence && task.evidence.opportunity_id) { try { await ideas().update(task.evidence.opportunity_id, { status: 'dismissed' }); } catch (e) { /* the task is still declined */ } }
    await logAutonomy(audit, { action, actor: 'operator', decision: 'denied', mode: autonomyMode(env), outcome: 'declined', detail: task.title });
    return { ok: true, decision: 'declined', message: 'Declined. Nothing was changed.' };
  }
  if (a.approvable === false) return { ok: false, message: `This item cannot be approved as it stands: ${a.reason || 'its check did not pass'}.` };
  if (tierOf(action) === TIERS.NEVER) return { ok: false, message: 'That is never allowed.' };
  const d = authorize(action, { actor: 'pg1', mode: autonomyMode(env), approved: true });
  if (!d.allowed) return { ok: false, message: `Not run: ${d.reason}.` };
  await opStore.updateTask(task.id, { status: 'approved', decided_at: new Date(now).toISOString() });
  await logAutonomy(audit, { action, actor: 'operator', decision: 'allowed', mode: autonomyMode(env), outcome: 'approved', detail: task.title });
  let message = 'Approved.';
  if (action === 'opportunity:prototype' && task.evidence && task.evidence.opportunity_id) {
    let r = null;
    try {
      const store = ideas(); const o = await store.get(task.evidence.opportunity_id);
      r = !o ? { ok: false, reply: 'the idea could not be read' } : startLab ? await startPrototype({ o: { ...o, attempts: 0 }, store, startLab }) : { ok: false, reply: 'the lab is not available here' };
    } catch (e) { r = { ok: false, reply: 'the lab could not be reached' }; }
    // Not started: the card stays, so it can be approved again.
    await opStore.updateTask(task.id, r.ok ? { status: 'lab_running', experiment_id: r.id, detail: 'building the prototype' } : { status: 'needs_approval', decided_at: null, detail: `not started: ${String(r.reply).slice(0, 200)}` });
    message = r.ok ? 'Approved: PG1 is building the prototype now. It tests it on its own and comes back to you once, to merge.' : `Approved, but the build could not start (${String(r.reply).slice(0, 200)}). The card is still here to approve again.`;
    if (!r.ok) return { ok: false, message };
  } else if (action === 'code:merge' && mergeApproved) {
    const r = await mergeApproved(task);
    message = r.ok ? `Approved and merged PR #${task.pr_number}; PG1 is watching the production deploy and rolls it back if it fails or degrades.` : `Approved, but the merge did not go through: ${r.reason}.`;
  } else if (action === 'directory:register' && gh && a.workflow) {
    // Only when the registry lacks the live version; the run is recorded so
    // the card shows its real result (refreshPublishRun), not just "started".
    const r = await publishListing({ task: { ...task, approval: a }, gh, opStore, fetchImpl, now, ...(listingDeps && listingDeps.readState ? { readState: listingDeps.readState } : {}) });
    message = r.message;
  } else if (action === 'pricing:change' && ((task.evidence && task.evidence.opportunity_id != null) || a.proposal)) {
    // A proposed tool does not exist yet, so a lab run would have nothing to
    // edit (or worse, change another tool's price). Record the price instead.
    const p = a.pricing || {};
    const detail = `Price ${p.price_usd} USD recorded for the proposed tool; it applies when the tool is built. No code was changed.`;
    await opStore.updateTask(task.id, { status: 'done', detail });
    message = `Approved: ${detail}`;
  } else if (action === 'pricing:change' && startLab) {
    const p = a.pricing || {};
    const r = await startLab({ kind: 'code', goal: `Set the price to ${p.price_usd} USD per paid call as approved by the operator (${task.title}). Change only the price constant and its tests.`, input: { operator_task_id: task.id }, action: 'lab:dispatch' }).catch(() => null);
    if (r && r.ok) await opStore.updateTask(task.id, { status: 'lab_running', experiment_id: r.id, detail: 'price PR in the lab; it comes back for approval to merge' });
    message = r && r.ok ? 'Approved: the price change is being prepared in the lab; its PR comes back to you to merge (pricing is never merged automatically).' : 'Approved, but the lab could not start the price change.';
  }
  return { ok: true, decision: 'approved', message };
}

// Items not decided within APPROVAL_TTL_MS expire. Returns the expired.
export async function expireApprovals({ opStore, autoStore = null, now = Date.now(), audit, env = process.env }) {
  const cutoff = now - APPROVAL_TTL_MS;
  const expired = [];
  for (const t of await opStore.listTasks({ statuses: ['needs_approval'], limit: 200 })) {
    const at = Date.parse(t.approval_requested_at || t.updated_at || t.created_at);
    if (Number.isFinite(at) && at < cutoff) {
      await opStore.updateTask(t.id, { status: 'expired', detail: `not approved within 7 days (asked ${new Date(at).toISOString().slice(0, 10)})` });
      expired.push({ id: t.id, title: t.title, source: 'task' });
    }
  }
  if (autoStore) {
    for (const r of await autoStore.listActions({ statuses: ['needs_approval'], limit: 100 })) {
      if (Date.parse(r.at) < cutoff) {
        await autoStore.updateAction(r.id, { status: 'expired', finished_at: new Date(now).toISOString() });
        expired.push({ id: r.id, title: (r.approval && r.approval.title) || r.type, source: 'action' });
      }
    }
  }
  if (expired.length) await logAutonomy(audit, { action: 'task:act', decision: 'allowed', mode: autonomyMode(env), outcome: 'expired', detail: `${expired.length} approval${expired.length === 1 ? '' : 's'} expired after 7 days` });
  return expired;
}
