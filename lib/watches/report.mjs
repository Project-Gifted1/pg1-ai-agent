// The report PG1 writes when a watched thing changes state: what happened,
// the result, the cost, the next step, and buttons (real commands checked
// against lib/replyActions.mjs COMMANDS, or a link to the PR / run on
// GitHub). Built by code from the snapshot the event or the re-sync read,
// never by a model, so it says only what really happened. Pure.
//
// Each builder says it in plain words as a view: the page draws it as a card
// (an actions entry of kind report_card), and the body is the same words as
// text, for a restored chat, Read aloud and Copy.
//
//   composeReport(watch, snapshot) → { title, body, actions, push: { title, body } }
//
// snapshot: { state, info } where info depends on the target type:
//   lab           { exp }   the pg1_lab_experiments row
//   pr            { title, url, ci: { state, failing: [names] } }
//   workflow_run  { name, url, conclusion }
//   deploy        { target, project }

import { commandAction } from '../replyActions.mjs';
import { labNextStep } from '../lab/nextStep.mjs';
import { parsePrTarget, parseRunTarget } from './targets.mjs';
import { labCardView, labStatusLabel } from '../lab/card.mjs';
import { whiteLabel } from '../whiteLabel.mjs';
import { plainInline, clipWords } from '../textDisplay.mjs';

const usd = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
const one = (v, n = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const GITHUB_URL_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull\/\d+|actions\/runs\/\d+)(?:[/?#][\w\-/?=&#.]*)?$/;

export function linkAction(label, url) {
  return GITHUB_URL_RE.test(String(url || '')) ? { label: one(label, 40), url: String(url), kind: 'link' } : null;
}

// A name a person can read: "[lab e2fd20c0] Prototype: check_mcp_server_security"
// -> "Check MCP server security". A title without code names is left alone.
const ACRONYM = { mcp: 'MCP', ai: 'AI', url: 'URL', ip: 'IP', cve: 'CVE', api: 'API', sql: 'SQL', x402: 'x402', a2a: 'A2A', nct: 'NCT', pg1: 'PG1', id: 'ID' };
export function plainName(title) {
  const t = one(title, 300).replace(/^\[lab [0-9a-f]{8}\]\s*/i, '').replace(/^Prototype:\s*/i, '');
  const m = /^([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?=$|[.:\s])/.exec(t);
  const words = m ? m[1].split('_').map((w) => ACRONYM[w] || w).join(' ') : t;
  return words ? words[0].toUpperCase() + words.slice(1) : '';
}
const isPrototype = (title) => /^(?:\[lab [0-9a-f]{8}\]\s*)?Prototype:/i.test(String(title || ''));
const OWN_REPO = 'Project-Gifted1/pg1-ai-agent';

// The first real sentence of a lab report: no headings, no list markers.
function firstLine(markdown) {
  for (const l of String(markdown || '').split('\n')) {
    if (/^\s*#/.test(l)) continue;
    // List and quote markers first, then emphasis (identifiers keep their underscores).
    const t = plainInline(l.replace(/^\s*(?:>\s*)*(?:[-*+](?=\s)|\d+[.)](?=\s))?\s*/, ''));
    if (t.length > 3) return clipWords(one(t, 1000), 220);
  }
  return '';
}

function lab(watch, { state, info }) {
  const e = (info && info.exp) || {};
  const id8 = String(watch.target_id).slice(0, 8);
  const r = e.result || {};
  const prUrl = e.candidate && e.candidate.pr_url ? e.candidate.pr_url : r.code && r.code.pr_url;
  const near = state === 'over_budget' && labStatusLabel({ ...e, status: state }) === 'near budget';
  const what = { done: 'finished', failed: 'failed', over_budget: near ? 'stopped near its budget' : 'went over its budget', timeout: 'ran out of time', stopped: 'was stopped' }[state] || `is now ${state}`;
  const result = state === 'done'
    ? (firstLine(r.report_markdown) || 'a report is ready')
    : one(e.error || (state === 'over_budget' ? 'the run hit the signed budget' : 'no result'), 220);
  const next = state === 'done'
    ? (e.candidate && !isFoundry(e.goal) ? 'Read the report; it passed the gate, so /lab status brings up the approval card.' : 'Read the report.')
    : labNextStep({ ...e, status: state });
  const actions = [commandAction(`/lab report ${id8}`), linkAction('Open PR', prUrl), state === 'done' && e.candidate ? commandAction('/lab status') : null];
  const proto = isPrototype(e.goal);
  const name = proto ? plainName(String(e.goal).split('. ')[0]) : clipWords(one(r.title || e.goal || `Lab experiment ${id8}`, 400), 90);
  const tests = r.code && r.code.tests && r.code.tests.passed === false;
  // "the exam: 11 of 16 right, 0 false alarms (needs every practice case, 13 in all" (lib/prototypes/harness.mjs).
  const said = String((r.code && r.code.tests && r.code.tests.summary) || '');
  const ex = /the (?:final )?exam: (\d+) of (\d+) right, (\d+) false alarms? \(needs (?:every practice case, )?(\d+) in all/.exec(said);
  const score = /^# exam [a-z0-9_]+: (\d+) of (\d+)$/m.exec(said);
  return {
    title: `Lab experiment ${id8} ${what}`,
    view: {
      tone: state === 'done' ? 'good' : proto ? 'info' : 'bad',
      kicker: proto ? 'PG1 lab · prototype' : `PG1 lab · ${one(e.kind || 'experiment', 20)}`,
      heading: name,
      chip: proto ? (state === 'done' ? 'Built and tested' : 'Trying again') : { done: 'Finished', failed: 'Failed', over_budget: near ? 'Near budget' : 'Over budget', timeout: 'Out of time', stopped: 'Stopped' }[state] || one(state, 20),
      text: proto ? (state === 'done' ? `PG1 built this tool and it passed every check${score ? `, with ${score[1]} of ${score[2]} right on its exam` : ''}.` : ex ? `It got ${ex[1]} of ${ex[2]} right on its exam${Number(ex[1]) < Number(ex[4]) ? `. It needs ${ex[4]}` : Number(ex[3]) > 1 ? `, but raised ${ex[3]} false alarms` : ', but missed one it had practised'}.` : tests ? 'This version did not pass its tests.' : `This try did not work: ${result.replace(/^[a-z]+: /, '')}.`) : `This lab experiment ${what}.${result ? ` ${result.replace(/([^.!?…])$/, '$1.')}` : ''}`,
      next: proto ? (state === 'done' ? 'PG1 asks you once, on a card, before anything is merged.' : 'Nothing for you to do. PG1 tries again with what went wrong, up to 5 times.') : next,
      cost: Number(e.spent_usd) > 0 || !proto ? `$${usd(e.spent_usd)} of its $${usd(e.budget_usd)} budget` : ''
    },
    actions,
    // The same card /lab report draws, built here from the row, so the page
    // never guesses a stage from the report's words.
    card: labCardView({ ...e, id: e.id || watch.target_id, status: state }),
    push: { title: `Lab ${id8}: ${near ? 'near budget' : state.replace(/_/g, ' ')}`, body: `${what[0].toUpperCase()}${what.slice(1)}. Cost $${usd(e.spent_usd)}. Open PG1 for the report.` }
  };
}
const isFoundry = (goal) => String(goal || '').startsWith('[foundry]');

function pr(watch, { state, info }) {
  const p = parsePrTarget(watch.target_id) || { repo: '', number: '' };
  const i = info || {};
  const ci = i.ci || {};
  const failing = Array.isArray(ci.failing) ? ci.failing.slice(0, 4).map((n) => one(n, 40)) : [];
  const what = {
    merged: 'was merged',
    closed: 'was closed without merging',
    ci_success: 'passed its checks',
    ci_failure: 'failed a check'
  }[state] || `is now ${state}`;
  const proto = isPrototype(i.title);
  const elsewhere = p.repo && p.repo !== OWN_REPO ? ` · ${p.repo}` : '';
  const text = {
    merged: 'The change is in.',
    closed: 'It was closed and nothing was changed.',
    ci_success: 'Every check that counts has passed.',
    ci_failure: failing.length ? `${failing.length === 1 ? 'This check' : 'These checks'} failed: ${failing.join(', ')}.` : 'One of its checks failed.'
  }[state] || `It is now ${state}.`;
  const next = {
    merged: 'Nothing to do.',
    closed: 'Nothing to do.',
    ci_success: proto ? 'Nothing yet. PG1 asks you on a card before it merges.' : 'It can be reviewed and merged.',
    ci_failure: proto ? 'Nothing for you to do. PG1 works out what went wrong and tries again.' : 'Open it and look at the failed check.'
  }[state] || 'Open it to see more.';
  return {
    title: `PR #${p.number} ${what}`,
    view: {
      tone: { merged: 'good', ci_success: 'good', ci_failure: proto ? 'info' : 'bad' }[state] || 'info',
      kicker: `${proto ? 'New tool' : 'Code change'} · #${p.number}${elsewhere}`,
      heading: clipWords(plainName(i.title) || `Pull request #${p.number}`, 110),
      chip: { merged: 'Merged', closed: 'Closed', ci_success: 'Checks passed', ci_failure: 'Check failed' }[state] || one(state, 20),
      text, next
    },
    actions: [linkAction('Open PR', i.url || `https://github.com/${p.repo}/pull/${p.number}`)],
    push: { title: `PR #${p.number}: ${what}`, body: i.title ? clipWords(plainName(i.title), 100) : 'Open PG1 for the report.' }
  };
}

function run(watch, { state, info }) {
  const r = parseRunTarget(watch.target_id) || { repo: '', runId: '' };
  const i = info || {};
  const ok = state === 'success';
  return {
    title: `Workflow run ${r.runId} ${ok ? 'succeeded' : `ended: ${state}`}`,
    view: {
      tone: ok ? 'good' : 'bad', kicker: `Automatic job${r.repo && r.repo !== OWN_REPO ? ` · ${r.repo}` : ''}`,
      heading: i.name ? one(i.name, 90) : `Job ${r.runId}`, chip: ok ? 'Finished' : { failure: 'Failed', cancelled: 'Cancelled', timed_out: 'Out of time' }[state] || one(state, 20),
      text: ok ? 'The job finished without a problem.' : `The job ended: ${one(state, 40).replace(/_/g, ' ')}.`,
      next: ok ? 'Nothing to do.' : 'Open it and read the failed step.'
    },
    actions: [linkAction('Open run', i.url || `https://github.com/${r.repo}/actions/runs/${r.runId}`)],
    push: { title: `Run ${r.runId}: ${state}`, body: i.name ? one(i.name, 100) : 'Open PG1 for the report.' }
  };
}

function deploy(watch, { state, info }) {
  const i = info || {};
  const prod = i.target === 'production';
  const what = { ready: 'is live', error: 'failed', canceled: 'was canceled' }[state] || `is ${state}`;
  const kind = prod ? 'Production deploy' : 'Deploy';
  return {
    title: `${kind} ${what}`,
    view: {
      tone: state === 'ready' ? 'good' : state === 'error' ? 'bad' : 'info', kicker: prod ? 'PG1 app · live site' : 'PG1 app · preview',
      heading: prod ? (state === 'ready' ? 'The new version is live' : 'The new version is not live') : (state === 'ready' ? 'The preview is ready' : 'The preview did not build'),
      chip: { ready: 'Live', error: 'Failed', canceled: 'Cancelled' }[state] || one(state, 20),
      text: state === 'ready' ? (prod ? 'People now get the new version.' : 'It can be opened and checked.') : `The deploy ${what}. ${prod ? 'The version before it stays live.' : ''}`.trim(),
      next: state === 'ready' ? (prod ? '/status shows how it is running.' : 'Nothing to do.') : 'Read the build log and fix the error before trying again.'
    },
    actions: [prod && state === 'ready' ? commandAction('/status') : null],
    push: { title: `${kind}: ${state}`, body: `${kind} ${what}.` }
  };
}

const BUILDERS = { lab, pr, workflow_run: run, deploy };

export function composeReport(watch, snapshot) {
  const b = BUILDERS[watch.target_type];
  const out = b(watch, snapshot || {});
  const title = whiteLabel(one(out.title, 120));
  const v = Object.fromEntries(Object.entries(out.view).map(([k, x]) => [k, whiteLabel(one(x, 600))]));
  // The same, to be heard (the card's Listen button): sentences, no numbers
  // or symbols that sound odd.
  const stop = (x) => String(x).trim().replace(/([^.!?…])$/, '$1.');
  v.say = [stop(v.heading), stop(v.text), v.cost ? stop(`It cost ${v.cost}`) : '', v.next ? `Next: ${stop(v.next)}` : ''].filter(Boolean).join(' ').replace(/_/g, ' ').replace(/\/status/g, 'the status command').slice(0, 900);
  const body = [`**${v.heading}**`, `${v.kicker} · ${v.chip}`, '', v.text, ...(v.cost ? ['', `**Cost**: ${v.cost}`] : []), '', `**Next**: ${v.next}`].join('\n').slice(0, 4000);
  const seen = new Set();
  const actions = out.actions.filter((a) => a && !seen.has(a.command || a.url) && seen.add(a.command || a.url)).slice(0, 3);
  // A lab report's card rides with its actions (stored as they are; the
  // page draws an entry of kind lab_card as the card, never as a button).
  actions.push({ kind: 'report_card', card: v });
  if (out.card) actions.push({ kind: 'lab_card', card: out.card });
  return { title, body, actions, push: out.push };
}
