// REST mirror of the check_swap_intent tool (lib/swapIntent.mjs, 1.25.0;
// token approvals 1.27.0).
//
//   POST /api/swap-intent  { transaction, intent: { chain_id, recipient, min_amount_out, ... }, expected_sha256? }
//
// Always free, 60 calls/hour per caller (the edge checks' counter). PG1
// decodes the transaction's raw bytes itself and compares them with the
// intent; nothing is signed, sent or stored. The result is signed at the top
// level (`signature`, lib/signing.mjs). Telemetry records the call's status
// only, never the transaction or the intent.

import crypto from 'node:crypto';
import { runReadOnlyTool, recordToolError, requestCallerHash } from './mcp.mjs';
import { getRequestIdentifier } from '../lib/freeTier.mjs';
import { SWAP_INTENT_TOOL } from '../lib/swapIntent.mjs';
import { signResult, addJwksLink } from '../lib/signing.mjs';
import { recordTelemetry, toolErrorTelemetryStatus } from '../lib/telemetry.mjs';
import { requestCountry } from '../lib/defenseEvents.mjs';
import { callerKindOf } from '../lib/ownTraffic.mjs';
import { invalidInputMessage } from '../lib/invalidInput.mjs';

export const config = { maxDuration: 10 };

const ENDPOINT = '/api/swap-intent';
export const SWAP_INTENT_USAGE = 'POST a JSON body with transaction (the EIP-1559 transaction as 0x hex, unsigned or signed) and intent { chain_id, recipient, min_amount_out, and optionally router, token_in, token_out, amount_in, native_value, fee_tier, payer_is_user, signer, as_of, max_deadline_seconds, max_fee_bips }, and optionally expected_sha256. For a token approval (approve, increaseAllowance, Permit2 approve, setApprovalForAll, also inside a router multicall) set intent.approval to true, with optional expected_spender, max_approval_amount and allow_unlimited_approval; recipient and min_amount_out are then needed only if the transaction also swaps. Example: {"transaction":"0x02f9...","intent":{"chain_id":8453,"recipient":"0x2222222222222222222222222222222222222222","min_amount_out":"180000000"}}';

export default async function swapIntentHandler(req, res) {
  const requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, x-api-key');
  res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After, Link');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ error: 'method_not_allowed', message: SWAP_INTENT_USAGE, request_id: requestId });
  }
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return res.status(400).json({ error: 'invalid_input', message: SWAP_INTENT_USAGE, request_id: requestId });

  const startedAt = Date.now();
  const telemetry = { status: 'ok' };
  try {
    let result;
    try {
      result = await runReadOnlyTool(SWAP_INTENT_TOOL, body, { identifier: getRequestIdentifier(req), licenseKey: req.headers['x-api-key'] });
    } catch (err) {
      if (err && err.mcpToolError) {
        telemetry.status = toolErrorTelemetryStatus(err);
        if (err.retryAfter) res.setHeader('Retry-After', String(err.retryAfter));
        return res.status(err.code === 'rate_limited' ? 429 : 400).json({ error: err.code || 'invalid_input', message: invalidInputMessage(err, requestId), request_id: requestId });
      }
      throw err;
    }
    result.request_id = requestId;
    const signature = signResult({ tool: SWAP_INTENT_TOOL, args: body, result });
    if (signature) addJwksLink(res);
    return res.status(200).json(signature ? { ...result, signature } : result);
  } catch (err) {
    console.error('[check_swap_intent] unhandled:', err && err.message);
    recordToolError(ENDPOINT, 500, 'unhandled_exception', 'js_error', requestId);
    telemetry.status = 'server_error';
    return res.status(500).json({ error: 'internal_error', request_id: requestId });
  } finally {
    recordTelemetry({ eventType: 'tool_call', endpoint: ENDPOINT, toolName: SWAP_INTENT_TOOL, paymentType: 'free', status: telemetry.status, latencyMs: Date.now() - startedAt, callerHash: requestCallerHash(req), countryCode: requestCountry(req), callerKind: callerKindOf(req) });
  }
}
