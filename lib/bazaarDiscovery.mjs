// x402 Bazaar discovery details (1.27.0) for the paid tools' payment
// requests: REST /api/preflight and /api/hosting-advisor, and the MCP
// tools/call payment request for preflight_check and hosting_advisor.
//
// The CDP facilitator lists a resource in the Bazaar after a payment for it
// settles, when the 402 carries `extensions.bazaar` with an input example
// and an input schema. Everything here is plain description of the input
// and output: no wording addressed to an agent. /api/ioc declares its own in
// api/chat.mjs.

import { declareDiscoveryExtension } from '@x402/extensions/bazaar';
import { PREFLIGHT_DEF, PREFLIGHT_TOOL } from './preflight.mjs';
import { HOSTING_DEF, HOSTING_TOOL } from './hosting/advisor.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));

const PREFLIGHT_OUTPUT_EXAMPLE = {
  decision: 'no_flags',
  status: 'no_flags',
  action: 'open',
  target: 'example.com',
  reasons: [],
  checks: [
    { source: 'check_hostname_reputation', tool: 'check_hostname_reputation', result: 'ok', status: 'no_flags', ms: 180, reasons: [] },
    { source: 'check_domain_age', tool: 'check_domain_age', result: 'ok', status: 'no_flags', ms: 420, reasons: [] }
  ],
  latency_ms: 430
};

const HOSTING_OUTPUT_EXAMPLE = {
  refused: false,
  input: { workload_type: 'web_api', latency_regions: ['eu_central'], data_residency: ['eu'], privacy_priority: 'high', uptime_target: 99.9, budget_usd_month: null, requirements: [] },
  recommendations: [
    { rank: 1, jurisdiction: { code: 'DE', name: 'Germany' }, provider: { id: 'example', name: 'Example Cloud', headquarters: 'DE' }, score: 8.6 }
  ],
  data_quality: { stale_facts: 0, unverified_facts: 0, stale_after_days: 180 }
};

// One entry per tool: its input example, input schema (the tool's own), and
// an output example.
export const BAZAAR_TOOLS = Object.freeze({
  [PREFLIGHT_TOOL]: {
    description: 'Runs the checks relevant to one action and its target in parallel and returns one decision: no_flags, flagged or unknown, with merged reason codes and per-check results.',
    input: { action: 'open', target: 'example.com' },
    inputSchema: PREFLIGHT_DEF.inputSchema,
    output: PREFLIGHT_OUTPUT_EXAMPLE,
    methods: ['GET', 'POST']
  },
  [HOSTING_TOOL]: {
    description: 'Ranked hosting regions and providers for a workload, with cited reasons on data protection, government data access, sanctions, latency and uptime, plus a redundancy plan.',
    input: { workload_type: 'web_api', latency_regions: ['eu_central'], data_residency: ['eu'], privacy_priority: 'high' },
    inputSchema: HOSTING_DEF.inputSchema,
    output: HOSTING_OUTPUT_EXAMPLE,
    methods: ['POST']
  }
});

// The `extensions` object for a REST payment request ({ bazaar: ... }), or
// undefined for a tool without discovery details. GET routes describe query
// parameters; POST routes a JSON body.
export function restDiscoveryExtensions(tool, method) {
  const spec = BAZAAR_TOOLS[tool];
  if (!spec) return undefined;
  const m = String(method || '').toUpperCase();
  const useGet = m === 'GET' && spec.methods.includes('GET');
  const config = useGet
    ? { method: 'GET', input: clone(spec.input), inputSchema: clone(spec.inputSchema), output: { example: clone(spec.output) } }
    : { method: 'POST', bodyType: 'json', input: clone(spec.input), inputSchema: clone(spec.inputSchema), output: { example: clone(spec.output) } };
  return declareDiscoveryExtension(config);
}

// The `extensions` object for the MCP tools/call payment request, or
// undefined for a tool without discovery details.
export function mcpDiscoveryExtensions(tool) {
  const spec = BAZAAR_TOOLS[tool];
  if (!spec) return undefined;
  return declareDiscoveryExtension({
    toolName: tool,
    description: spec.description,
    transport: 'streamable-http',
    inputSchema: clone(spec.inputSchema),
    example: clone(spec.input),
    output: { example: clone(spec.output) }
  });
}

// The payment request's resource description for a tool with discovery
// details (shown in the Bazaar listing), or undefined to keep the default.
// At most 200 characters (runX402Gate's limit).
const RESOURCE_DESCRIPTIONS = Object.freeze({
  [PREFLIGHT_TOOL]: 'PG1 preflight_check: the checks relevant to one action and its target, run in parallel, with one decision (no_flags, flagged or unknown) and reason codes. Signed result.',
  [HOSTING_TOOL]: 'PG1 hosting_advisor: ranked hosting regions and providers for a workload, with cited reasons on data protection, latency and uptime. Signed result. Not legal advice.'
});
export function bazaarResourceDescription(tool) {
  return RESOURCE_DESCRIPTIONS[tool];
}
