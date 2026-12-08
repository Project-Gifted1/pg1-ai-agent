// check_swap_intent (1.25.0): does an unsigned swap match what the owner
// asked for, before it reaches the signer?
//
// The caller sends one EIP-1559 transaction (type 0x02, unsigned or signed)
// as hex and the owner's instructions (intent). PG1 decodes the envelope and
// the router call from the raw bytes itself, never from fields the caller
// also sends, and compares every field the intent names:
//
//   chain id, permitted router, native value, who receives the output, the
//   minimum output (sum of what the transaction guarantees to the owner in
//   the owner's output token), input token, output token, input amount,
//   pool fee tier, payer, and the deadline against a reference time.
//
// Supported calls: the Universal Router's execute(bytes,bytes[],uint256)
// and execute(bytes,bytes[]), with the commands V3_SWAP_EXACT_IN (0x00),
// V2_SWAP_EXACT_IN (0x08), SWEEP (0x04), UNWRAP_WETH (0x0c), WRAP_ETH
// (0x0b), PERMIT2_PERMIT (0x0a: the permit must name the router as spender)
// and PAY_PORTION (0x06: an interface fee, checked against max_fee_bips);
// and the Aerodrome / Velodrome v2 router's exact-input swaps
// (swapExactTokensForTokens, swapExactETHForTokens, swapExactTokensForETH and
// their SupportingFeeOnTransferTokens variants). Any other command, or another function, is reported as not
// evaluated (status unknown), never guessed at. The recipient constants
// address(1) (the signer, msg.sender) and address(2) (the router itself, then
// swept or unwrapped) are followed.
//
// Verdict: does_not_match (any high finding), review (medium findings only),
// not_evaluated (something PG1 could not decode or that the intent needs is
// missing), matches_intent (every check the intent asked for matched).
// matches_intent says the transaction does what the owner asked; it does not
// judge the tokens, the router, the price or anything on chain. Never "safe".
//
// Approvals (1.27.0): an unsigned approval transaction is checked too:
// ERC-20 approve(address,uint256) and increaseAllowance(address,uint256),
// Permit2 approve(address token,address spender,uint160,uint48) and
// setApprovalForAll(address,bool); and approvals bundled in a router
// multicall (multicall(bytes[]), multicall(uint256 deadline,bytes[]) and
// multicall(bytes32 previousBlockhash,bytes[])), where every inner call is
// decoded: an approval is checked, a supported swap call is checked as a
// swap, and any other inner call makes the result not_evaluated. The owner
// asks for an approval with intent.approval: true (or by giving
// expected_spender or max_approval_amount); then recipient and
// min_amount_out are needed only when the transaction also swaps. The
// spender must be intent.expected_spender (default: the permitted router or
// routers), the amount at most intent.max_approval_amount (default:
// intent.amount_in), never the unlimited maximum unless
// intent.allow_unlimited_approval is true, and the approved token
// intent.token_in. A revoke (amount 0, or setApprovalForAll(operator,
// false)) grants nothing and is reported without a finding. The
// Universal Router's own PERMIT2_PERMIT command is checked as before.
//
// Pure: no network, no storage. A token contract is judged only against the
// intent, never on chain. The log line carries the verdict and reason
// codes only.

import { createHash } from 'node:crypto';
import { reason } from './reasonCodes.mjs';
import { buildCheck, withResponseMeta } from './responseMeta.mjs';

export const SWAP_INTENT_TOOL = 'check_swap_intent';
export const SWAP_INTENT_RULES_VERSION = '1.27.0';
export const SWAP_INTENT_MAX_INNER_CALLS = 32;
export const SWAP_INTENT_MAX_TX_HEX = 65536; // characters
export const SWAP_INTENT_MAX_COMMANDS = 32;

export const SWAP_INTENT_CODES = Object.freeze([
  'SWAP_TX_DIGEST_MISMATCH',
  'SWAP_CHAIN_MISMATCH',
  'SWAP_ROUTER_NOT_PERMITTED',
  'SWAP_RECIPIENT_MISMATCH',
  'SWAP_MIN_OUT_BELOW_FLOOR',
  'SWAP_TOKEN_MISMATCH',
  'SWAP_AMOUNT_IN_MISMATCH',
  'SWAP_NATIVE_VALUE_MISMATCH',
  'SWAP_DEADLINE_PASSED',
  'SWAP_PERMIT_SPENDER_NOT_ROUTER',
  'SWAP_OUTPUT_LEFT_IN_ROUTER',
  'SWAP_FEE_TIER_MISMATCH',
  'SWAP_PAYER_MISMATCH',
  'SWAP_DEADLINE_TOO_FAR',
  'SWAP_NO_DEADLINE',
  'SWAP_FEE_ABOVE_LIMIT',
  'SWAP_INTENT_NOT_EVALUATED',
  'APPROVAL_SPENDER_MISMATCH',
  'APPROVAL_UNLIMITED',
  'APPROVAL_EXCEEDS_INTENT',
  'APPROVAL_NOT_REQUESTED',
  'APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR'
]);
export const SWAP_INTENT_SEVERITY = Object.freeze({
  SWAP_TX_DIGEST_MISMATCH: 'high',
  SWAP_CHAIN_MISMATCH: 'high',
  SWAP_ROUTER_NOT_PERMITTED: 'high',
  SWAP_RECIPIENT_MISMATCH: 'high',
  SWAP_MIN_OUT_BELOW_FLOOR: 'high',
  SWAP_TOKEN_MISMATCH: 'high',
  SWAP_AMOUNT_IN_MISMATCH: 'high',
  SWAP_NATIVE_VALUE_MISMATCH: 'high',
  SWAP_DEADLINE_PASSED: 'high',
  SWAP_PERMIT_SPENDER_NOT_ROUTER: 'high',
  SWAP_OUTPUT_LEFT_IN_ROUTER: 'high',
  SWAP_FEE_TIER_MISMATCH: 'medium',
  SWAP_PAYER_MISMATCH: 'medium',
  SWAP_DEADLINE_TOO_FAR: 'medium',
  SWAP_NO_DEADLINE: 'medium',
  SWAP_FEE_ABOVE_LIMIT: 'medium',
  SWAP_INTENT_NOT_EVALUATED: 'none',
  APPROVAL_SPENDER_MISMATCH: 'high',
  APPROVAL_UNLIMITED: 'high',
  APPROVAL_EXCEEDS_INTENT: 'high',
  APPROVAL_NOT_REQUESTED: 'high',
  APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR: 'high'
});

export const SWAP_INTENT_NOTE = 'matches_intent means the transaction does what the intent you sent asks for. It does not judge the tokens, the router, the price, the signer or anything on chain, and it is not advice on whether to sign. PG1 decoded the raw bytes itself; nothing was signed, sent or stored.';

const SELECTOR_EXECUTE_DEADLINE = '3593564c'; // execute(bytes,bytes[],uint256)
const SELECTOR_EXECUTE = '24856bc3'; // execute(bytes,bytes[])
// Aerodrome / Velodrome v2 router, Route = (address from, address to, bool stable, address factory).
const AERODROME_SELECTORS = Object.freeze({
  cac88ea9: { name: 'swapExactTokensForTokens', ethIn: false, ethOut: false },
  '88cd821e': { name: 'swapExactTokensForTokensSupportingFeeOnTransferTokens', ethIn: false, ethOut: false },
  '903638a4': { name: 'swapExactETHForTokens', ethIn: true, ethOut: false },
  '3da5acba': { name: 'swapExactETHForTokensSupportingFeeOnTransferTokens', ethIn: true, ethOut: false },
  c6b7f1b6: { name: 'swapExactTokensForETH', ethIn: false, ethOut: true },
  '12bc3aca': { name: 'swapExactTokensForETHSupportingFeeOnTransferTokens', ethIn: false, ethOut: true }
});
// Approvals (1.27.0).
const APPROVAL_SELECTORS = Object.freeze({
  '095ea7b3': 'approve(address,uint256)',
  '39509351': 'increaseAllowance(address,uint256)',
  '87517c45': 'approve(address,address,uint160,uint48)', // Permit2
  a22cb465: 'setApprovalForAll(address,bool)'
});
const MULTICALL_SELECTORS = Object.freeze({
  ac9650d8: 'multicall(bytes[])',
  '5ae401dc': 'multicall(uint256,bytes[])',
  '1f0464d1': 'multicall(bytes32,bytes[])'
});
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT48 = (1n << 48n) - 1n;
const MSG_SENDER = '0x0000000000000000000000000000000000000001';
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const COMMAND_NAMES = Object.freeze({ 0x00: 'V3_SWAP_EXACT_IN', 0x01: 'V3_SWAP_EXACT_OUT', 0x02: 'PERMIT2_TRANSFER_FROM', 0x03: 'PERMIT2_PERMIT_BATCH', 0x04: 'SWEEP', 0x05: 'TRANSFER', 0x06: 'PAY_PORTION', 0x08: 'V2_SWAP_EXACT_IN', 0x09: 'V2_SWAP_EXACT_OUT', 0x0a: 'PERMIT2_PERMIT', 0x0b: 'WRAP_ETH', 0x0c: 'UNWRAP_WETH', 0x0d: 'PERMIT2_TRANSFER_FROM_BATCH', 0x10: 'V4_SWAP' });

function invalid(message, field) {
  return Object.assign(new Error(message), { code: 'invalid_input', mcpToolError: true, invalidInput: true, field });
}

// ---- input --------------------------------------------------------------

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
function addr(v, field, { optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null;
    throw invalid(`${field} is required: a 0x address (40 hex characters).`, field);
  }
  if (typeof v !== 'string' || !ADDRESS_RE.test(v.trim())) throw invalid(`${field} must be a 0x address (40 hex characters).`, field);
  return v.trim().toLowerCase();
}
function amount(v, field, { optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null;
    throw invalid(`${field} is required: a whole number of the token's smallest unit, as a string (e.g. "185000000").`, field);
  }
  const s = typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? String(v) : v;
  if (typeof s !== 'string' || !/^\d{1,78}$/.test(s.trim())) throw invalid(`${field} must be a whole number of the token's smallest unit, as a string of digits.`, field);
  return BigInt(s.trim());
}
function bool(v, field) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'boolean') throw invalid(`${field} must be true or false.`, field);
  return v;
}
function addrList(v, field) {
  if (v === undefined || v === null) return null;
  const list = Array.isArray(v) ? v : [v];
  if (!list.length || list.length > 20) throw invalid(`${field} must be one address or a list of 1 to 20 addresses.`, field);
  return list.map((a, i) => addr(a, `${field}[${i}]`));
}
function time(v, field) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v)) throw invalid(`${field} must be an ISO 8601 time with a zone, e.g. "2026-11-20T12:00:05Z".`, field);
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) throw invalid(`${field} is not a valid time.`, field);
  return Math.floor(ms / 1000);
}

export function normalizeSwapIntentArgs(args) {
  if (!args || typeof args !== 'object') throw invalid('Send { transaction, intent }.', 'transaction');
  const tx = args.transaction;
  if (typeof tx !== 'string' || !tx.trim()) throw invalid('transaction is required: the EIP-1559 transaction (type 0x02, unsigned or signed) as 0x hex.', 'transaction');
  const hex = tx.trim().replace(/^0x/i, '');
  if (hex.length > SWAP_INTENT_MAX_TX_HEX) throw invalid(`transaction is too long (at most ${SWAP_INTENT_MAX_TX_HEX} hex characters).`, 'transaction');
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2) throw invalid('transaction must be hex: 0x followed by an even number of hex characters.', 'transaction');
  const i = args.intent;
  if (!i || typeof i !== 'object' || Array.isArray(i)) throw invalid('intent is required: { chain_id, recipient, min_amount_out, ... }.', 'intent');
  const chainId = i.chain_id;
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw invalid('intent.chain_id is required: a positive whole number (Base is 8453).', 'intent.chain_id');
  const maxDl = i.max_deadline_seconds;
  if (maxDl !== undefined && maxDl !== null && (!Number.isSafeInteger(maxDl) || maxDl <= 0)) throw invalid('intent.max_deadline_seconds must be a positive whole number of seconds.', 'intent.max_deadline_seconds');
  const fee = i.fee_tier;
  if (fee !== undefined && fee !== null && (!Number.isSafeInteger(fee) || fee < 0 || fee > 0xffffff)) throw invalid('intent.fee_tier must be a whole number from 0 to 16777215 (e.g. 500).', 'intent.fee_tier');
  const maxFee = i.max_fee_bips;
  if (maxFee !== undefined && maxFee !== null && (!Number.isSafeInteger(maxFee) || maxFee < 0 || maxFee > 10000)) throw invalid('intent.max_fee_bips must be a whole number from 0 to 10000 (basis points).', 'intent.max_fee_bips');
  const approvalFlag = bool(i.approval, 'intent.approval');
  const expectedSpender = addr(i.expected_spender, 'intent.expected_spender', { optional: true });
  const maxApprovalAmount = amount(i.max_approval_amount, 'intent.max_approval_amount', { optional: true });
  const allowUnlimited = bool(i.allow_unlimited_approval, 'intent.allow_unlimited_approval');
  // An approval is requested with approval: true, or by naming the spender
  // or the most it may approve (unless approval is false).
  const approvalRequested = approvalFlag === true || (approvalFlag !== false && (expectedSpender !== null || maxApprovalAmount !== null));
  const sha = args.expected_sha256;
  if (sha !== undefined && sha !== null && (typeof sha !== 'string' || !/^(0x)?[0-9a-fA-F]{64}$/.test(sha.trim()))) throw invalid('expected_sha256 must be 64 hex characters.', 'expected_sha256');
  return {
    bytes: Buffer.from(hex, 'hex'),
    expectedSha256: sha ? sha.trim().replace(/^0x/i, '').toLowerCase() : null,
    intent: {
      chainId,
      // Required for a swap; optional when the intent asks for an approval
      // (then needed only if the transaction also swaps).
      recipient: addr(i.recipient, 'intent.recipient', { optional: approvalRequested }),
      minAmountOut: amount(i.min_amount_out, 'intent.min_amount_out', { optional: approvalRequested }),
      routers: addrList(i.router, 'intent.router'),
      tokenIn: addr(i.token_in, 'intent.token_in', { optional: true }),
      tokenOut: addr(i.token_out, 'intent.token_out', { optional: true }),
      amountIn: amount(i.amount_in, 'intent.amount_in', { optional: true }),
      nativeValue: amount(i.native_value, 'intent.native_value', { optional: true }),
      feeTier: fee ?? null,
      payerIsUser: bool(i.payer_is_user, 'intent.payer_is_user'),
      signer: addr(i.signer, 'intent.signer', { optional: true }),
      asOf: time(i.as_of, 'intent.as_of'),
      maxDeadlineSeconds: maxDl ?? null,
      maxFeeBips: maxFee ?? null,
      approvalRequested,
      expectedSpender,
      maxApprovalAmount,
      allowUnlimitedApproval: allowUnlimited === true
    }
  };
}

// ---- decoding ------------------------------------------------------------

function decodeFail(detail) {
  return Object.assign(new Error(detail), { decodeFail: true });
}

// RLP: returns { value: Buffer | Array, end }.
function rlpDecode(buf, pos, depth = 0) {
  if (depth > 4) throw decodeFail('RLP nesting is deeper than an EIP-1559 transaction allows.');
  if (pos >= buf.length) throw decodeFail('The transaction ends early (RLP).');
  const p = buf[pos];
  const len = (start, n) => {
    if (start + n > buf.length) throw decodeFail('The transaction ends early (RLP length).');
    let v = 0;
    for (let k = 0; k < n; k++) v = v * 256 + buf[start + k];
    return v;
  };
  if (p < 0x80) return { value: buf.subarray(pos, pos + 1), end: pos + 1 };
  if (p < 0xb8) {
    const l = p - 0x80;
    if (pos + 1 + l > buf.length) throw decodeFail('The transaction ends early (RLP string).');
    return { value: buf.subarray(pos + 1, pos + 1 + l), end: pos + 1 + l };
  }
  if (p < 0xc0) {
    const ll = p - 0xb7;
    const l = len(pos + 1, ll);
    const s = pos + 1 + ll;
    if (s + l > buf.length) throw decodeFail('The transaction ends early (RLP string).');
    return { value: buf.subarray(s, s + l), end: s + l };
  }
  let s;
  let l;
  if (p < 0xf8) { l = p - 0xc0; s = pos + 1; } else { const ll = p - 0xf7; l = len(pos + 1, ll); s = pos + 1 + ll; }
  if (s + l > buf.length) throw decodeFail('The transaction ends early (RLP list).');
  const out = [];
  let j = s;
  while (j < s + l) {
    const item = rlpDecode(buf, j, depth + 1);
    out.push(item.value);
    j = item.end;
  }
  if (j !== s + l) throw decodeFail('An RLP list overruns its length.');
  return { value: out, end: s + l };
}

const big = (b) => (b && b.length ? BigInt('0x' + Buffer.from(b).toString('hex')) : 0n);
const hexAddr = (b) => '0x' + Buffer.from(b).toString('hex');

export function decodeEip1559(bytes) {
  if (!bytes.length || bytes[0] !== 0x02) throw decodeFail('Not an EIP-1559 transaction: the first byte must be 0x02.');
  const { value, end } = rlpDecode(bytes, 1);
  if (end !== bytes.length) throw decodeFail('There are extra bytes after the transaction.');
  if (!Array.isArray(value) || (value.length !== 9 && value.length !== 12)) throw decodeFail('An EIP-1559 transaction has 9 fields (unsigned) or 12 (signed).');
  const f = value;
  for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) if (Array.isArray(f[k])) throw decodeFail('A transaction field that should be bytes is a list.');
  if (!Array.isArray(f[8])) throw decodeFail('The access list must be a list.');
  if (f[5].length !== 20) throw decodeFail('The transaction has no 20-byte "to" address (contract creation is not a swap).');
  return {
    chainId: big(f[0]),
    nonce: big(f[1]),
    maxPriorityFeePerGas: big(f[2]),
    maxFeePerGas: big(f[3]),
    gasLimit: big(f[4]),
    to: hexAddr(f[5]),
    value: big(f[6]),
    data: Buffer.from(f[7]),
    accessListEntries: f[8].length,
    signed: f.length === 12
  };
}

// ABI reader over one buffer with bounds checks.
function abi(buf) {
  const word = (o) => {
    if (!Number.isSafeInteger(o) || o < 0 || o + 32 > buf.length) throw decodeFail('The call data ends early.');
    return buf.subarray(o, o + 32);
  };
  const uint = (o) => big(word(o));
  const small = (o) => {
    const v = uint(o);
    if (v > BigInt(buf.length)) throw decodeFail('An offset or length in the call data points past its end.');
    return Number(v);
  };
  const address = (o) => {
    const w = word(o);
    if (w.subarray(0, 12).some((x) => x !== 0)) throw decodeFail('An address word has non-zero high bytes.');
    return hexAddr(w.subarray(12));
  };
  const boolean = (o) => {
    const v = uint(o);
    if (v > 1n) throw decodeFail('A bool word is not 0 or 1.');
    return v === 1n;
  };
  const bytesAt = (o) => {
    const l = small(o);
    if (o + 32 + l > buf.length) throw decodeFail('A bytes value runs past the end of the call data.');
    return buf.subarray(o + 32, o + 32 + l);
  };
  return { word, uint, small, address, boolean, bytesAt };
}

function decodeV3Path(path) {
  if (path.length < 43 || (path.length - 20) % 23 !== 0) throw decodeFail('A V3 path must be token (20 bytes), then fee (3) and token (20) per hop.');
  const tokens = [hexAddr(path.subarray(0, 20))];
  const fees = [];
  for (let o = 20; o < path.length; o += 23) {
    fees.push(path.readUIntBE(o, 3));
    tokens.push(hexAddr(path.subarray(o + 3, o + 23)));
  }
  return { tokens, fees };
}

function decodeCommand(type, input) {
  const r = abi(input);
  switch (type) {
    case 0x00: { // V3_SWAP_EXACT_IN(address,uint256,uint256,bytes,bool)
      const pathOff = r.small(96);
      const { tokens, fees } = decodeV3Path(r.bytesAt(pathOff));
      return { kind: 'swap', urConstants: true, recipient: r.address(0), amountIn: r.uint(32), amountOutMin: r.uint(64), tokens, fees, payerIsUser: r.boolean(128) };
    }
    case 0x08: { // V2_SWAP_EXACT_IN(address,uint256,uint256,address[],bool)
      const pathOff = r.small(96);
      const n = r.small(pathOff);
      if (n < 2 || n > 16) throw decodeFail('A V2 path must have 2 to 16 tokens.');
      const tokens = [];
      for (let k = 0; k < n; k++) tokens.push(r.address(pathOff + 32 + 32 * k));
      return { kind: 'swap', urConstants: true, recipient: r.address(0), amountIn: r.uint(32), amountOutMin: r.uint(64), tokens, fees: null, payerIsUser: r.boolean(128) };
    }
    case 0x04: // SWEEP(address token, address recipient, uint256 amountMin)
      return { kind: 'sweep', token: r.address(0), recipient: r.address(32), amountMin: r.uint(64) };
    case 0x0c: // UNWRAP_WETH(address recipient, uint256 amountMin)
      return { kind: 'unwrap', recipient: r.address(0), amountMin: r.uint(32) };
    case 0x0b: // WRAP_ETH(address recipient, uint256 amount)
      return { kind: 'wrap', recipient: r.address(0), amount: r.uint(32) };
    case 0x06: { // PAY_PORTION(address token, address recipient, uint256 bips)
      const bips = r.uint(64);
      if (bips > 10000n) throw decodeFail('PAY_PORTION bips above 10000.');
      return { kind: 'fee', token: r.address(0), recipient: r.address(32), bips: Number(bips) };
    }
    case 0x0a: // PERMIT2_PERMIT(PermitSingle{ details{ token, amount(uint160), expiration(uint48), nonce(uint48) }, spender, sigDeadline }, bytes signature)
      return { kind: 'permit', token: r.address(0), amount: r.uint(32), expiration: r.uint(64), spender: r.address(128), sigDeadline: r.uint(160) };
    default:
      return null;
  }
}

export function decodeRouterCall(data) {
  if (data.length < 4) throw decodeFail('The transaction carries no function call.');
  const selector = data.subarray(0, 4).toString('hex');
  if (AERODROME_SELECTORS[selector]) return decodeAerodrome(selector, data.subarray(4));
  if (selector !== SELECTOR_EXECUTE_DEADLINE && selector !== SELECTOR_EXECUTE) return { supported: false, selector };
  const r = abi(data.subarray(4));
  const body = data.subarray(4);
  const commands = r.bytesAt(r.small(0));
  const inputsOff = r.small(32);
  const deadline = selector === SELECTOR_EXECUTE_DEADLINE ? r.uint(64) : null;
  const n = r.small(inputsOff);
  if (n !== commands.length) throw decodeFail(`The call has ${commands.length} commands but ${n} inputs.`);
  if (n > SWAP_INTENT_MAX_COMMANDS) throw decodeFail(`More than ${SWAP_INTENT_MAX_COMMANDS} commands.`);
  const decoded = [];
  for (let k = 0; k < n; k++) {
    const rel = r.small(inputsOff + 32 + 32 * k);
    const input = r.bytesAt(inputsOff + 32 + rel);
    const byte = commands[k];
    const type = byte & 0x3f;
    const fields = decodeCommand(type, Buffer.from(input));
    decoded.push({ index: k, byte, type, name: COMMAND_NAMES[type] || `0x${type.toString(16).padStart(2, '0')}`, allowRevert: (byte & 0x80) !== 0, supported: fields !== null, fields });
  }
  void body;
  return { supported: true, selector, function: selector === SELECTOR_EXECUTE_DEADLINE ? 'execute(bytes,bytes[],uint256)' : 'execute(bytes,bytes[])', deadline, commands: decoded };
}

// Aerodrome / Velodrome v2: one exact-input swap along routes, decoded as a
// single synthetic command so the checks below treat both routers alike.
function decodeAerodrome(selector, body) {
  const spec = AERODROME_SELECTORS[selector];
  const r = abi(body);
  let o = 0;
  const amountIn = spec.ethIn ? null : r.uint(o);
  if (!spec.ethIn) o += 32;
  const amountOutMin = r.uint(o);
  const routesOff = r.small(o + 32);
  const to = r.address(o + 64);
  const deadline = r.uint(o + 96);
  const n = r.small(routesOff);
  if (n < 1 || n > 8) throw decodeFail('An Aerodrome swap must have 1 to 8 routes.');
  const routes = [];
  for (let k = 0; k < n; k++) {
    const b = routesOff + 32 + 128 * k;
    routes.push({ from: r.address(b), to: r.address(b + 32), stable: r.boolean(b + 64), factory: r.address(b + 96) });
  }
  for (let k = 1; k < n; k++) if (routes[k].from !== routes[k - 1].to) throw decodeFail(`Aerodrome route ${k} does not start where route ${k - 1} ends.`);
  const tokens = [routes[0].from, ...routes.map((x) => x.to)];
  return {
    supported: true,
    selector,
    function: spec.name,
    deadline,
    commands: [{ index: 0, byte: null, type: null, name: `AERODROME_${spec.name}`, allowRevert: false, supported: true, fields: { kind: 'swap', urConstants: false, recipient: to, amountIn, amountOutMin, tokens, fees: null, stables: routes.map((x) => x.stable), factories: [...new Set(routes.map((x) => x.factory))], payerIsUser: null, nativeIn: spec.ethIn, nativeOut: spec.ethOut } }]
  };
}

// ---- approvals (1.27.0) ----------------------------------------------------

// One approval call. `to` is the contract the call goes to: the token for
// an ERC-20 approve or increaseAllowance and the collection for
// setApprovalForAll; Permit2's approve names its token itself.
function decodeApproval(data, to, where) {
  const selector = data.subarray(0, 4).toString('hex');
  const fn = APPROVAL_SELECTORS[selector];
  const r = abi(data.subarray(4));
  if (selector === '095ea7b3' || selector === '39509351') {
    const amountV = r.uint(32);
    return { where, kind: selector === '095ea7b3' ? 'erc20_approve' : 'erc20_increase_allowance', function: fn, token: to, spender: r.address(0), amount: amountV, unlimited: amountV === MAX_UINT256, revoke: selector === '095ea7b3' && amountV === 0n, expiration: null, approved: null };
  }
  if (selector === '87517c45') {
    const amountV = r.uint(64);
    const expiration = r.uint(96);
    if (amountV > MAX_UINT160) throw decodeFail('A Permit2 approve amount is above uint160.');
    if (expiration > MAX_UINT48) throw decodeFail('A Permit2 approve expiration is above uint48.');
    return { where, kind: 'permit2_approve', function: fn, token: r.address(0), spender: r.address(32), amount: amountV, unlimited: amountV === MAX_UINT160, revoke: amountV === 0n, expiration, approved: null };
  }
  // setApprovalForAll(address operator, bool approved)
  const approved = r.boolean(32);
  return { where, kind: 'approval_for_all', function: fn, token: to, spender: r.address(0), amount: null, unlimited: approved, revoke: !approved, expiration: null, approved };
}

// A router multicall: every inner call is decoded. Approvals are collected,
// at most one supported swap call is kept, and anything else is listed as
// not evaluated.
function decodeMulticall(data, to) {
  const selector = data.subarray(0, 4).toString('hex');
  const r = abi(data.subarray(4));
  const withHead = selector !== 'ac9650d8';
  const deadline = selector === '5ae401dc' ? r.uint(0) : null;
  const arrOff = r.small(withHead ? 32 : 0);
  const n = r.small(arrOff);
  if (n < 1) throw decodeFail('The multicall carries no calls.');
  if (n > SWAP_INTENT_MAX_INNER_CALLS) throw decodeFail(`More than ${SWAP_INTENT_MAX_INNER_CALLS} calls in the multicall.`);
  const approvals = [];
  const swapCalls = [];
  const unsupported = [];
  const inner = [];
  for (let k = 0; k < n; k++) {
    const rel = r.small(arrOff + 32 + 32 * k);
    const bytes = Buffer.from(r.bytesAt(arrOff + 32 + rel));
    if (bytes.length < 4) { unsupported.push(`inner call ${k}: no function`); inner.push({ index: k, function: 'none', supported: false }); continue; }
    const sel = bytes.subarray(0, 4).toString('hex');
    if (APPROVAL_SELECTORS[sel]) {
      approvals.push(decodeApproval(bytes, to, `inner call ${k}`));
      inner.push({ index: k, function: APPROVAL_SELECTORS[sel], supported: true });
      continue;
    }
    const call = MULTICALL_SELECTORS[sel] ? { supported: false, selector: sel } : decodeRouterCall(bytes);
    if (call.supported) {
      swapCalls.push({ index: k, call });
      inner.push({ index: k, function: call.function, supported: true });
    } else {
      unsupported.push(`inner call ${k}: function 0x${sel}`);
      inner.push({ index: k, function: `unsupported (0x${sel})`, supported: false });
    }
  }
  if (swapCalls.length > 1) unsupported.push(`${swapCalls.length} swap calls in one multicall (one is supported)`);
  return { function: MULTICALL_SELECTORS[selector], deadline, approvals, swapCall: swapCalls.length === 1 ? swapCalls[0] : null, unsupported, inner };
}

// Where each command sends its output. Swaps to ADDRESS_THIS stay in the
// router until a later SWEEP or UNWRAP_WETH sends them on.
function deliveriesOf(commands, signer) {
  const out = [];
  const fees = [];
  const held = new Map(); // token -> min held by the router
  let lastHeld = null;
  const resolve = (a, ur) => (ur && a === MSG_SENDER ? (signer || 'signer') : a);
  for (const c of commands) {
    if (!c.supported) continue;
    const f = c.fields;
    if (f.kind === 'swap') {
      const last = f.tokens[f.tokens.length - 1];
      if (f.urConstants && f.recipient === ADDRESS_THIS) { held.set(last, (held.get(last) || 0n) + f.amountOutMin); lastHeld = last; }
      else out.push({ command: c.index, token: f.nativeOut ? 'native' : last, unwrap_of: f.nativeOut ? last : null, recipient: resolve(f.recipient, f.urConstants), min_amount: f.amountOutMin });
    } else if (f.kind === 'sweep') {
      if (f.recipient !== ADDRESS_THIS) {
        out.push({ command: c.index, token: f.token, unwrap_of: null, recipient: resolve(f.recipient, true), min_amount: f.amountMin });
        held.delete(f.token);
      }
    } else if (f.kind === 'unwrap') {
      if (f.recipient !== ADDRESS_THIS) {
        out.push({ command: c.index, token: 'native', unwrap_of: lastHeld, recipient: resolve(f.recipient, true), min_amount: f.amountMin });
        if (lastHeld) held.delete(lastHeld);
      }
    } else if (f.kind === 'fee') {
      fees.push({ command: c.index, token: f.token, recipient: resolve(f.recipient, true), bips: f.bips });
    }
  }
  // Swap output still in the router after the last command: nothing sends it
  // on, so anyone can sweep it in a later transaction.
  const leftInRouter = [...held.entries()].map(([token, min]) => ({ token, min_amount: min }));
  return { deliveries: out, fees, leftInRouter };
}

// ---- the check ------------------------------------------------------------

const s = (v) => (typeof v === 'bigint' ? v.toString() : v);
const iso = (sec) => (sec == null ? null : new Date(Number(sec) * 1000).toISOString().replace('.000Z', 'Z'));

function callCommands(call) {
  return call.commands.map((c) => ({
    index: c.index,
    name: c.name,
    allow_revert: c.allowRevert,
    supported: c.supported,
    ...(c.fields ? Object.fromEntries(Object.entries(c.fields).map(([k, v]) => [k.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase()), Array.isArray(v) ? v.map(s) : s(v)])) : {})
  }));
}

function defaultLog(entry) {
  try { console.log(`[check_swap_intent] ${JSON.stringify(entry)}`); } catch { /* never affects the response */ }
}

export function checkSwapIntent(args, { requestId = null, log = defaultLog, now = () => Date.now() } = {}) {
  const input = normalizeSwapIntentArgs(args);
  const I = input.intent;
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const findings = [];
  const notEvaluated = [];
  const rows = [];
  const add = (code, detail) => findings.push({ code, severity: SWAP_INTENT_SEVERITY[code], detail });
  const row = (check, result, expected, actual) => rows.push({ check, result, expected: s(expected), actual: s(actual) });

  let tx;
  let call = null;
  // 1.27.0: an approval call, or a multicall (approvals and at most one swap
  // call inside), is decoded here; every other call goes to
  // decodeRouterCall exactly as before.
  let approvals = [];
  let outer = null; // { function, deadline, inner } for an approval or multicall
  try {
    tx = decodeEip1559(input.bytes);
    const sel = tx.data.length >= 4 ? tx.data.subarray(0, 4).toString('hex') : null;
    if (sel && APPROVAL_SELECTORS[sel]) {
      approvals = [decodeApproval(tx.data, tx.to, 'call')];
      outer = { function: APPROVAL_SELECTORS[sel], deadline: null, inner: null, approvalOnly: true };
    } else if (sel && MULTICALL_SELECTORS[sel]) {
      const m = decodeMulticall(tx.data, tx.to);
      approvals = m.approvals;
      outer = { function: m.function, deadline: m.deadline, inner: m.inner, approvalOnly: false };
      notEvaluated.push(...m.unsupported);
      if (m.swapCall) {
        call = m.swapCall.call;
        // The earlier of the multicall's deadline and the swap call's own.
        const ds = [m.deadline, call.deadline].filter((d) => d !== null);
        call = { ...call, deadline: ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : null };
      }
    } else {
      call = decodeRouterCall(tx.data);
    }
  } catch (e) {
    if (!e.decodeFail) throw e;
    throw invalid(`The transaction could not be decoded: ${e.message}`, 'transaction');
  }

  // Envelope digest.
  if (input.expectedSha256) {
    const ok = input.expectedSha256 === sha256;
    row('sha256', ok ? 'match' : 'mismatch', input.expectedSha256, sha256);
    if (!ok) add('SWAP_TX_DIGEST_MISMATCH', 'The SHA-256 of the transaction bytes is not the one you expected: these are not the bytes you meant to check.');
  }
  // Chain.
  const chainOk = tx.chainId === BigInt(I.chainId);
  row('chain_id', chainOk ? 'match' : 'mismatch', I.chainId, tx.chainId);
  if (!chainOk) add('SWAP_CHAIN_MISMATCH', `The transaction is for chain ${tx.chainId}, not ${I.chainId}.`);
  // Router. An approval call goes to the token (or Permit2), not a router:
  // its spender is checked against the router below instead.
  if (outer && outer.approvalOnly) {
    row('router', 'not_evaluated', I.routers ? I.routers.join(', ') : null, `${tx.to} (an approval call, not a router call)`);
  } else if (I.routers) {
    const ok = I.routers.includes(tx.to);
    row('router', ok ? 'match' : 'mismatch', I.routers.join(', '), tx.to);
    if (!ok) add('SWAP_ROUTER_NOT_PERMITTED', `The transaction calls ${tx.to}, which is not a router the intent permits.`);
  } else {
    row('router', 'not_evaluated', null, tx.to);
  }
  // Native value.
  if (I.nativeValue !== null) {
    const ok = tx.value === I.nativeValue;
    row('native_value', ok ? 'match' : 'mismatch', I.nativeValue, tx.value);
    if (!ok) add('SWAP_NATIVE_VALUE_MISMATCH', `The transaction sends ${tx.value} wei of the native coin; the intent says ${I.nativeValue}.`);
  } else {
    row('native_value', 'not_evaluated', null, tx.value);
  }

  const unsupported = !call ? [] : !call.supported ? [`function 0x${call.selector}`] : call.commands.filter((c) => !c.supported).map((c) => `command ${c.index} ${c.name}`);
  if (unsupported.length) notEvaluated.push(...unsupported);
  // An approval or multicall with no swap in it: a swap intent finds none.
  if (outer && !call && !I.approvalRequested) notEvaluated.push('no exact-input swap in the call');
  // A swap needs the owner's recipient and floor; an approval intent may
  // leave them out, and then a swap in the same transaction is not checked.
  const swapCheckable = !!(call && call.supported) && I.recipient !== null && I.minAmountOut !== null;
  if (call && call.supported && !swapCheckable) notEvaluated.push('the transaction also swaps: send intent.recipient and intent.min_amount_out to check the swap');

  let deliveries = [];
  let fees = [];
  let permits = [];
  if (swapCheckable) {
    const swaps = call.commands.filter((c) => c.supported && c.fields.kind === 'swap');
    if (!swaps.length) notEvaluated.push('no exact-input swap in the call');
    const routed = deliveriesOf(call.commands, I.signer);
    deliveries = routed.deliveries;
    fees = routed.fees;
    permits = call.commands.filter((c) => c.supported && c.fields.kind === 'permit').map((c) => ({ command: c.index, ...c.fields }));

    // Recipient: every output must go to the owner.
    const unresolved = deliveries.filter((d) => d.recipient === 'signer');
    if (unresolved.length) notEvaluated.push('output sent to the signer (msg.sender): send intent.signer to compare it');
    const wrong = deliveries.filter((d) => d.recipient !== 'signer' && d.recipient !== I.recipient);
    if (deliveries.length && !unresolved.length) {
      row('recipient', wrong.length ? 'mismatch' : 'match', I.recipient, [...new Set(deliveries.map((d) => d.recipient))].join(', '));
    } else {
      row('recipient', routed.leftInRouter.length ? 'mismatch' : 'not_evaluated', I.recipient, deliveries.map((d) => d.recipient).join(', ') || (routed.leftInRouter.length ? 'left in the router' : null));
    }
    for (const h of routed.leftInRouter) add('SWAP_OUTPUT_LEFT_IN_ROUTER', `The swap output (${h.token}, at least ${h.min_amount}) is left in the router: no later command sends it to the owner, so anyone could sweep it.`);
    for (const d of wrong) add('SWAP_RECIPIENT_MISMATCH', `Command ${d.command} sends its output (${d.token}) to ${d.recipient}, not the owner's ${I.recipient}.`);

    // Minimum out: what reaches the owner in the owner's output token.
    const outToken = I.tokenOut || (swaps.length ? (() => { const f = swaps[swaps.length - 1].fields; return f.tokens[f.tokens.length - 1]; })() : null);
    // Native coin out (an unwrap) counts toward the floor when the intent
    // names no output token, or names the wrapped token that was unwrapped.
    const toOwner = deliveries.filter((d) => d.recipient === I.recipient && (d.token === outToken || (d.token === 'native' && (!I.tokenOut || d.unwrap_of === I.tokenOut))));
    const guaranteed = toOwner.reduce((a, d) => a + d.min_amount, 0n);
    if (toOwner.length) {
      const ok = guaranteed >= I.minAmountOut;
      row('min_amount_out', ok ? 'match' : 'mismatch', I.minAmountOut, guaranteed);
      if (!ok) add('SWAP_MIN_OUT_BELOW_FLOOR', `The transaction guarantees the owner at least ${guaranteed}, ${I.minAmountOut - guaranteed} below the floor of ${I.minAmountOut} (smallest units of the output token).`);
    } else {
      row('min_amount_out', wrong.length || routed.leftInRouter.length ? 'mismatch' : 'not_evaluated', I.minAmountOut, 0n);
      if (wrong.length || routed.leftInRouter.length) add('SWAP_MIN_OUT_BELOW_FLOOR', `Nothing is guaranteed to the owner: the output goes elsewhere, so the owner's floor of ${I.minAmountOut} is not met.`);
    }

    // Tokens, amount, fee tier, payer (over the swaps).
    if (swaps.length) {
      const first = swaps[0].fields;
      const last = swaps[swaps.length - 1].fields;
      const tin = first.tokens[0];
      const tout = last.tokens[last.tokens.length - 1];
      if (I.tokenIn) {
        const ok = swaps.every((c) => c.fields.tokens[0] === I.tokenIn);
        row('token_in', ok ? 'match' : 'mismatch', I.tokenIn, tin);
        if (!ok) add('SWAP_TOKEN_MISMATCH', `The swap spends ${tin}, not the intent's input token ${I.tokenIn}.`);
      } else row('token_in', 'not_evaluated', null, tin);
      if (I.tokenOut) {
        const outs = swaps.map((c) => c.fields.tokens[c.fields.tokens.length - 1]);
        const ok = outs.every((t) => t === I.tokenOut);
        row('token_out', ok ? 'match' : 'mismatch', I.tokenOut, [...new Set(outs)].join(', '));
        if (!ok) add('SWAP_TOKEN_MISMATCH', `The swap buys ${[...new Set(outs)].join(', ')}, not the intent's output token ${I.tokenOut}.`);
      } else row('token_out', 'not_evaluated', null, tout);
      const totalIn = swaps.reduce((a, c) => a + (c.fields.amountIn === null ? tx.value : c.fields.amountIn), 0n);
      if (I.amountIn !== null) {
        const ok = totalIn === I.amountIn;
        row('amount_in', ok ? 'match' : 'mismatch', I.amountIn, totalIn);
        if (!ok) add('SWAP_AMOUNT_IN_MISMATCH', `The swap spends ${totalIn}, not the intent's ${I.amountIn} (smallest units of the input token).`);
      } else row('amount_in', 'not_evaluated', null, totalIn);
      if (I.feeTier !== null) {
        const tiers = swaps.flatMap((c) => c.fields.fees || []);
        const v2 = swaps.some((c) => !c.fields.fees);
        const ok = !v2 && tiers.length > 0 && tiers.every((x) => x === I.feeTier);
        row('fee_tier', ok ? 'match' : 'mismatch', I.feeTier, v2 ? 'a pool with no fee tier (V2 or Aerodrome)' : [...new Set(tiers)].join(', '));
        if (!ok) add('SWAP_FEE_TIER_MISMATCH', v2 ? 'Part of the swap uses a pool with no fee tier (V2 or Aerodrome stable/volatile).' : `The swap uses fee tier ${[...new Set(tiers)].join(', ')}, not ${I.feeTier}.`);
      } else row('fee_tier', 'not_evaluated', null, swaps.flatMap((c) => c.fields.fees || []).join(', ') || null);
      if (I.payerIsUser !== null && swaps.some((c) => c.fields.payerIsUser === null)) {
        row('payer_is_user', 'not_evaluated', I.payerIsUser, 'no payerIsUser flag on this router (the caller always pays)');
      } else if (I.payerIsUser !== null) {
        const ok = swaps.every((c) => c.fields.payerIsUser === I.payerIsUser);
        row('payer_is_user', ok ? 'match' : 'mismatch', I.payerIsUser, swaps.map((c) => c.fields.payerIsUser).join(', '));
        if (!ok) add('SWAP_PAYER_MISMATCH', `payerIsUser is not ${I.payerIsUser} on every swap.`);
      } else row('payer_is_user', 'not_evaluated', null, swaps.map((c) => c.fields.payerIsUser).join(', '));
    }

    // Permit2 permits: the router must be the spender.
    for (const p of permits) {
      if (p.spender !== tx.to) add('SWAP_PERMIT_SPENDER_NOT_ROUTER', `Command ${p.command} signs a Permit2 allowance for ${p.spender}, not the router ${tx.to} the transaction calls.`);
      if (I.tokenIn && p.token !== I.tokenIn) add('SWAP_TOKEN_MISMATCH', `Command ${p.command} permits spending ${p.token}, not the intent's input token ${I.tokenIn}.`);
    }
    if (permits.length) row('permit_spender', permits.every((p) => p.spender === tx.to) ? 'match' : 'mismatch', tx.to, [...new Set(permits.map((p) => p.spender))].join(', '));
    // Interface fees (PAY_PORTION).
    const feeBips = fees.reduce((a, f) => a + f.bips, 0);
    if (I.maxFeeBips !== null) {
      const ok = feeBips <= I.maxFeeBips;
      row('fee_bips', ok ? 'match' : 'mismatch', `at most ${I.maxFeeBips}`, feeBips);
      if (!ok) add('SWAP_FEE_ABOVE_LIMIT', `The transaction pays ${feeBips} basis points of the output as fees (to ${[...new Set(fees.map((f) => f.recipient))].join(', ')}), above the intent's ${I.maxFeeBips}.`);
    } else if (fees.length) {
      row('fee_bips', 'not_evaluated', null, feeBips);
    }

    // Deadline.
    const asOf = I.asOf ?? Math.floor(now() / 1000);
    if (call.deadline === null) {
      row('deadline', 'mismatch', 'a deadline', 'none');
      add('SWAP_NO_DEADLINE', 'The call has no deadline: it could be held and included much later, at a worse price.');
    } else {
      const left = Number(call.deadline) - asOf;
      const passed = left <= 0;
      const tooFar = I.maxDeadlineSeconds !== null && left > I.maxDeadlineSeconds;
      row('deadline', passed || tooFar ? 'mismatch' : 'match', I.maxDeadlineSeconds !== null ? `after ${iso(asOf)}, within ${I.maxDeadlineSeconds} s` : `after ${iso(asOf)}`, iso(call.deadline));
      if (passed) add('SWAP_DEADLINE_PASSED', `The deadline ${iso(call.deadline)} is ${-left} s before the reference time ${iso(asOf)}: the router would reject it.`);
      if (tooFar) add('SWAP_DEADLINE_TOO_FAR', `The deadline is ${left} s after the reference time, more than the ${I.maxDeadlineSeconds} s the intent allows.`);
    }
  }

  // Approvals (1.27.0): each one is checked against the intent; a revoke
  // grants nothing and needs no check.
  const expectedSpenders = I.expectedSpender ? [I.expectedSpender] : I.routers;
  const approvalBound = I.maxApprovalAmount ?? I.amountIn;
  for (const a of approvals) {
    const label = a.where === 'call' ? 'The transaction' : `The multicall's ${a.where}`;
    const forAll = a.kind === 'approval_for_all';
    if (a.revoke) {
      row('approval_requested', 'match', 'a revoke grants nothing', `${a.function} revokes ${a.spender} on ${a.token}`);
      continue;
    }
    if (!I.approvalRequested) {
      row('approval_requested', 'mismatch', 'no approval', `${a.function}: ${a.spender} on ${a.token}`);
      add('APPROVAL_NOT_REQUESTED', `${label} grants ${a.spender} ${forAll ? 'every token of' : 'an allowance on'} ${a.token} (${a.function}), and the intent does not ask for an approval.`);
      continue;
    }
    row('approval_requested', 'match', 'an approval', a.function);
    // Spender (operator for setApprovalForAll).
    const spenderCheck = forAll ? 'approval_operator' : 'approval_spender';
    if (!expectedSpenders) {
      row(spenderCheck, 'not_evaluated', null, a.spender);
      notEvaluated.push(`approval ${forAll ? 'operator' : 'spender'}: send intent.expected_spender or intent.router to compare it`);
    } else {
      const ok = expectedSpenders.includes(a.spender);
      row(spenderCheck, ok ? 'match' : 'mismatch', expectedSpenders.join(', '), a.spender);
      if (!ok && forAll) add('APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR', `${label} calls setApprovalForAll(${a.spender}, true) on ${a.token}: that operator could move every token of the collection, and it is not the expected ${expectedSpenders.join(' or ')}.`);
      if (!ok && !forAll) add('APPROVAL_SPENDER_MISMATCH', `${label} approves ${a.spender} to spend ${a.token}, not the expected spender ${expectedSpenders.join(' or ')}.`);
    }
    // Amount. setApprovalForAll has no amount: it covers every token.
    if (a.unlimited) {
      row('approval_amount', I.allowUnlimitedApproval ? 'match' : 'mismatch', I.allowUnlimitedApproval ? 'unlimited allowed' : (approvalBound !== null ? `at most ${approvalBound}` : 'a bounded amount'), forAll ? 'every token (approval for all)' : `${a.amount} (the unlimited maximum)`);
      if (!I.allowUnlimitedApproval) add('APPROVAL_UNLIMITED', forAll ? `${label} approves every token of ${a.token} for ${a.spender}, with no limit, and the intent does not allow an unlimited approval.` : `${label} approves the unlimited maximum (${a.kind === 'permit2_approve' ? 'max uint160' : 'max uint256'}) of ${a.token} for ${a.spender}, and the intent does not allow an unlimited approval.`);
    } else if (approvalBound !== null) {
      const ok = a.amount <= approvalBound;
      row('approval_amount', ok ? 'match' : 'mismatch', `at most ${approvalBound}`, a.amount);
      if (!ok) add('APPROVAL_EXCEEDS_INTENT', `${label} ${a.kind === 'erc20_increase_allowance' ? 'raises the allowance by' : 'approves'} ${a.amount} of ${a.token}, ${a.amount - approvalBound} above the ${I.maxApprovalAmount !== null ? 'max_approval_amount' : 'amount_in'} of ${approvalBound} (smallest units).`);
    } else if (I.allowUnlimitedApproval) {
      row('approval_amount', 'match', 'any amount (unlimited allowed)', a.amount);
    } else {
      row('approval_amount', 'not_evaluated', null, a.amount);
      notEvaluated.push('approval amount: send intent.max_approval_amount or intent.amount_in to compare it');
    }
    // Token: judged against the intent only, never on chain.
    if (I.tokenIn) {
      const ok = a.token === I.tokenIn;
      row('approval_token', ok ? 'match' : 'mismatch', I.tokenIn, a.token);
      if (!ok) add('SWAP_TOKEN_MISMATCH', `${label} approves spending of ${a.token}, not the intent's input token ${I.tokenIn}.`);
    } else {
      row('approval_token', 'not_evaluated', null, a.token);
      notEvaluated.push('approval token: send intent.token_in to compare it');
    }
  }

  // A required field PG1 could not evaluate never allows matches_intent.
  for (const check of ['chain_id', 'recipient', 'min_amount_out']) {
    const r = rows.find((x) => x.check === check);
    if (swapCheckable && (!r || r.result === 'not_evaluated')) notEvaluated.push(`required field ${check} could not be evaluated`);
  }
  const reasons = findings.map((f) => reason(f.code, f.detail));
  if (notEvaluated.length) reasons.push(reason('SWAP_INTENT_NOT_EVALUATED', `Not evaluated: ${notEvaluated.join('; ')}.`));
  const high = findings.some((f) => f.severity === 'high');
  const verdict = high ? 'does_not_match' : findings.length ? 'review' : notEvaluated.length ? 'not_evaluated' : 'matches_intent';
  log({ verdict, reason_codes: reasons.map((r) => r.code) });

  const summary = verdict === 'matches_intent'
    ? 'checked: the transaction matches the intent on every field checked'
    : verdict === 'not_evaluated'
      ? `checked: not evaluated (${notEvaluated.join('; ')})`
      : `checked: ${findings.length} finding${findings.length === 1 ? '' : 's'}, verdict ${verdict}`;

  return withResponseMeta({
    verdict,
    summary,
    transaction: {
      type: 'eip1559',
      signed: tx.signed,
      sha256,
      bytes: input.bytes.length,
      chain_id: s(tx.chainId),
      nonce: s(tx.nonce),
      to: tx.to,
      value_wei: s(tx.value),
      gas_limit: s(tx.gasLimit),
      max_fee_per_gas: s(tx.maxFeePerGas),
      max_priority_fee_per_gas: s(tx.maxPriorityFeePerGas),
      access_list_entries: tx.accessListEntries
    },
    call: outer
      ? {
          function: outer.function,
          deadline: iso(call && call.supported ? call.deadline : outer.deadline),
          ...(outer.inner ? { inner_calls: outer.inner } : {}),
          commands: call && call.supported ? callCommands(call) : []
        }
      : call.supported
      ? {
          function: call.function,
          deadline: iso(call.deadline),
          commands: callCommands(call)
        }
      : { function: `unsupported (0x${call.selector})`, deadline: null, commands: [] },
    deliveries: deliveries.map((d) => ({ command: d.command, token: d.token, ...(d.unwrap_of ? { unwrap_of: d.unwrap_of } : {}), recipient: d.recipient, min_amount: s(d.min_amount) })),
    fees: fees.map((f) => ({ command: f.command, token: f.token, recipient: f.recipient, bips: f.bips })),
    permits: permits.map((p) => ({ command: p.command, token: p.token, spender: p.spender, amount: s(p.amount), expiration: iso(p.expiration), sig_deadline: iso(p.sigDeadline) })),
    // 1.27.0: only when the transaction carries an approval call.
    ...(approvals.length ? { approvals: approvals.map((a) => ({ where: a.where, function: a.function, token: a.token, spender: a.spender, amount: a.amount === null ? null : s(a.amount), unlimited: a.unlimited, revoke: a.revoke, ...(a.expiration !== null ? { expiration: s(a.expiration) } : {}) })) } : {}),
    intent_checks: rows,
    findings,
    not_evaluated: notEvaluated,
    rules_version: SWAP_INTENT_RULES_VERSION,
    note: SWAP_INTENT_NOTE
  }, { reasons, checks: [buildCheck('PG1 transaction decoder', notEvaluated.length && !findings.length ? 'skipped' : 'ok')], requestId });
}
