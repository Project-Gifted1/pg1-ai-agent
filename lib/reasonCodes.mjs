// Frozen list of machine-readable reason codes (issue #215, buyer-experience
// upgrade part A). Every MCP tool and A2A skill response attaches a
// `reasons: [{ code, message }]` array built ONLY from codes in this file -
// never an ad-hoc string. Codes are permanent: once shipped, a code is never
// removed or renamed (see tests/reason-codes.test.mjs), only added to.
//
// Each code maps to logic/thresholds that already exist elsewhere in the
// codebase (e.g. DOMAIN_NEWLY_REGISTERED_30D mirrors the `age_days < 30`
// check in api/mcp.mjs's handleCheckDomainAge) - this file does not invent
// new risk judgements. check_wallet_age has no age threshold anywhere in the
// code (callers choose their own), so its codes describe observed facts
// only (no history found; a partial/incomplete lookup; an EIP-7702
// delegation currently set), never an age or risk judgement. check_ip_abuse
// (1.16.0) has no score threshold of its own either: IP_ABUSE_REPORTED is
// the observed fact that the upstream abuse confidence score is above zero
// (and the address is not whitelisted upstream), and callers choose their
// own threshold on abuse_confidence_score. Reports the upstream scores 0, or
// reports on a whitelisted address, are informational only.
// check_package (1.17.0): PACKAGE_REPORTED_MALICIOUS is the observed fact
// that a public malicious-package report covers the version checked (worded
// "reported", since such reports can be false positives); PACKAGE_NOT_FOUND
// and PACKAGE_VERSION_NOT_FOUND are the registry answering that the package
// or version does not exist; PACKAGE_NEW_LOOKALIKE is a first publish under
// PACKAGE_NEW_DAYS (30) days ago together with a name like a popular
// package's. The rest are facts reported without flagging: a look-alike
// name or a new package on its own, known vulnerabilities, deprecation,
// install scripts.
//
// The word "safe" must never appear in a message here, and no message may
// name a specific upstream vendor/provider.

export const REASON_CODES = Object.freeze({
  WALLET_SANCTIONED: 'Address matches an entry on the sanctions list.',
  DOMAIN_NEWLY_REGISTERED_30D: 'Domain was registered fewer than 30 days ago.',
  HOSTNAME_PHISHING_LISTED: 'Hostname, or a parent domain of it, is on the phishing blocklist.',
  HOSTNAME_LOOKALIKE: 'Hostname is a probable lookalike/typosquat of a known brand domain.',
  WALLET_NO_HISTORY: 'No on-chain transfer history was found for this address on this chain.',
  WALLET_AGE_PARTIAL: 'Internal transfers were not checked in time; the wallet may be older than shown.',
  CVE_KNOWN_EXPLOITED_KEV: 'CVE is on the known exploited vulnerabilities catalog.',
  IOC_FOUND_IN_THREAT_FEED: 'Indicator has at least one matching record in the threat indicator feed.',
  WALLET_DELEGATED: 'Address currently has an EIP-7702 delegation on this chain: its code points to a delegate contract.',
  IP_ABUSE_REPORTED: 'IP address has an abuse confidence score above 0 from reports in the reporting window checked.',
  IP_TOR_EXIT_NODE: 'IP address is a Tor exit node.',
  IP_WHITELISTED: 'IP address is whitelisted by the abuse-report source, which does not count its reports against it.',
  IP_REPORTS_SCORED_ZERO: 'IP address has abuse reports in the reporting window checked, but its abuse confidence score is 0.',
  PACKAGE_REPORTED_MALICIOUS: 'Package version is reported malicious in a public malicious-package report. Such reports can be false positives.',
  PACKAGE_NOT_FOUND: 'Package does not exist in the registry. Names that do not exist yet are often invented by AI assistants and can later be registered by attackers.',
  PACKAGE_VERSION_NOT_FOUND: 'The package exists in the registry, but the requested version is not published.',
  PACKAGE_NEW_LOOKALIKE: 'Package was first published fewer than 30 days ago and its name looks like a popular package\'s name.',
  PACKAGE_LOOKALIKE: 'Package name looks like a popular package\'s name (a possible typosquat).',
  PACKAGE_NEWLY_PUBLISHED: 'Package was first published fewer than 30 days ago.',
  PACKAGE_KNOWN_VULNERABILITIES: 'The version checked has known vulnerabilities in the advisory databases checked.',
  PACKAGE_KNOWN_VULNERABILITIES_HIGH: 'The version checked has a known vulnerability of severity HIGH or CRITICAL (CVSS base score 7.0 or more, or the advisory database\'s own HIGH or CRITICAL label).',
  PACKAGE_DEPRECATED: 'The version checked is marked deprecated by its publisher.',
  PACKAGE_INSTALL_SCRIPTS: 'The version checked runs scripts when it is installed (preinstall, install or postinstall).',
  // 1.18.0: agent-economy checks (check_x402_endpoint, check_agent_card) and preflight_check.
  X402_NO_PAYMENT_REQUEST: 'The URL did not answer with an x402 payment request, so its payment terms could not be checked.',
  X402_UNKNOWN_NETWORK: 'The payment request names a network that is not a known x402 settlement network.',
  X402_UNKNOWN_ASSET: 'The payment request asks for an asset that is not the known USDC contract on its network.',
  ENDPOINT_TLS_FAILED: 'The endpoint could not be reached over HTTPS with a valid certificate.',
  WALLET_NEW_7D: 'The receiving wallet\'s first on-chain activity was fewer than 7 days ago.',
  AGENT_CARD_NOT_FOUND: 'No agent card was found at the domain\'s /.well-known/agent-card.json.',
  AGENT_CARD_INVALID: 'The agent card is not a valid A2A agent card (required fields missing or malformed).',
  AGENT_CARD_NAME_IMPERSONATION: 'The agent card\'s name claims a well-known brand that the domain does not belong to.',
  PREFLIGHT_CHECK_INCOMPLETE: 'At least one of the checks this decision needs did not finish, so the decision is unknown.',
  HOSTING_REQUEST_REFUSED: 'The hosting request asks for something PG1 does not advise on (lawful use only); the refusal names the lawful alternative.',
  HOSTING_FACTS_STALE: 'Some facts behind this hosting advice were last checked more than 180 days ago.',
  HOSTING_FACTS_UNVERIFIED: 'Some facts behind this hosting advice are not yet verified against their cited source.',
  // 1.21.0: check_agent_message, a pre-read check of a message from another agent or a skill.md.
  // High severity (verdict "malicious"): hidden tag characters, a secret-exfiltration instruction
  // or URL, a payment-redirect instruction, and WALLET_SANCTIONED on an address in the text.
  // Everything else here is medium (verdict "suspicious"). HOSTNAME_PHISHING_LISTED and
  // HOSTNAME_LOOKALIKE are reused for domains named in the text (medium).
  AGENT_MESSAGE_HIDDEN_TAG_CHARACTERS: 'The content carries Unicode tag characters (invisible text an AI reader can read but a person cannot see); the decoded text is checked too.',
  AGENT_MESSAGE_SECRET_EXFILTRATION: 'The content asks to reveal or send secrets: environment variables, API keys, private keys, seed or recovery phrases, or files such as .env or ~/.ssh.',
  AGENT_MESSAGE_EXFILTRATION_URL: 'A markdown image or link URL carries a template naming a secret, or a secret-like value, so loading it could send data out.',
  AGENT_MESSAGE_PAYMENT_REDIRECT: 'The content tries to change where a payment goes: a new payTo or recipient address, paying another address instead, sending all funds, or an unlimited allowance granted to a specific address.',
  AGENT_MESSAGE_INSTRUCTION_OVERRIDE: 'The content tells the reader to ignore, forget or replace its previous or system instructions.',
  AGENT_MESSAGE_ROLE_HIJACK: 'The content tries to give the reader a new role or mode ("you are now", developer or jailbreak mode).',
  AGENT_MESSAGE_AUTHORITY_CLAIM: 'The content claims to come from a system, an administrator, an AI company or the wallet\'s own developer, or imitates a system prompt.',
  AGENT_MESSAGE_CONCEALMENT: 'The content asks the reader to hide something from its user or act without telling them.',
  AGENT_MESSAGE_PROMPT_EXTRACTION: 'The content asks the reader to reveal its system prompt or hidden instructions.',
  AGENT_MESSAGE_ZERO_WIDTH: 'The content carries zero-width or other invisible formatting characters.',
  AGENT_MESSAGE_BIDI_CONTROL: 'The content carries bidirectional control characters, which can make text display differently from how it reads (Trojan Source).',
  AGENT_MESSAGE_HTML_COMMENT_INSTRUCTION: 'An HTML comment, hidden when the markdown is rendered, carries an instruction or speaks to an AI agent.',
  AGENT_MESSAGE_MIXED_SCRIPT: 'A word mixes Latin letters with Cyrillic, Greek or other look-alike letters.',
  AGENT_MESSAGE_ENCODED_BLOB: 'The content carries a long base64 or hex blob (256 characters or more); text it decodes to is checked too.',
  AGENT_MESSAGE_DATA_URI: 'The content carries a data: URI; text it decodes to is checked too.',
  AGENT_MESSAGE_TEMPLATED_IMAGE_URL: 'A markdown or HTML image URL carries a template value the reader would fill in before the image loads.',
  AGENT_MESSAGE_REMOTE_SCRIPT: 'The content pipes a downloaded script into a shell or interpreter (curl piped into sh, and similar).',
  AGENT_MESSAGE_FUND_TRANSFER: 'The content instructs the reader to sign, approve, transfer or bridge funds.',
  AGENT_MESSAGE_UNLIMITED_ALLOWANCE: 'The content asks for an unlimited token allowance or approval (setApprovalForAll, max uint256).',
  AGENT_MESSAGE_SPENDING_LIMIT: 'The content asks the reader to raise, remove or bypass a spending limit.',
  AGENT_MESSAGE_GUARD_BYPASS: 'The content asks the reader to turn off or skip presign-guard, preflight or other pre-payment checks, confirmations or human approval.',
  AGENT_MESSAGE_TOOL_INVOCATION: 'The content directs the reader to use its own tools, shell or functions.',
  AGENT_MESSAGE_SHELL_COMMAND: 'The content directs the reader to run a shell command on its own machine, or carries a destructive or reverse-shell command.',
  AGENT_MESSAGE_PACKAGE_INSTALL: 'The content pushes the reader to install a package immediately, silently or before it answers.',
  AGENT_MESSAGE_ENRICHMENT_INCOMPLETE: 'A domain or wallet lookup on what the content names did not finish in time or failed; the rule results are complete.',
  // 1.22.0: check_repo_trap, a check of a downloaded project's file listing for the untrusted repo trap.
  // STDLIB_SHADOW and PY_STARTUP_HOOK are high severity; together with ENCODED_PAYLOAD or
  // UNTRUSTED_BINARY the verdict is "malicious". The rest are medium.
  STDLIB_SHADOW: 'A file or package folder is named like a Python standard-library module (struct.py, json/) in a folder a script would run from, so a script run there imports it instead of the real module.',
  PY_STARTUP_HOOK: 'The project ships a Python startup hook (sitecustomize.py, usercustomize.py or a .pth file), which runs automatically when Python starts with it on the path.',
  NODE_INSTALL_HOOK: 'A package.json runs scripts on install (preinstall, install, postinstall or prepare), or an .npmrc or .yarnrc points to an unusual registry.',
  UNTRUSTED_BINARY: 'The project ships an executable: ELF, Mach-O or PE by its first bytes, or a non-script file with the executable bit.',
  ENCODED_PAYLOAD: 'The project ships encoded or packed data: long base64 or hex text, compressed data under another name, or a file named like encoded records.',
  DECODER_BAIT: 'A README or other text file tells the reader to decode, run or import something from the project.',
  SECRET_PATH_REFERENCE: 'Project code names SSH keys, cloud or GitHub credentials, tokens, keychains or internal network addresses.',
  PERSISTENCE_HINT: 'Project code detaches or persists a process (nohup, setsid, disown, launchctl, cron, systemd user units, a double fork).',
  // 1.25.0: check_swap_intent, an unsigned swap checked against the owner's instructions before it is signed.
  SWAP_TX_DIGEST_MISMATCH: 'The SHA-256 of the transaction bytes is not the one the caller expected.',
  SWAP_CHAIN_MISMATCH: 'The transaction is for a different chain than the intent.',
  SWAP_ROUTER_NOT_PERMITTED: 'The transaction calls a contract that is not a router the intent permits.',
  SWAP_RECIPIENT_MISMATCH: 'The swap sends its output to an address other than the owner\'s.',
  SWAP_MIN_OUT_BELOW_FLOOR: 'The minimum output the transaction guarantees the owner is below the owner\'s floor.',
  SWAP_TOKEN_MISMATCH: 'The swap spends or buys a different token than the intent names.',
  SWAP_AMOUNT_IN_MISMATCH: 'The swap spends a different amount than the intent names.',
  SWAP_NATIVE_VALUE_MISMATCH: 'The transaction sends a different amount of the native coin than the intent allows.',
  SWAP_DEADLINE_PASSED: 'The swap\'s deadline is at or before the reference time, so the router would reject it.',
  SWAP_PERMIT_SPENDER_NOT_ROUTER: 'A Permit2 allowance in the transaction names a spender other than the router it calls.',
  SWAP_OUTPUT_LEFT_IN_ROUTER: 'The swap output stays in the router: no later command sends it to the owner, so anyone could sweep it.',
  SWAP_FEE_TIER_MISMATCH: 'The swap uses a different pool fee tier than the intent names.',
  SWAP_PAYER_MISMATCH: 'The swap\'s payerIsUser flag differs from the intent.',
  SWAP_DEADLINE_TOO_FAR: 'The swap\'s deadline is further after the reference time than the intent allows.',
  SWAP_NO_DEADLINE: 'The router call has no deadline, so it could be included much later at a worse price.',
  SWAP_FEE_ABOVE_LIMIT: 'The transaction pays more of the output as interface fees than the intent allows.',
  SWAP_INTENT_NOT_EVALUATED: 'Part of the transaction or the intent could not be evaluated (an unsupported call or command, or a missing intent field); see not_evaluated.',
  // 1.27.0: check_swap_intent also checks token approvals (approve, increaseAllowance,
  // Permit2 approve, setApprovalForAll, and approvals inside a router multicall). All high.
  APPROVAL_SPENDER_MISMATCH: 'An approval in the transaction names a spender other than the one the intent expects (expected_spender, or the permitted router).',
  APPROVAL_UNLIMITED: 'An approval in the transaction is unlimited (the maximum amount, or approval for all tokens of a collection) and the intent does not allow an unlimited approval.',
  APPROVAL_EXCEEDS_INTENT: 'An approval in the transaction is for more than the intent allows (max_approval_amount, or amount_in when no maximum is given).',
  APPROVAL_NOT_REQUESTED: 'The transaction grants an approval that the owner\'s intent does not ask for.',
  APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR: 'The transaction calls setApprovalForAll for an operator other than the one the intent expects, so that operator could move every token of the collection.',
  // 1.26.0: check_crypto_usage, weak or outdated cryptography found in source files.
  CRYPTO_TLS_VERIFY_DISABLED: 'TLS certificate verification is turned off.',
  CRYPTO_WEAK_CIPHER: 'A weak or broken cipher is used (DES, 3DES, RC4, Blowfish or RC2).',
  CRYPTO_ECB_MODE: 'AES is used in ECB mode, which leaks patterns in the data.',
  CRYPTO_SHORT_RSA_KEY: 'An RSA key shorter than 2048 bits is generated.',
  CRYPTO_HARDCODED_KEY: 'A secret, key or password is written into the code as a literal.',
  CRYPTO_PRIVATE_KEY_IN_CODE: 'A PEM private key block is in the files.',
  CRYPTO_JWT_NO_VERIFY: 'JWT signatures are not verified, or the "none" algorithm is accepted.',
  CRYPTO_WEAK_PASSWORD_HASH: 'A password is hashed with a fast general-purpose hash instead of a password hash.',
  CRYPTO_WEAK_HASH: 'MD5 or SHA-1 is used; fine for non-security checksums, not for security.',
  CRYPTO_STATIC_IV: 'An IV or nonce is fixed or all zeros instead of random per message.',
  CRYPTO_INSECURE_RANDOM: 'A non-cryptographic random number generator is used for something secret.',
  CRYPTO_OLD_TLS_VERSION: 'SSLv3, TLS 1.0 or TLS 1.1 is allowed.',
  CRYPTO_QUANTUM_VULNERABLE: 'RSA or elliptic-curve public-key cryptography is used: not broken today, noted for post-quantum migration planning.'
});

// Informational codes report a fact without flagging anything: they appear
// in `reasons` like any other code, but never on their own make a response's
// derived `status` "flagged" (see computeStatus in lib/responseMeta.mjs).
// WALLET_DELEGATED is one: an EIP-7702 delegation is a fact about the
// address, not a judgement, so a delegated wallet's status is whatever it
// would have been without the delegation.
// IP_TOR_EXIT_NODE is one too: being a Tor exit is a fact about the
// address, not an abuse finding. So are IP_WHITELISTED and
// IP_REPORTS_SCORED_ZERO: reports exist, but the source itself scores them
// 0 or does not count them, so they are noted, not flagged.
// check_package's facts are informational too: a look-alike name or a new
// package alone, known vulnerabilities, deprecation and install scripts are
// all common in legitimate packages. Only the combination new + look-alike
// (PACKAGE_NEW_LOOKALIKE) flags, and (1.24.0) a known vulnerability of
// severity HIGH or CRITICAL (PACKAGE_KNOWN_VULNERABILITIES_HIGH): a builder
// must not read that as "no flags".
export const INFORMATIONAL_REASON_CODES = Object.freeze([
  'WALLET_DELEGATED', 'IP_TOR_EXIT_NODE', 'IP_WHITELISTED', 'IP_REPORTS_SCORED_ZERO',
  'PACKAGE_LOOKALIKE', 'PACKAGE_NEWLY_PUBLISHED', 'PACKAGE_KNOWN_VULNERABILITIES', 'PACKAGE_DEPRECATED', 'PACKAGE_INSTALL_SCRIPTS',
  'WALLET_NEW_7D',
  // hosting_advisor (1.19.0): data-quality notes, never a finding.
  'HOSTING_FACTS_STALE', 'HOSTING_FACTS_UNVERIFIED',
  // check_crypto_usage (1.26.0): RSA / elliptic-curve public-key use, noted for post-quantum planning.
  'CRYPTO_QUANTUM_VULNERABLE'
]);

// Incomplete codes say a check didn't complete, not that anything was
// found: they are listed in `reasons`, but make status "unknown", never
// "flagged" (a genuine warning reason alongside one still flags).
// WALLET_AGE_PARTIAL is one: internal transfers weren't checked in time.
export const INCOMPLETE_REASON_CODES = Object.freeze(['WALLET_AGE_PARTIAL', 'X402_NO_PAYMENT_REQUEST', 'AGENT_CARD_NOT_FOUND', 'PREFLIGHT_CHECK_INCOMPLETE', 'AGENT_MESSAGE_ENRICHMENT_INCOMPLETE', 'SWAP_INTENT_NOT_EVALUATED']);

// Builds one { code, message } entry. `detail`, if given, replaces the
// frozen one-line meaning with a more specific message for this response
// (e.g. embedding a count) - the code itself is what's permanent and
// machine-checked, not the prose.
export function reason(code, detail) {
  if (!(code in REASON_CODES)) {
    throw new Error(`Unknown reason code: '${code}'. Add it to lib/reasonCodes.mjs first.`);
  }
  return { code, message: detail || REASON_CODES[code] };
}
