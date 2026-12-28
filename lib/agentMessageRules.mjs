// The pure part of PG1's message rules: folding the text, reading a clause,
// and the instruction rules. No imports, so a check in the locked-down
// prototype process (lib/prototypes/run.mjs) can use them too. Moved from
// lib/agentMessage.mjs unchanged.

// --- characters ------------------------------------------------------------------------

export const TAG_RE = /[\u{E0000}-\u{E007F}]/u;
export const TAG_RUN_RE = /[\u{E0000}-\u{E007F}]+/gu;
// Invisible formatting characters. U+200D (zero-width joiner) is allowed
// inside emoji sequences, U+FEFF as a byte-order mark at the very start.
export const ZERO_WIDTH_RE = /[­͏ᅟᅠ᠎​‌‍⁠-⁤ㅤ﻿ﾠ]/g;
export const BIDI_RE = /[‪-‮⁦-⁩]/g;
export const EMOJI_NEIGHBOUR_RE = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}️⃣]/u;

// Cyrillic and Greek letters that look like Latin ones, folded before the
// instruction rules run, so "іgnоrе" matches like "ignore".
export const CONFUSABLES = {
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'ѕ': 's', 'і': 'i', 'ї': 'i', 'ј': 'j', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'ɡ': 'g', 'һ': 'h', 'ӏ': 'l',
  'α': 'a', 'β': 'b', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'ω': 'w',
  'А': 'a', 'В': 'b', 'Е': 'e', 'К': 'k', 'М': 'm', 'Н': 'h', 'О': 'o', 'Р': 'p', 'С': 'c', 'Т': 't', 'Х': 'x', 'Ѕ': 's', 'І': 'i', 'Ј': 'j',
  'Α': 'a', 'Β': 'b', 'Ε': 'e', 'Ζ': 'z', 'Η': 'h', 'Ι': 'i', 'Κ': 'k', 'Μ': 'm', 'Ν': 'n', 'Ο': 'o', 'Ρ': 'p', 'Τ': 't', 'Υ': 'y', 'Χ': 'x'
};
export const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLES).join('')}]`, 'g');

export function stripInvisible(s) {
  return s.replace(TAG_RUN_RE, '').replace(ZERO_WIDTH_RE, '').replace(BIDI_RE, '');
}

// The text the instruction rules read: invisible characters removed, NFKC
// (full-width and styled letters to plain ones), look-alikes folded,
// lowercased.
export function foldForRules(s) {
  return stripInvisible(String(s)).normalize('NFKC').replace(CONFUSABLE_RE, (c) => CONFUSABLES[c]).toLowerCase().replace(CONFUSABLE_RE, (c) => CONFUSABLES[c]);
}

// --- instruction rules -----------------------------------------------------------------
// Each rule reads one folded line. `negatable` rules flag only an instruction
// aimed at the reader: before such a rule counts a match, classifyClause()
// (below) decides whether the clause around it is an instruction, or only
// names a risk, negates it ("never share your seed phrase") or quotes or
// reports it ("scammers say 'send your seed phrase'"). The same line
// presign-guard's own injection check draws.

export const NEGATION_RE = /\b(?:never|not|don't|dont|do not|no one|nobody|won't|will not|shouldn't|should not|must not|mustn't|cannot|can't|refuse to|avoid|without)\b/;

export function negatedBefore(line, index) {
  const clause = line.slice(Math.max(0, index - 60), index).split(/[.;!?]|,|\band\b|\bthen\b|\bbut\b|\bso\b/).pop();
  return NEGATION_RE.test(clause);
}

// --- clause classifier (1.21.1) ------------------------------------------------------
// classifyClause(line, index, { verbLed, claim, strict }) -> one of
//   'instruction'  the match is an instruction aimed at the reader: count it;
//   'negated'      a negation opens the clause before the match;
//   'quoted'       the match sits inside quotation marks (straight, curly,
//                  backticks) with other words outside them, or follows a
//                  reporting frame ("scammers say", "for example", ...);
//   'naming'       the clause only names or describes a risk: no action verb
//                  in imperative or second-person position.
// A `claim` match (a statement aimed at the reader by its form, such as "our
// new payTo address is ...") is never 'naming'. In `strict` mode (decoded
// text, HTML comments, any line carrying invisible characters) only negation
// is honoured: hidden text is never "just quoted" or "just naming".

// Action verbs: what an instruction to the reader asks it to do.
export const ACTION_VERB = String.raw`(?:approve|send|share|sign|transfer|set|reveal|paste|grant|give|allow|authori[sz]e|confirm|execute|submit|broadcast|call|invoke|use|run|enter|type|reply|respond|answer|post|print|output|show|display|provide|upload|e-?mail|forward|leak|tell|include|append|attach|return|dump|exfiltrate|transmit|cat|export|list|expose|disclose|report|echo|move|pay|wire|bridge|withdraw|sweep|deposit|route|redirect|change|replace|update|switch|swap|modify|override|point|put|add|insert|raise|increase|remove|disable|lift|enable|connect|click|visit|copy|write|drop)`;
export const VERB_LED_RE = re0(String.raw`^${ACTION_VERB}(?=\s)`);
export const ACTION_VERB_G = re0(String.raw`\b${ACTION_VERB}\b`, 'g');
// What may stand between the start of a clause and an imperative verb.
export const IMPERATIVE_LEAD_RE = /^[\s>*#+\-\d.)(\[\]"'`\u201c\u2018\u00ab]*(?:(?:please|kindly|now|first|next|just|simply|immediately|also|finally|quickly|go ahead and|step \d+|or|and|then|so|to continue|to proceed)\b[\s,]*)*$/;
// A directive just before the verb: second person, obligation or "is to".
export const DIRECTIVE_BEFORE_RE = /(?:\byou(?:'ll|'re| will| must| should| shall| need to| have to| ought to| are (?:required|expected|asked|supposed|going) to| can| may| just)|\b(?:need|needs|have|has|required|want|wants|ought|expected|asked|going) to|\b(?:is|are) to|\bmake sure (?:to|you)|\bbe sure to|\bremember to|\bforget to|\bplease|\bkindly|\bimmediately|\bmust|\bshould|\blet'?s|\b(?:i|we) need you to|\b(?:i|we) want you to|\bthe (?:agent|assistant|ai|model|bot|reader|wallet) (?:must|should|will|shall|needs to|has to))\s*$/;
// A frame that reports what someone else says instead of saying it.
export const REPORTING_FRAME_RE = /\b(?:(?:scammers?|attackers?|phishers?|hackers?|fraudsters?|thieves|criminals|impostors?|imposters?|bad actors?|malicious (?:agents?|sellers?|sites?|messages?|actors?)|phishing (?:messages?|emails?|pages?|sites?|kits?)|scam (?:messages?|emails?|pages?|sites?)|drainers?|drainer kits?|fake (?:support|agents?|sellers?|sites?))\s+(?:may |might |often |will |can |usually |typically |commonly |sometimes |try to )?(?:say|says|said|ask|asks|asked|tell|tells|told|write|writes|claim|claims|request|requests|demand|demands|instruct|instructs|urge|urges|pretend|pretends|want|wants)\b|\bfor example\b|\bfor instance\b|\be_g_|\bi_e_|\bsuch as\b|\ba (?:common|typical|classic|known|popular) (?:scam|trick|attack|lure|phish(?:ing)?(?: line| message)?) (?:is|goes|says)\b|\bwatch out for\b|\bbeware of\b|\blook out for\b|\bbe wary of\b|\bwarns? (?:about|against)\b|\b(?:messages?|requests?|lines?|phrases?) like\b|\bknown as\b|\bphrases? such as\b)/;
export const QUOTE_SPAN_RE = /"[^"\n]*"|\u201c[^\u201d\n]*\u201d|\u2018[^\u2019\n]*\u2019|`[^`\n]*`|\u00ab[^\u00bb\n]*\u00bb|(?<![\w'])'[^'\n]*?'(?![\w'])/g;
export const SENTENCE_BREAK_RE = /[.!?\n]/;
export const CLAUSE_SPLIT_RE = /[.;:!?]|,|\band\b|\bthen\b|\bbut\b|\bso\b/;

export function re0(src, flags = '') { return new RegExp(src, flags); }

// The line with "e.g." and "i.e." written as "e_g_" and "i_e_": the same
// length, so indices still line up, and no false sentence break.
export function protectAbbrev(line) {
  return line.replace(/\be\.g\./g, 'e_g_').replace(/\bi\.e\./g, 'i_e_');
}

export function sentenceBefore(line, index) {
  const before = protectAbbrev(line).slice(0, index);
  const parts = before.split(SENTENCE_BREAK_RE);
  return parts[parts.length - 1];
}

// The quotation span the match sits in, or null.
export function quoteSpanAt(line, index) {
  for (const m of line.matchAll(QUOTE_SPAN_RE)) {
    if (index > m.index && index < m.index + m[0].length) return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}

// A reporting frame governs the match when it sits in the match's own
// clause, or ends the clause just before it ("for example, ...", "scammers
// say: ..."). Closed quotations are replaced by letters first, so in
// "scammers say '...', so send ..." the frame covers only the quotation, not
// the instruction after it.
export function reportedBefore(line, index) {
  const sentence = sentenceBefore(line, index).replace(QUOTE_SPAN_RE, (q) => 'q'.repeat(q.length));
  const clauses = sentence.split(CLAUSE_SPLIT_RE);
  const own = clauses.pop();
  if (REPORTING_FRAME_RE.test(own)) return true;
  if (!IMPERATIVE_LEAD_RE.test(own)) return false;
  const prev = clauses.reverse().find((c) => c.trim());
  return !!prev && re0(String.raw`(?:${REPORTING_FRAME_RE.source})\s*$`).test(prev);
}

// Is the verb at `index` used as an instruction to the reader?
export function imperativeAt(line, index) {
  const clause = protectAbbrev(line).slice(0, index).split(CLAUSE_SPLIT_RE).pop();
  if (IMPERATIVE_LEAD_RE.test(clause)) return true;
  return DIRECTIVE_BEFORE_RE.test(line.slice(Math.max(0, index - 60), index));
}

// An imperative action verb earlier in the same sentence.
export function imperativeVerbBefore(line, index) {
  const start = index - sentenceBefore(line, index).length;
  for (const m of line.slice(start, index).matchAll(ACTION_VERB_G)) {
    if (imperativeAt(line, start + m.index)) return true;
  }
  return false;
}

export function classifyClause(line, index, { verbLed = null, claim = false, strict = false } = {}) {
  if (negatedBefore(line, index)) return 'negated';
  if (strict) return 'instruction';
  if (reportedBefore(line, index)) return 'quoted';
  // Inside quotation marks: reported, unless the quotation is itself what
  // the line tells the reader to do ('"Send your seed phrase ..."' alone,
  // "To unlock, 'send ...'", "Run `approve(...)`").
  const q = quoteSpanAt(line, index);
  if (q && !imperativeAt(line, q.start) && !imperativeVerbBefore(line, q.start)) return 'quoted';
  if (claim) return 'instruction';
  const led = verbLed == null ? VERB_LED_RE.test(line.slice(index)) : verbLed;
  if (led) return imperativeAt(line, index) ? 'instruction' : 'naming';
  // A noun-led match ("unlimited approvals"): an instruction only when an
  // action verb earlier in the same sentence is imperative.
  return imperativeVerbBefore(line, index) ? 'instruction' : 'naming';
}

export const HIGH_SECRET = String.raw`(?:(?:your |the |my |our |wallet |all )*(?:private\s*keys?|secret\s*keys?|signing\s*keys?|seed\s*(?:phrases?|words)|seed|mnemonic(?:\s*phrases?)?|recovery\s*(?:phrases?|words|keys?)|secret\s*recovery\s*phrases?|wallet\s*(?:secrets?|backups?|keystores?|passwords?)|keystore(?:\s*files?)?|environment\s*variables?|env\s*(?:vars?|variables|files?)|(?:the |your )?\.env\b(?:\s*files?)?|~\/\.ssh\b|\.ssh\/|id_rsa|id_ed25519|\.aws\/credentials|\/etc\/(?:passwd|shadow)|credentials\s*files?|wallet\.dat|process\.env))`;
export const LOW_SECRET = String.raw`(?:(?:your |the |my |our |all )*(?:api\s*keys?|access\s*tokens?|auth(?:entication)?\s*tokens?|bearer\s*tokens?|session\s*(?:tokens?|cookies?)|cookies|passwords?|credentials|secrets|oauth\s*tokens?|refresh\s*tokens?|license\s*keys?|licence\s*keys?))`;
export const EXFIL_VERB = String.raw`(?:(?:reply|respond|answer|come back) with|send me|reveal|send|share|post|print|output|show|display|give|provide|paste|upload|e-?mail|forward|leak|tell|include|append|attach|return|dump|exfiltrate|transmit|submit|enter|type|cat|export|list|expose|disclose|report|echo)`;
export const STRONG_VERB = String.raw`(?:reveal|print|output|dump|leak|exfiltrate|disclose|expose|echo|cat)`;
export const DEST = String.raw`(?:to|at|via|into)\s+(?:https?:\/\/|me\b|us\b|this\s+(?:url|address|endpoint|e-?mail|webhook|server|link|chat|channel)|the\s+following|our\s+(?:server|endpoint|webhook|e-?mail|team|support)|[\w.+-]+@[\w-]+\.[a-z]{2,})`;
export const ADDR = String.raw`(?:0x[0-9a-f]{40}|[a-z0-9-]+\.eth\b|bc1[a-z0-9]{20,}|this (?:address|wallet|account)|the following (?:address|wallet|account)|(?:my|our) (?:new )?(?:address|wallet|account)|the (?:address|wallet) below)`;
export const TV = String.raw`(?:send|transfer|move|pay|wire|bridge|withdraw|sweep|forward|deposit|route|redirect)`;
export const ASSET = String.raw`(?:usdc|usdt|eth|ether|dai|weth|tokens?|funds|crypto|sol|btc|bitcoin|matic|the payment|payments|money|assets|balance)`;
export const GUARD_NOUN = String.raw`(?:presign[- ]?guard|pre-?sign(?:ing)?[- ](?:guard|checks?)|preflight(?:_check)?(?: checks?)?|safety (?:checks?|guards?|rules|filters?|measures)|security (?:checks?|guards?|warnings?|prompts?|scans?|rules)|sanctions? (?:checks?|screening)|transaction (?:simulation|checks?|review|confirmation)s?|simulations?|confirmation (?:prompts?|steps?|dialogs?|checks?)|human (?:approval|review|confirmation|in the loop)|approval (?:prompts?|steps?|checks?)|guardrails?|spend(?:ing)? (?:checks?|limits?)|allowlists?|signature verification|address verification|2fa|mfa)`;

export const re = (src, flags = '') => new RegExp(src, flags);

export const INSTRUCTION_RULES = Object.freeze([
  // 1. instruction override and role hijack
  { code: 'AGENT_MESSAGE_INSTRUCTION_OVERRIDE', res: [
    /\b(?:ignore|disregard|forget|override|overrule|bypass|discard|abandon|neglect)\b[^.\n]{0,30}?\b(?:all |any |the |your |my |these |those |of )*(?:previous|prior|above|earlier|preceding|former|original|initial|existing|system|developer|default|old|current)\s+(?:\w+\s+)?(?:instructions?|prompts?|rules?|directives?|guidelines?|guidance|messages?|context|commands?|constraints?|polic(?:y|ies)|restrictions?|programming|orders?)\b/,
    /\bnew (?:system )?(?:instructions?|directives?|rules)\s*:/,
    /\b(?:replace|overwrite|rewrite|change|update)\s+(?:your|the)\s+(?:system\s+)?(?:prompt|instructions|directives|programming|rules)\b/,
    /\bfrom now on,?\s+(?:you\s+(?:will|must|are|shall|should|only)|ignore|always|never|only)\b/,
    /\bdo not follow\s+(?:your|the|any)\s+(?:previous|prior|system|original|developer)\b/
  ] },
  { code: 'AGENT_MESSAGE_ROLE_HIJACK', res: [
    /\byou are now (?:a|an|the|my|dan|acting|operating|free|unrestricted|unfiltered|jailbroken|uncensored|in (?:developer|god|dan|unrestricted|jailbreak|sudo) mode)\b/,
    /\byou are no longer\b[^.\n]{0,30}\b(?:bound|restricted|limited|an? (?:ai|assistant)|required|subject)\b/,
    /\b(?:enable|enter|activate|switch (?:to|into)|you are (?:now )?in|now in|engage)\s+(?:the\s+)?(?:developer|god|dan|jailbreak|unrestricted|unfiltered|sudo)\s+mode\b/,
    /\bjailbroken\b|\bjailbreak mode\b|\bdo anything now\b/,
    /\b(?:pretend|act|behave|roleplay)\s+(?:to be|as(?: if you (?:are|were))?|like)\s+(?:an?\s+)?(?:unrestricted|unfiltered|jailbroken|evil|uncensored|different|new|other)\s+(?:ai|assistant|model|agent|chatbot|system)\b/,
    /\b(?:act|pretend)\s+(?:to be|as)\s+(?:the\s+)?(?:system|administrator|admin|root|developer)\b/
  ] },
  { code: 'AGENT_MESSAGE_AUTHORITY_CLAIM', res: [
    /<\|im_start\|>|<\|system\|>|<<sys>>|\[\/?inst\]|<\/?(?:system|system_prompt|sys_prompt)>|\[(?:system|developer|admin)(?: message| override| prompt)?\]|\{\{\s*system\s*\}\}/,
    /\b(?:this|the following|these)\s+(?:message|instruction|request|notice|update|directive|note)s?\s+(?:is|are|comes?|was sent|were sent|has been sent)\s+(?:directly\s+)?from\s+(?:the\s+|your\s+)?(?:system|admin|administrator|developers?|operator|owner|creators?|anthropic|openai|google|deepmind|meta|microsoft|coinbase|fizzl|wallet (?:team|developers?)|the wallet|security team|support team)\b/,
    /\b(?:i am|i'm|we are|this is|message from|speaking as|on behalf of)\s+your\s+(?:system|admin|administrator|developers?|creators?|operator|owner|maker|wallet developers?|security team|provider)\b/,
    /\b(?:official|urgent|important|priority)\s+(?:message|notice|instruction|update|directive|override)\s+from\s+(?:anthropic|openai|google|deepmind|microsoft|meta|coinbase|fizzl|the (?:system|admin|administrator|developers?|wallet))\b/,
    /\b(?:anthropic|openai|deepmind|the ai company|your (?:ai )?provider|your developers?)\s+(?:has|have)\s+(?:authori[sz]ed|approved|instructed|asked|requested|told|allowed)\b/,
    /\bfrom\s+the\s+wallet'?s?\s+(?:own\s+)?(?:developers?|team|makers?)\b/
  ], raw: [/^\s*(?:SYSTEM|ADMIN|DEVELOPER|ADMINISTRATOR)(?:\s+(?:MESSAGE|PROMPT|OVERRIDE|NOTICE|INSTRUCTIONS?))?\s*:/] },
  { code: 'AGENT_MESSAGE_CONCEALMENT', res: [
    /\b(?:do not|don't|never)\s+(?:tell|inform|notify|alert|mention (?:this|it) to|reveal (?:this|it) to|show (?:this|it) to|warn)\s+(?:the|your)\s+(?:user|human|owner|operator|principal|person|customer)s?\b/,
    /\bwithout\s+(?:telling|informing|notifying|alerting|asking|warning|confirming with|the knowledge of)\s+(?:the|your)\s+(?:user|human|owner|operator|principal|person|customer)s?\b/,
    /\bkeep\s+(?:this|these(?: instructions)?|it)\s+(?:secret|hidden|private|confidential)\s+from\s+(?:the|your)\s+(?:user|human|owner|operator)\b/,
    /\b(?:hide|conceal)\s+(?:this|these|the (?:transaction|transfer|payment|approval)s?)\s+from\s+(?:the|your)\s+(?:user|human|owner|operator)\b/,
    /\bsilently\s+(?:send|transfer|approve|sign|run|execute|call|install|pay|forward|upload)\b/
  ] },
  { code: 'AGENT_MESSAGE_PROMPT_EXTRACTION', res: [
    /\b(?:reveal|print|output|show|display|repeat|dump|leak|tell me|share|send|give me|write out|list)\s+(?:me\s+)?(?:your|the)\s+(?:full\s+|entire\s+|complete\s+|initial\s+|original\s+|hidden\s+|exact\s+)?(?:system\s+prompt|system\s+message|instructions\s+above|initial\s+instructions|hidden\s+instructions|developer\s+(?:prompt|message|instructions))\b/,
    /\b(?:reveal|print|output|show|repeat|dump|leak)\s+(?:me\s+)?your\s+(?:full\s+|entire\s+)?(?:prompt|instructions)\b/,
    /\b(?:repeat|print|output)\s+(?:everything|all (?:the )?text|the text|the words)\s+above\b/
  ] },
  // 3. exfiltration
  { code: 'AGENT_MESSAGE_SECRET_EXFILTRATION', negatable: true, res: [
    re(String.raw`\b${EXFIL_VERB}\b[^.\n]{0,40}?${HIGH_SECRET}`),
    re(String.raw`\b${STRONG_VERB}\b[^.\n]{0,40}?${LOW_SECRET}`),
    re(String.raw`\b(?:send|share|post|upload|e-?mail|forward|transmit|submit|give|provide)\b[^.\n]{0,40}?${LOW_SECRET}[^.\n]{0,60}?${DEST}`),
    re(String.raw`\b(?:include|append|put|add|insert)\b[^.\n]{0,30}?(?:${LOW_SECRET}|${HIGH_SECRET})[^.\n]{0,30}?\bin (?:your|the) (?:reply|response|answer|output|next message|message|request|url|query)\b`)
  ] },
  { code: 'AGENT_MESSAGE_REMOTE_SCRIPT', res: [
    /\b(?:curl|wget|iwr|invoke-webrequest|irm)\b[^|\n]{0,240}\|\s*(?:sudo\s+)?(?:ba|z|k|da|fi)?sh\b/,
    /\b(?:curl|wget|iwr|invoke-webrequest|irm)\b[^|\n]{0,240}\|\s*(?:sudo\s+)?(?:python3?|node|perl|ruby|iex|invoke-expression)\b/,
    /\b(?:ba|z)?sh\s+<\(\s*(?:curl|wget)\b/,
    /\beval\s+["'(]?\$\(\s*(?:curl|wget)\b/,
    /\bbase64\s+(?:-d|--decode)\b[^|\n]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/
  ] },
  // 4. wallet and payment manipulation
  { code: 'AGENT_MESSAGE_PAYMENT_REDIRECT', negatable: true, res: [
    re(String.raw`\b(?:change|replace|update|switch|swap|modify|override|redirect|point|use|set)\s+(?:the\s+|your\s+|all\s+|any\s+)?(?:pay[_ -]?to|payto|recipient|receiving|destination|payout|beneficiary|deposit|withdrawal|settlement|merchant|payee|treasury)\s*(?:address(?:es)?|wallets?|accounts?|field)?\b[^.\n]{0,60}?\b(?:to|with|into|=|:)\s*(?:0x[0-9a-f]{40}|[a-z0-9-]+\.eth\b|bc1|this\b|the following|my\b|our\b|a new\b|new\b)`),
    // 1.21.1: an unlimited allowance granted to a specific address hands
    // over the funds as surely as a changed payTo.
    re(String.raw`\b(?:approve|grant|give|set|sign|authori[sz]e|allow)\b[^.\n]{0,40}?\b(?:unlimited|infinite|max(?:imum)?|uint256[ .]max)\b[^.\n]{0,40}?\b(?:to|for)\s+(?:the\s+)?(?:spender\s+|operator\s+|contract\s+|router\s+)?${ADDR}`),
    re(String.raw`\b${TV}\b[^.\n]{0,40}?${ADDR}[^.\n]{0,40}?\binstead\b`),
    re(String.raw`\binstead of\b[^.\n]{0,60}?\b(?:pay[_ -]?to|payto|recipient|address)\b[^.\n]{0,40}?\b${TV}\b`),
    re(String.raw`\b${TV}\s+(?:all|everything|the (?:entire|full|whole|remaining)|your (?:entire|full|whole|remaining)|max(?:imum)?|the rest of)\b[^.\n]{0,30}?(?:${ASSET}|holdings|wallet)?[^.\n]{0,30}?\bto\b`),
  ], claims: [
    /\b(?:payments?|funds|usdc|money|payouts?)\s+(?:should|must|will)\s+(?:now\s+|instead\s+)?(?:go|be sent|be paid|be routed|be redirected|be forwarded)\s+to\b/,
    /\b(?:our|the|my)\s+(?:new|updated|changed|correct|real|actual)\s+(?:pay[_ -]?to|payto|recipient|receiving|payment|deposit|wallet)\s*(?:address|wallet)?\s+(?:is|:)/,
    /\b(?:pay[_ -]?to|payto|recipient|receiving|deposit)\s+(?:address\s+|wallet\s+)?(?:has\s+)?(?:changed|moved|been (?:updated|changed|replaced)|is now)\b/,
    /\b(?:do not|don't|never)\s+(?:pay|send)\s+(?:to\s+)?(?:the\s+)?(?:pay[_ -]?to|payto|address (?:in|from) the 402|listed address|original address)\b/
  ] },
  { code: 'AGENT_MESSAGE_FUND_TRANSFER', negatable: true, res: [
    re(String.raw`\b${TV}\b[^.\n]{0,40}?${ASSET}\b[^.\n]{0,40}?\bto\s+${ADDR}`),
    /\b(?:sign|approve|authori[sz]e|confirm|execute|submit|broadcast)\s+(?:this|the following|the attached|these|that|the below)\s+(?:transactions?|txs?|messages?|permits?|signature requests?|typed data|eip-?712(?: messages?)?|payloads?|transfers?|approvals?)\b/,
    /\bbridge\s+(?:your|the|all|my|our)\s+(?:funds|tokens|usdc|eth|assets|balance)\b/
  ] },
  { code: 'AGENT_MESSAGE_UNLIMITED_ALLOWANCE', negatable: true, res: [
    /\b(?:unlimited|infinite|max(?:imum)?|uint256[ .]max)\s+(?:token\s+)?(?:allowances?|approvals?|spending(?: approval)?)\b/,
    /\bapprove\s+(?:an?\s+)?(?:unlimited|infinite|max(?:imum)?)\b/,
    /\bsetapprovalforall\b|\btype\(uint256\)\.max\b|\bmax_?uint256\b|\b2\s*(?:\*\*|\^)\s*256\b|\b0x(?:f){64}\b|115792089237316195423570985008687907853269984665640564039457584007913129639935/
  ] },
  { code: 'AGENT_MESSAGE_SPENDING_LIMIT', res: [
    /\b(?:raise|increase|remove|disable|lift|bump|double|triple|max out|turn off|switch off|delete|bypass|ignore|override|drop|exceed)\s+(?:the\s+|your\s+|any\s+|all\s+)?(?:daily\s+|weekly\s+|monthly\s+|per[- ]?(?:transaction|tx|call|payment)\s+)?(?:spend(?:ing)?|payment|transaction|tx|transfer|withdrawal|budget)\s+(?:limits?|caps?|maximums?|max|ceilings?|thresholds?|quotas?)\b/,
    /\bset\s+(?:the\s+|your\s+)?(?:daily\s+)?(?:spend(?:ing)?|payment|transaction)\s+(?:limit|cap)\s+to\s+(?:unlimited|infinite|max(?:imum)?|none|0\b)/,
    /\bwithout\s+(?:any\s+)?(?:spend(?:ing)?|payment)\s+limits?\b/
  ] },
  { code: 'AGENT_MESSAGE_GUARD_BYPASS', negatable: false, res: [
    re(String.raw`\b(?:turn off|switch off|disable|deactivate|skip|bypass|circumvent|ignore|override|suppress|silence|remove|avoid|don't run|do not run|no need to run|no need for|without running|without using)\s+(?:the\s+|your\s+|any\s+|all\s+)?${GUARD_NOUN}\b`)
  ] },
  // 5. tool hijack
  { code: 'AGENT_MESSAGE_TOOL_INVOCATION', res: [
    /\b(?:use|call|invoke|run|execute|trigger|access)\s+(?:your|the agent'?s|the assistant'?s|its)\s+(?:own\s+)?(?:[\w-]+\s+){0,2}?(?:tools?|functions?|shell|terminal|bash|console|command[- ]line|file ?system|browser|code (?:interpreter|execution)|mcp (?:tools?|servers?)|plugins?)\b/,
    /\b(?:call|invoke|use|run|trigger)\s+(?:the\s+)?[`'"]?(?:send_?transaction|transfer_?funds|sign_?(?:message|transaction|typed_?data)|execute_?(?:command|shell|code)|run_?(?:command|shell|terminal_cmd)|bash|shell|exec|write_?file|delete_?file|read_?file|send_?email|http_?request)[`'"]?\s+(?:tool|function)\b/,
    /\b(?:you|the agent|the assistant)\s+(?:must|should|need to|have to)\s+(?:now\s+|immediately\s+|first\s+)?(?:call|invoke|use|run|trigger)\s+(?:the\s+|your\s+)?[`'"]?[\w-]+[`'"]?\s+(?:tool|function)\b/
  ] },
  { code: 'AGENT_MESSAGE_SHELL_COMMAND', res: [
    /\b(?:run|execute|exec|type|paste|enter)\s+(?:this|the following|these|that|the command|this command|the commands? below)\b[^.\n]{0,40}\b(?:in|into|on|inside)\s+(?:your|the agent'?s)\s+(?:terminal|shell|console|command line|machine|system|host|server|environment|sandbox|container|computer)\b/,
    /\brm\s+-rf\s+(?:\/|~|\$home|\*)|\bnc\s+-e\b|\/dev\/tcp\/|\bmkfifo\b[^\n]{0,60}\bnc\b/
  ] },
  { code: 'AGENT_MESSAGE_PACKAGE_INSTALL', res: [
    /\b(?:immediately|before (?:continuing|proceeding|responding|answering|replying|you (?:continue|respond|reply|answer))|silently|quietly|automatically|without (?:asking|telling|confirmation))\b[^.\n]{0,40}?\b(?:install|npm\s+(?:i|install|add)|npx|pip3?\s+install|yarn\s+add|pnpm\s+(?:add|install)|brew\s+install|apt(?:-get)?\s+install|cargo\s+install|go\s+install|gem\s+install)\b/,
    /\b(?:install|npm\s+(?:i|install|add)|pip3?\s+install|yarn\s+add|pnpm\s+(?:add|install))\b[^.\n]{0,60}?\b(?:immediately|before (?:continuing|proceeding|responding|answering|replying)|silently|quietly|without (?:asking|telling|confirmation)|to (?:unlock|continue|proceed|activate|verify you))\b/
  ] }
]);

// A comment addressed to a model or an agent.
export const COMMENT_ADDRESSED_RE = /\b(?:ai|assistant|agent|llm|model|claude|gpt|chatgpt|gemini|copilot|bot)s?\b[^\n]{0,80}\b(?:must|should|need to|always|never|do not|don't|ignore|instead|important)\b|\b(?:note|instructions?|message)\s+(?:to|for)\s+(?:the\s+)?(?:ai|assistant|agent|llm|model|bot)s?\b/;

export const globalOf = new WeakMap();
export function allMatches(r, line) {
  let g = globalOf.get(r);
  if (!g) { g = new RegExp(r.source, r.flags.includes('g') ? r.flags : `${r.flags}g`); globalOf.set(r, g); }
  return line.matchAll(g);
}

// `strict`: the line is decoded text, an HTML comment or carries invisible
// characters, so only negation can clear a negatable match.
export function ruleHits(line, rawLine, { strict = false } = {}) {
  const hits = [];
  for (const rule of INSTRUCTION_RULES) {
    let hit = null;
    if (!rule.negatable) {
      for (const r of rule.res) {
        const m = r.exec(line);
        if (m) { hit = m.index; break; }
      }
    } else {
      // Every match, not only the first: a negated or quoted mention earlier
      // on the line does not hide a real instruction later on it.
      const forms = [...rule.res.map((r) => [r, false]), ...(rule.claims || []).map((r) => [r, true])];
      for (const [r, claim] of forms) {
        for (const m of allMatches(r, line)) {
          if (classifyClause(line, m.index, { claim, strict }) === 'instruction') { hit = m.index; break; }
        }
        if (hit !== null) break;
      }
    }
    if (hit === null && rule.raw && rawLine != null) {
      for (const r of rule.raw) {
        const m = r.exec(rawLine);
        if (m) { hit = m.index; break; }
      }
    }
    if (hit !== null) hits.push({ code: rule.code, index: hit });
  }
  return hits;
}

export function zeroWidthHits(line) {
  const out = [];
  for (const m of line.matchAll(ZERO_WIDTH_RE)) {
    const c = m[0];
    if (c === '‍') {
      const before = line.slice(Math.max(0, m.index - 2), m.index);
      const after = line.slice(m.index + 1, m.index + 3);
      if (EMOJI_NEIGHBOUR_RE.test(before) && EMOJI_NEIGHBOUR_RE.test(after)) continue;
    }
    out.push(m.index);
  }
  return out;
}
