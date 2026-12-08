// PG1 Agent Checks on Apify. Pay per event: one "check" event per check that
// ran and returned a result. Input errors and checks that could not run are
// listed in the results but never charged.
import { Actor } from 'apify';
import { planChecks, runChecks } from './checks.js';

await Actor.init();
const input = (await Actor.getInput()) || {};
const plan = planChecks(input);
if (!plan.length) {
  await Actor.exit('Nothing to check: add at least one agent message, package, wallet, hostname, CVE id or swap.');
}
// PG1 access for this Actor (set as a secret environment variable on the
// Actor, never in the input): without it PG1's anonymous free tier applies.
const apiKey = process.env.PG1_API_KEY || '';
const dataset = await Actor.openDataset();

const { done, charged, stopped } = await runChecks(plan, {
  apiKey,
  concurrency: 4,
  onRow: async (row) => {
    await dataset.pushData(row);
    if (!row.ok) return {};
    const c = await Actor.charge({ eventName: 'check' });
    return { charged: true, stop: !!c?.eventChargeLimitReached };
  }
});

await Actor.setStatusMessage(`${done} of ${plan.length} checks done, ${charged} charged${stopped ? ' (stopped at your spending limit)' : ''}.`);
await Actor.exit();
