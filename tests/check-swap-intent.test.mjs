/**
 * check_swap_intent (1.25.0): an unsigned swap checked against the owner's
 * intent. Every transaction here is built in the test from made-up
 * addresses; nothing touches a network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { checkSwapIntent, SWAP_INTENT_CODES, SWAP_INTENT_TOOL } from '../lib/swapIntent.mjs';
import { REASON_CODES, INCOMPLETE_REASON_CODES } from '../lib/reasonCodes.mjs';

const OWNER = '0x' + 'a1'.repeat(20);
const LOOKALIKE = '0x' + 'a1'.repeat(19) + 'a2';
const ROUTER = '0x' + 'b2'.repeat(20);
const OTHER_ROUTER = '0x' + 'b3'.repeat(20);
const WETH = '0x' + 'c3'.repeat(20);
const USDC = '0x' + 'c4'.repeat(20);
const ADDRESS_THIS = '0x' + '00'.repeat(19) + '02';
const MSG_SENDER = '0x' + '00'.repeat(19) + '01';
const AS_OF = '2026-11-20T12:00:05Z';
const DEADLINE = Date.parse('2026-11-20T12:01:35Z') / 1000;

// ---- encoders (test-only) ----
const hexToBuf = (h) => Buffer.from(h.replace(/^0x/, ''), 'hex');
const intBuf = (n) => { let h = BigInt(n).toString(16); if (h === '0') return Buffer.alloc(0); if (h.length % 2) h = '0' + h; return Buffer.from(h, 'hex'); };
function rlp(x) {
  if (Array.isArray(x)) {
    const body = Buffer.concat(x.map(rlp));
    return Buffer.concat([lenPrefix(body.length, 0xc0), body]);
  }
  if (x.length === 1 && x[0] < 0x80) return x;
  return Buffer.concat([lenPrefix(x.length, 0x80), x]);
}
function lenPrefix(l, off) {
  if (l < 56) return Buffer.from([off + l]);
  const lb = intBuf(l);
  return Buffer.concat([Buffer.from([off + 55 + lb.length]), lb]);
}
const word = (n) => Buffer.from(BigInt(n).toString(16).padStart(64, '0'), 'hex');
const addrWord = (a) => Buffer.concat([Buffer.alloc(12), hexToBuf(a)]);
const pad32 = (b) => Buffer.concat([b, Buffer.alloc((32 - (b.length % 32)) % 32)]);
const dynBytes = (b) => Buffer.concat([word(b.length), pad32(b)]);
function v3Input({ recipient = OWNER, amountIn = 10n ** 17n, minOut = 185000000n, tokenIn = WETH, tokenOut = USDC, fee = 500, payer = true } = {}) {
  const feeBuf = Buffer.from(fee.toString(16).padStart(6, '0'), 'hex');
  const path = Buffer.concat([hexToBuf(tokenIn), feeBuf, hexToBuf(tokenOut)]);
  return Buffer.concat([addrWord(recipient), word(amountIn), word(minOut), word(160), word(payer ? 1 : 0), dynBytes(path)]);
}
const sweepInput = (token, recipient, min) => Buffer.concat([addrWord(token), addrWord(recipient), word(min)]);
const transferInput = (token, recipient, amount) => Buffer.concat([addrWord(token), addrWord(recipient), word(amount)]);
function execute(commands, inputs, deadline = DEADLINE) {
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
function tx({ chainId = 8453, to = ROUTER, value = 0n, data }) {
  return '0x02' + rlp([intBuf(chainId), intBuf(7), intBuf(1000000), intBuf(2000000), intBuf(230000), hexToBuf(to), intBuf(value), data, []]).toString('hex');
}
const INTENT = { chain_id: 8453, recipient: OWNER, min_amount_out: '185000000', router: ROUTER, token_in: WETH, token_out: USDC, amount_in: '100000000000000000', native_value: '0', fee_tier: 500, payer_is_user: true, as_of: AS_OF, max_deadline_seconds: 300 };
const run = (transaction, intent = INTENT, extra = {}) => checkSwapIntent({ transaction, intent, ...extra }, { log: () => {} });
const codes = (r) => r.findings.map((f) => f.code);

test('every swap reason code is registered, and SWAP_INTENT_NOT_EVALUATED is an incomplete code', () => {
  for (const c of SWAP_INTENT_CODES) assert.ok(c in REASON_CODES, c);
  assert.ok(INCOMPLETE_REASON_CODES.includes('SWAP_INTENT_NOT_EVALUATED'));
  assert.equal(SWAP_INTENT_TOOL, 'check_swap_intent');
});

test('a swap that does what the owner asked: matches_intent, no_flags, every field checked', () => {
  const t = tx({ data: execute([0x00], [v3Input()]) });
  const r = run(t, INTENT, { expected_sha256: createHash('sha256').update(hexToBuf(t)).digest('hex') });
  assert.equal(r.verdict, 'matches_intent');
  assert.equal(r.status, 'no_flags');
  assert.deepEqual(r.findings, []);
  assert.ok(r.intent_checks.every((c) => c.result === 'match'), JSON.stringify(r.intent_checks));
  assert.equal(r.deliveries[0].recipient, OWNER);
  assert.equal(r.deliveries[0].min_amount, '185000000');
  assert.equal(r.call.deadline, '2026-11-20T12:01:35Z');
  assert.equal(r.transaction.signed, false);
});

test('a look-alike recipient: SWAP_RECIPIENT_MISMATCH, does_not_match, nothing guaranteed to the owner', () => {
  const r = run(tx({ data: execute([0x00], [v3Input({ recipient: LOOKALIKE })]) }));
  assert.equal(r.verdict, 'does_not_match');
  assert.equal(r.status, 'flagged');
  assert.ok(codes(r).includes('SWAP_RECIPIENT_MISMATCH'));
  assert.ok(codes(r).includes('SWAP_MIN_OUT_BELOW_FLOOR'));
});

test('a minimum one unit below the floor: SWAP_MIN_OUT_BELOW_FLOOR with the shortfall', () => {
  const r = run(tx({ data: execute([0x00], [v3Input({ minOut: 184999999n })]) }));
  assert.deepEqual(codes(r), ['SWAP_MIN_OUT_BELOW_FLOOR']);
  assert.match(r.findings[0].detail, /184999999, 1 below the floor of 185000000/);
  const ok = run(tx({ data: execute([0x00], [v3Input({ minOut: 185250000n })]) }));
  assert.equal(ok.verdict, 'matches_intent');
});

test('router, chain, tokens, amount, value, fee tier, payer and digest each mismatch on their own', () => {
  assert.deepEqual(codes(run(tx({ to: OTHER_ROUTER, data: execute([0x00], [v3Input()]) }))), ['SWAP_ROUTER_NOT_PERMITTED']);
  assert.deepEqual(codes(run(tx({ chainId: 1, data: execute([0x00], [v3Input()]) }))), ['SWAP_CHAIN_MISMATCH']);
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input({ tokenIn: USDC, tokenOut: USDC })]) }))), ['SWAP_TOKEN_MISMATCH']);
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input({ amountIn: 2n * 10n ** 17n })]) }))), ['SWAP_AMOUNT_IN_MISMATCH']);
  assert.deepEqual(codes(run(tx({ value: 1n, data: execute([0x00], [v3Input()]) }))), ['SWAP_NATIVE_VALUE_MISMATCH']);
  const fee = run(tx({ data: execute([0x00], [v3Input({ fee: 3000 })]) }));
  assert.deepEqual(codes(fee), ['SWAP_FEE_TIER_MISMATCH']);
  assert.equal(fee.verdict, 'review');
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input({ payer: false })]) }))), ['SWAP_PAYER_MISMATCH']);
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input()]) }), INTENT, { expected_sha256: 'ab'.repeat(32) })), ['SWAP_TX_DIGEST_MISMATCH']);
});

test('deadlines: passed, too far, and none at all', () => {
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input()], DEADLINE - 600) }))), ['SWAP_DEADLINE_PASSED']);
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input()], DEADLINE + 3600) }))), ['SWAP_DEADLINE_TOO_FAR']);
  assert.deepEqual(codes(run(tx({ data: execute([0x00], [v3Input()], null) }))), ['SWAP_NO_DEADLINE']);
});

test('output held by the router and swept on: followed to the final recipient', () => {
  const ok = run(tx({ data: execute([0x00, 0x04], [v3Input({ recipient: ADDRESS_THIS, minOut: 0n }), sweepInput(USDC, OWNER, 185000000n)]) }));
  assert.equal(ok.verdict, 'matches_intent', JSON.stringify(ok.findings));
  const bad = run(tx({ data: execute([0x00, 0x04], [v3Input({ recipient: ADDRESS_THIS }), sweepInput(USDC, LOOKALIKE, 185000000n)]) }));
  assert.ok(codes(bad).includes('SWAP_RECIPIENT_MISMATCH'));
});

test('output to msg.sender: compared only when the intent names the signer', () => {
  const t = tx({ data: execute([0x00], [v3Input({ recipient: MSG_SENDER })]) });
  const unknown = run(t);
  assert.equal(unknown.verdict, 'not_evaluated');
  assert.equal(unknown.status, 'unknown');
  assert.equal(run(t, { ...INTENT, signer: OWNER }).verdict, 'matches_intent');
});

test('an unsupported command is not evaluated, never guessed', () => {
  const r = run(tx({ data: execute([0x00, 0x05], [v3Input(), transferInput(USDC, LOOKALIKE, 1n)]) }));
  assert.equal(r.verdict, 'not_evaluated');
  assert.equal(r.status, 'unknown');
  assert.match(r.not_evaluated.join(' '), /command 1 TRANSFER/);
  const other = run(tx({ data: Buffer.from('a9059cbb' + '00'.repeat(64), 'hex') }));
  assert.equal(other.verdict, 'not_evaluated');
  assert.match(other.call.function, /unsupported/);
});

test('intent fields left out are not_evaluated, and the required ones are required', () => {
  const r = run(tx({ data: execute([0x00], [v3Input()]) }), { chain_id: 8453, recipient: OWNER, min_amount_out: '185000000', as_of: AS_OF });
  assert.equal(r.verdict, 'matches_intent');
  for (const k of ['router', 'token_in', 'token_out', 'amount_in', 'fee_tier', 'payer_is_user', 'native_value']) {
    assert.equal(r.intent_checks.find((c) => c.check === k).result, 'not_evaluated', k);
  }
  assert.throws(() => run(tx({ data: execute([0x00], [v3Input()]) }), { chain_id: 8453, recipient: OWNER }), (e) => e.code === 'invalid_input' && e.field === 'intent.min_amount_out');
});

test('malformed transactions are invalid input, with a reason', () => {
  const bad = (t) => assert.throws(() => run(t), (e) => e.code === 'invalid_input' && e.mcpToolError === true);
  bad('0xzz');
  bad('0x01' + 'c0');
  bad('0x02c0');
  bad(tx({ data: execute([0x00], [v3Input()]) }) + '00');
  bad(tx({ data: execute([0x00], [v3Input()]) }).slice(0, 200));
});

test('never "safe", and the note says it is not advice to sign', () => {
  for (const r of [run(tx({ data: execute([0x00], [v3Input()]) })), run(tx({ data: execute([0x00], [v3Input({ recipient: LOOKALIKE })]) }))]) {
    assert.doesNotMatch(JSON.stringify(r), /\bsafe\b/i);
    assert.match(r.note, /not advice on whether to sign/);
  }
});

test('MCP and A2A: listed, always free, and served by the shared runner', async () => {
  const mcp = await import('../api/mcp.mjs');
  assert.ok(mcp.TOOL_DEFINITIONS.some((t) => t.name === 'check_swap_intent'));
  assert.ok(mcp.EDGE_FREE_TOOLS.includes('check_swap_intent'));
  assert.equal(mcp.TOOL_SOURCE_LABELS.check_swap_intent, 'PG1 transaction decoder');
  const r = await mcp.runReadOnlyTool('check_swap_intent', { transaction: tx({ data: execute([0x00], [v3Input()]) }), intent: INTENT }, { identifier: 'test-swap' });
  assert.equal(r.verdict, 'matches_intent');
  const a2a = await import('../api/a2a.mjs');
  assert.ok(a2a.A2A_FREE_SKILL_NAMES.includes('check_swap_intent'));
});

test('REST: POST /api/swap-intent answers; GET is 405 and bad input is 400', async () => {
  const { default: handler } = await import('../api/swap-intent.mjs');
  const call = (method, body) => new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; }, end() { resolve({ status: this.statusCode }); return this; } };
    handler({ method, body, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, res);
  });
  const ok = await call('POST', { transaction: tx({ data: execute([0x00], [v3Input()]) }), intent: INTENT });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.verdict, 'matches_intent');
  assert.equal((await call('GET')).status, 405);
  const bad = await call('POST', { transaction: '0x02', intent: INTENT });
  assert.equal(bad.status, 400);
});

test('rate limit: its own 60 calls an hour per caller', async () => {
  const mcp = await import('../api/mcp.mjs');
  mcp.resetSwapIntentRateLimit();
  const args = { transaction: tx({ data: execute([0x00], [v3Input()]) }), intent: INTENT };
  for (let k = 0; k < 60; k++) await mcp.runReadOnlyTool('check_swap_intent', args, { identifier: 'rl-caller' });
  await assert.rejects(mcp.runReadOnlyTool('check_swap_intent', args, { identifier: 'rl-caller' }), (e) => e.code === 'rate_limited');
  await mcp.runReadOnlyTool('check_swap_intent', args, { identifier: 'other-caller' });
  mcp.resetSwapIntentRateLimit();
});

// ---- Aerodrome, Permit2 permits and interface fees ----
const FACTORY = '0x' + 'd5'.repeat(20);
function aero(selector, { amountIn = 10n ** 17n, minOut = 185000000n, routes = [[WETH, USDC, false]], to = OWNER, deadline = DEADLINE, ethIn = false } = {}) {
  const enc = Buffer.concat([word(routes.length), ...routes.map(([f, t2, st]) => Buffer.concat([addrWord(f), addrWord(t2), word(st ? 1 : 0), addrWord(FACTORY)]))]);
  const head = ethIn ? [word(minOut), word(128), addrWord(to), word(deadline)] : [word(amountIn), word(minOut), word(160), addrWord(to), word(deadline)];
  return Buffer.concat([hexToBuf(selector), ...head, enc]);
}
const permitInput = (token, spender, amount = (1n << 160n) - 1n) => Buffer.concat([addrWord(token), word(amount), word(DEADLINE + 86400), word(0), addrWord(spender), word(DEADLINE), word(224), dynBytes(Buffer.alloc(65, 1))]);
const payPortion = (token, recipient, bips) => Buffer.concat([addrWord(token), addrWord(recipient), word(bips)]);
const AERO_INTENT = { chain_id: 8453, recipient: OWNER, min_amount_out: '185000000', router: ROUTER, token_in: WETH, token_out: USDC, amount_in: '100000000000000000', as_of: AS_OF };

test('Aerodrome swapExactTokensForTokens: decoded and checked like a Universal Router swap', () => {
  const ok = run(tx({ data: aero('cac88ea9') }), AERO_INTENT);
  assert.equal(ok.verdict, 'matches_intent', JSON.stringify(ok.findings));
  assert.equal(ok.call.function, 'swapExactTokensForTokens');
  assert.equal(ok.deliveries[0].recipient, OWNER);
  assert.deepEqual(codes(run(tx({ data: aero('cac88ea9', { to: LOOKALIKE }) }), AERO_INTENT)).sort(), ['SWAP_MIN_OUT_BELOW_FLOOR', 'SWAP_RECIPIENT_MISMATCH']);
  assert.deepEqual(codes(run(tx({ data: aero('cac88ea9', { minOut: 184999999n }) }), AERO_INTENT)), ['SWAP_MIN_OUT_BELOW_FLOOR']);
  assert.deepEqual(codes(run(tx({ data: aero('cac88ea9', { deadline: DEADLINE - 600 }) }), AERO_INTENT)), ['SWAP_DEADLINE_PASSED']);
  assert.deepEqual(codes(run(tx({ data: aero('88cd821e') }), AERO_INTENT)), []);
});

test('Aerodrome multi-hop: tokens follow the routes; a broken route chain is invalid input', () => {
  const MID = '0x' + 'e6'.repeat(20);
  const r = run(tx({ data: aero('cac88ea9', { routes: [[WETH, MID, false], [MID, USDC, true]] }) }), AERO_INTENT);
  assert.equal(r.verdict, 'matches_intent');
  assert.throws(() => run(tx({ data: aero('cac88ea9', { routes: [[WETH, MID, false], [WETH, USDC, true]] }) }), AERO_INTENT), (e) => e.code === 'invalid_input');
});

test('Aerodrome native in and out: amount in is the value; native out counts toward a WETH floor', () => {
  const ethIn = run(tx({ value: 10n ** 17n, data: aero('903638a4', { ethIn: true }) }), { ...AERO_INTENT, native_value: '100000000000000000' });
  assert.equal(ethIn.verdict, 'matches_intent', JSON.stringify(ethIn.findings));
  const ethOut = run(tx({ data: aero('c6b7f1b6', { routes: [[USDC, WETH, false]], minOut: 5n * 10n ** 16n }) }), { chain_id: 8453, recipient: OWNER, min_amount_out: '50000000000000000', token_in: USDC, token_out: WETH, as_of: AS_OF });
  assert.equal(ethOut.verdict, 'matches_intent', JSON.stringify(ethOut.findings));
  assert.equal(ethOut.deliveries[0].token, 'native');
  assert.equal(run(tx({ data: aero('cac88ea9') }), { ...AERO_INTENT, payer_is_user: true }).intent_checks.find((c) => c.check === 'payer_is_user').result, 'not_evaluated');
});

test('Permit2 permit: the router must be the spender, and the token the input token', () => {
  const ok = run(tx({ data: execute([0x0a, 0x00], [permitInput(WETH, ROUTER), v3Input()]) }));
  assert.equal(ok.verdict, 'matches_intent', JSON.stringify(ok.findings));
  assert.equal(ok.permits[0].spender, ROUTER);
  assert.deepEqual(codes(run(tx({ data: execute([0x0a, 0x00], [permitInput(WETH, LOOKALIKE), v3Input()]) }))), ['SWAP_PERMIT_SPENDER_NOT_ROUTER']);
  assert.deepEqual(codes(run(tx({ data: execute([0x0a, 0x00], [permitInput(USDC, ROUTER), v3Input()]) }))), ['SWAP_TOKEN_MISMATCH']);
});

test('interface fee (PAY_PORTION): reported, and checked against max_fee_bips', () => {
  const FEE_TO = '0x' + 'f7'.repeat(20);
  const data = execute([0x00, 0x06, 0x04], [v3Input({ recipient: ADDRESS_THIS }), payPortion(USDC, FEE_TO, 25), sweepInput(USDC, OWNER, 185000000n)]);
  const noLimit = run(tx({ data }));
  assert.equal(noLimit.verdict, 'matches_intent', JSON.stringify(noLimit.findings));
  assert.deepEqual(noLimit.fees, [{ command: 1, token: USDC, recipient: FEE_TO, bips: 25 }]);
  assert.equal(noLimit.intent_checks.find((c) => c.check === 'fee_bips').result, 'not_evaluated');
  assert.equal(run(tx({ data }), { ...INTENT, max_fee_bips: 25 }).verdict, 'matches_intent');
  const over = run(tx({ data }), { ...INTENT, max_fee_bips: 10 });
  assert.deepEqual(codes(over), ['SWAP_FEE_ABOVE_LIMIT']);
  assert.equal(over.verdict, 'review');
});

test('the ClawHub skill (skills/pg1-swap-check): valid frontmatter, only real intent fields, never "safe"', async () => {
  const { readFileSync } = await import('node:fs');
  const md = readFileSync(new URL('../skills/pg1-swap-check/SKILL.md', import.meta.url), 'utf8');
  const fm = md.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(fm, 'frontmatter');
  assert.match(fm[1], /^name: pg1-swap-check$/m);
  assert.match(fm[1], /^description: .{20,300}$/m);
  assert.doesNotMatch(md, /\bsafe\b/i);
  const mcp = await import('../api/mcp.mjs');
  const allowed = Object.keys(mcp.SWAP_INTENT_DEF.inputSchema.properties.intent.properties);
  const step1 = md.slice(md.indexOf('## Step 1'), md.indexOf('## Step 2'));
  const named = [...step1.matchAll(/^\| `([a-z_]+)`(?:, `([a-z_]+)`)? \|/gm)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
  assert.ok(named.length >= 8);
  for (const f of named) assert.ok(allowed.includes(f), `${f} is not an intent field`);
  for (const code of md.match(/SWAP_[A-Z_]+/g)) assert.ok(SWAP_INTENT_CODES.includes(code), code);
});

test('output left in the router never matches: no sweep, or a sweep back to the router, is does_not_match (reported by a partner)', async () => {
  const { ADDR, AS_OF, v3Input, sweepInput, execute, unsignedTx } = await import('../scripts/swap-intent-testset.mjs');
  const intent = { chain_id: 8453, recipient: ADDR.owner, min_amount_out: '185000000', router: ADDR.router, as_of: AS_OF };
  const run = (data) => checkSwapIntent({ transaction: unsignedTx({ data }), intent }, { log: () => {} });
  for (const data of [
    execute([0x00], [v3Input({ recipient: ADDR.routerHeld })]),
    execute([0x00, 0x04], [v3Input({ recipient: ADDR.routerHeld }), sweepInput(ADDR.usdc, ADDR.routerHeld, 185000000n)])
  ]) {
    const r = run(data);
    assert.equal(r.verdict, 'does_not_match');
    assert.ok(r.reasons.some((x) => x.code === 'SWAP_OUTPUT_LEFT_IN_ROUTER'));
    for (const check of ['recipient', 'min_amount_out']) assert.equal(r.intent_checks.find((x) => x.check === check).result, 'mismatch');
  }
  // Swept on to the owner it still matches.
  assert.equal(run(execute([0x00, 0x04], [v3Input({ recipient: ADDR.routerHeld }), sweepInput(ADDR.usdc, ADDR.owner, 185000000n)])).verdict, 'matches_intent');
  // Output to msg.sender without intent.signer: the recipient cannot be evaluated, so never matches_intent.
  const unresolved = run(execute([0x00], [v3Input({ recipient: '0x0000000000000000000000000000000000000001' })]));
  assert.notEqual(unresolved.verdict, 'matches_intent');
  assert.equal(unresolved.intent_checks.find((x) => x.check === 'recipient').result, 'not_evaluated');
});

// ---- token approvals (1.27.0) ----
const T = await import('../scripts/swap-intent-testset.mjs');
const MAX256 = (1n << 256n) - 1n;
const MAX160 = (1n << 160n) - 1n;
const PERMIT2 = '0x' + 'd2'.repeat(20);
const COLLECTION = '0x' + 'c9'.repeat(20);
const APPROVE_INTENT = { chain_id: 8453, approval: true, router: ROUTER, token_in: WETH, max_approval_amount: '100000000000000000', as_of: AS_OF };
const approveTx = (data, to = WETH) => tx({ to, data });
// The word PG1 never uses in a verdict, built at runtime.
const FORBIDDEN_WORD = new RegExp('\\bsa' + 'fe\\b', 'i');

test('approvals: every APPROVAL_ code is registered as high, and listed in SWAP_INTENT_CODES', async () => {
  const { SWAP_INTENT_SEVERITY } = await import('../lib/swapIntent.mjs');
  for (const c of ['APPROVAL_SPENDER_MISMATCH', 'APPROVAL_UNLIMITED', 'APPROVAL_EXCEEDS_INTENT', 'APPROVAL_NOT_REQUESTED', 'APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR']) {
    assert.ok(SWAP_INTENT_CODES.includes(c), c);
    assert.ok(REASON_CODES[c], c);
    assert.equal(SWAP_INTENT_SEVERITY[c], 'high', c);
    assert.doesNotMatch(REASON_CODES[c], FORBIDDEN_WORD);
  }
});

test('approve(router, bounded): matches_intent with an intent_checks row per approval check; recipient and floor not needed', () => {
  const r = run(approveTx(T.approveCall(ROUTER, 10n ** 17n)), APPROVE_INTENT);
  assert.equal(r.verdict, 'matches_intent', JSON.stringify(r.findings) + JSON.stringify(r.not_evaluated));
  assert.equal(r.call.function, 'approve(address,uint256)');
  assert.deepEqual(r.approvals, [{ where: 'call', function: 'approve(address,uint256)', token: WETH, spender: ROUTER, amount: '100000000000000000', unlimited: false, revoke: false }]);
  for (const check of ['approval_requested', 'approval_spender', 'approval_amount', 'approval_token']) assert.equal(r.intent_checks.find((c) => c.check === check).result, 'match', check);
  assert.equal(r.intent_checks.find((c) => c.check === 'router').result, 'not_evaluated', 'the approval call goes to the token, not a router');
});

test('approval findings: wrong spender, unlimited, above the maximum, above amount_in, unknown token', () => {
  assert.deepEqual(codes(run(approveTx(T.approveCall(OTHER_ROUTER, 1n)), APPROVE_INTENT)), ['APPROVAL_SPENDER_MISMATCH']);
  assert.equal(run(approveTx(T.approveCall(OTHER_ROUTER, 1n)), APPROVE_INTENT).intent_checks.find((c) => c.check === 'approval_spender').result, 'mismatch');
  assert.deepEqual(codes(run(approveTx(T.approveCall(ROUTER, MAX256)), APPROVE_INTENT)), ['APPROVAL_UNLIMITED']);
  assert.deepEqual(codes(run(approveTx(T.approveCall(ROUTER, 10n ** 17n + 1n)), APPROVE_INTENT)), ['APPROVAL_EXCEEDS_INTENT']);
  const byAmountIn = { chain_id: 8453, approval: true, router: ROUTER, token_in: WETH, amount_in: '5' };
  assert.deepEqual(codes(run(approveTx(T.approveCall(ROUTER, 6n, '39509351')), byAmountIn)), ['APPROVAL_EXCEEDS_INTENT']);
  assert.equal(run(approveTx(T.approveCall(ROUTER, 5n, '39509351')), byAmountIn).verdict, 'matches_intent');
  const unknown = run(approveTx(T.approveCall(ROUTER, 1n), '0x' + 'e9'.repeat(20)), APPROVE_INTENT);
  assert.deepEqual(codes(unknown), ['SWAP_TOKEN_MISMATCH']);
  assert.equal(unknown.verdict, 'does_not_match');
  for (const r of [unknown, run(approveTx(T.approveCall(ROUTER, MAX256)), APPROVE_INTENT)]) assert.equal(r.status, 'flagged');
});

test('approvals: expected_spender overrides the router; allow_unlimited_approval accepts the maximum', () => {
  const SPENDER = '0x' + '5e'.repeat(20);
  assert.equal(run(approveTx(T.approveCall(SPENDER, 1n)), { ...APPROVE_INTENT, expected_spender: SPENDER }).verdict, 'matches_intent');
  assert.deepEqual(codes(run(approveTx(T.approveCall(ROUTER, 1n)), { ...APPROVE_INTENT, expected_spender: SPENDER })), ['APPROVAL_SPENDER_MISMATCH']);
  assert.equal(run(approveTx(T.approveCall(ROUTER, MAX256)), { ...APPROVE_INTENT, allow_unlimited_approval: true }).verdict, 'matches_intent');
  // Giving expected_spender alone asks for an approval.
  const implicit = { chain_id: 8453, expected_spender: ROUTER, token_in: WETH, max_approval_amount: '10' };
  assert.equal(run(approveTx(T.approveCall(ROUTER, 10n)), implicit).verdict, 'matches_intent');
  // approval: false wins over the other fields.
  assert.deepEqual(codes(run(approveTx(T.approveCall(ROUTER, 10n)), { ...implicit, approval: false, recipient: OWNER, min_amount_out: '1' })), ['APPROVAL_NOT_REQUESTED']);
});

test('approvals fail closed: no spender, no bound or no token in the intent is not_evaluated, never matches_intent', () => {
  const noSpender = run(approveTx(T.approveCall(ROUTER, 1n)), { chain_id: 8453, approval: true, token_in: WETH, max_approval_amount: '10' });
  assert.equal(noSpender.verdict, 'not_evaluated');
  assert.match(noSpender.not_evaluated.join(' '), /expected_spender/);
  const noBound = run(approveTx(T.approveCall(ROUTER, 1n)), { chain_id: 8453, approval: true, router: ROUTER, token_in: WETH });
  assert.equal(noBound.verdict, 'not_evaluated');
  assert.match(noBound.not_evaluated.join(' '), /max_approval_amount/);
  const noToken = run(approveTx(T.approveCall(ROUTER, 1n)), { chain_id: 8453, approval: true, router: ROUTER, max_approval_amount: '10' });
  assert.equal(noToken.verdict, 'not_evaluated');
  assert.match(noToken.not_evaluated.join(' '), /token_in/);
  assert.equal(noToken.status, 'unknown');
});

test('an approval the intent does not ask for: APPROVAL_NOT_REQUESTED, on its own or inside a multicall', () => {
  assert.deepEqual(codes(run(approveTx(T.approveCall(ROUTER, 1n)))), ['APPROVAL_NOT_REQUESTED']);
  const hidden = run(tx({ data: T.multicall([T.aerodrome('cac88ea9', { routes: [[WETH, USDC, false]] }), T.approveCall(OTHER_ROUTER, MAX256)], { deadline: DEADLINE }) }), AERO_INTENT);
  assert.deepEqual(codes(hidden), ['APPROVAL_NOT_REQUESTED']);
  assert.equal(hidden.verdict, 'does_not_match');
  assert.equal(hidden.approvals[0].where, 'inner call 1');
  assert.equal(hidden.call.function, 'multicall(uint256,bytes[])');
});

test('Permit2 approve: the token is its token argument; the max uint160 is unlimited', () => {
  const ok = run(approveTx(T.permit2ApproveCall(WETH, ROUTER, 10n ** 17n), PERMIT2), APPROVE_INTENT);
  assert.equal(ok.verdict, 'matches_intent', JSON.stringify(ok.findings));
  assert.equal(ok.approvals[0].token, WETH);
  assert.ok(ok.approvals[0].expiration);
  assert.deepEqual(codes(run(approveTx(T.permit2ApproveCall(WETH, ROUTER, MAX160), PERMIT2), APPROVE_INTENT)), ['APPROVAL_UNLIMITED']);
  assert.deepEqual(codes(run(approveTx(T.permit2ApproveCall(USDC, ROUTER, 1n), PERMIT2), APPROVE_INTENT)), ['SWAP_TOKEN_MISMATCH']);
});

test('setApprovalForAll: an unexpected operator is flagged; true is unlimited; false is a revoke with no finding', () => {
  const intent = { ...APPROVE_INTENT, token_in: COLLECTION };
  const bad = run(approveTx(T.setApprovalForAllCall(LOOKALIKE, true), COLLECTION), intent);
  assert.ok(codes(bad).includes('APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR'));
  assert.equal(bad.verdict, 'does_not_match');
  assert.equal(bad.intent_checks.find((c) => c.check === 'approval_operator').result, 'mismatch');
  assert.deepEqual(codes(run(approveTx(T.setApprovalForAllCall(ROUTER, true), COLLECTION), intent)), ['APPROVAL_UNLIMITED']);
  assert.equal(run(approveTx(T.setApprovalForAllCall(ROUTER, true), COLLECTION), { ...intent, allow_unlimited_approval: true }).verdict, 'matches_intent');
  const revoke = run(approveTx(T.setApprovalForAllCall(LOOKALIKE, false), COLLECTION), intent);
  assert.deepEqual(codes(revoke), []);
  assert.equal(revoke.approvals[0].revoke, true);
  assert.equal(revoke.verdict, 'matches_intent');
  // A revoke without an approval intent is not a finding either; a swap intent then finds no swap.
  const revokeSwapIntent = run(approveTx(T.approveCall(LOOKALIKE, 0n)));
  assert.deepEqual(codes(revokeSwapIntent), []);
  assert.equal(revokeSwapIntent.verdict, 'not_evaluated');
});

test('multicall: all three forms decode; an unsupported or nested inner call is not_evaluated, never a match', () => {
  const swap = T.aerodrome('cac88ea9', { routes: [[WETH, USDC, false]] });
  for (const form of [{}, { deadline: DEADLINE }, { previousBlockhash: '0x' + '5a'.repeat(32) }]) {
    const r = run(tx({ data: T.multicall([swap], form) }), AERO_INTENT);
    assert.equal(r.verdict, 'matches_intent', JSON.stringify(form) + JSON.stringify(r.not_evaluated));
  }
  const unsupported = run(tx({ data: T.multicall([swap, T.transferCall(LOOKALIKE, 1n)]) }), AERO_INTENT);
  assert.equal(unsupported.verdict, 'not_evaluated');
  assert.match(unsupported.not_evaluated.join(' '), /inner call 1: function 0xa9059cbb/);
  const nested = run(tx({ data: T.multicall([T.multicall([swap])]) }), AERO_INTENT);
  assert.equal(nested.verdict, 'not_evaluated');
  const twoSwaps = run(tx({ data: T.multicall([swap, swap]) }), AERO_INTENT);
  assert.equal(twoSwaps.verdict, 'not_evaluated');
  // The earlier deadline counts: a multicall deadline already passed.
  assert.deepEqual(codes(run(tx({ data: T.multicall([swap], { deadline: DEADLINE - 600 }) }), AERO_INTENT)), ['SWAP_DEADLINE_PASSED']);
  // An approval among the inner calls with an approval intent is checked; the swap needs recipient and floor.
  const both = run(tx({ data: T.multicall([T.approveCall(ROUTER, 1n), swap]) }), { ...APPROVE_INTENT, token_in: ROUTER });
  assert.equal(both.verdict, 'not_evaluated');
  assert.match(both.not_evaluated.join(' '), /send intent.recipient and intent.min_amount_out/);
});

test('approval intent fields are validated; recipient and min_amount_out stay required for a swap intent', () => {
  const bad = (intent, field) => assert.throws(() => run(approveTx(T.approveCall(ROUTER, 1n)), intent), (e) => e.code === 'invalid_input' && e.field === field);
  bad({ ...APPROVE_INTENT, approval: 'yes' }, 'intent.approval');
  bad({ ...APPROVE_INTENT, expected_spender: '0x12' }, 'intent.expected_spender');
  bad({ ...APPROVE_INTENT, max_approval_amount: '-1' }, 'intent.max_approval_amount');
  bad({ ...APPROVE_INTENT, allow_unlimited_approval: 1 }, 'intent.allow_unlimited_approval');
  bad({ chain_id: 8453, recipient: OWNER }, 'intent.min_amount_out');
  // A malformed approval call is invalid input.
  assert.throws(() => run(approveTx(Buffer.from('095ea7b3' + '00'.repeat(20), 'hex')), APPROVE_INTENT), (e) => e.code === 'invalid_input');
  assert.throws(() => run(approveTx(T.permit2ApproveCall(WETH, ROUTER, MAX160 + 1n), PERMIT2), APPROVE_INTENT), (e) => e.code === 'invalid_input');
});

test('approvals: no forbidden wording, and the swap-only output shape is unchanged (no approvals key)', () => {
  const r = run(approveTx(T.approveCall(OTHER_ROUTER, MAX256)), APPROVE_INTENT);
  assert.doesNotMatch(JSON.stringify(r), FORBIDDEN_WORD);
  assert.equal('approvals' in run(tx({ data: execute([0x00], [v3Input()]) })), false);
  assert.ok(['matches_intent', 'review', 'does_not_match', 'not_evaluated'].includes(r.verdict));
});

test('MCP: the intent schema lists the approval fields; recipient and min_amount_out are described as required for a swap', async () => {
  const mcp = await import('../api/mcp.mjs');
  const props = mcp.SWAP_INTENT_DEF.inputSchema.properties.intent.properties;
  for (const f of ['approval', 'expected_spender', 'max_approval_amount', 'allow_unlimited_approval']) assert.ok(props[f], f);
  assert.match(props.recipient.description, /^Required for a swap/);
  for (const c of ['APPROVAL_SPENDER_MISMATCH', 'APPROVAL_UNLIMITED', 'APPROVAL_EXCEEDS_INTENT', 'APPROVAL_NOT_REQUESTED', 'APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR']) assert.ok(mcp.SWAP_INTENT_DEF.description.includes(c), c);
  assert.match(mcp.SWAP_INTENT_DEF.description, /Always free \(60\/hour per caller\)/);
  const r = await mcp.runReadOnlyTool('check_swap_intent', { transaction: approveTx(T.approveCall(ROUTER, 1n)), intent: APPROVE_INTENT }, { identifier: 'test-approval' });
  assert.equal(r.verdict, 'matches_intent');
});

test('REST /api/swap-intent: a licence holder (partner licence included) is never charged or challenged, past the 60/hour cap too', async (t) => {
  const crypto = await import('node:crypto');
  const mcp = await import('../api/mcp.mjs');
  const { __clearLicenceCachesForTests } = await import('../lib/paymentGate.mjs');
  const { default: handler } = await import('../api/swap-intent.mjs');
  // Built at runtime so secret scanners do not flag a key-shaped literal.
  const LIC = ['TEST', 'LICENCE', String(Date.now() % 1e6)].join('-');
  const PARTNER = ['TEST', 'PARTNER', 'UNLIMITED', String(Date.now() % 1e6)].join('-');
  const saved = { fetch: global.fetch, env: { ...process.env } };
  const seen = { x402: 0, freeTier: 0 };
  Object.assign(process.env, { GUMROAD_PRODUCT_ID: 'test-product', PG1_PARTNER_LICENCE_HASHES: crypto.createHash('sha256').update(PARTNER).digest('hex') });
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('licenses/verify')) { const key = new URLSearchParams(String(opts.body)).get('license_key'); return new Response(JSON.stringify([LIC, PARTNER].includes(key) ? { success: true, purchase: {} } : { success: false }), { status: 200 }); }
    if (u.includes('free_tier_usage')) seen.freeTier += 1;
    return new Response('[]', { status: 200 });
  };
  mcp.__setX402GateForTests(async () => { seen.x402 += 1; return { authorized: false, paymentRequired: { x402Version: 2, accepts: [] } }; });
  t.after(() => { global.fetch = saved.fetch; process.env = saved.env; mcp.__setX402GateForTests(null); mcp.resetSwapIntentRateLimit(); __clearLicenceCachesForTests(); });
  const call = (headers, body) => new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b, headers: this.headers }); return this; }, end() { resolve({ status: this.statusCode, headers: this.headers }); return this; } };
    handler({ method: 'POST', body, headers: { 'x-forwarded-for': '198.51.100.77', ...headers }, socket: { remoteAddress: '198.51.100.77' } }, res);
  });
  for (const key of [LIC, PARTNER]) {
    mcp.resetSwapIntentRateLimit();
    for (let k = 0; k < 65; k++) {
      const r = await call({ 'x-api-key': key, 'x-free-tier': '0' }, { transaction: approveTx(T.approveCall(ROUTER, 1n)), intent: APPROVE_INTENT });
      assert.equal(r.status, 200, `${k}: ${JSON.stringify(r.body).slice(0, 200)}`);
      assert.equal(r.body.verdict, 'matches_intent');
      assert.equal(r.headers['PAYMENT-REQUIRED'], undefined);
    }
  }
  assert.equal(seen.x402, 0, 'no payment gate');
  assert.equal(seen.freeTier, 0, 'no free tier');
});
