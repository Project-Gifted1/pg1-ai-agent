// REST mirror of the check_crypto_usage tool (lib/cryptoUsage.mjs, 1.26.0).
//
//   POST /api/crypto-usage  { files: [{ path, text }], name? }
//
// Always free, 60 calls/hour per caller (its own counter). PG1
// matches its weak-crypto rules over the files sent; nothing is fetched,
// run or stored. The result is signed at the top
// level (`signature`, lib/signing.mjs). Telemetry records the call's status
// only, never a path or any file content.

import crypto from 'node:crypto';
import { runReadOnlyTool, recordToolError, requestCallerHash } from './mcp.mjs';
import { getRequestIdentifier } from '../lib/freeTier.mjs';
import { CRYPTO_USAGE_TOOL } from '../lib/cryptoUsage.mjs';
import { signResult, addJwksLink } from '../lib/signing.mjs';
import { recordTelemetry, toolErrorTelemetryStatus } from '../lib/telemetry.mjs';
import { requestCountry } from '../lib/defenseEvents.mjs';
import { callerKindOf } from '../lib/ownTraffic.mjs';
import { invalidInputMessage } from '../lib/invalidInput.mjs';

export const config = { maxDuration: 10 };

const ENDPOINT = '/api/crypto-usage';
export const CRYPTO_USAGE_USAGE = 'POST a JSON body with files: [{ path, text }] (up to 500 files, 64 KB each, 1 MB in all) and optionally name. Example: {"files":[{"path":"src/crypto.js","text":"const c = crypto.createCipheriv(\'des-ede3-cbc\', key, iv);"}]}';

export default async function cryptoUsageHandler(req, res) {
  const requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, x-api-key');
  res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After, Link');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ error: 'method_not_allowed', message: CRYPTO_USAGE_USAGE, request_id: requestId });
  }
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return res.status(400).json({ error: 'invalid_input', message: CRYPTO_USAGE_USAGE, request_id: requestId });

  const startedAt = Date.now();
  const telemetry = { status: 'ok' };
  try {
    let result;
    try {
      result = await runReadOnlyTool(CRYPTO_USAGE_TOOL, body, { identifier: getRequestIdentifier(req), licenseKey: req.headers['x-api-key'] });
    } catch (err) {
      if (err && err.mcpToolError) {
        telemetry.status = toolErrorTelemetryStatus(err);
        if (err.retryAfter) res.setHeader('Retry-After', String(err.retryAfter));
        return res.status(err.code === 'rate_limited' ? 429 : err.code === 'too_large' ? 413 : 400).json({ error: err.code || 'invalid_input', message: invalidInputMessage(err, requestId), request_id: requestId });
      }
      throw err;
    }
    result.request_id = requestId;
    const signature = signResult({ tool: CRYPTO_USAGE_TOOL, args: body, result });
    if (signature) addJwksLink(res);
    return res.status(200).json(signature ? { ...result, signature } : result);
  } catch (err) {
    console.error('[check_crypto_usage] unhandled:', err && err.message);
    recordToolError(ENDPOINT, 500, 'unhandled_exception', 'js_error', requestId);
    telemetry.status = 'server_error';
    return res.status(500).json({ error: 'internal_error', request_id: requestId });
  } finally {
    recordTelemetry({ eventType: 'tool_call', endpoint: ENDPOINT, toolName: CRYPTO_USAGE_TOOL, paymentType: 'free', status: telemetry.status, latencyMs: Date.now() - startedAt, callerHash: requestCallerHash(req), countryCode: requestCountry(req), callerKind: callerKindOf(req) });
  }
}
