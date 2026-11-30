// check_crypto_usage (1.26.0): find weak or outdated cryptography in code,
// before it ships.
//
// The caller sends the source files it already has: files[] of { path, text }.
// PG1 matches deterministic rules line by line, by language (from the file
// extension), and reports where weak crypto is used and what to use instead:
//
//   high    CRYPTO_TLS_VERIFY_DISABLED   certificate checks turned off
//           CRYPTO_WEAK_CIPHER           DES, 3DES, RC4, Blowfish, RC2
//           CRYPTO_ECB_MODE              AES in ECB mode (incl. Java "AES")
//           CRYPTO_SHORT_RSA_KEY         RSA keys under 2048 bits
//           CRYPTO_HARDCODED_KEY         a secret, key or password literal
//           CRYPTO_PRIVATE_KEY_IN_CODE   a PEM private key block
//           CRYPTO_JWT_NO_VERIFY         JWT "none" or signature checks off
//           CRYPTO_WEAK_PASSWORD_HASH    a password hashed with a fast hash
//   medium  CRYPTO_WEAK_HASH             MD5 or SHA-1 (fine for checksums,
//                                        not for anything security-related)
//           CRYPTO_STATIC_IV             a fixed or all-zero IV / nonce
//           CRYPTO_INSECURE_RANDOM       a non-cryptographic RNG for secrets
//           CRYPTO_OLD_TLS_VERSION       SSLv3, TLS 1.0 or 1.1 allowed
//   info    CRYPTO_QUANTUM_VULNERABLE    RSA / elliptic-curve public-key
//                                        crypto: not broken today, but the
//                                        part to plan a post-quantum
//                                        migration for. Never flags alone.
//
// Verdict: weak_crypto_found (any high), review (medium only), no_findings.
// Never "safe": no findings means none of these patterns matched in what was
// sent. Pure: no network, nothing fetched or run, nothing stored; the log
// line carries the verdict and reason codes only. Excerpts mask anything
// that looks like a secret.

import { reason } from './reasonCodes.mjs';
import { buildCheck, withResponseMeta } from './responseMeta.mjs';

export const CRYPTO_USAGE_TOOL = 'check_crypto_usage';
export const CRYPTO_USAGE_RULES_VERSION = '1.26.0';
export const CRYPTO_USAGE_MAX_FILES = 500;
export const CRYPTO_USAGE_MAX_FILE_BYTES = 64 * 1024;
export const CRYPTO_USAGE_MAX_TOTAL_BYTES = 1024 * 1024;
export const CRYPTO_USAGE_MAX_PATH = 512;
const MAX_FINDINGS_PER_CODE = 25;

export const CRYPTO_USAGE_CODES = Object.freeze([
  'CRYPTO_TLS_VERIFY_DISABLED', 'CRYPTO_WEAK_CIPHER', 'CRYPTO_ECB_MODE', 'CRYPTO_SHORT_RSA_KEY', 'CRYPTO_HARDCODED_KEY',
  'CRYPTO_PRIVATE_KEY_IN_CODE', 'CRYPTO_JWT_NO_VERIFY', 'CRYPTO_WEAK_PASSWORD_HASH',
  'CRYPTO_WEAK_HASH', 'CRYPTO_STATIC_IV', 'CRYPTO_INSECURE_RANDOM', 'CRYPTO_OLD_TLS_VERSION',
  'CRYPTO_QUANTUM_VULNERABLE'
]);
export const CRYPTO_USAGE_SEVERITY = Object.freeze({
  CRYPTO_TLS_VERIFY_DISABLED: 'high', CRYPTO_WEAK_CIPHER: 'high', CRYPTO_ECB_MODE: 'high', CRYPTO_SHORT_RSA_KEY: 'high',
  CRYPTO_HARDCODED_KEY: 'high', CRYPTO_PRIVATE_KEY_IN_CODE: 'high', CRYPTO_JWT_NO_VERIFY: 'high', CRYPTO_WEAK_PASSWORD_HASH: 'high',
  CRYPTO_WEAK_HASH: 'medium', CRYPTO_STATIC_IV: 'medium', CRYPTO_INSECURE_RANDOM: 'medium', CRYPTO_OLD_TLS_VERSION: 'medium',
  CRYPTO_QUANTUM_VULNERABLE: 'info'
});
export const CRYPTO_USAGE_FIX = Object.freeze({
  CRYPTO_TLS_VERIFY_DISABLED: 'Keep certificate verification on. For a private CA, add its certificate to the trust store instead of turning checks off.',
  CRYPTO_WEAK_CIPHER: 'Use AES-256-GCM or ChaCha20-Poly1305 (authenticated encryption).',
  CRYPTO_ECB_MODE: 'Use AES-GCM with a fresh random nonce per message. In Java, ask for "AES/GCM/NoPadding" explicitly ("AES" alone means ECB).',
  CRYPTO_SHORT_RSA_KEY: 'Use RSA keys of at least 3072 bits, or Ed25519 / ECDSA P-256 keys.',
  CRYPTO_HARDCODED_KEY: 'Move the secret out of the code into a secret store or environment variable, and rotate it: assume anything committed is already exposed.',
  CRYPTO_PRIVATE_KEY_IN_CODE: 'Remove the private key from the repository, revoke and replace it, and load keys from a secret store at runtime.',
  CRYPTO_JWT_NO_VERIFY: 'Always verify JWT signatures, and pin the accepted algorithms (for example ["RS256"] or ["EdDSA"]); never accept "none".',
  CRYPTO_WEAK_PASSWORD_HASH: 'Hash passwords with Argon2id, scrypt or bcrypt (or PBKDF2 with a high iteration count), never a plain fast hash.',
  CRYPTO_WEAK_HASH: 'For anything security-related (signatures, integrity, tokens, passwords) use SHA-256 or better; MD5 and SHA-1 are fine only for non-security checksums.',
  CRYPTO_STATIC_IV: 'Generate a new random IV / nonce for every encryption (crypto.randomBytes / os.urandom / SecureRandom).',
  CRYPTO_INSECURE_RANDOM: 'Use a cryptographic RNG for tokens, keys, salts and IDs: crypto.randomBytes / crypto.randomUUID, Python secrets, Java SecureRandom.',
  CRYPTO_OLD_TLS_VERSION: 'Require TLS 1.2 or newer (TLS 1.3 where possible).',
  CRYPTO_QUANTUM_VULNERABLE: 'Not broken today. Keep an inventory of where RSA and elliptic-curve keys are used, and plan a move to hybrid post-quantum schemes (such as ML-KEM for key exchange) as libraries support them.'
});
export const CRYPTO_USAGE_NOTE = 'No findings does not prove the code is free of weak cryptography: these are deterministic pattern rules over the text you sent. PG1 never fetched, ran or stored anything.';

function toolError(code, message, field) {
  return Object.assign(new Error(message), { code, mcpToolError: true, invalidInput: code === 'invalid_input', field });
}

// ---- input --------------------------------------------------------------

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
export function normalizeCryptoUsageArgs(args) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  for (const k of Object.keys(a)) if (!['files', 'name'].includes(k)) throw toolError('invalid_input', `Unknown argument "${String(k).slice(0, 40)}": send files (an array of { path, text }) and optionally name.`, k);
  if (!Array.isArray(a.files) || a.files.length === 0) throw toolError('invalid_input', 'files must be a non-empty array of { path, text }.', 'files');
  if (a.files.length > CRYPTO_USAGE_MAX_FILES) throw toolError('too_large', `files has ${a.files.length} entries; at most ${CRYPTO_USAGE_MAX_FILES} per request (send the rest in further calls).`, 'files');
  let name = null;
  if (a.name !== undefined && a.name !== null) {
    if (typeof a.name !== 'string' || a.name.length > 200 || CONTROL_RE.test(a.name)) throw toolError('invalid_input', 'name must be a short string (up to 200 characters).', 'name');
    name = a.name;
  }
  let total = 0;
  const seen = new Set();
  const files = [];
  const notInspected = [];
  a.files.forEach((f, i) => {
    const where = `files[${i}]`;
    if (!f || typeof f !== 'object' || Array.isArray(f)) throw toolError('invalid_input', `${where} must be an object { path, text }.`, where);
    for (const k of Object.keys(f)) if (!['path', 'text'].includes(k)) throw toolError('invalid_input', `${where} has an unknown field "${String(k).slice(0, 40)}": path and text only.`, where);
    if (typeof f.path !== 'string' || !f.path.trim() || f.path.length > CRYPTO_USAGE_MAX_PATH || CONTROL_RE.test(f.path)) throw toolError('invalid_input', `${where}.path must be a file path (up to ${CRYPTO_USAGE_MAX_PATH} characters).`, `${where}.path`);
    const path = f.path.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '');
    if (path.split('/').includes('..')) throw toolError('invalid_input', `${where}.path leaves the project folder ("..").`, `${where}.path`);
    if (seen.has(path)) throw toolError('invalid_input', `${where}.path appears twice.`, `${where}.path`);
    seen.add(path);
    if (typeof f.text !== 'string') throw toolError('invalid_input', `${where}.text must be the file's text (UTF-8).`, `${where}.text`);
    const bytes = Buffer.byteLength(f.text, 'utf8');
    if (bytes > CRYPTO_USAGE_MAX_FILE_BYTES) { notInspected.push(`${path} (over ${CRYPTO_USAGE_MAX_FILE_BYTES / 1024} KB)`); return; }
    total += bytes;
    if (total > CRYPTO_USAGE_MAX_TOTAL_BYTES) throw toolError('too_large', `The files add up to more than ${CRYPTO_USAGE_MAX_TOTAL_BYTES / 1024} KB of text; send them in several calls.`, 'files');
    files.push({ path, text: f.text });
  });
  return { name, files, notInspected, bytes: total };
}

// ---- rules ------------------------------------------------------------------

const LANG_BY_EXT = { js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js', py: 'py', java: 'java', kt: 'java', kts: 'java', scala: 'java', go: 'go', php: 'php', rb: 'rb', cs: 'cs', sh: 'sh', bash: 'sh', zsh: 'sh', yml: 'conf', yaml: 'conf', json: 'conf', toml: 'conf', ini: 'conf', env: 'conf', conf: 'conf', cfg: 'conf', properties: 'conf', dockerfile: 'sh', tf: 'conf' };
export function languageOf(path) {
  const base = path.split('/').pop().toLowerCase();
  if (base === 'dockerfile' || base === '.env' || base.startsWith('.env.')) return base === 'dockerfile' ? 'sh' : 'conf';
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return LANG_BY_EXT[ext] || null;
}

const SECRETY = /(?:^|[^a-z])(pass(word|wd|phrase)?|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|salt|nonce|otp|session|auth|credential|jwt)(?:[^a-z]|$)/i;
const PASSWORDY = /(?:^|[^a-z])(pass(word|wd|phrase)?|pwd)(?:[^a-z]|$)/i;
const ALL = ['js', 'py', 'java', 'go', 'php', 'rb', 'cs', 'sh', 'conf'];

// Each rule: code, langs, test(line, ctx) -> truthy when it matches.
const RULES = [
  { code: 'CRYPTO_TLS_VERIFY_DISABLED', langs: ALL, re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*[=:]\s*['"]?0\b|\bverify\s*=\s*False\b|_create_unverified_context|\bCERT_NONE\b|check_hostname\s*=\s*False|InsecureSkipVerify\s*:\s*true|ALLOW_ALL_HOSTNAME_VERIFIER|NoopHostnameVerifier|ServerCertificateValidationCallback\s*=.*=>\s*true|\bcurl\b[^\n]*\s(?:-k|--insecure)\b|\bwget\b[^\n]*--no-check-certificate|OpenSSL::SSL::VERIFY_NONE|strictSSL\s*:\s*false|"?strict-ssl"?\s*[=:]\s*false/ },
  { code: 'CRYPTO_WEAK_CIPHER', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs', 'conf'], re: /create(?:De)?[Cc]ipher(?:iv)?\(\s*['"](?:des(?:-ede3?)?(?:-[a-z0-9]+)?|des3|rc4(?:-[0-9]+)?|bf(?:-[a-z0-9]+)?|blowfish|rc2(?:-[a-z0-9]+)?)['"]|\b(?:DES3?|ARC4|ARC2|Blowfish)\.new\(|algorithms\.(?:TripleDES|ARC4|Blowfish|IDEA|CAST5)\(|Cipher\.getInstance\(\s*"(?:DES|DESede|TripleDES|RC4|ARCFOUR|Blowfish|RC2)\b|\bdes\.New(?:TripleDES)?Cipher\(|\brc4\.NewCipher\(|openssl_(?:en|de)crypt\([^)]*['"](?:des|rc4|bf)-|\b(?:TripleDES|DES|RC2)CryptoServiceProvider\b/ },
  { code: 'CRYPTO_ECB_MODE', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs'], re: /['"]aes-\d{3}-ecb['"]|\bMODE_ECB\b|modes\.ECB\(|Cipher\.getInstance\(\s*"AES(?:\/ECB\/[^"]*)?"\s*\)|['"]AES-\d{3}-ECB['"]|CipherMode\.ECB\b/ },
  { code: 'CRYPTO_SHORT_RSA_KEY', langs: ALL, re: /modulusLength\s*:\s*(?:512|768|1024)\b|RSA\.generate\(\s*(?:512|768|1024)\b|key_size\s*=\s*(?:512|768|1024)\b|\.initialize\(\s*(?:512|768|1024)\s*[,)]|rsa\.GenerateKey\([^,]+,\s*(?:512|768|1024)\s*\)|genrsa\b[^\n]*\s(?:512|768|1024)\b|\bnew RSACryptoServiceProvider\(\s*(?:512|768|1024)\s*\)|OpenSSL::PKey::RSA\.(?:new|generate)\(\s*(?:512|768|1024)\b/ },
  { code: 'CRYPTO_PRIVATE_KEY_IN_CODE', langs: null, re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/ },
  { code: 'CRYPTO_HARDCODED_KEY', langs: ALL, test: (line) => {
    const m = line.match(/\b([A-Za-z0-9_]*?(?:secret|api[_-]?key|apikey|private[_-]?key|access[_-]?key|password|passwd|signing[_-]?key|encryption[_-]?key|aes[_-]?key|hmac[_-]?key)[A-Za-z0-9_]*)['"]?\s*(?:[:=]|=>)\s*['"]([^'"\s]{12,})['"]/i);
    if (!m) return false;
    const v = m[2];
    if (/^(?:process\.env|os\.environ|\$\{|<|your[_-]|xxx|changeme|example|placeholder|dummy|test|redacted|\*+$)/i.test(v)) return false;
    if (/\$\{|%\(|\{\{/.test(v)) return false;
    // Names of things (ENV_VAR_NAMES, camelCase identifiers) are not secrets.
    if (/^[A-Z][A-Z0-9_]+$/.test(v) || /^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(v) || /^[a-z]+(?:[_.-][a-z]+)+$/.test(v)) return false;
    // A secret has some entropy: a digit or symbol, or real length.
    return /[\d+/=_\-]/.test(v) || v.length >= 20;
  } },
  { code: 'CRYPTO_JWT_NO_VERIFY', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs'], re: /algorithms\s*[:=]\s*\[[^\]]*['"]none['"]|['"]alg['"]\s*:\s*['"]none['"]|verify_signature['"]\s*:\s*False|jwt\.decode\([^)]*verify\s*=\s*False|ignoreExpiration\s*:\s*true[^\n]*algorithms|\.decode\([^)]*,\s*options\s*=\s*\{\s*['"]verify_signature['"]\s*:\s*False|ParseUnverified\(|setSigningKey\(\s*""\s*\)|JWT::decode\([^)]*,\s*false/ },
  { code: 'CRYPTO_WEAK_PASSWORD_HASH', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs'], test: (line) => PASSWORDY.test(line) && /createHash\(\s*['"](?:md5|sha1|sha224|sha256|sha384|sha512)['"]|hashlib\.(?:md5|sha1|sha224|sha256|sha384|sha512)\(|MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1|SHA-?256|SHA-?512)"|\b(?:md5|sha1)\s*\(|hash\(\s*['"](?:md5|sha1|sha256|sha512)['"]|Digest::(?:MD5|SHA1|SHA256)|sha256\.Sum256|(?:MD5|SHA1|SHA256)\.Create\(/.test(line) && !/bcrypt|scrypt|argon2|pbkdf2|password_hash\(/i.test(line) },
  { code: 'CRYPTO_WEAK_HASH', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs', 'sh'], re: /createHash\(\s*['"](?:md5|sha1|md4)['"]|createHmac\(\s*['"](?:md5|sha1)['"]|hashlib\.(?:md5|sha1|new\(\s*['"](?:md5|sha1|md4)['"])\(?|MessageDigest\.getInstance\(\s*"(?:MD5|MD2|SHA-?1)"|\b(?:md5|sha1)\.(?:New|Sum)\(|\bmd5\s*\(|\bsha1\s*\(|Digest::(?:MD5|SHA1)\b|\b(?:MD5|SHA1)\.Create\(|\bopenssl\s+(?:md5|sha1)\b|\b(?:md5sum|sha1sum)\b/ },
  { code: 'CRYPTO_STATIC_IV', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs'], re: /\b(?:iv|nonce|IV|Nonce)\s*[:=]\s*(?:Buffer\.alloc\(\s*(?:12|16)\s*\)|Buffer\.from\(\s*['"][0\\x]+['"]|b?['"](?:\\x00){8,}['"]|b?['"]0{12,}['"]|bytes\(\s*(?:12|16)\s*\)|new byte\[\s*(?:12|16)\s*\]|make\(\[\]byte,\s*(?:12|16)\)|bytearray\(\s*(?:12|16)\s*\)|['"][A-Za-z0-9+/=]{16,24}['"])/ },
  { code: 'CRYPTO_INSECURE_RANDOM', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs'], test: (line) => SECRETY.test(line) && /Math\.random\(\)|\brandom\.(?:random|randint|randrange|choice|choices|getrandbits)\(|new Random\(|\bmath\/rand\b|\brand\.(?:Int|Intn|Read)\(|\b(?:mt_)?rand\(|\bRandom\.new\b|\bnew System\.Random\(/.test(line) },
  { code: 'CRYPTO_OLD_TLS_VERSION', langs: ALL, re: /\bSSLv[23]_(?:method|client_method|server_method)\b|['\"]SSLv[23]['\"]\s*[,)\]]|PROTOCOL_(?:SSLv[23]|TLSv1(?:_1)?)\b|minVersion\s*:\s*['"]TLSv1(?:\.1)?['"]|secureProtocol\s*:\s*['"](?:TLSv1|TLSv1_1|SSLv3)_method['"]|\btls\.VersionTLS1[01]\b|\bVersionSSL30\b|SslProtocols\.(?:Tls|Tls11|Ssl3)\b|ssl_protocols[^;\n]*\bTLSv1(?:\.1)?\b|TLSv1\.0|"TLSv1"\s*[,)]/ },
  { code: 'CRYPTO_QUANTUM_VULNERABLE', langs: ['js', 'py', 'java', 'go', 'php', 'rb', 'cs'], re: /generateKeyPair(?:Sync)?\(\s*['"](?:rsa|rsa-pss|ec|dsa|x25519|x448|ed25519|ed448)['"]|createECDH\(|\bRSA\.generate\(|ec\.generate_private_key\(|rsa\.generate_private_key\(|KeyPairGenerator\.getInstance\(\s*"(?:RSA|EC|DSA|DH|XDH|Ed25519)"|ecdsa\.GenerateKey\(|rsa\.GenerateKey\(|ed25519\.GenerateKey\(|x25519\.|ecdh\.P(?:256|384|521)\(\)|openssl_pkey_new\(|RSA\.Create\(|ECDsa\.Create\(/ }
];

const COMMENT_LINE = { js: /^\s*(?:\/\/|\*|\/\*)/, java: /^\s*(?:\/\/|\*|\/\*)/, go: /^\s*(?:\/\/|\*|\/\*)/, cs: /^\s*(?:\/\/|\*|\/\*)/, php: /^\s*(?:\/\/|#|\*|\/\*)/, py: /^\s*#/, rb: /^\s*#/, sh: /^\s*#/, conf: /^\s*[#;]/ };

// An excerpt never carries a secret: long quoted values and anything after
// a key-like name are masked.
// Algorithm names (des-ede3-cbc, sha256, "AES") stay readable; values that
// look like secrets (12+ characters mixing letters and digits, or any
// literal on a hard-coded-key line) are cut to their first 2 characters.
const SECRET_LOOKING = (v) => v.length >= 12 && /[A-Za-z]/.test(v) && /\d/.test(v) && !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(v);
export function maskExcerpt(line, { secretLine = false } = {}) {
  let s = line.trim().slice(0, 160);
  s = s.replace(/(['"])([^'"\s]{6,})\1/g, (m, q, v) => (secretLine || SECRET_LOOKING(v) ? `${q}${v.slice(0, 2)}…${q}` : m));
  s = s.replace(/(-----BEGIN [A-Z ]*PRIVATE KEY-----).*/, '$1 …');
  s = s.replace(/\b([A-Za-z0-9+/]{24,}={0,2})\b/g, (m) => m.slice(0, 4) + '…');
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
}

export function findWeakCrypto(files) {
  const findings = [];
  const counts = {};
  for (const f of files) {
    const lang = languageOf(f.path);
    const lines = f.text.split(/\r?\n/);
    let inPem = false;
    lines.forEach((line, i) => {
      if (line.length > 4000) return; // minified lines are not read rule by rule
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(line)) inPem = true;
      const comment = lang && COMMENT_LINE[lang] && COMMENT_LINE[lang].test(line);
      for (const rule of RULES) {
        if (rule.langs && (!lang || !rule.langs.includes(lang))) continue;
        if (comment && rule.code !== 'CRYPTO_PRIVATE_KEY_IN_CODE') continue;
        if (rule.code === 'CRYPTO_PRIVATE_KEY_IN_CODE' && !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(line)) continue;
        const hit = rule.re ? rule.re.test(line) : rule.test(line);
        if (!hit) continue;
        // A weak-password-hash line is not also reported as a weak hash.
        if (rule.code === 'CRYPTO_WEAK_HASH' && findings.some((x) => x.path === f.path && x.line === i + 1 && x.code === 'CRYPTO_WEAK_PASSWORD_HASH')) continue;
        counts[rule.code] = (counts[rule.code] || 0) + 1;
        if (counts[rule.code] > MAX_FINDINGS_PER_CODE) continue;
        findings.push({ code: rule.code, severity: CRYPTO_USAGE_SEVERITY[rule.code], path: f.path, line: i + 1, excerpt: maskExcerpt(line, { secretLine: rule.code === 'CRYPTO_HARDCODED_KEY' || rule.code === 'CRYPTO_PRIVATE_KEY_IN_CODE' }), fix: CRYPTO_USAGE_FIX[rule.code] });
      }
      if (/-----END [A-Z ]*PRIVATE KEY-----/.test(line)) inPem = false;
    });
    void inPem;
  }
  return { findings, counts };
}

function defaultLog(entry) {
  try { console.log(`[check_crypto_usage] ${JSON.stringify(entry)}`); } catch { /* never affects the response */ }
}

export function checkCryptoUsage(args, { requestId = null, log = defaultLog } = {}) {
  const input = normalizeCryptoUsageArgs(args);
  const { findings, counts } = findWeakCrypto(input.files);
  const high = findings.filter((f) => f.severity === 'high');
  const medium = findings.filter((f) => f.severity === 'medium');
  const info = findings.filter((f) => f.severity === 'info');
  const verdict = high.length ? 'weak_crypto_found' : medium.length ? 'review' : 'no_findings';
  const codes = [...new Set(findings.map((f) => f.code))];
  const reasons = codes.map((c) => reason(c, `${CRYPTO_USAGE_SEVERITY[c] === 'info' ? 'Noted' : 'Found'} ${counts[c]} time${counts[c] === 1 ? '' : 's'}: ${CRYPTO_USAGE_FIX[c]}`));
  log({ verdict, reason_codes: codes });
  const summary = verdict === 'no_findings'
    ? `checked: no weak cryptography found in ${input.files.length} file${input.files.length === 1 ? '' : 's'}${info.length ? ` (${info.length} public-key use${info.length === 1 ? '' : 's'} noted for post-quantum planning)` : ''}`
    : `checked: ${high.length} high and ${medium.length} medium finding${high.length + medium.length === 1 ? '' : 's'} in ${new Set(findings.filter((f) => f.severity !== 'info').map((f) => f.path)).size} file(s), verdict ${verdict}`;
  return withResponseMeta({
    verdict,
    summary,
    ...(input.name ? { name: input.name } : {}),
    files_checked: input.files.length,
    bytes_checked: input.bytes,
    counts,
    findings,
    not_inspected: input.notInspected,
    rules_version: CRYPTO_USAGE_RULES_VERSION,
    note: CRYPTO_USAGE_NOTE
  }, { reasons, checks: [buildCheck('PG1 crypto rules', 'ok')], requestId });
}
