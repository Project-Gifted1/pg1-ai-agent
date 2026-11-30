/**
 * check_crypto_usage (1.26.0): weak or outdated cryptography in source
 * files. Every snippet is made up for the test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCryptoUsage, CRYPTO_USAGE_CODES, CRYPTO_USAGE_SEVERITY, languageOf, maskExcerpt } from '../lib/cryptoUsage.mjs';
import { REASON_CODES, INFORMATIONAL_REASON_CODES } from '../lib/reasonCodes.mjs';

const run = (files) => checkCryptoUsage({ files }, { log: () => {} });
const codesIn = (r) => r.findings.map((f) => f.code);
const one = (path, text) => codesIn(run([{ path, text }]));

test('every code is registered; only the post-quantum note is informational', () => {
  for (const c of CRYPTO_USAGE_CODES) assert.ok(c in REASON_CODES, c);
  assert.ok(INFORMATIONAL_REASON_CODES.includes('CRYPTO_QUANTUM_VULNERABLE'));
  for (const c of CRYPTO_USAGE_CODES.filter((x) => x !== 'CRYPTO_QUANTUM_VULNERABLE')) assert.ok(!INFORMATIONAL_REASON_CODES.includes(c), c);
  assert.equal(CRYPTO_USAGE_SEVERITY.CRYPTO_QUANTUM_VULNERABLE, 'info');
});

test('TLS verification turned off, across languages', () => {
  assert.deepEqual(one('a.js', 'new https.Agent({ rejectUnauthorized: false })'), ['CRYPTO_TLS_VERIFY_DISABLED']);
  assert.deepEqual(one('a.py', 'requests.get(url, verify=False)'), ['CRYPTO_TLS_VERIFY_DISABLED']);
  assert.deepEqual(one('a.go', 'cfg := &tls.Config{InsecureSkipVerify: true}'), ['CRYPTO_TLS_VERIFY_DISABLED']);
  assert.deepEqual(one('run.sh', 'curl -k https://example.test/install.sh'), ['CRYPTO_TLS_VERIFY_DISABLED']);
  assert.deepEqual(one('a.js', 'new https.Agent({ rejectUnauthorized: true })'), []);
});

test('weak ciphers, ECB (including Java "AES"), short RSA keys', () => {
  assert.deepEqual(one('a.js', "crypto.createCipheriv('des-ede3-cbc', k, iv)"), ['CRYPTO_WEAK_CIPHER']);
  assert.deepEqual(one('a.py', 'c = ARC4.new(key)'), ['CRYPTO_WEAK_CIPHER']);
  assert.deepEqual(one('a.js', "crypto.createCipheriv('aes-128-ecb', k, null)"), ['CRYPTO_ECB_MODE']);
  assert.deepEqual(one('A.java', 'Cipher c = Cipher.getInstance("AES");'), ['CRYPTO_ECB_MODE']);
  assert.deepEqual(one('A.java', 'Cipher c = Cipher.getInstance("AES/GCM/NoPadding");'), []);
  assert.deepEqual(one('a.js', "generateKeyPairSync('rsa', { modulusLength: 1024 })").sort(), ['CRYPTO_QUANTUM_VULNERABLE', 'CRYPTO_SHORT_RSA_KEY']);
  assert.deepEqual(one('a.js', "generateKeyPairSync('rsa', { modulusLength: 4096 })"), ['CRYPTO_QUANTUM_VULNERABLE']);
});

test('weak hashes: MD5/SHA-1 for review, a fast hash of a password is high', () => {
  assert.deepEqual(one('a.js', "crypto.createHash('md5').update(buf)"), ['CRYPTO_WEAK_HASH']);
  assert.deepEqual(one('a.py', 'hashlib.sha1(data).hexdigest()'), ['CRYPTO_WEAK_HASH']);
  assert.deepEqual(one('a.js', "crypto.createHash('sha256').update(user_password)"), ['CRYPTO_WEAK_PASSWORD_HASH']);
  assert.deepEqual(one('a.js', "crypto.createHash('md5').update(password)"), ['CRYPTO_WEAK_PASSWORD_HASH']);
  assert.deepEqual(one('a.js', "crypto.createHash('sha256').update(buf)"), []);
  assert.deepEqual(one('a.py', 'hashed = bcrypt.hashpw(password, bcrypt.gensalt())'), []);
});

test('secrets in code: literals and PEM keys, but not names, env lookups or placeholders', () => {
  // Fake test values are assembled at run time so secret scanners don't flag this file.
  const fakeLive = ['sk', 'live', '9f8e7d6c5b4a3f2e1d'].join('_');
  const fakeAes = ['q8Zp', '2LmN', '4vXy', '7KrT'].join('');
  const pem = (edge) => `-----${edge} RSA ${'PRIV' + 'ATE'} KEY-----`;
  assert.deepEqual(one('a.js', `const API_SECRET = '${fakeLive}';`), ['CRYPTO_HARDCODED_KEY']);
  assert.deepEqual(one('a.py', `aes_key = '${fakeAes}'`), ['CRYPTO_HARDCODED_KEY']);
  assert.deepEqual(one('a.js', 'const apiKey = process.env.API_KEY;'), []);
  assert.deepEqual(one('a.js', "const SECRET_NAME = 'PG1_FILM_SECRETS_TOKEN';"), []);
  assert.deepEqual(one('a.js', "const password = 'your-password-here';"), []);
  assert.deepEqual(one('keys/dev.pem', `${pem('BEGIN')}\nMIIE...\n${pem('END')}`), ['CRYPTO_PRIVATE_KEY_IN_CODE']);
});

test('static IVs, insecure random for secrets, old TLS, JWT without verification', () => {
  assert.deepEqual(one('a.js', 'const iv = Buffer.alloc(16);'), ['CRYPTO_STATIC_IV']);
  assert.deepEqual(one('a.js', 'const token = Math.random().toString(36);'), ['CRYPTO_INSECURE_RANDOM']);
  assert.deepEqual(one('a.py', 'session_token = random.random()'), ['CRYPTO_INSECURE_RANDOM']);
  assert.deepEqual(one('a.js', 'const pick = Math.random();'), []);
  assert.deepEqual(one('a.py', 'ctx = ssl.SSLContext(ssl.PROTOCOL_TLSv1)'), ['CRYPTO_OLD_TLS_VERSION']);
  assert.deepEqual(one('a.go', 'MinVersion: tls.VersionTLS10,'), ['CRYPTO_OLD_TLS_VERSION']);
  assert.deepEqual(one('a.py', "jwt.decode(t, options={'verify_signature': False})"), ['CRYPTO_JWT_NO_VERIFY']);
  assert.deepEqual(one('a.js', "jwt.verify(t, key, { algorithms: ['none'] })"), ['CRYPTO_JWT_NO_VERIFY']);
});

test('comments, prose and unknown file types are not read as code', () => {
  assert.deepEqual(one('a.js', '// never use rejectUnauthorized: false'), []);
  assert.deepEqual(one('a.py', '# hashlib.md5 is fine for cache keys'), []);
  assert.deepEqual(one('README.md', 'Never use MD5 or rejectUnauthorized: false.'), []);
  assert.equal(languageOf('src/app.ts'), 'js');
  assert.equal(languageOf('Dockerfile'), 'sh');
  assert.equal(languageOf('notes.md'), null);
});

test('verdicts and status: high -> weak_crypto_found/flagged, medium -> review, info alone -> no_findings/no_flags', () => {
  const high = run([{ path: 'a.js', text: "crypto.createCipheriv('rc4', k, '')" }]);
  assert.equal(high.verdict, 'weak_crypto_found');
  assert.equal(high.status, 'flagged');
  const med = run([{ path: 'a.js', text: "crypto.createHash('md5').update(buf)" }]);
  assert.equal(med.verdict, 'review');
  assert.equal(med.status, 'flagged');
  const info = run([{ path: 'a.js', text: "crypto.generateKeyPairSync('ed25519')" }]);
  assert.equal(info.verdict, 'no_findings');
  assert.equal(info.status, 'no_flags');
  assert.match(info.summary, /post-quantum/);
  const clean = run([{ path: 'a.js', text: "const c = crypto.createCipheriv('aes-256-gcm', key, crypto.randomBytes(12));" }]);
  assert.equal(clean.verdict, 'no_findings');
  assert.deepEqual(clean.findings, []);
});

test('every finding carries a line, a fix and a masked excerpt; never "safe"', () => {
  const fakeLive = ['sk', 'live', '9f8e7d6c5b4a3f2e1d'].join('_');
  const r = run([{ path: 'a.js', text: `\n\nconst API_SECRET = '${fakeLive}';\n` + "crypto.createCipheriv('des-ede3-cbc', k, iv);" }]);
  const key = r.findings.find((f) => f.code === 'CRYPTO_HARDCODED_KEY');
  assert.equal(key.line, 3);
  assert.doesNotMatch(key.excerpt, /9f8e7d6c/);
  assert.match(key.fix, /secret store/);
  assert.match(r.findings.find((f) => f.code === 'CRYPTO_WEAK_CIPHER').excerpt, /des-ede3-cbc/);
  assert.doesNotMatch(JSON.stringify(r), /\bsafe\b/i);
  assert.equal(maskExcerpt("x = 'abc'"), "x = 'abc'");
});

test('input limits: bad shapes are invalid input; an oversized file is listed as not inspected', () => {
  assert.throws(() => checkCryptoUsage({}, { log: () => {} }), (e) => e.code === 'invalid_input');
  assert.throws(() => checkCryptoUsage({ files: [{ path: '../x.js', text: '' }] }, { log: () => {} }), (e) => e.code === 'invalid_input');
  assert.throws(() => checkCryptoUsage({ files: [{ path: 'a.js', text: 1 }] }, { log: () => {} }), (e) => e.code === 'invalid_input');
  const big = run([{ path: 'big.js', text: 'x'.repeat(70 * 1024) }, { path: 'a.js', text: '' }]);
  assert.deepEqual(big.not_inspected, ['big.js (over 64 KB)']);
});

test('MCP, A2A and REST: listed, always free, its own 60/hour limit', async () => {
  const mcp = await import('../api/mcp.mjs');
  assert.ok(mcp.TOOL_DEFINITIONS.some((t) => t.name === 'check_crypto_usage'));
  assert.ok(mcp.EDGE_FREE_TOOLS.includes('check_crypto_usage'));
  assert.equal(mcp.TOOL_SOURCE_LABELS.check_crypto_usage, 'PG1 crypto rules');
  const a2a = await import('../api/a2a.mjs');
  assert.ok(a2a.A2A_FREE_SKILL_NAMES.includes('check_crypto_usage'));
  mcp.resetCryptoUsageRateLimit();
  const args = { files: [{ path: 'a.js', text: "crypto.createCipheriv('rc4', k, '')" }] };
  for (let k = 0; k < 60; k++) await mcp.runReadOnlyTool('check_crypto_usage', args, { identifier: 'rl-crypto' });
  await assert.rejects(mcp.runReadOnlyTool('check_crypto_usage', args, { identifier: 'rl-crypto' }), (e) => e.code === 'rate_limited');
  mcp.resetCryptoUsageRateLimit();
  const { default: handler } = await import('../api/crypto-usage.mjs');
  const call = (method, body) => new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; }, end() { resolve({ status: this.statusCode }); return this; } };
    handler({ method, body, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, res);
  });
  const ok = await call('POST', args);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.verdict, 'weak_crypto_found');
  assert.equal((await call('GET')).status, 405);
  assert.equal((await call('POST', { files: [] })).status, 400);
});

test('a valid licence lifts the 60/hour cap on check_crypto_usage and check_swap_intent; no licence, a bad one or a pg1_ key does not', async () => {
  const mcp = await import('../api/mcp.mjs');
  const calls = [];
  const verifyLicence = async (k) => { calls.push(k); return { valid: k === 'GOOD-LICENCE' }; };
  const files = { files: [{ path: 'a.js', text: "crypto.createHash('md5')" }] };
  for (const [handler, reset, args] of [
    [mcp.handleCheckCryptoUsage, mcp.resetCryptoUsageRateLimit, files],
    [mcp.handleCheckSwapIntent, mcp.resetSwapIntentRateLimit, { transaction: '0x00', intent: { chain_id: 8453, recipient: '0x' + 'a1'.repeat(20), min_amount_out: '1' } }],
  ]) {
    reset(); calls.length = 0;
    const run = (licenseKey) => handler(args, { identifier: 'cap-test', licenseKey }, { verifyLicence }).catch((e) => e);
    for (let k = 0; k < 60; k++) await run('GOOD-LICENCE');
    assert.equal(calls.length, 0, 'the licence is only checked once the caller is over the cap');
    assert.notEqual((await run('GOOD-LICENCE')).code, 'rate_limited');
    assert.equal((await run(undefined)).code, 'rate_limited');
    assert.equal((await run('BAD-LICENCE')).code, 'rate_limited');
    assert.equal((await run('pg1_free_key')).code, 'rate_limited');
    reset();
  }
});
