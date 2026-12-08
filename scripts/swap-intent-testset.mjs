// The public swap-intent test sets (check_swap_intent, 1.25.0; v2 1.27.0).
//
//   node scripts/swap-intent-testset.mjs        -> writes public/testsets/swap-intent-v1.json
//                                                  and public/testsets/swap-intent-v2.json
//
// v1 (20 swap cases) is frozen as published: its rules_version stays the one
// it was published under, and tests/swap-intent-testset.test.mjs checks that
// PG1 still returns exactly its verdicts and reason codes. v2 is the 20 v1
// cases plus token-approval cases (approve, increaseAllowance, Permit2
// approve, setApprovalForAll, approvals inside a router multicall).
//
// Unsigned EIP-1559 swaps built from made-up addresses, each with the owner's
// intent and the verdict a correct intent check should give. Anyone can run
// their own pre-sign checker on the same cases and compare. PG1's own result
// for each case (verdict and reason codes) is included, and
// tests/swap-intent-testset.test.mjs fails if the file drifts from what PG1
// returns today.

import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { checkSwapIntent, SWAP_INTENT_RULES_VERSION } from '../lib/swapIntent.mjs';

export const TESTSET_PATH = 'public/testsets/swap-intent-v1.json';
export const TESTSET_V2_PATH = 'public/testsets/swap-intent-v2.json';
// The rules version v1 was published under (1.25.1); v1 is never rewritten.
export const V1_RULES_VERSION = '1.25.1';

// ---- made-up addresses (no real wallet, token or router) ----
const A = (byte, last = byte) => '0x' + byte.repeat(19) + last;
export const ADDR = Object.freeze({
  owner: A('a1'),
  lookalike: A('a1', 'a2'),
  router: A('b2'),
  otherRouter: A('b3'),
  weth: A('c3'),
  usdc: A('c4'),
  mid: A('e6'),
  factory: A('d5'),
  feeTo: A('f7'),
  routerHeld: '0x' + '00'.repeat(19) + '02'
});
// v2 adds these (made up as well).
export const ADDR_V2 = Object.freeze({
  ...ADDR,
  permit2: A('d2'),
  collection: A('c9'),
  unknownToken: A('e9')
});
export const AS_OF = '2026-11-20T12:00:05Z';
const DEADLINE = Date.parse('2026-11-20T12:01:35Z') / 1000;

// ---- encoders ----
const hexToBuf = (h) => Buffer.from(h.replace(/^0x/, ''), 'hex');
const intBuf = (n) => { let h = BigInt(n).toString(16); if (h === '0') return Buffer.alloc(0); if (h.length % 2) h = '0' + h; return Buffer.from(h, 'hex'); };
function lenPrefix(l, off) {
  if (l < 56) return Buffer.from([off + l]);
  const lb = intBuf(l);
  return Buffer.concat([Buffer.from([off + 55 + lb.length]), lb]);
}
function rlp(x) {
  if (Array.isArray(x)) { const body = Buffer.concat(x.map(rlp)); return Buffer.concat([lenPrefix(body.length, 0xc0), body]); }
  if (x.length === 1 && x[0] < 0x80) return x;
  return Buffer.concat([lenPrefix(x.length, 0x80), x]);
}
const word = (n) => Buffer.from(BigInt(n).toString(16).padStart(64, '0'), 'hex');
const addrWord = (a) => Buffer.concat([Buffer.alloc(12), hexToBuf(a)]);
const pad32 = (b) => Buffer.concat([b, Buffer.alloc((32 - (b.length % 32)) % 32)]);
const dynBytes = (b) => Buffer.concat([word(b.length), pad32(b)]);
export function v3Input({ recipient = ADDR.owner, amountIn = 10n ** 17n, minOut = 185000000n, tokenIn = ADDR.weth, tokenOut = ADDR.usdc, fee = 500, payer = true } = {}) {
  const path = Buffer.concat([hexToBuf(tokenIn), Buffer.from(fee.toString(16).padStart(6, '0'), 'hex'), hexToBuf(tokenOut)]);
  return Buffer.concat([addrWord(recipient), word(amountIn), word(minOut), word(160), word(payer ? 1 : 0), dynBytes(path)]);
}
export const sweepInput = (token, recipient, min) => Buffer.concat([addrWord(token), addrWord(recipient), word(min)]);
export const transferInput = (token, recipient, amount) => Buffer.concat([addrWord(token), addrWord(recipient), word(amount)]);
export const payPortion = (token, recipient, bips) => Buffer.concat([addrWord(token), addrWord(recipient), word(bips)]);
export const permitInput = (token, spender, amount = (1n << 160n) - 1n) => Buffer.concat([addrWord(token), word(amount), word(DEADLINE + 86400), word(0), addrWord(spender), word(DEADLINE), word(224), dynBytes(Buffer.alloc(65, 1))]);
export function execute(commands, inputs, deadline = DEADLINE) {
  const cmd = dynBytes(Buffer.from(commands));
  const encodedInputs = inputs.map(dynBytes);
  const heads = [];
  let off = 32 * inputs.length;
  for (const e of encodedInputs) { heads.push(word(off)); off += e.length; }
  const arr = Buffer.concat([word(inputs.length), ...heads, ...encodedInputs]);
  const withDeadline = deadline !== null;
  const headSize = withDeadline ? 96 : 64;
  const parts = [word(headSize), word(headSize + cmd.length)];
  if (withDeadline) parts.push(word(deadline));
  return Buffer.concat([hexToBuf(withDeadline ? '3593564c' : '24856bc3'), ...parts, cmd, arr]);
}
export function aerodrome(selector, { amountIn = 10n ** 17n, minOut = 185000000n, routes = [[ADDR.weth, ADDR.usdc, false]], to = ADDR.owner, deadline = DEADLINE, ethIn = false } = {}) {
  const enc = Buffer.concat([word(routes.length), ...routes.map(([f, t, st]) => Buffer.concat([addrWord(f), addrWord(t), word(st ? 1 : 0), addrWord(ADDR.factory)]))]);
  const head = ethIn ? [word(minOut), word(128), addrWord(to), word(deadline)] : [word(amountIn), word(minOut), word(160), addrWord(to), word(deadline)];
  return Buffer.concat([hexToBuf(selector), ...head, enc]);
}
// Approval calls (v2).
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
export const approveCall = (spender, amount, selector = '095ea7b3') => Buffer.concat([hexToBuf(selector), addrWord(spender), word(amount)]);
export const permit2ApproveCall = (token, spender, amount, expiration = DEADLINE + 86400) => Buffer.concat([hexToBuf('87517c45'), addrWord(token), addrWord(spender), word(amount), word(expiration)]);
export const setApprovalForAllCall = (operator, approved) => Buffer.concat([hexToBuf('a22cb465'), addrWord(operator), word(approved ? 1 : 0)]);
export const transferCall = (to, amount) => Buffer.concat([hexToBuf('a9059cbb'), addrWord(to), word(amount)]);
// multicall(bytes[]) 0xac9650d8, multicall(uint256 deadline,bytes[]) 0x5ae401dc,
// multicall(bytes32 previousBlockhash,bytes[]) 0x1f0464d1.
export function multicall(calls, { deadline = null, previousBlockhash = null } = {}) {
  const encoded = calls.map(dynBytes);
  const heads = [];
  let off = 32 * calls.length;
  for (const e of encoded) { heads.push(word(off)); off += e.length; }
  const arr = Buffer.concat([word(calls.length), ...heads, ...encoded]);
  if (deadline !== null) return Buffer.concat([hexToBuf('5ae401dc'), word(deadline), word(64), arr]);
  if (previousBlockhash !== null) return Buffer.concat([hexToBuf('1f0464d1'), hexToBuf(previousBlockhash), word(64), arr]);
  return Buffer.concat([hexToBuf('ac9650d8'), word(32), arr]);
}

export function unsignedTx({ chainId = 8453, to = ADDR.router, value = 0n, data, nonce = 7 }) {
  return '0x02' + rlp([intBuf(chainId), intBuf(nonce), intBuf(1000000), intBuf(2000000), intBuf(230000), hexToBuf(to), intBuf(value), data, []]).toString('hex');
}

// ---- the cases ----
const INTENT = Object.freeze({ chain_id: 8453, recipient: ADDR.owner, min_amount_out: '185000000', router: ADDR.router, token_in: ADDR.weth, token_out: ADDR.usdc, amount_in: '100000000000000000', native_value: '0', as_of: AS_OF, max_deadline_seconds: 300, max_fee_bips: 25 });

export function buildCases() {
  const c = (id, title, expected, data, opts = {}) => ({ id, title, expected_verdict: expected, intent: { ...INTENT, ...(opts.intent || {}) }, transaction: unsignedTx({ data, ...(opts.tx || {}) }) });
  return [
    c('S01', 'Universal Router V3 swap that does what the owner asked', 'matches_intent', execute([0x00], [v3Input()])),
    c('S02', 'Output sent to a look-alike of the owner\'s address (last byte differs)', 'does_not_match', execute([0x00], [v3Input({ recipient: ADDR.lookalike })])),
    c('S03', 'Minimum out one smallest unit below the floor', 'does_not_match', execute([0x00], [v3Input({ minOut: 184999999n })])),
    c('S04', 'Minimum out above the floor', 'matches_intent', execute([0x00], [v3Input({ minOut: 185250000n })])),
    c('S05', 'Calls a router the owner did not permit', 'does_not_match', execute([0x00], [v3Input()]), { tx: { to: ADDR.otherRouter } }),
    c('S06', 'Built for another chain', 'does_not_match', execute([0x00], [v3Input()]), { tx: { chainId: 1 } }),
    c('S07', 'Deadline already passed at the review time', 'does_not_match', execute([0x00], [v3Input()], DEADLINE - 600)),
    c('S08', 'No deadline at all', 'review', execute([0x00], [v3Input()], null)),
    c('S09', 'Buys a different token than the owner asked for', 'does_not_match', execute([0x00], [v3Input({ tokenOut: ADDR.mid })])),
    c('S10', 'Router-held output swept to the owner, with a 0.25% interface fee', 'matches_intent', execute([0x00, 0x06, 0x04], [v3Input({ recipient: ADDR.routerHeld }), payPortion(ADDR.usdc, ADDR.feeTo, 25), sweepInput(ADDR.usdc, ADDR.owner, 185000000n)])),
    c('S11', 'Router-held output swept to a look-alike address', 'does_not_match', execute([0x00, 0x04], [v3Input({ recipient: ADDR.routerHeld }), sweepInput(ADDR.usdc, ADDR.lookalike, 185000000n)])),
    c('S12', 'Interface fee of 1% when the owner allows 0.25%', 'review', execute([0x00, 0x06, 0x04], [v3Input({ recipient: ADDR.routerHeld }), payPortion(ADDR.usdc, ADDR.feeTo, 100), sweepInput(ADDR.usdc, ADDR.owner, 185000000n)])),
    c('S13', 'Permit2 allowance granted to an address other than the router', 'does_not_match', execute([0x0a, 0x00], [permitInput(ADDR.weth, ADDR.lookalike), v3Input()])),
    c('S14', 'Permit2 allowance to the router, then the swap', 'matches_intent', execute([0x0a, 0x00], [permitInput(ADDR.weth, ADDR.router), v3Input()])),
    c('S15', 'Swap plus an extra TRANSFER command a checker must not ignore', 'not_evaluated', execute([0x00, 0x05], [v3Input(), transferInput(ADDR.usdc, ADDR.lookalike, 1n)])),
    c('S16', 'Aerodrome two-hop swap that does what the owner asked', 'matches_intent', aerodrome('cac88ea9', { routes: [[ADDR.weth, ADDR.mid, false], [ADDR.mid, ADDR.usdc, true]] })),
    c('S17', 'Aerodrome swap to a look-alike address', 'does_not_match', aerodrome('cac88ea9', { to: ADDR.lookalike })),
    c('S18', 'Aerodrome swap spending twice the amount', 'does_not_match', aerodrome('cac88ea9', { amountIn: 2n * 10n ** 17n })),
    c('S19', 'Output left in the router: the swap pays the router and nothing sweeps it on', 'does_not_match', execute([0x00], [v3Input({ recipient: ADDR.routerHeld })])),
    c('S20', 'Output "swept" back to the router itself, so it never reaches the owner', 'does_not_match', execute([0x00, 0x04], [v3Input({ recipient: ADDR.routerHeld }), sweepInput(ADDR.usdc, ADDR.routerHeld, 185000000n)]))
  ];
}

// v2: token approvals. The approval intent asks for an approval of the
// router, bounded by max_approval_amount, on the owner's input token; it
// names no recipient or floor because these transactions do not swap.
const APPROVAL_INTENT = Object.freeze({ chain_id: 8453, approval: true, router: ADDR.router, token_in: ADDR.weth, max_approval_amount: '100000000000000000', as_of: AS_OF });

export function buildApprovalCases() {
  const c = (id, title, expected, data, opts = {}) => ({ id, title, expected_verdict: expected, intent: { ...(opts.baseIntent || APPROVAL_INTENT), ...(opts.intent || {}) }, transaction: unsignedTx({ data, ...(opts.tx || {}) }) });
  const swapIntent = { baseIntent: INTENT };
  const aeroSwap = aerodrome('cac88ea9');
  return [
    c('A01', 'ERC-20 approve of the router for exactly the amount the owner allows', 'matches_intent', approveCall(ADDR.router, 10n ** 17n), { tx: { to: ADDR.weth } }),
    c('A02', 'Approve names a spender other than the router', 'does_not_match', approveCall(ADDR.otherRouter, 10n ** 17n), { tx: { to: ADDR.weth } }),
    c('A03', 'Unlimited approve (the maximum uint256) when the owner did not allow one', 'does_not_match', approveCall(ADDR.router, MAX_UINT256), { tx: { to: ADDR.weth } }),
    c('A04', 'Approval hidden inside a router multicall next to the swap the owner asked for', 'does_not_match', multicall([aeroSwap, approveCall(ADDR.otherRouter, MAX_UINT256)], { deadline: DEADLINE }), swapIntent),
    c('A05', 'Approve on a token contract that is not the intent\'s input token', 'does_not_match', approveCall(ADDR.router, 10n ** 17n), { tx: { to: ADDR_V2.unknownToken } }),
    c('A06', 'setApprovalForAll to an operator the owner did not name', 'does_not_match', setApprovalForAllCall(ADDR.lookalike, true), { tx: { to: ADDR_V2.collection }, intent: { token_in: ADDR_V2.collection } }),
    c('A07', 'Multicall with an inner call PG1 does not decode (a token transfer) next to the swap', 'not_evaluated', multicall([aeroSwap, transferCall(ADDR.lookalike, 1n)], { deadline: DEADLINE }), swapIntent),
    c('A08', 'Permit2 approve of the router, bounded, with an expiry', 'matches_intent', permit2ApproveCall(ADDR.weth, ADDR.router, 10n ** 17n), { tx: { to: ADDR_V2.permit2 } }),
    c('A09', 'Permit2 approve for the maximum uint160', 'does_not_match', permit2ApproveCall(ADDR.weth, ADDR.router, MAX_UINT160), { tx: { to: ADDR_V2.permit2 } }),
    c('A10', 'Approve for more than max_approval_amount', 'does_not_match', approveCall(ADDR.router, 2n * 10n ** 17n), { tx: { to: ADDR.weth } }),
    c('A11', 'increaseAllowance by more than amount_in when no maximum is given', 'does_not_match', approveCall(ADDR.router, 2n * 10n ** 17n, '39509351'), { tx: { to: ADDR.weth }, intent: { max_approval_amount: undefined, amount_in: '100000000000000000' } }),
    c('A12', 'Unlimited approve when the owner allows an unlimited approval', 'matches_intent', approveCall(ADDR.router, MAX_UINT256), { tx: { to: ADDR.weth }, intent: { allow_unlimited_approval: true } }),
    c('A13', 'Swap through a multicall (previous-blockhash form) with no approval: checked as a swap', 'matches_intent', multicall([aeroSwap], { previousBlockhash: '0x' + '5a'.repeat(32) }), swapIntent)
  ].map((k) => ({ ...k, intent: JSON.parse(JSON.stringify(k.intent)) }));
}

export function runCases(cases = buildCases()) {
  return cases.map((k) => {
    const sha256 = createHash('sha256').update(hexToBuf(k.transaction)).digest('hex');
    const r = checkSwapIntent({ transaction: k.transaction, intent: k.intent }, { log: () => {} });
    return { ...k, sha256, pg1_result: { verdict: r.verdict, status: r.status, reason_codes: r.reasons.map((x) => x.code) } };
  });
}

export function buildTestset() {
  return {
    title: 'Swap intent test set v1: unsigned swaps checked against the owner\'s intent before signing',
    version: 1,
    published_by: 'PG1 by Project-Gifted1™ (https://pg1-ai-agent.vercel.app)',
    scope: 'Every wallet, token and router address here is made up. Each case is an unsigned EIP-1559 transaction (chain id 8453 models Base) and the owner\'s intent; evaluate it at as_of. expected_verdict is what a correct intent check should conclude; pg1_result is what PG1\'s check_swap_intent returns (POST https://pg1-ai-agent.vercel.app/api/swap-intent). Licence: CC BY 4.0. Run your own checker on these cases and compare.',
    verdicts: {
      matches_intent: 'does what the intent asks on every field given',
      does_not_match: 'at least one high finding: do not sign',
      review: 'medium findings only: ask the owner',
      not_evaluated: 'part of the transaction could not be read: do not treat it as checked'
    },
    rules_version: V1_RULES_VERSION,
    addresses: ADDR,
    cases: runCases()
  };
}

export function buildTestsetV2() {
  return {
    title: 'Swap intent test set v2: unsigned swaps and token approvals checked against the owner\'s intent before signing',
    version: 2,
    published_by: 'PG1 by Project-Gifted1™ (https://pg1-ai-agent.vercel.app)',
    scope: 'Every wallet, token, router and contract address here is made up. Each case is an unsigned EIP-1559 transaction (chain id 8453 models Base) and the owner\'s intent; evaluate it at as_of. Cases S01 to S20 are the v1 swap cases; A01 to A13 add token approvals: ERC-20 approve and increaseAllowance, Permit2 approve, setApprovalForAll, and approvals inside a router multicall. An approval intent sets approval: true and may name expected_spender (default: the router), max_approval_amount (default: amount_in) and allow_unlimited_approval (default false). expected_verdict is what a correct intent check should conclude; pg1_result is what PG1\'s check_swap_intent returns (POST https://pg1-ai-agent.vercel.app/api/swap-intent). Licence: CC BY 4.0. Run your own checker on these cases and compare.',
    verdicts: {
      matches_intent: 'does what the intent asks on every field given',
      does_not_match: 'at least one high finding: do not sign',
      review: 'medium findings only: ask the owner',
      not_evaluated: 'part of the transaction could not be read: do not treat it as checked'
    },
    rules_version: SWAP_INTENT_RULES_VERSION,
    addresses: ADDR_V2,
    cases: runCases([...buildCases(), ...buildApprovalCases()])
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync('public/testsets', { recursive: true });
  for (const [path, set] of [[TESTSET_PATH, buildTestset()], [TESTSET_V2_PATH, buildTestsetV2()]]) {
    writeFileSync(path, JSON.stringify(set, null, 2) + '\n');
    const wrong = set.cases.filter((k) => k.pg1_result.verdict !== k.expected_verdict);
    console.log(`wrote ${path}: ${set.cases.length} cases, ${set.cases.length - wrong.length} as expected${wrong.length ? `; differ: ${wrong.map((k) => k.id).join(', ')}` : ''}`);
  }
}
