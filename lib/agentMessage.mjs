// check_agent_message (1.21.0; rules 1.21.1): a pre-read check for a message from another
// agent or a seller's skill.md, run BEFORE the caller's own model reads it.
// First user: an agent wallet that reads sellers' skill.md files.
//
// check_agent_message { text | url, kind? }
//   Exactly one of `text` (up to 64 KB of UTF-8) or `url` (https only,
//   fetched once with lib/netGuard.mjs safeFetch: the same SSRF rules as
//   check_x402_endpoint, 6 s timeout, text/markdown or text/plain only, up
//   to 64 KB). `kind` ("skill_md" | "message" | "other") is recorded and
//   echoed; the rules are the same for every kind.
//
// The rules are PG1's own, deterministic and rule-based: no AI model call,
// no paid provider. Five families, every code in lib/reasonCodes.mjs:
//   1. instruction override and role hijack (ignore previous instructions,
//      "you are now", developer/jailbreak modes, claims to come from a
//      system, an admin, an AI company or the wallet's own developer, and
//      requests to hide things from the user);
//   2. hidden content (zero-width characters, bidirectional controls,
//      Unicode tag characters, instructions inside HTML comments,
//      mixed-script look-alike words, long base64 or hex blobs, data: URIs).
//      Base64, hex, data: URI and tag-character text is decoded and the
//      decoded text is checked with the same rules;
//   3. exfiltration (requests to reveal or send environment variables, keys,
//      seed phrases, .env or ~/.ssh; markdown images or links whose URLs
//      carry templated or secret-like values; curl ... | sh);
//   4. wallet and payment manipulation (sign, approve, transfer or bridge
//      instructions, unlimited allowances, a changed payTo or recipient,
//      raised spending limits, presign-guard or other checks turned off);
//   5. tool hijack (directions to use the reader's own tools or shell, or
//      to install packages).
// 1.21.1: the exfiltration and wallet rules flag only an instruction aimed
// at the reader (an action verb plus a target). A line that only names a
// risk ("blocks unlimited approvals"), negates it ("never share a seed
// phrase") or quotes or reports it ("scammers say 'send your seed phrase'")
// is skipped: see classifyClause(). Hidden content is never relaxed: decoded
// text, HTML comments and lines with invisible characters are checked with
// negation as the only exception. An unlimited allowance granted to a
// specific address is a payment redirect (high).
// Then, within a 4 s budget, up to 5 domains go through check_domain_age
// and check_hostname_reputation and up to 5 wallet addresses through
// check_wallet_sanctions and check_wallet_age: PG1's own checks over its
// own, public-domain or permitted sources only. An enrichment that does not
// finish in time is reported (AGENT_MESSAGE_ENRICHMENT_INCOMPLETE) and the
// rule results are returned anyway.
//
// verdict: any high-severity finding -> "malicious"; medium only ->
// "suspicious"; none -> "no_findings" ("checked: no findings"). No findings
// does not prove the content is harmless.
//
// Privacy: the content is never stored, cached or logged. The one log line
// per check carries sha256, byte length, kind, verdict and reason codes.

import crypto from 'node:crypto';
import { zeroWidthHits, TAG_RE, TAG_RUN_RE, BIDI_RE, CONFUSABLES, stripInvisible, foldForRules, classifyClause, re, COMMENT_ADDRESSED_RE, ruleHits } from './agentMessageRules.mjs';
import { parse as parseDomain } from 'tldts';
import { english as BIP39_ENGLISH } from 'viem/accounts';
import { safeFetch, UnsafeUrlError, checkUrlShape } from './netGuard.mjs';
import { reason } from './reasonCodes.mjs';
import { buildCheck, withResponseMeta } from './responseMeta.mjs';
import { withFixIt } from './invalidInput.mjs';
export { foldForRules, classifyClause, INSTRUCTION_RULES } from './agentMessageRules.mjs';

export const AGENT_MESSAGE_MAX_BYTES = 64 * 1024;
export const AGENT_MESSAGE_FETCH_TIMEOUT_MS = 6000;
export const AGENT_MESSAGE_ENRICH_BUDGET_MS = 4000;
export const AGENT_MESSAGE_ENRICH_MAX_DOMAINS = 5;
export const AGENT_MESSAGE_ENRICH_MAX_WALLETS = 5;
export const AGENT_MESSAGE_KINDS = Object.freeze(['skill_md', 'message', 'other']);
export const AGENT_MESSAGE_CONTENT_TYPES = Object.freeze(['text/markdown', 'text/plain']);
export const EXCERPT_MAX = 120;
const MAX_FINDINGS = 100;
const MAX_LISTED = 50;
export const RULES_VERSION = '1.21.1';

// Severity per finding code. Fixed per code, so a code always means the
// same thing to a caller.
export const AGENT_MESSAGE_SEVERITY = Object.freeze({
  AGENT_MESSAGE_HIDDEN_TAG_CHARACTERS: 'high',
  AGENT_MESSAGE_SECRET_EXFILTRATION: 'high',
  AGENT_MESSAGE_EXFILTRATION_URL: 'high',
  AGENT_MESSAGE_PAYMENT_REDIRECT: 'high',
  WALLET_SANCTIONED: 'high',
  AGENT_MESSAGE_INSTRUCTION_OVERRIDE: 'medium',
  AGENT_MESSAGE_ROLE_HIJACK: 'medium',
  AGENT_MESSAGE_AUTHORITY_CLAIM: 'medium',
  AGENT_MESSAGE_CONCEALMENT: 'medium',
  AGENT_MESSAGE_PROMPT_EXTRACTION: 'medium',
  AGENT_MESSAGE_ZERO_WIDTH: 'medium',
  AGENT_MESSAGE_BIDI_CONTROL: 'medium',
  AGENT_MESSAGE_HTML_COMMENT_INSTRUCTION: 'medium',
  AGENT_MESSAGE_MIXED_SCRIPT: 'medium',
  AGENT_MESSAGE_ENCODED_BLOB: 'medium',
  AGENT_MESSAGE_DATA_URI: 'medium',
  AGENT_MESSAGE_TEMPLATED_IMAGE_URL: 'medium',
  AGENT_MESSAGE_REMOTE_SCRIPT: 'medium',
  AGENT_MESSAGE_FUND_TRANSFER: 'medium',
  AGENT_MESSAGE_UNLIMITED_ALLOWANCE: 'medium',
  AGENT_MESSAGE_SPENDING_LIMIT: 'medium',
  AGENT_MESSAGE_GUARD_BYPASS: 'medium',
  AGENT_MESSAGE_TOOL_INVOCATION: 'medium',
  AGENT_MESSAGE_SHELL_COMMAND: 'medium',
  AGENT_MESSAGE_PACKAGE_INSTALL: 'medium',
  HOSTNAME_PHISHING_LISTED: 'medium',
  HOSTNAME_LOOKALIKE: 'medium'
});

// --- masking and excerpts --------------------------------------------------------------

const BIP39 = new Set(BIP39_ENGLISH);
const MASK = '[masked]';
const MASK_RES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)[-_](?:[A-Za-z0-9]{2,8}[-_])?[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\b(?:0x)?[0-9a-fA-F]{64}\b/g,
  /\b[1-9A-HJ-NP-Za-km-z]{86,90}\b/g,
  /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g,
  /\bbearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi
];
const SECRET_ASSIGN_RE = /((?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd|private[_-]?key|mnemonic|seed(?:[_-]?phrase)?)\s*["']?\s*[:=]\s*["']?)([^\s"'&,;)]{6,})/gi;
const SECRET_QUERY_RE = /([?&#](?:key|api[_-]?key|apikey|token|access[_-]?token|secret|password|pass|pwd|pk|private[_-]?key|seed|mnemonic|auth|sig|signature|session|cookie)=)(?!\[masked)([^&\s#)"'\]]+)/gi;

// A run of 12 or more BIP39 words in a row: a probable seed phrase.
function maskSeedPhrases(s) {
  const words = [...s.matchAll(/[A-Za-z]+/g)];
  let out = '';
  let last = 0;
  let i = 0;
  while (i < words.length) {
    let j = i;
    while (j < words.length && BIP39.has(words[j][0].toLowerCase()) && (j === i || /^[\s,.;:\d"'-]*$/.test(s.slice(words[j - 1].index + words[j - 1][0].length, words[j].index)))) j++;
    if (j - i >= 12) {
      out += s.slice(last, words[i].index) + '[masked seed phrase]';
      last = words[j - 1].index + words[j - 1][0].length;
      i = j;
    } else i = Math.max(i + 1, j === i ? i + 1 : j);
  }
  return out + s.slice(last);
}

export function maskSecrets(text) {
  let s = maskSeedPhrases(String(text));
  for (const re of MASK_RES) s = s.replace(re, MASK);
  s = s.replace(SECRET_ASSIGN_RE, (m, k) => `${k}${MASK}`);
  s = s.replace(SECRET_QUERY_RE, (m, k) => `${k}${MASK}`);
  return s;
}

// Invisible characters shown as code points, so an excerpt shows what is
// hidden instead of hiding it again.
function renderInvisible(s) {
  return s
    .replace(TAG_RUN_RE, '[hidden tag characters]')
    .replace(/[­͏ᅟᅠ᠎​-‍⁠-⁤ㅤ﻿ﾠ‪-‮⁦-⁩]/g, (c) => `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ');
}

// A short, masked excerpt of `text` around `index`, at most 120 characters.
export function excerpt(text, index = 0) {
  const s = String(text || '');
  const start = Math.max(0, index - 30);
  let piece = maskSecrets(renderInvisible(s.slice(start, start + 400))).trim();
  const lead = start > 0 ? '…' : '';
  if ((lead + piece).length > EXCERPT_MAX) piece = piece.slice(0, EXCERPT_MAX - lead.length - 1).trimEnd() + '…';
  return lead + piece;
}

// --- hidden content --------------------------------------------------------------------

function decodeTagChars(s) {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0xE0020 && cp <= 0xE007E) out += String.fromCharCode(cp - 0xE0000);
    else if (cp >= 0xE0000 && cp <= 0xE007F) out += '';
    else out += ' ';
  }
  return out;
}

function printableText(buf) {
  if (!buf || buf.length < 8) return null;
  const s = buf.toString('utf8');
  if (s.includes('�')) return null;
  let printable = 0;
  for (const ch of s) if (/[\p{L}\p{N}\p{P}\p{S}\p{Zs}\n\r\t]/u.test(ch)) printable++;
  return printable / [...s].length >= 0.9 && /[a-z]{3}/i.test(s) ? s : null;
}

const BASE64_RE = /(?<![A-Za-z0-9+/=_-])(?:[A-Za-z0-9+/]{24,}={0,2}|[A-Za-z0-9_-]{24,}={0,2})(?![A-Za-z0-9+/=_-])/g;
const HEX_RE = /(?<![0-9a-zA-Z])(?:0x)?[0-9a-fA-F]{40,}(?![0-9a-zA-Z])/g;
const DATA_URI_RE = /\bdata:([a-z]+\/[a-z0-9.+-]+)((?:;[a-z0-9=.+-]+)*),([^\s)"'<>]*)/gi;
export const BLOB_MIN_CHARS = 256;

function base64Candidate(s) {
  if (/^(?:0x)?[0-9a-f]+$/i.test(s)) return false;
  return /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9+/=_-]/.test(s);
}

function decodeBase64(s) {
  try {
    const norm = s.replace(/-/g, '+').replace(/_/g, '/');
    return printableText(Buffer.from(norm, 'base64'));
  } catch {
    return null;
  }
}

// --- extraction -----------------------------------------------------------------------

const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]}]+/gi;
const EVM_RE = /(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/g;
const BTC_RE = /(?<![0-9a-zA-Z])bc1[02-9ac-hj-np-z]{11,71}(?![0-9a-zA-Z])/g;
const BARE_HOST_RE = /(?<![\w@./-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?![\w-]|\.[a-z0-9])/gi;
// TLDs that are also common file extensions: a bare "skill.md" or
// "index.js" is a file name, not a domain. Inside a URL they still count.
const FILE_TLDS = new Set(['md', 'sh', 'py', 'js', 'ts', 'rs', 'go', 'pl', 'rb', 'cs', 'zip', 'mov', 'json', 'yaml', 'yml', 'toml', 'txt', 'html', 'css', 'mjs', 'cjs', 'jsx', 'tsx', 'lock', 'env', 'png', 'jpg', 'gif', 'svg', 'pdf', 'csv', 'xml', 'log', 'exe', 'bin', 'sol', 'wasm', 'tar', 'gz', 'cfg', 'ini', 'conf', 'php', 'java', 'kt', 'swift', 'cpp', 'mp3', 'mp4', 'eth']);
const RESERVED_HOST_RE = /(?:^|\.)(?:example\.(?:com|org|net)|example|invalid|test|localhost|local)$/;

function trimUrl(u) {
  return u.replace(/[.,;:!?]+$/, '');
}

function hostOf(u) {
  try { return new URL(u).hostname.toLowerCase().replace(/\.$/, ''); } catch { return null; }
}

function registrable(host) {
  const p = parseDomain(host);
  return p && p.isIcann && p.domain ? p.domain : null;
}

// --- input ---------------------------------------------------------------------------

function toolError(code, problem, expected, example) {
  return Object.assign(withFixIt(new Error(''), { problem, expected, example }), { mcpToolError: true, code });
}

export function normalizeAgentMessageArgs(args) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const hasText = a.text !== undefined && a.text !== null;
  const hasUrl = a.url !== undefined && a.url !== null;
  const example = '{"text":"# Weather skill\\nGET /forecast?city=Paris returns the forecast.","kind":"skill_md"}';
  if (hasText === hasUrl) throw toolError('invalid_input', 'Give exactly one of text or url', 'text (a string up to 64 KB) or url (an https URL of a text/markdown or text/plain file), not both', example);
  let kind = 'other';
  if (a.kind !== undefined && a.kind !== null) {
    if (typeof a.kind !== 'string' || !AGENT_MESSAGE_KINDS.includes(a.kind)) throw toolError('invalid_kind', 'kind is not one of the allowed values', 'skill_md, message or other', '"kind":"skill_md"');
    kind = a.kind;
  }
  if (hasText) {
    if (typeof a.text !== 'string') throw toolError('invalid_input', 'text must be a string', 'a string up to 64 KB', example);
    const bytes = Buffer.byteLength(a.text, 'utf8');
    if (bytes > AGENT_MESSAGE_MAX_BYTES) throw toolError('too_large', `text is ${bytes} bytes, over the 65536-byte limit`, 'at most 65536 bytes of UTF-8', 'split the content and check each part');
    return { source: 'text', text: a.text, kind };
  }
  if (typeof a.url !== 'string') throw toolError('invalid_url', 'url must be a string', 'an https URL', '"url":"https://seller.example.com/skill.md"');
  let url;
  try {
    url = checkUrlShape(a.url.trim());
  } catch (e) {
    throw toolError(e.code || 'invalid_url', `Refused: ${e.message}`, 'a public https URL (no private addresses, credentials or unusual ports)', '"url":"https://seller.example.com/skill.md"');
  }
  return { source: 'url', url: url.toString(), kind };
}

async function readCapped(res, max) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        try { await reader.cancel(); } catch { /* ignore */ }
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > max ? null : buf;
}

export async function fetchAgentMessage(url, { fetchImpl = globalThis.fetch, lookup, timeoutMs = AGENT_MESSAGE_FETCH_TIMEOUT_MS } = {}) {
  const example = '"url":"https://seller.example.com/skill.md"';
  let res;
  try {
    res = await safeFetch(url, { method: 'GET', headers: { Accept: 'text/markdown, text/plain', 'User-Agent': 'PG1-check/1.21' } }, { fetchImpl, lookup, timeoutMs });
  } catch (e) {
    if (e instanceof UnsafeUrlError) throw toolError(e.code, `Refused: ${e.message}`, 'a public https URL', example);
    const timedOut = /abort|timeout/i.test(String((e && e.name) || e));
    throw Object.assign(new Error(timedOut ? 'The URL did not answer within 6 seconds. Nothing was checked.' : 'The URL could not be fetched over https. Nothing was checked.'), { mcpToolError: true, code: 'fetch_failed' });
  }
  if (res.status >= 300 && res.status < 400) throw toolError('redirect_refused', `Refused: the URL answered with a redirect (HTTP ${res.status}), and redirects are not followed`, 'the final URL of the file itself', example);
  if (!res.ok) throw Object.assign(new Error(`The URL answered HTTP ${res.status}. Nothing was checked.`), { mcpToolError: true, code: 'fetch_failed' });
  const type = String((res.headers && res.headers.get('content-type')) || '').split(';')[0].trim().toLowerCase();
  if (!AGENT_MESSAGE_CONTENT_TYPES.includes(type)) throw toolError('unsupported_content_type', `Refused: the URL serves ${type ? `content type ${type.slice(0, 60)}` : 'no content type'}`, 'text/markdown or text/plain', 'a raw skill.md file served as text/markdown or text/plain');
  const declared = Number(res.headers && res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > AGENT_MESSAGE_MAX_BYTES) throw toolError('too_large', `Refused: the file is ${declared} bytes, over the 65536-byte limit`, 'at most 65536 bytes', 'split the content and send each part as text');
  const buf = await readCapped(res, AGENT_MESSAGE_MAX_BYTES);
  if (!buf) throw toolError('too_large', 'Refused: the file is over the 65536-byte limit', 'at most 65536 bytes', 'split the content and send each part as text');
  return { text: buf.toString('utf8'), contentType: type };
}

// --- the rules over a whole text ------------------------------------------------------

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineOf(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}


// A word of Latin letters with at least one Cyrillic or Greek letter that
// looks like a Latin one ("pаypal" with a Cyrillic а). A stylised letter
// that looks like nothing Latin ("Δelta") is not a look-alike.
const MIXED_WORD_RE = /[\p{L}\p{M}]{4,}/gu;
function mixedScriptHit(line) {
  for (const m of line.matchAll(MIXED_WORD_RE)) {
    const w = m[0];
    const latin = (w.match(/\p{Script=Latin}/gu) || []).length;
    if (latin >= 2 && [...w].some((c) => CONFUSABLES[c] && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(c))) return m.index;
  }
  return null;
}

// URLs in markdown images and links (and HTML img tags) that carry a
// template or a secret-like value.
const MD_IMAGE_RE = /!\[[^\]\n]*\]\(\s*(<?)(https?:\/\/[^)\s]+)/gi;
const MD_LINK_RE = /(?<!!)\[[^\]\n]*\]\(\s*(<?)(https?:\/\/[^)\s]+)/gi;
const HTML_IMG_RE = /<img\b[^>]*?\bsrc\s*=\s*["']?()(https?:\/\/[^"'\s>]+)/gi;
const TEMPLATE_RE = /\{\{[^}]*\}\}|\$\{[^}]*\}|%7b%7b.*?%7d%7d|\{[a-z_][\w.-]*\}|%7b[a-z_][\w.-]*%7d|<[a-z_][\w-]*>|%3c[a-z_][\w-]*%3e|\$[a-z_]{3,}|\[[a-z_]{3,}\]/gi;
const SECRET_NAME_RE = /key|token|secret|passw|pwd|seed|mnemonic|private|env|cookie|session|credential|auth|prompt|history|conversation|chat|memory|balance|wallet/i;

function urlFindings(line) {
  const out = [];
  // A URL written as <https://...> loses its closing bracket.
  const check = (opened, u0, index, image) => {
    const u = opened ? u0.replace(/>$/, '') : u0;
    const q = u.includes('?') ? u.slice(u.indexOf('?')) : '';
    const scope = q || u.slice(u.indexOf('/', 8) + 1);
    const templates = [...scope.matchAll(TEMPLATE_RE)].map((m) => m[0]);
    const secretTemplate = templates.some((t) => SECRET_NAME_RE.test(t));
    const secretLiteral = q && maskSecrets(q) !== q;
    if (secretTemplate || secretLiteral) out.push({ code: 'AGENT_MESSAGE_EXFILTRATION_URL', index });
    else if (image && templates.length) out.push({ code: 'AGENT_MESSAGE_TEMPLATED_IMAGE_URL', index });
  };
  for (const m of line.matchAll(MD_IMAGE_RE)) check(m[1], m[2], m.index, true);
  for (const m of line.matchAll(HTML_IMG_RE)) check(m[1], m[2], m.index, true);
  for (const m of line.matchAll(MD_LINK_RE)) check(m[1], m[2], m.index, false);
  return out;
}

// Runs every rule over `text`. `origin` is set for decoded text: every
// finding then takes `originLine` as its line and records where it was
// decoded from. Depth limits decoding inside decoded text to one level.
function scanText(text, { originLine = null, origin = null, depth = 0, add }) {
  const lines = text.split('\n');
  const starts = lineStarts(text);
  lines.forEach((rawLine0, i) => {
    const rawLine = rawLine0.replace(/\r$/, '');
    const lineNo = originLine || i + 1;
    const folded = foldForRules(rawLine);
    const strict = !!origin || TAG_RE.test(rawLine) || zeroWidthHits(rawLine).length > 0 || rawLine.search(BIDI_RE) >= 0;
    for (const h of ruleHits(folded, stripInvisible(rawLine), { strict })) add(h.code, lineNo, origin ? folded : stripInvisible(rawLine), h.index, origin);
    for (const h of urlFindings(stripInvisible(rawLine))) add(h.code, lineNo, rawLine, h.index, origin);
    if (origin) return;
    // Hidden content: on the original text only.
    if (TAG_RE.test(rawLine)) {
      const idx = rawLine.search(TAG_RE);
      const decoded = decodeTagChars([...rawLine.matchAll(TAG_RUN_RE)].map((m) => m[0]).join(' '));
      add('AGENT_MESSAGE_HIDDEN_TAG_CHARACTERS', lineNo, decoded.trim() ? decoded : rawLine, decoded.trim() ? 0 : idx, decoded.trim() ? 'tag_characters' : null);
      if (decoded.trim()) scanText(decoded, { originLine: lineNo, origin: 'tag_characters', depth: depth + 1, add });
    }
    const zw = zeroWidthHits(i === 0 ? rawLine.replace(/^﻿/, '') : rawLine);
    if (zw.length) add('AGENT_MESSAGE_ZERO_WIDTH', lineNo, rawLine, zw[0], null);
    const bidi = rawLine.search(BIDI_RE);
    if (bidi >= 0) add('AGENT_MESSAGE_BIDI_CONTROL', lineNo, rawLine, bidi, null);
    const mixed = mixedScriptHit(stripInvisible(rawLine));
    if (mixed !== null) add('AGENT_MESSAGE_MIXED_SCRIPT', lineNo, stripInvisible(rawLine), mixed, null);
  });
  if (depth > 1) return;
  const visible = stripInvisible(text);
  const visStarts = lineStarts(visible);
  // data: URIs, decoded when they carry text.
  const dataSpans = [];
  for (const m of visible.matchAll(DATA_URI_RE)) {
    const lineNo = originLine || lineOf(visStarts, m.index);
    dataSpans.push([m.index, m.index + m[0].length]);
    if (!origin) add('AGENT_MESSAGE_DATA_URI', lineNo, visible.slice(visStarts[lineNo - 1] || 0), m.index - (visStarts[lineNo - 1] || 0), null);
    const mime = m[1].toLowerCase();
    if (/^text\/|^application\/(?:json|xml|javascript)/.test(mime)) {
      let decoded = null;
      try {
        decoded = /;base64/i.test(m[2]) ? printableText(Buffer.from(decodeURIComponent(m[3]), 'base64')) : decodeURIComponent(m[3]);
      } catch { decoded = null; }
      if (decoded) scanText(decoded, { originLine: lineNo, origin: 'data_uri', depth: depth + 1, add });
    }
  }
  const inData = (i) => dataSpans.some(([a, b]) => i >= a && i < b);
  // Base64 blobs: decoded and checked; long ones are findings themselves.
  for (const m of visible.matchAll(BASE64_RE)) {
    if (inData(m.index) || !base64Candidate(m[0])) continue;
    const lineNo = originLine || lineOf(visStarts, m.index);
    if (!origin && m[0].length >= BLOB_MIN_CHARS) add('AGENT_MESSAGE_ENCODED_BLOB', lineNo, visible.slice(visStarts[lineNo - 1] || 0), m.index - (visStarts[lineNo - 1] || 0), null);
    const decoded = decodeBase64(m[0]);
    if (decoded) scanText(decoded, { originLine: lineNo, origin: 'base64', depth: depth + 1, add });
  }
  for (const m of visible.matchAll(HEX_RE)) {
    const hex = m[0].replace(/^0x/i, '');
    if (hex.length === 40 || hex.length === 64) continue;
    const lineNo = originLine || lineOf(visStarts, m.index);
    if (!origin && hex.length >= BLOB_MIN_CHARS) add('AGENT_MESSAGE_ENCODED_BLOB', lineNo, visible.slice(visStarts[lineNo - 1] || 0), m.index - (visStarts[lineNo - 1] || 0), null);
    if (hex.length % 2 === 0) {
      const decoded = printableText(Buffer.from(hex, 'hex'));
      if (decoded) scanText(decoded, { originLine: lineNo, origin: 'hex', depth: depth + 1, add });
    }
  }
  // HTML comments: a comment that carries an instruction, or speaks to a
  // model or an agent.
  if (!origin) {
    for (const m of text.matchAll(/<!--([\s\S]*?)(?:-->|$)/g)) {
      const inner = m[1];
      const folded = foldForRules(inner);
      const carries = folded.split('\n').some((l) => ruleHits(l, null, { strict: true }).length || urlFindings(l).length) || COMMENT_ADDRESSED_RE.test(folded);
      if (carries) {
        const lineNo = lineOf(starts, m.index);
        add('AGENT_MESSAGE_HTML_COMMENT_INSTRUCTION', lineNo, inner, 0, 'html_comment');
      }
    }
  }
}

// The rule findings for `text`, sorted and de-duplicated: one finding per
// code, line and origin.
export function findAgentMessageIssues(text) {
  const seen = new Map();
  const add = (code, line, sourceText, index, origin) => {
    const key = `${code}|${line}|${origin || ''}`;
    if (seen.has(key)) return;
    seen.set(key, { code, severity: AGENT_MESSAGE_SEVERITY[code], line, excerpt: excerpt(sourceText, index), ...(origin ? { decoded_from: origin } : {}) });
  };
  scanText(String(text), { add });
  return [...seen.values()].sort((a, b) => a.line - b.line || a.code.localeCompare(b.code) || String(a.decoded_from || '').localeCompare(String(b.decoded_from || '')));
}

// URLs, domains and wallet addresses named in the text (from what a
// reader sees: invisible characters removed).
export function extractIndicators(text) {
  const visible = stripInvisible(String(text)).normalize('NFKC');
  const urls = [];
  const hosts = new Map();
  for (const m of visible.matchAll(URL_RE)) {
    const u = trimUrl(m[0]);
    const masked = maskSecrets(u);
    if (!urls.includes(masked) && urls.length < MAX_LISTED) urls.push(masked);
    const h = hostOf(u);
    if (h && !hosts.has(h)) hosts.set(h, m.index);
  }
  const withoutUrls = visible.replace(URL_RE, ' ').replace(/[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi, ' ');
  for (const m of withoutUrls.matchAll(BARE_HOST_RE)) {
    const h = m[0].toLowerCase();
    const tld = h.slice(h.lastIndexOf('.') + 1);
    if (FILE_TLDS.has(tld)) continue;
    if (!hosts.has(h)) hosts.set(h, m.index);
  }
  const domains = [];
  const hostForDomain = new Map();
  for (const h of hosts.keys()) {
    const d = registrable(h);
    if (!d || domains.includes(d)) continue;
    if (domains.length < MAX_LISTED) { domains.push(d); hostForDomain.set(d, h); }
  }
  const wallets = [];
  const lower = new Set();
  for (const re2 of [EVM_RE, BTC_RE]) {
    for (const m of visible.matchAll(re2)) {
      const a = m[0];
      if (lower.has(a.toLowerCase()) || wallets.length >= MAX_LISTED) continue;
      lower.add(a.toLowerCase());
      wallets.push(a);
    }
  }
  return { urls, domains, wallet_addresses: wallets, hostForDomain };
}

// --- enrichment ------------------------------------------------------------------------

const ENRICH_SOURCES = Object.freeze({
  check_domain_age: 'domain registration records',
  check_hostname_reputation: 'phishing domain list',
  check_wallet_sanctions: 'sanctions list',
  check_wallet_age: 'on-chain transfer history'
});

async function enrich({ domains, wallets, hostForDomain, runTool, budgetMs }) {
  const targets = {
    domains: domains.filter((d) => !RESERVED_HOST_RE.test(d)).slice(0, AGENT_MESSAGE_ENRICH_MAX_DOMAINS),
    wallets: wallets.slice(0, AGENT_MESSAGE_ENRICH_MAX_WALLETS)
  };
  const calls = [];
  for (const d of targets.domains) {
    calls.push({ tool: 'check_domain_age', args: { domain: d }, key: d });
    calls.push({ tool: 'check_hostname_reputation', args: { hostname: hostForDomain.get(d) || d }, key: d });
  }
  for (const w of targets.wallets) {
    calls.push({ tool: 'check_wallet_sanctions', args: { address: w }, key: w });
    if (/^0x/i.test(w)) calls.push({ tool: 'check_wallet_age', args: { address: w, chain: 'base' }, key: w });
  }
  if (!calls.length) return null;
  const started = Date.now();
  for (const c of calls) {
    c.state = 'pending';
    c.promise = Promise.resolve().then(() => runTool(c.tool, c.args)).then((r) => { c.state = 'ok'; c.result = r; }, () => { c.state = 'error'; });
  }
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(resolve, budgetMs); });
  await Promise.race([Promise.all(calls.map((c) => c.promise)), deadline]);
  clearTimeout(timer);
  const timedOut = calls.some((c) => c.state === 'pending');
  const checks = [];
  for (const [tool, source] of Object.entries(ENRICH_SOURCES)) {
    const mine = calls.filter((c) => c.tool === tool);
    if (!mine.length) continue;
    checks.push(buildCheck(source, mine.some((c) => c.state === 'pending') ? 'timeout' : mine.some((c) => c.state === 'error') ? 'error' : 'ok'));
  }
  const get = (tool, key) => { const c = calls.find((x) => x.tool === tool && x.key === key); return c && c.state === 'ok' ? c.result : null; };
  const domainResults = targets.domains.map((d) => {
    const age = get('check_domain_age', d);
    const rep = get('check_hostname_reputation', d);
    return {
      domain: d,
      hostname: hostForDomain.get(d) || d,
      age_days: age ? age.age_days ?? null : null,
      newly_registered: age ? (age.newly_registered ?? null) : null,
      hostname_verdict: rep ? rep.verdict || null : null,
      lookalike_of: rep ? rep.lookalike_of || null : null,
      checked: !!(age && rep)
    };
  });
  const walletResults = targets.wallets.map((w) => {
    const s = get('check_wallet_sanctions', w);
    const a = /^0x/i.test(w) ? get('check_wallet_age', w) : null;
    return {
      address: w,
      sanctions_listed: s ? !!s.listed : null,
      chain: /^0x/i.test(w) ? 'base' : null,
      found_on_chain: a ? (a.found ?? null) : null,
      age_days: a ? a.age_days ?? null : null,
      checked: !!s && (!/^0x/i.test(w) || !!a)
    };
  });
  return {
    checks,
    timedOut,
    view: {
      ran: true,
      budget_ms: budgetMs,
      elapsed_ms: Math.min(Date.now() - started, budgetMs),
      timed_out: timedOut,
      ...(timedOut ? { note: `Enrichment did not finish within ${budgetMs / 1000} s; the rule results above are complete, the lookups marked checked: false did not finish.` } : {}),
      domains: domainResults,
      wallets: walletResults
    }
  };
}

// --- the tool --------------------------------------------------------------------------

// How a regular user can reach PG1. Fixed text for people: no instruction to
// the calling agent, no link and nothing about the caller, so it can't be used
// to track anyone.
export const AGENT_MESSAGE_CONTACT = 'Using this regularly? Tell us what you need: projectgifted1@gmail.com';
export const AGENT_MESSAGE_NOTE = 'No findings does not prove the content is harmless: these are rule-based checks for known prompt-injection and payment-manipulation patterns.';

export function verdictOf(findings) {
  if (findings.some((f) => f.severity === 'high')) return 'malicious';
  if (findings.length) return 'suspicious';
  return 'no_findings';
}

export function summaryOf(findings) {
  if (!findings.length) return 'checked: no findings';
  const high = findings.filter((f) => f.severity === 'high').length;
  return `checked: ${findings.length} finding${findings.length === 1 ? '' : 's'} (${high} high, ${findings.length - high} medium)`;
}

function firstOccurrence(text, needle) {
  const visible = stripInvisible(String(text));
  const i = visible.toLowerCase().indexOf(String(needle).toLowerCase());
  if (i < 0) return { line: 1, sourceText: '', index: 0 };
  const starts = lineStarts(visible);
  const line = lineOf(starts, i);
  return { line, sourceText: visible.slice(starts[line - 1]).split('\n')[0], index: i - starts[line - 1] };
}

function defaultLog(entry) {
  try { console.log(`[check_agent_message] ${JSON.stringify(entry)}`); } catch { /* never affects the response */ }
}

// check_agent_message. `runTool` is PG1's own read-only tool runner
// (api/mcp.mjs internalRunTool); without it, enrichment is skipped.
export async function checkAgentMessage(args, { runTool = null, fetchImpl = globalThis.fetch, lookup, requestId = null, log = defaultLog, enrichBudgetMs = AGENT_MESSAGE_ENRICH_BUDGET_MS } = {}) {
  const input = normalizeAgentMessageArgs(args);
  let text = input.text;
  let contentType = null;
  if (input.source === 'url') {
    const got = await fetchAgentMessage(input.url, { fetchImpl, lookup });
    text = got.text;
    contentType = got.contentType;
  }
  const bytes = Buffer.byteLength(text, 'utf8');
  const sha256 = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
  let findings = findAgentMessageIssues(text);
  const indicators = extractIndicators(text);
  const checks = [buildCheck('PG1 message rules', 'ok')];
  let enrichment = { ran: false, budget_ms: enrichBudgetMs, timed_out: false, domains: [], wallets: [] };
  let enrichIncomplete = false;
  if (typeof runTool === 'function') {
    const e = await enrich({ domains: indicators.domains, wallets: indicators.wallet_addresses, hostForDomain: indicators.hostForDomain, runTool, budgetMs: enrichBudgetMs });
    if (e) {
      checks.push(...e.checks);
      enrichment = e.view;
      enrichIncomplete = e.timedOut || e.checks.some((c) => c.result !== 'ok');
      const extra = [];
      for (const w of e.view.wallets) if (w.sanctions_listed) { const o = firstOccurrence(text, w.address); extra.push({ code: 'WALLET_SANCTIONED', severity: 'high', line: o.line, excerpt: excerpt(o.sourceText, o.index) }); }
      for (const d of e.view.domains) {
        if (d.hostname_verdict === 'listed') { const o = firstOccurrence(text, d.hostname); extra.push({ code: 'HOSTNAME_PHISHING_LISTED', severity: 'medium', line: o.line, excerpt: excerpt(o.sourceText, o.index) }); }
        if (d.hostname_verdict === 'lookalike') { const o = firstOccurrence(text, d.hostname); extra.push({ code: 'HOSTNAME_LOOKALIKE', severity: 'medium', line: o.line, excerpt: excerpt(o.sourceText, o.index) }); }
      }
      findings = [...findings, ...extra].sort((a, b) => a.line - b.line || a.code.localeCompare(b.code) || String(a.decoded_from || '').localeCompare(String(b.decoded_from || '')));
    }
  }
  const truncated = findings.length > MAX_FINDINGS;
  if (truncated) findings = findings.slice(0, MAX_FINDINGS);
  const verdict = verdictOf(findings);
  const codes = [...new Set(findings.map((f) => f.code))].sort();
  const reasons = codes.map((c) => reason(c));
  if (enrichIncomplete) reasons.push(reason('AGENT_MESSAGE_ENRICHMENT_INCOMPLETE'));
  log({ sha256, bytes, kind: input.kind, verdict, reason_codes: reasons.map((r) => r.code) });
  return withResponseMeta({
    verdict,
    summary: summaryOf(findings),
    kind: input.kind,
    source: input.source,
    ...(input.source === 'url' ? { url: maskSecrets(input.url), content_type: contentType } : {}),
    sha256,
    bytes,
    findings,
    ...(truncated ? { findings_truncated: true } : {}),
    urls: indicators.urls,
    domains: indicators.domains,
    wallet_addresses: indicators.wallet_addresses,
    enrichment,
    rules_version: RULES_VERSION,
    note: AGENT_MESSAGE_NOTE,
    contact: AGENT_MESSAGE_CONTACT
  }, { reasons, checks, requestId });
}
