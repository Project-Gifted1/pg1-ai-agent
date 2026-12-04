// /api/watches: the page's side of watches and reports (lib/watches).
// Signed-in operator only, like api/threads.mjs: the same credentials,
// lockout and least-privilege rule (lib/operatorSession.mjs); anyone else
// gets 401 and never reaches a table. POST with an op:
//
//   { op: 'inbox', threadKeys }        reports no screen has shown yet, for
//                                      these threads and for none
//   { op: 'ack', ids }                 marks reports as shown
//   { op: 'list' }                     the open watches
//   { op: 'stop', id }                 stops one
//   { op: 'vapid' }                    the VAPID public key (null when push
//                                      is not set up)
//   { op: 'subscribe', subscription, label? }
//                                      stores this device's push
//                                      subscription (endpoint and its two
//                                      public keys, as the browser gives them)
//   { op: 'unsubscribe', endpoint }    removes it
//   { op: 'test', subscription }       stores this device again (the same
//                                      upsert as subscribe) and sends one
//                                      test notification to it only;
//                                      answers { sent: 0 | 1 }
//
//   { op: 'auto_state' }               Autonomous mode: { enabled,
//                                      todayCount, pendingApprovals,
//                                      changedBy, reason } (the header)
//   { op: 'auto_set', enabled }        switches it ON or OFF (OFF cancels
//                                      queued actions; running ones stop at
//                                      their next safe checkpoint)
//   { op: 'auto_log', before?, limit? } the audit timeline, newest first
//   { op: 'auto_approvals' }           action cards waiting for the operator
//   { op: 'auto_decide', id, decision } approve or reject one card; an
//                                      approved card never applies anything
//                                      itself: it records the decision and,
//                                      for a promotion, hands back the chat
//                                      command for the operator's own session
//   { op: 'lab_scene' }                the living lab's state (lib/labScene.mjs):
//                                      { mode, experiments, events }
//   { op: 'auto_inbox' }               reports for the chat not shown yet
//                                      (the daily briefing); { op:
//                                      'auto_ack', ids } marks them shown
//
// Failures are neutral: no Supabase detail reaches the page.

import { createOperatorStore, reportCardFromRow } from '../lib/operator/store.mjs';
import { decideTask } from '../lib/operator/tasks.mjs';
import { resolveStaleListings, refreshPublishRun } from '../lib/operator/listing.mjs';
import { createOperatorGithub } from '../lib/operator/merge.mjs';
import { approvedMerger } from '../lib/operator/run.mjs';
import { startLabExperiment } from '../lib/lab/chat.mjs';
import { getSupabaseCreds } from '../lib/supabase.mjs';
import { resolveOperatorSession } from '../lib/operatorSession.mjs';
import { createWatchStore } from '../lib/watches/store.mjs';
import { vapidKeys, pushToOperator } from '../lib/watches/push.mjs';
import { labSceneState } from '../lib/labScene.mjs';
import { createAutonomousStore, switchOn, switchOff, todaySummary, ACTION_TYPES } from '../lib/autonomous/state.mjs';

export const config = { maxDuration: 15 };

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 60;
const requestsByIp = new Map();
export function __clearWatchesRateLimitState() { requestsByIp.clear(); }

function isRateLimited(ip) {
  const now = Date.now();
  const entry = requestsByIp.get(ip);
  if (!entry || entry.windowStart + RATE_LIMIT_WINDOW_MS < now) {
    requestsByIp.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX;
}

function clientIp(req) {
  const f = req.headers && req.headers['x-forwarded-for'];
  if (f) { const first = String(f).split(',')[0].trim(); if (first) return first; }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;
// A browser push subscription: an https endpoint and the p256dh / auth
// keys. Anything else is refused.
export function cleanSubscription(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  const keys = sub.keys && typeof sub.keys === 'object' ? sub.keys : {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  let url;
  try { url = new URL(endpoint); } catch (e) { return null; }
  if (url.protocol !== 'https:' || endpoint.length > 1000) return null;
  if (!B64URL.test(p256dh) || p256dh.length < 40 || p256dh.length > 200) return null;
  if (!B64URL.test(auth) || auth.length < 8 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

const TEST_TITLE = 'PG1 test notification';
const TEST_BODY = 'Notifications work on this device.';

// The operator's decision on a report item (signed-in operator only, which
// the handler checked): actor 'operator', so nothing PG1 runs can approve.
async function decideTaskForOperator(id, decision, opStore) {
  const { supUrl, supKey } = getSupabaseCreds();
  return decideTask({
    id, decision, actor: 'operator', opStore, env: process.env, audit: { supUrl, supKey },
    gh: createOperatorGithub({ env: process.env }),
    startLab: ({ kind, goal, input, action }) => startLabExperiment({ env: process.env, supUrl, supKey, kind, goal, input, action }),
    mergeApproved: approvedMerger({ env: process.env, supUrl, supKey, deps: { opStore } })
  });
}

// AUTONOMOUS MODE (lib/autonomous/state.mjs): the header switch and its
// timeline. Rows go out as stored (already scrubbed); never a Supabase detail.
const TIMELINE_FIELDS = ['id', 'at', 'type', 'reason', 'inputs_summary', 'status', 'result', 'cost_usd', 'link', 'finished_at'];
export function timelineRow(r) {
  const out = {};
  for (const k of TIMELINE_FIELDS) out[k] = r[k] ?? null;
  out.label = ACTION_TYPES[r.type] || r.type;
  return out;
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// An approval card as the page shows it: what PG1 proposes, the dry run's
// result (SQL text, a command) and nothing else.
export function approvalCard(r) {
  const a = r.approval && typeof r.approval === 'object' ? r.approval : {};
  return { id: r.id, at: r.at, type: r.type, label: ACTION_TYPES[r.type] || r.type, title: String(a.title || r.result || '').slice(0, 200), detail: String(a.detail || '').slice(0, 400), kind: ['sql_proposal', 'promote'].includes(a.kind) ? a.kind : 'other', sql: a.kind === 'sql_proposal' ? String(a.sql || '').slice(0, 1500) : null, link: r.link || null };
}
// A report item (operator task) as an approval card: decided with task_decide.
export function taskApprovalCard(t) {
  const a = t.approval && typeof t.approval === 'object' ? t.approval : {};
  return { id: t.id, at: t.approval_requested_at || t.created_at || null, source: 'task', kind: 'task', label: 'Report item', title: String(t.title || '').slice(0, 200), detail: String(a.reason || t.detail || '').slice(0, 400), approvable: a.approvable !== false, sql: null, link: null };
}
async function autonomousOp(body, res, store, opStore = null) {
  if (body.op === 'auto_state') {
    const state = await store.getState();
    const today = state.error ? { count: 0, pendingApprovals: 0, costUsd: 0 } : await todaySummary(store);
    // Report items (operator tasks) waiting for a decision count too, so the
    // header shows them even after the chat that carried the report was cleared.
    const taskWaiting = opStore ? (await opStore.listTasks({ statuses: ['needs_approval'], limit: 50 }).catch(() => [])).length : 0;
    return res.status(200).json({ ok: true, autonomous: { enabled: state.enabled === true, available: !state.error, todayCount: today.count, pendingApprovals: today.pendingApprovals + taskWaiting, costUsd: Math.round(today.costUsd * 100) / 100, changedBy: state.changed_by, changedAt: state.changed_at, reason: state.reason, maxPerHour: state.max_actions_per_hour, dailyBudgetUsd: Number(state.daily_budget_usd) || 0 } });
  }
  if (body.op === 'auto_set') {
    if (typeof body.enabled !== 'boolean') return res.status(400).json({ error: 'bad_request', message: 'enabled must be true or false' });
    if (body.enabled) await switchOn(store); else await switchOff(store, { by: 'operator', reason: 'Switched off by the operator' });
    const state = await store.getState();
    if (body.enabled && !state.enabled) return res.status(503).json({ error: 'unavailable', message: 'Autonomous mode is not set up on this deployment yet, so it stays OFF.' });
    return res.status(200).json({ ok: true, autonomous: { enabled: state.enabled === true } });
  }
  if (body.op === 'auto_approvals') {
    const rows = await store.listActions({ statuses: ['needs_approval'], limit: 20 });
    // Report items waiting for a decision live on the server, not in the chat:
    // listed here too, so clearing the chat never loses them.
    const tasks = opStore ? await opStore.listTasks({ statuses: ['needs_approval'], limit: 20 }).catch(() => []) : [];
    return res.status(200).json({ ok: true, approvals: [...tasks.map(taskApprovalCard), ...rows.map(approvalCard)] });
  }
  if (body.op === 'auto_decide') {
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!UUID_RE.test(id) || !['approve', 'reject'].includes(body.decision)) return res.status(400).json({ error: 'bad_request', message: 'id and decision (approve or reject) are required' });
    const row = await store.getAction(id);
    if (!row || row.status !== 'needs_approval') return res.status(404).json({ error: 'not_found', message: 'That card is not waiting for a decision.' });
    const approved = body.decision === 'approve';
    await store.updateAction(id, { status: approved ? 'approved' : 'rejected', finished_at: new Date().toISOString() });
    const a = row.approval || {};
    const command = approved && a.kind === 'promote' && /^\/lab report [0-9a-f]{8}$/.test(String(a.command || '')) ? a.command : null;
    return res.status(200).json({ ok: true, decision: approved ? 'approved' : 'rejected', ...(command ? { command } : {}), message: approved ? (a.kind === 'sql_proposal' ? 'Recorded. PG1 changes no data: run the SQL yourself in the Supabase SQL editor.' : command ? 'Opening the lab\'s own approval in chat.' : 'Recorded.') : 'Rejected. Nothing was changed.' });
  }
  if (body.op === 'auto_inbox') {
    const rows = await store.listActions({ type: 'daily_briefing', limit: 5 });
    const reports = rows.filter((r) => r.body && !r.delivered_at && r.status === 'done').map((r) => ({ id: r.id, at: r.at, title: 'PG1 daily briefing', body: r.body }));
    // THE OPERATOR REPORTS (lib/operator): the daily and weekly reports,
    // each with its card and the items waiting for approval.
    if (opStore) {
      try {
        for (const r of await opStore.undeliveredReports(5)) {
          const { card, damaged } = reportCardFromRow(r);
          reports.push({ id: r.id, at: r.created_at, kind: 'operator_report', title: r.title, body: damaged ? String(r.markdown || r.title) : `${r.title}\nThe full report is in the card below and in the media library as a PDF.`, card });
        }
      } catch (e) { /* the reports table may not be set up yet */ }
    }
    return res.status(200).json({ ok: true, reports });
  }
  if (body.op === 'auto_ack') {
    const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x) => UUID_RE.test(String(x))).slice(0, 10);
    for (const id of ids) await store.updateAction(id, { delivered_at: new Date().toISOString() }).catch(() => null);
    if (opStore) await opStore.ackReports(ids).catch(() => 0);
    return res.status(200).json({ ok: true, acknowledged: ids.length });
  }
  if (body.op === 'task_decide') {
    // An item from a report: the operator's Approve or Decline. A task runs
    // under its APPROVAL action (lib/operator/tasks.mjs); an Autonomous mode
    // card goes the auto_decide way.
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!UUID_RE.test(id) || !['approve', 'decline'].includes(body.decision)) return res.status(400).json({ error: 'bad_request', message: 'id and decision (approve or decline) are required' });
    if (body.source === 'action') return autonomousOp({ op: 'auto_decide', id, decision: body.decision === 'approve' ? 'approve' : 'reject' }, res, store, opStore);
    if (!opStore) return res.status(503).json({ error: 'unavailable', message: 'Reports are not set up on this deployment.' });
    const out = await decideTaskForOperator(id, body.decision, opStore);
    return res.status(out.ok ? 200 : 409).json({ ok: out.ok, decision: out.decision || null, message: out.message });
  }
  if (body.op === 'task_status') {
    // A report card's items as they stand now (a card is a snapshot): listing
    // approvals are checked against the live registry first and closed if it
    // has caught up; an approved publish shows its run's real result.
    const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => String(x)).filter((x) => UUID_RE.test(x)).slice(0, 20);
    if (!opStore || !ids.length) return res.status(200).json({ ok: true, items: [] });
    await resolveStaleListings({ opStore, fetchImpl: globalThis.fetch, ids, env: process.env, audit: getSupabaseCreds() }).catch(() => []);
    const gh = createOperatorGithub({ env: process.env });
    const items = [];
    for (const id of ids) {
      let t = await opStore.getTask(id).catch(() => null);
      if (!t) continue;
      if (t.kind === 'listing' && t.status === 'approved') { const r = await refreshPublishRun({ task: t, gh, opStore }).catch(() => null); if (r) t = { ...t, ...r }; }
      items.push({ id: t.id, status: t.status, detail: String(t.detail || '').slice(0, 300), run_url: (t.approval && t.approval.run && t.approval.run.url) || null, pr_number: Number.isInteger(Number(t.pr_number)) && t.pr_number != null ? Number(t.pr_number) : null, pr_url: typeof t.pr_url === 'string' ? t.pr_url : null, decided_at: t.decided_at || null });
    }
    return res.status(200).json({ ok: true, items });
  }
  if (body.op === 'auto_log') {
    const before = typeof body.before === 'string' && !Number.isNaN(Date.parse(body.before)) ? new Date(body.before).toISOString() : null;
    const rows = await store.listActions({ limit: Math.max(1, Math.min(100, Number(body.limit) || 50)), before });
    return res.status(200).json({ ok: true, actions: rows.map(timelineRow) });
  }
  return res.status(400).json({ error: 'bad_request', message: 'Unknown autonomous op' });
}

// webpushImpl is for tests; the deployment loads web-push itself.
export function createWatchesHandler({ webpushImpl = null } = {}) {
  return async function handler(req, res) {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS');
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    if (isRateLimited(clientIp(req))) return res.status(429).json({ error: 'Too many requests, please slow down.' });

    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
    if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Invalid JSON body' });
    req.body = body;
    const session = await resolveOperatorSession(req);
    if (session.rateLimited) return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again later.' });
    if (!session.isOperator) return res.status(401).json({ error: 'unauthorized', message: 'Watches and reports are for the signed-in operator only.' });

    if (body.op === 'vapid') {
      const keys = vapidKeys();
      return res.status(200).json({ ok: true, publicKey: keys ? keys.publicKey : null });
    }

    let store;
    try {
      const { supUrl, supKey } = getSupabaseCreds();
      store = createWatchStore({ supUrl, supKey });
    } catch (e) {
      return res.status(503).json({ error: 'unavailable', message: 'Watches are not available on this deployment.' });
    }

    try {
      if (body.op === 'lab_scene') {
        const { supUrl, supKey } = getSupabaseCreds();
        return res.status(200).json({ ok: true, scene: await labSceneState({ supUrl, supKey }) });
      }
      if (typeof body.op === 'string' && (body.op.startsWith('auto_') || body.op === 'task_decide')) {
        const { supUrl, supKey } = getSupabaseCreds();
        let opStore = null;
        try { opStore = createOperatorStore({ supUrl, supKey }); } catch (e) { opStore = null; }
        return await autonomousOp(body, res, createAutonomousStore({ supUrl, supKey }), opStore);
      }
      if (body.op === 'inbox') {
        const reports = await store.inbox(Array.isArray(body.threadKeys) ? body.threadKeys : []);
        return res.status(200).json({ ok: true, reports });
      }
      if (body.op === 'ack') {
        return res.status(200).json({ ok: true, acknowledged: await store.ack(body.ids) });
      }
      if (body.op === 'list') {
        return res.status(200).json({ ok: true, watches: await store.list({ limit: 50 }) });
      }
      if (body.op === 'stop') {
        const w = await store.get(typeof body.id === 'string' ? body.id : '');
        if (!w) return res.status(404).json({ error: 'not_found', message: 'There is no such watch.' });
        if (w.status !== 'open') return res.status(200).json({ ok: true, watch: w });
        return res.status(200).json({ ok: true, watch: await store.close(w.id, 'stopped') });
      }
      if (body.op === 'subscribe') {
        if (!vapidKeys()) return res.status(503).json({ error: 'unavailable', message: 'Push notifications are not set up on this deployment.' });
        const sub = cleanSubscription(body.subscription);
        if (!sub) return res.status(400).json({ error: 'bad_request', message: 'That is not a push subscription.' });
        await store.addSubscription({ ...sub, label: typeof body.label === 'string' ? body.label : '' });
        return res.status(200).json({ ok: true, subscribed: true });
      }
      if (body.op === 'test') {
        if (!vapidKeys()) return res.status(503).json({ error: 'unavailable', message: 'Push notifications are not set up on this deployment.' });
        const sub = cleanSubscription(body.subscription);
        if (!sub) return res.status(400).json({ error: 'bad_request', message: 'That is not a push subscription.' });
        const row = await store.addSubscription({ ...sub, label: typeof body.label === 'string' ? body.label : '' });
        const device = { ...sub, id: row && row.id, failures: 0 };
        const sent = await pushToOperator({ store, title: TEST_TITLE, body: TEST_BODY, url: '/', tag: 'pg1-test', webpushImpl, devices: [device] });
        return res.status(200).json({ ok: true, sent });
      }
      if (body.op === 'unsubscribe') {
        const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim().slice(0, 1000) : '';
        if (!endpoint) return res.status(400).json({ error: 'bad_request', message: 'endpoint is required' });
        return res.status(200).json({ ok: true, removed: await store.removeSubscription(endpoint) });
      }
      return res.status(400).json({ error: 'bad_request', message: `Unknown op '${typeof body.op === 'string' ? body.op.slice(0, 20) : ''}'` });
    } catch (err) {
      console.error('[WATCHES] storage failed:', err && err.status ? `status=${err.status}` : 'error');
      return res.status(502).json({ error: 'unavailable', message: 'Watches could not be reached right now.' });
    }
  };
}

export default createWatchesHandler();
