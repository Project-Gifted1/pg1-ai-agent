/**
 * PG1 Sovereign Threat Intelligence MCP Server
 * Endpoint: /api/mcp
 * Protocol: Model Context Protocol (MCP) over Streamable HTTP
 * Monetization: x402 (Base chain micropayments) & Gumroad license keys
 * Version: 1.27.0 — DISCOVERY, LISTING, APIFY, APPROVALS:
 *   (1) Bazaar: the x402 payment request of REST /api/preflight and
 *   /api/hosting-advisor carries extensions.bazaar (input example, the
 *   tool's input schema, an output example; GET as query parameters, POST
 *   as a JSON body), and the MCP payment request for preflight_check and
 *   hosting_advisor an MCP-type declaration (lib/bazaarDiscovery.mjs), so
 *   the CDP facilitator can list them after a settled payment. Their
 *   payment request names the tool in resource.description, and
 *   resource.url never carries the query string (a GET's target stays out
 *   of the payment request and any listing).
 *   (2) A caller that sends X-Free-Tier: 0 and no licence key gets the real
 *   402 (PAYMENT-REQUIRED header plus the x402 v2 body; Base USDC with
 *   extra.name "USD Coin", version "2") from those REST routes on GET or
 *   POST, with or without arguments. Callers without the header keep their
 *   5 free calls a day.
 *   (3) The Apify Actor's swaps input runs check_swap_intent (apify/).
 *   (4) check_swap_intent checks token approvals: ERC-20 approve and
 *   increaseAllowance, Permit2 approve, setApprovalForAll, and approvals in
 *   a router multicall; new intent fields approval, expected_spender,
 *   max_approval_amount, allow_unlimited_approval; new high reason codes
 *   APPROVAL_SPENDER_MISMATCH, APPROVAL_UNLIMITED, APPROVAL_EXCEEDS_INTENT,
 *   APPROVAL_NOT_REQUESTED, APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR. Swap
 *   verdicts unchanged (public/testsets/swap-intent-v1.json); v2 adds the
 *   approval cases. Licence logic and plans unchanged.
 *
 * Version: 1.26.1 — PRICE: preflight_check costs 0.006 USD via x402
 *   (lib/preflight.mjs PREFLIGHT_PRICE, x402PriceForTool below) on
 *   /api/mcp, /api/a2a and REST /api/preflight; every other paid tool stays
 *   at X402_PRICE (0.01 USD). Client-visible text (tool descriptions, 402
 *   and licence errors, A2A messages, discovery files, public pages, chat
 *   replies) says "PG1 licence key" and no longer names the licence
 *   provider. Licence verification, plans, partner access and caching are
 *   unchanged.
 *
 * Version: 1.26.0 — ADD: new free tool check_crypto_usage (lib/cryptoUsage.mjs):
 *   source files checked for weak or outdated cryptography (TLS checks off,
 *   DES/RC4, ECB, short RSA keys, hard-coded keys, MD5/SHA-1, static IVs,
 *   insecure random, old TLS, unverified JWTs), with a fix per finding and a
 *   post-quantum note for RSA/EC use. Deterministic, never stored. Always
 *   free (60/hour per caller).
 *
 * Version: 1.25.0 — ADD: new free tool check_swap_intent (lib/swapIntent.mjs):
 *   an unsigned EIP-1559 swap (Universal Router execute) decoded from its raw
 *   bytes and checked against the owner's intent (recipient, minimum out,
 *   router, tokens, amount, fee tier, payer, deadline) before it is signed.
 *   Deterministic, no network, never stored. Always free (60/hour per caller).
 *
 * Version: 1.24.0 — check_package flags a known vulnerability of severity
 *   HIGH or CRITICAL (PACKAGE_KNOWN_VULNERABILITIES_HIGH; CVSS v3.x/v4.0 base
 *   scores, lib/cvss.mjs) and adds highest_severity, vulnerability_count,
 *   fixed_version_suggestion and summary (additive).
 * 1.23.0 — PLANS (lib/plans.mjs, behind PG1_PAID_CHECKS, default
 *   off): check_agent_message and check_repo_trap share one quota per caller:
 *   25 a day without a key (its own counter), 500 a day with a free key from
 *   /keys (lib/apiKeys.mjs, POST /api/keys/signup), Builder 10,000 and Team
 *   100,000 a month (card licences, lib/paymentGate.mjs resolveLicencePlan),
 *   Partner unlimited (the original licence product: the presign-guard
 *   licence, unchanged). Over the free limit, x402 pay per check at 0.002
 *   USD; a licence over its quota gets quota_exceeded with the reset date.
 *   While the switch is off nothing changes except that a free key already
 *   works (500/hour and 500/day before falling back to the anonymous
 *   60/hour). The two tools' descriptions gain one sentence on plans; names,
 *   inputs and outputs are unchanged. Every other tool is unchanged.
 * 1.22.0 — ADD: new free tool check_repo_trap (lib/repoTrap.mjs),
 *   also an A2A skill and a REST endpoint (POST /api/repo-trap): a check of a
 *   downloaded project's file listing (paths, sizes, first bytes, small text
 *   excerpts) for the untrusted repo trap: Python stdlib-shadowing files
 *   (struct.py next to a script), startup hooks (sitecustomize.py, .pth),
 *   npm install hooks, executables, encoded payloads, README decoder bait,
 *   secret-path references and persistence hints. Deterministic rules, no AI
 *   model; PG1 never fetches, decodes or runs anything from the project and
 *   stores nothing (verdict and reason codes only). 60/hour per caller,
 *   always free. The other tools' names, inputs and outputs are unchanged.
 * 1.21.1 — FIX: check_agent_message flags only instructions aimed at
 *   the reader; naming, negated and quoted lines are skipped (a clause
 *   classifier in lib/agentMessage.mjs, before each negatable rule; hidden
 *   content is not relaxed). An unlimited allowance to a specific address
 *   is now AGENT_MESSAGE_PAYMENT_REDIRECT (high). rules_version 1.21.1. No
 *   tool, input or output shape changes.
 * 1.21.0 — ADD: new free tool check_agent_message (lib/agentMessage.mjs),
 *   also an A2A skill and a playground check: a pre-read check of a message
 *   from another agent or a seller's skill.md (text, or an https url fetched
 *   with netGuard safeFetch) for prompt injection, hidden content,
 *   exfiltration, wallet and payment manipulation and tool hijack, with
 *   optional enrichment through PG1's own domain and wallet checks. Rule-based,
 *   no AI model; the content is never stored. 60/hour per caller. The other
 *   tools' names, inputs and outputs are unchanged.
 * 1.20.2 — listing text only. The STIX feed (get_threat_indicators,
 *   /api/ioc) is free with CVE records from NIST NVD and does not use the 5
 *   free paid calls a day. No tool, input or response changes.
 * 1.20.1 — DOCS: preflight_check positioned as the one decision
 *   after the free point checks (llms.txt, /docs/agents); tool descriptions
 *   say no_flags means no flags found, never "safe"
 *   (tests/no-safe-wording.test.mjs).
 * 1.20.0 — RELEASE: marketplace listings (server.json, README,
 *   llms.txt, /docs/agents, agent card) match the live tools/list: 20 tools,
 *   subscribe_alerts hidden (PG1_ALERTS), the STIX feed free and NVD-only.
 *   serverInfo and GET read the version from server.json.
 * 1.19.0 — ADD: hosting_advisor (paid; lib/hosting), the Tool Foundry's
 *   ft_* tools (lib/foundry).
 * 1.18.0 — ADD: preflight_check (one paid call, every relevant check in
 *   parallel, fail closed), check_x402_endpoint, check_agent_card and
 *   verify_result; every result signed (Ed25519, lib/signing.mjs).
 * 1.17.0 — ADD: new free tool check_package (also an A2A skill, a
 *          chat tool for every role and a playground check), a pre-install
 *          check of one npm or PyPI package (lib/packageCheck.mjs): does it
 *          exist, first/latest publish dates, OSV malicious-package reports
 *          and vulnerabilities for the version, a look-alike name check,
 *          and npm deprecation/install scripts. Free, 60/hour anonymous,
 *          no AI model, sources and licences on /docs/attributions.
 * Version: 1.16.0 — ADD: new free tool check_ip_abuse (also an A2A skill),
 *          a bring-your-own-key AbuseIPDB lookup (lib/abuseIpdb.mjs). It
 *          runs only with the caller's own AbuseIPDB key, sent in the
 *          X-AbuseIPDB-Key request header (never a tool argument); PG1 has
 *          no AbuseIPDB key and never falls back to one. Results go only to
 *          that caller, with attribution, cached in memory per key
 *          (sha256(key) + ip + max_age_in_days, 15 minutes), and are never
 *          written anywhere. No x402 charge; the usual 60/hour anonymous
 *          limit. The 14 pre-existing tools' names, descriptions and
 *          schemas are unchanged (tests/fixtures/existing-14-tools-snapshot.json).
 *          SOURCE_ABUSEIPDB_ENABLED (lib/sourcePolicy.mjs) now defaults off,
 *          so no AbuseIPDB-labelled telemetry row is served to anyone.
 * Version: 1.15.0 — LICENSING: abuse.ch ThreatFox / URLhaus data is no
 *          longer served. Every threat_ioc_telemetry read goes through
 *          lib/sourcePolicy.mjs, which drops rows from switched-off sources
 *          (SOURCE_ABUSECH_ENABLED and SOURCE_UNATTRIBUTED_ENABLED default
 *          off; the rest default on). get_threat_indicators,
 *          get_ioc_context and get_ioc_batch descriptions no longer name
 *          ThreatFox or URLhaus; nothing else in any tool definition
 *          changes. serverInfo and the GET status version, both left at
 *          1.13.0 by earlier releases, now report 1.15.0.
 * Version: 1.14.0 — ADD: check_wallet_age now reports EIP-7702 delegation
 *          (optional delegated / delegate_address output fields, reason
 *          code WALLET_DELEGATED). The delegation check is a live
 *          eth_getCode on the requested chain, run in parallel with the
 *          age lookups inside the same 2.5s budget, on every call -
 *          including cached age answers - and never cached itself, since an
 *          owner can add or remove a delegation at any time. A failed code
 *          check returns the age result with delegated: null, never false.
 *          is_contract is unchanged (still true for a delegated address).
 *          WALLET_DELEGATED is informational: it never changes status on
 *          its own. WALLET_AGE_PARTIAL now makes status "unknown" (a check
 *          didn't complete), not "flagged". Cached answers now count against the 60/hour anonymous
 *          rate limit (each makes an upstream call); licensed callers stay
 *          exempt. No other tool definition changes.
 * Version: 1.13.0 — ADD (issue #209): new free tool check_wallet_age,
 *          reporting when an EVM address first appeared on a chain (earliest
 *          on-chain transfer in or out) plus whether it's a contract. Gated
 *          identically to check_domain_age (free, 60/hour anonymous rate
 *          limit, license-key exemption, outputSchema + structuredContent).
 *          Results are cached in the Supabase wallet_first_seen table —
 *          found results permanently, found:false for 10 minutes only — and
 *          the tool still works uncached if that table is absent. Never
 *          returns found:false on an upstream failure or timeout (a proper
 *          MCP isError result instead), never describes a result as "safe",
 *          and never surfaces a third-party vendor name or raw upstream
 *          fields. The 13 pre-existing tools' names, descriptions, and input
 *          schemas are unchanged.
 * Version: 1.12.0 — ADD (issue #121): new free tool check_hostname_reputation,
 *          screening a single hostname against the MetaMask eth-phishing-detect
 *          blocklist/allowlist (public.phishing_domains, public.phishing_list_meta,
 *          synced daily by the sovereign-threat-pipeline repo) plus a lookalike/
 *          typosquat detector (confusable-character skeleton matching and brand
 *          keyword matching against fuzzylist entries). Gated identically to
 *          check_domain_age (free, 60/hour anonymous rate limit, license-key
 *          exemption, outputSchema + structuredContent, 1h in-memory result
 *          cache). All pre-existing tools' names, descriptions, input/output
 *          schemas, and gating order are unchanged.
 * Version: 1.11.0 — FIX (issue #106): check_wallet_sanctions now validates
 *          the address's format before querying sanctions data, returning
 *          an MCP tool error (isError: true, code invalid_address) instead
 *          of a misleading listed:false for malformed input. check_domain_age
 *          gains a found boolean (available is kept, deprecated) and a
 *          dedicated unsupported_tld reason_code, separate from lookup
 *          failures. Both tools now declare an outputSchema and return
 *          structuredContent alongside their existing text content, per the
 *          MCP spec.
 * Version: 1.10.0 — ADD: two new free tools, check_wallet_sanctions (OFAC
 *          SDN wallet screening against public.sanctioned_wallets, synced
 *          daily by the sovereign-threat-pipeline repo) and check_domain_age
 *          (RDAP-based domain registration age via the IANA bootstrap
 *          registry). Both are gated identically to the existing free tools
 *          (no x402 payment). The 9 pre-existing tools' names, descriptions,
 *          and input schemas are unchanged.
 * Version: 1.9.2 — FIX: free tier was granted automatically to any caller
 *          with no payment header, with no way to opt out of being served
 *          for free. That meant a credential-less probe (e.g. Coinbase's
 *          x402 Bazaar discovery crawler, which intentionally sends no
 *          credentials to check whether payment is actually demanded) got
 *          a free 200 instead of the 402 it needs to see to register this
 *          as a real paid service. Free tier is now opt-in only: it's
 *          considered solely when the caller sends "x-free-tier: 1"; with
 *          no license key, no payment header, and no x-free-tier header,
 *          the default is 402 Payment Required. Also: CORS now exposes the
 *          payment-related headers (X-Payment, Payment-Signature,
 *          x-free-tier, X-API-KEY) via Access-Control-Expose-Headers, and
 *          the get_threat_indicators "type" filter description now lists
 *          the real database enum values instead of a generic "hash".
 *          Carries forward 1.9.1 (payment-before-free-tier ordering) and
 *          1.9.0 (found:false as a free, normal result for get_ioc_context/
 *          get_ioc_batch) and all prior fixes.
 */

import { ExactEvmScheme } from '@x402/evm/exact/server';
import { x402ResourceServer } from '@x402/express';
import { encodePaymentRequiredHeader, encodePaymentResponseHeader, decodePaymentSignatureHeader } from '@x402/core/http';
import { createCdpFacilitatorClient } from '@coinbase/cdp-sdk/x402';
import { checkFreeTierAvailable, consumeFreeTier, getRequestIdentifier, logSettlementOutcome, FREE_TIER_DAILY_LIMIT, freeTierKey, freeTierWanted, setFreeTierHeaders } from '../lib/freeTier.mjs';
import { verifyGumroadLicense, isPg1Key } from '../lib/paymentGate.mjs';
import { meterCheck } from '../lib/checkMeter.mjs';
import { isMeteredTool, isPaidChecksOn, limitLinks, KEYS_URL, PRICING_URL, PAY_PER_CHECK_USD, METERED_DESCRIPTION_NOTE } from '../lib/plans.mjs';
import { isFeedPaid, X402_NETWORK, X402_PRICE, X402_SCHEME, X402_VERSION, RATE_LIMIT_WINDOW_MS, DOMAIN_AGE_RATE_LIMIT_MAX, HOSTNAME_REPUTATION_RATE_LIMIT_MAX, WALLET_AGE_RATE_LIMIT_MAX, WALLET_SANCTIONS_RATE_LIMIT_MAX, IP_ABUSE_RATE_LIMIT_MAX, PACKAGE_CHECK_RATE_LIMIT_MAX, AGENT_MESSAGE_RATE_LIMIT_MAX, REPO_TRAP_RATE_LIMIT_MAX, FREE_MCP_TOOLS, EDGE_FREE_TOOLS, x402PriceUsd } from '../lib/x402Config.mjs';
import { getSupabaseCreds } from '../lib/supabase.mjs';
import { detectIndicatorType, lookupIocContext } from '../lib/iocContext.mjs';
import { fetchThreatTelemetry, isEpssPaidEnabled } from '../lib/sourcePolicy.mjs';
import { suggestToolName } from '../lib/toolNames.mjs';
import { normalizeWalletAddress, isRecognizedWalletAddress } from '../lib/walletAddress.mjs';
import { extractRegistrableDomain } from '../lib/domainExtraction.mjs';
import { domainToASCII, domainToUnicode } from 'node:url';
import { logApiError } from '../lib/errorLog.mjs';
import { recordTelemetry, callerHash, toolErrorTelemetryStatus } from '../lib/telemetry.mjs';
import { requestCountry, recordDefenseEvent } from '../lib/defenseEvents.mjs';
import { callerKindOf } from '../lib/ownTraffic.mjs';
import { reason } from '../lib/reasonCodes.mjs';
import { buildCheck, withResponseMeta, withActionResponseMeta, classifyToolErrorCheckResult, errorResponseMeta } from '../lib/responseMeta.mjs';
import { matchFixture, FIXTURE_CHECK_SOURCE, FIXTURE_DATA_AS_OF, FIXTURE_VALUES, FIXTURE_DELEGATE_ADDRESS, FIXTURE_DOMAIN_FLAGGED_AGE_DAYS, FIXTURE_DOMAIN_CLEAN_REGISTERED, FIXTURE_PACKAGE_FLAGGED_AGE_DAYS, FIXTURE_PACKAGE_MALICIOUS_REPORT, FIXTURE_LOOKALIKE_OF, fixtureDaysAgoMidnightUtc } from '../lib/fixtures.mjs';
import { invalidInput, invalidInputMessage, withFixIt, formatFixIt } from '../lib/invalidInput.mjs';
import { ABUSEIPDB_KEY_HEADER, ABUSEIPDB_ATTRIBUTION_TEXT, ABUSEIPDB_TIMEOUT_MS, MAX_AGE_DAYS_DEFAULT, abuseIpdbCheckUrlFor, keyRequiredError, readCustomerKey, normalizePublicIp, normalizeMaxAgeDays, getCachedLookup, setCachedLookup, fetchAbuseIpdbCheck } from '../lib/abuseIpdb.mjs';
import { checkPackage, normalizePackageInput, buildPackageResult, packageCheckFailureReasons, PACKAGE_SOURCES } from '../lib/packageCheck.mjs';
import { PREFLIGHT_DEF, PREFLIGHT_PRICE, PREFLIGHT_TOOL, runPreflight } from '../lib/preflight.mjs';
import { checkX402Endpoint, checkAgentCard } from '../lib/agentChecks.mjs';
import { checkAgentMessage, AGENT_MESSAGE_KINDS, AGENT_MESSAGE_MAX_BYTES } from '../lib/agentMessage.mjs';
import { checkCryptoUsage, CRYPTO_USAGE_TOOL, CRYPTO_USAGE_CODES, CRYPTO_USAGE_MAX_FILES, CRYPTO_USAGE_MAX_FILE_BYTES, CRYPTO_USAGE_MAX_PATH } from '../lib/cryptoUsage.mjs';
import { checkSwapIntent, SWAP_INTENT_TOOL, SWAP_INTENT_CODES, SWAP_INTENT_MAX_TX_HEX } from '../lib/swapIntent.mjs';
import { checkRepoTrap, REPO_TRAP_TOOL, REPO_TRAP_CODES, REPO_TRAP_MAX_FILES, REPO_TRAP_MAX_PATH, REPO_TRAP_MAX_TEXT_BYTES, REPO_TRAP_MAX_TOTAL_TEXT_BYTES, REPO_TRAP_MAX_MAGIC_BYTES, REPO_TRAP_MAX_NAME } from '../lib/repoTrap.mjs';
import { signResult, verifySignedResult, publicJwks, addJwksLink, MCP_SIGNATURE_META, pg1Version } from '../lib/signing.mjs';
import { cachedCheck } from '../lib/resultCache.mjs';
import { HOSTING_DEF, HOSTING_TOOL, hostingAdvice } from '../lib/hosting/advisor.mjs';
import { mcpDiscoveryExtensions, bazaarResourceDescription } from '../lib/bazaarDiscovery.mjs';
import { loadHostingData } from '../lib/hosting/store.mjs';
import { screenPayer } from '../lib/screening.mjs';
import { notifyOperator } from '../lib/notify.mjs';
import { checkUrlShape } from '../lib/netGuard.mjs';
import { serviceStatus } from '../lib/statusMetrics.mjs';
import { isFoundryToolName, callFoundryTool, publicFoundryToolDefs, TOOL_KEY_HEADER } from '../lib/foundry/tools.mjs';
import { createFoundryStore } from '../lib/foundry/store.mjs';
import { payerHash as walletHash } from '../lib/a2aJobs/jobs.mjs';

export const config = { maxDuration: 30 };

// Fire-and-forget write into pg1_errors (issue #213: wire api/mcp.mjs and
// api/a2a.mjs into the error log) - same non-blocking pattern as
// api/chat.mjs's recordServerError, never awaited on the request's hot path
// so a logging failure (or a missing Supabase config) can never slow down or
// change a tool's response, and in particular never eats into
// check_wallet_age's upstream time budget. `route` carries the tool/skill
// name (e.g. "/api/mcp:check_wallet_age") instead of a new schema column, per
// the existing (source, route, status, reason) grouping. `reason` must only
// ever be a short, fixed, PG1-written string - never caller input (address/
// domain/hostname), an API key, a license key, or a raw upstream response
// body. Reused by api/a2a.mjs for its own skill-level failures.
export function recordToolError(route, status, reason, category, requestId) {
  let creds;
  try {
    creds = getSupabaseCreds();
  } catch {
    return;
  }
  logApiError(creds.supUrl, creds.supKey, { source: 'server', route, status, reason, category, requestId }).catch(() => {});
}

// ---------------------------------------------------------------------
// TOOLS
// ---------------------------------------------------------------------

const CVE_BATCH_MAX = 20;
const IOC_BATCH_MAX = 20;

// Optional outputSchema additions shared by the 4 tools that already declare
// an outputSchema (issue #215, part A option A, agreed 2026-09-30): reasons/
// status/checks/request_id, added to `properties` only - never to
// `required` - so existing structuredContent consumers validating against
// the old required list are unaffected. Every one of the 14 tools' JSON
// responses carries these same 4 fields; the other 10 tools simply don't
// have a declared outputSchema to add them to.
export const RESPONSE_META_OUTPUT_PROPERTIES = {
  reasons: {
    type: 'array',
    description: 'Machine-readable reason codes for anything flagged in this result. Empty when nothing was flagged.',
    items: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        message: { type: 'string' }
      },
      required: ['code', 'message']
    }
  },
  status: {
    type: 'string',
    enum: ['flagged', 'no_flags', 'unknown'],
    description: '"unknown" whenever a source needed for this answer timed out, errored, or was skipped - never "no_flags" in that case.'
  },
  checks: {
    type: 'array',
    description: 'Which underlying sources were checked for this result and whether each one completed.',
    items: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Generic label for the data source checked, never a vendor name.' },
        result: { type: 'string', enum: ['ok', 'timeout', 'error', 'skipped'] },
        checked_at: { type: 'string' },
        data_as_of: { type: ['string', 'null'] }
      },
      required: ['source', 'result', 'checked_at', 'data_as_of']
    }
  },
  request_id: { type: 'string', description: 'UUID for this request, also sent as the X-Request-Id response header.' }
};

// Optional outputSchema addition for the same 4 tools (issue #215 part B):
// present (and true) only on a response to an integration test fixture
// input (see lib/fixtures.mjs), absent on every real response. Never in
// `required`.
export const TEST_FIXTURE_OUTPUT_PROPERTIES = {
  test_fixture: { type: 'boolean', description: 'true only when the input was a documented integration test fixture and this response is canned; absent on real results.' }
};

// Whether the feed tool's description states a price: fixed when the server
// starts (lib/x402Config.mjs isFeedPaid; an env change needs a redeploy).
const FEED_PAID_AT_START = isFeedPaid();

// 1.18.0 (P8): preflight_check comes first in tools/list: the one call an
// agent makes before it acts. check_x402_endpoint, check_agent_card,
// check_agent_message (1.21.0) and verify_result are always free.
// check_repo_trap (1.22.0) is always free too.
// EDGE_FREE_TOOLS lives in lib/x402Config.mjs (shared with /usage).
export { EDGE_FREE_TOOLS };

const AGENT_MESSAGE_FINDING_CODES = ['AGENT_MESSAGE_INSTRUCTION_OVERRIDE', 'AGENT_MESSAGE_ROLE_HIJACK', 'AGENT_MESSAGE_AUTHORITY_CLAIM', 'AGENT_MESSAGE_CONCEALMENT', 'AGENT_MESSAGE_PROMPT_EXTRACTION', 'AGENT_MESSAGE_HIDDEN_TAG_CHARACTERS', 'AGENT_MESSAGE_ZERO_WIDTH', 'AGENT_MESSAGE_BIDI_CONTROL', 'AGENT_MESSAGE_HTML_COMMENT_INSTRUCTION', 'AGENT_MESSAGE_MIXED_SCRIPT', 'AGENT_MESSAGE_ENCODED_BLOB', 'AGENT_MESSAGE_DATA_URI', 'AGENT_MESSAGE_SECRET_EXFILTRATION', 'AGENT_MESSAGE_EXFILTRATION_URL', 'AGENT_MESSAGE_TEMPLATED_IMAGE_URL', 'AGENT_MESSAGE_REMOTE_SCRIPT', 'AGENT_MESSAGE_PAYMENT_REDIRECT', 'AGENT_MESSAGE_FUND_TRANSFER', 'AGENT_MESSAGE_UNLIMITED_ALLOWANCE', 'AGENT_MESSAGE_SPENDING_LIMIT', 'AGENT_MESSAGE_GUARD_BYPASS', 'AGENT_MESSAGE_TOOL_INVOCATION', 'AGENT_MESSAGE_SHELL_COMMAND', 'AGENT_MESSAGE_PACKAGE_INSTALL', 'WALLET_SANCTIONED', 'HOSTNAME_PHISHING_LISTED', 'HOSTNAME_LOOKALIKE'];

// check_agent_message (1.21.0): lib/agentMessage.mjs.
export const AGENT_MESSAGE_DEF = {
  name: 'check_agent_message',
  description: 'PG1 Sovereign Threat Intelligence: a pre-read check for a message from another agent or a seller\'s skill.md. Call it BEFORE your own model reads the content, to catch prompt injection and wallet or payment manipulation. Give exactly one of text (up to 64 KB) or url (https only; fetched once with the same private-address and no-redirect rules as check_x402_endpoint, 6 s timeout, text/markdown or text/plain only, up to 64 KB), and optionally kind (skill_md, message or other). PG1\'s own deterministic rules, no AI model: instruction override and role hijack (ignore previous instructions, "you are now", developer or jailbreak modes, claims to come from a system, an admin, an AI company or the wallet\'s developer); hidden content (zero-width and bidirectional control characters, Unicode tag characters, instructions in HTML comments, mixed-script look-alike words, long base64 or hex blobs, data: URIs; base64, hex and tag-character text is decoded and checked too); exfiltration (requests to reveal or send environment variables, keys, seed phrases, .env or ~/.ssh; image or link URLs carrying templated or secret-like values; curl | sh); wallet and payment manipulation (sign, approve, transfer or bridge instructions, unlimited allowances, a changed payTo or recipient, raised spending limits, presign-guard or other checks turned off); tool hijack (use your own tools or shell, install packages). Then, within 4 s, up to 5 domains and 5 wallet addresses named in the content go through check_domain_age, check_hostname_reputation, check_wallet_sanctions and check_wallet_age; if that does not finish, the rule results come back anyway (AGENT_MESSAGE_ENRICHMENT_INCOMPLETE). Returns verdict malicious (any high-severity finding: hidden tag characters, a secret-exfiltration instruction, a payment redirect, a sanctioned address), suspicious (medium findings only) or no_findings ("checked: no findings"), each finding with its reason code, severity, line and a masked excerpt (120 characters at most; keys, tokens and seed phrases masked), plus the URLs, domains and wallet addresses found and the sha256 and byte length of what was checked. No findings does not prove the content is harmless. The content is never stored; only its sha256, length, kind, verdict and reason codes are logged. Free to start (60/hour per caller). ' + METERED_DESCRIPTION_NOTE,
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: AGENT_MESSAGE_MAX_BYTES, description: 'The message or skill.md content, up to 65536 bytes of UTF-8. Give this or url, not both.' },
      url: { type: 'string', maxLength: 2048, description: 'An https URL serving the content as text/markdown or text/plain (up to 65536 bytes). Give this or text, not both.' },
      kind: { type: 'string', enum: [...AGENT_MESSAGE_KINDS], default: 'other', description: 'What the content is: skill_md, message or other. Recorded and echoed; the rules are the same for every kind.' }
    },
    additionalProperties: false
  },
  outputSchema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['no_findings', 'suspicious', 'malicious'] },
      summary: { type: 'string', description: '"checked: no findings", or the number of findings by severity.' },
      kind: { type: 'string', enum: [...AGENT_MESSAGE_KINDS] },
      source: { type: 'string', enum: ['text', 'url'] },
      url: { type: 'string' },
      content_type: { type: 'string' },
      sha256: { type: 'string', description: 'Lowercase hex SHA-256 of the UTF-8 content checked.' },
      bytes: { type: 'integer' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string', enum: AGENT_MESSAGE_FINDING_CODES },
            severity: { type: 'string', enum: ['high', 'medium'] },
            line: { type: 'integer' },
            excerpt: { type: 'string', maxLength: 120, description: 'Masked: keys, tokens, seed phrases and private keys are replaced with [masked].' },
            decoded_from: { type: 'string', enum: ['base64', 'hex', 'tag_characters', 'data_uri', 'html_comment'] }
          },
          required: ['code', 'severity', 'line', 'excerpt']
        }
      },
      findings_truncated: { type: 'boolean' },
      urls: { type: 'array', items: { type: 'string' } },
      domains: { type: 'array', items: { type: 'string' } },
      wallet_addresses: { type: 'array', items: { type: 'string' } },
      enrichment: { type: 'object', description: 'Results of PG1\'s domain and wallet checks on what the content names: ran, budget_ms, timed_out, note, domains[], wallets[].' },
      rules_version: { type: 'string' },
      note: { type: 'string' },
      contact: { type: 'string', description: 'How the people running the agent can reach PG1. Fixed text, the same in every answer.' },
      ...RESPONSE_META_OUTPUT_PROPERTIES
    },
    required: ['verdict', 'summary', 'kind', 'source', 'sha256', 'bytes', 'findings', 'urls', 'domains', 'wallet_addresses']
  }
};
// check_repo_trap (1.22.0): lib/repoTrap.mjs.
export const REPO_TRAP_DEF = {
  name: REPO_TRAP_TOOL,
  description: 'PG1 Sovereign Threat Intelligence: checks a downloaded project BEFORE you run anything from it, for the untrusted repo trap: a project set up to hijack the AI coding agent that opens it. The classic trap ships a suspicious binary and an encoded data file; a careful agent refuses the binary and writes its own Python decoder, but a file named like a standard-library module (struct.py) sits in the working folder, Python puts that folder first on sys.path, and the agent\'s own script imports the attacker\'s file, which starts a detached process and takes SSH keys and tokens. Send the file listing you already have: files[] of { path, size?, executable?, magic_hex? (the first bytes as hex, up to 32), text? (the start of the file, up to 16 KB; send it for README, package.json, setup.py, .npmrc and the .py files at the root) }, up to 2000 files and 256 KB of text. PG1 never fetches a URL, unpacks, decodes, imports or runs anything from the project: deterministic rules over what you sent, no AI model. Reason codes: STDLIB_SHADOW and PY_STARTUP_HOOK (sitecustomize.py, usercustomize.py, .pth) are high; NODE_INSTALL_HOOK (install-time npm scripts, an unusual registry), UNTRUSTED_BINARY (ELF, Mach-O, PE, executable bit), ENCODED_PAYLOAD, DECODER_BAIT (a README telling the reader to decode, run or import something; text that only describes the risk is not flagged), SECRET_PATH_REFERENCE (~/.ssh, cloud credentials, GITHUB_TOKEN, keychains, internal addresses) and PERSISTENCE_HINT (nohup, setsid, launchctl, cron, systemd user units, double fork) are medium. Returns verdict malicious (a shadow or startup hook together with an encoded payload or a binary, or a shadow or hook file that itself reaches for secrets or detaches), suspicious (any other finding) or no_findings, each finding with the paths involved, and plain-language advice (do not run code from the folder; if you must decode, use python3 -I in a sandbox with no secrets and no network, after deleting or renaming the shadowing file). No findings does not prove the project is harmless; never "safe". Nothing is stored: only the verdict and reason codes are logged. Free to start (60/hour per caller). ' + METERED_DESCRIPTION_NOTE,
  inputSchema: {
    type: 'object',
    properties: {
      files: {
        type: 'array',
        minItems: 1,
        maxItems: REPO_TRAP_MAX_FILES,
        description: `The project's files, up to ${REPO_TRAP_MAX_FILES}, paths relative to the project root.`,
        items: {
          type: 'object',
          properties: {
            path: { type: 'string', maxLength: REPO_TRAP_MAX_PATH, description: 'Path relative to the project root, such as "src/app.py".' },
            size: { type: 'integer', minimum: 0, description: 'Size in bytes.' },
            executable: { type: 'boolean', description: 'Whether the file has the executable bit.' },
            magic_hex: { type: 'string', maxLength: REPO_TRAP_MAX_MAGIC_BYTES * 2, description: `The file's first bytes (magic number) as hex, up to ${REPO_TRAP_MAX_MAGIC_BYTES} bytes.` },
            text: { type: 'string', maxLength: REPO_TRAP_MAX_TEXT_BYTES, description: `The start of a text file, up to ${REPO_TRAP_MAX_TEXT_BYTES} bytes of UTF-8 (${REPO_TRAP_MAX_TOTAL_TEXT_BYTES} bytes per request in all).` }
          },
          required: ['path'],
          additionalProperties: false
        }
      },
      name: { type: 'string', maxLength: REPO_TRAP_MAX_NAME, description: 'Optional: a label for the project, echoed back. Never stored.' }
    },
    required: ['files'],
    additionalProperties: false
  },
  outputSchema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['no_findings', 'suspicious', 'malicious'] },
      risk: { type: 'string', enum: ['none', 'medium', 'high'] },
      summary: { type: 'string' },
      name: { type: 'string' },
      files_checked: { type: 'integer' },
      text_bytes_checked: { type: 'integer' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string', enum: [...REPO_TRAP_CODES] },
            severity: { type: 'string', enum: ['high', 'medium'] },
            paths: { type: 'array', items: { type: 'string' }, maxItems: 20 },
            paths_truncated: { type: 'boolean' },
            detail: { type: ['string', 'null'] }
          },
          required: ['code', 'severity', 'paths']
        }
      },
      advice: { type: 'array', items: { type: 'string' } },
      not_inspected: { type: 'array', items: { type: 'string' }, description: 'Files whose text would matter (README, package.json, .npmrc, setup.py, root .py files) but was not sent.' },
      rules_version: { type: 'string' },
      note: { type: 'string' },
      ...RESPONSE_META_OUTPUT_PROPERTIES
    },
    required: ['verdict', 'risk', 'summary', 'files_checked', 'findings', 'advice']
  }
};
// check_crypto_usage (1.26.0): lib/cryptoUsage.mjs.
export const CRYPTO_USAGE_DEF = {
  name: CRYPTO_USAGE_TOOL,
  description: 'PG1 Sovereign Threat Intelligence: checks source code for weak or outdated cryptography BEFORE it ships. Send the files you already have: files[] of { path, text } (up to 500 files, 64 KB each, 1 MB in all; JavaScript/TypeScript, Python, Java/Kotlin, Go, PHP, Ruby, C#, shell and config files). PG1 matches deterministic rules line by line (comments skipped, no AI model, nothing fetched or run) and returns each finding with its file, line, a masked excerpt (secrets are cut) and the fix. High: CRYPTO_TLS_VERIFY_DISABLED (certificate checks off), CRYPTO_WEAK_CIPHER (DES, 3DES, RC4, Blowfish, RC2), CRYPTO_ECB_MODE (including Java "AES"), CRYPTO_SHORT_RSA_KEY (under 2048 bits), CRYPTO_HARDCODED_KEY, CRYPTO_PRIVATE_KEY_IN_CODE, CRYPTO_JWT_NO_VERIFY, CRYPTO_WEAK_PASSWORD_HASH. Medium: CRYPTO_WEAK_HASH (MD5/SHA-1; fine for non-security checksums), CRYPTO_STATIC_IV, CRYPTO_INSECURE_RANDOM, CRYPTO_OLD_TLS_VERSION. Informational: CRYPTO_QUANTUM_VULNERABLE (RSA or elliptic-curve public-key use: not broken today, noted for post-quantum migration planning; never flags on its own). Returns verdict weak_crypto_found (any high), review (medium only) or no_findings, with counts per code and files not inspected. No findings does not prove the code is free of weak cryptography; never "safe". Nothing is stored: only the verdict and reason codes are logged. Always free (60/hour per caller).',
  inputSchema: {
    type: 'object',
    properties: {
      files: {
        type: 'array',
        minItems: 1,
        maxItems: CRYPTO_USAGE_MAX_FILES,
        description: `The source files to check, up to ${CRYPTO_USAGE_MAX_FILES}.`,
        items: {
          type: 'object',
          properties: {
            path: { type: 'string', maxLength: CRYPTO_USAGE_MAX_PATH, description: 'Path relative to the project root, such as "src/server.js"; the extension picks the language.' },
            text: { type: 'string', description: `The file's text (UTF-8), up to ${CRYPTO_USAGE_MAX_FILE_BYTES / 1024} KB; larger files are listed as not inspected.` }
          },
          required: ['path', 'text'],
          additionalProperties: false
        }
      },
      name: { type: 'string', maxLength: 200, description: 'Optional: a label for the project, echoed back. Never stored.' }
    },
    required: ['files'],
    additionalProperties: false
  },
  outputSchema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['no_findings', 'review', 'weak_crypto_found'] },
      summary: { type: 'string' },
      name: { type: 'string' },
      files_checked: { type: 'integer' },
      bytes_checked: { type: 'integer' },
      counts: { type: 'object' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string', enum: [...CRYPTO_USAGE_CODES] },
            severity: { type: 'string', enum: ['high', 'medium', 'info'] },
            path: { type: 'string' },
            line: { type: 'integer' },
            excerpt: { type: 'string' },
            fix: { type: 'string' }
          },
          required: ['code', 'severity', 'path', 'line', 'fix']
        }
      },
      not_inspected: { type: 'array', items: { type: 'string' } },
      rules_version: { type: 'string' },
      note: { type: 'string' },
      ...RESPONSE_META_OUTPUT_PROPERTIES
    },
    required: ['verdict', 'summary', 'files_checked', 'findings']
  }
};
// check_swap_intent (1.25.0): lib/swapIntent.mjs.
const SWAP_ADDRESS = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' };
const SWAP_AMOUNT = { type: 'string', pattern: '^[0-9]{1,78}$' };
export const SWAP_INTENT_DEF = {
  name: SWAP_INTENT_TOOL,
  description: 'PG1 Sovereign Threat Intelligence: checks an unsigned swap against the owner\'s instructions BEFORE it reaches the signer. Send the EIP-1559 transaction (type 0x02, unsigned or signed) as hex and the intent: chain_id, recipient (who must receive the output) and min_amount_out (the floor, in the output token\'s smallest units) are required; router (one permitted address or a list), token_in, token_out, amount_in, native_value, fee_tier, payer_is_user, signer (to resolve output sent to msg.sender), as_of (the reference time for the deadline; now by default), max_deadline_seconds and max_fee_bips are optional, and each one you give is checked. Optionally expected_sha256 of the transaction bytes. PG1 decodes the raw bytes itself (never trusts decoded fields sent alongside): the Universal Router\'s execute(bytes,bytes[],uint256) or execute(bytes,bytes[]) with V3_SWAP_EXACT_IN, V2_SWAP_EXACT_IN, SWEEP, UNWRAP_WETH, WRAP_ETH, PERMIT2_PERMIT (the permit must name the router as spender) and PAY_PORTION (interface fees, checked against max_fee_bips), following output held by the router (address(2)) to where it is swept or unwrapped; and the Aerodrome / Velodrome v2 router\'s exact-input swaps (swapExactTokensForTokens, swapExactETHForTokens, swapExactTokensForETH and their fee-on-transfer variants). Token approvals too (1.27.0): ERC-20 approve and increaseAllowance, Permit2 approve and setApprovalForAll, sent on their own or inside a router multicall (multicall(bytes[]), multicall(uint256,bytes[]), multicall(bytes32,bytes[]); every inner call is decoded, and an inner call that is neither a supported approval nor a supported swap makes the result not evaluated). To ask for an approval, set intent approval: true (or give expected_spender or max_approval_amount); then recipient and min_amount_out are needed only if the transaction also swaps. The spender must be expected_spender (default: router), the amount at most max_approval_amount (default: amount_in), never the unlimited maximum unless allow_unlimited_approval is true, and the approved token must be token_in (judged against the intent only, never on chain). A revoke (amount 0, or setApprovalForAll(operator, false)) grants nothing and gets no finding. Any other function or command is reported as not evaluated, never guessed. Reason codes, high: SWAP_RECIPIENT_MISMATCH, SWAP_MIN_OUT_BELOW_FLOOR (with the shortfall), SWAP_ROUTER_NOT_PERMITTED, SWAP_CHAIN_MISMATCH, SWAP_TOKEN_MISMATCH, SWAP_AMOUNT_IN_MISMATCH, SWAP_NATIVE_VALUE_MISMATCH, SWAP_DEADLINE_PASSED, SWAP_PERMIT_SPENDER_NOT_ROUTER, SWAP_OUTPUT_LEFT_IN_ROUTER (output the router still holds at the end, which anyone could sweep), SWAP_TX_DIGEST_MISMATCH, APPROVAL_SPENDER_MISMATCH, APPROVAL_UNLIMITED, APPROVAL_EXCEEDS_INTENT, APPROVAL_NOT_REQUESTED (an approval the intent does not ask for), APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR; medium: SWAP_FEE_TIER_MISMATCH, SWAP_PAYER_MISMATCH, SWAP_DEADLINE_TOO_FAR, SWAP_NO_DEADLINE, SWAP_FEE_ABOVE_LIMIT; SWAP_INTENT_NOT_EVALUATED makes the status unknown. Returns verdict does_not_match, review, not_evaluated or matches_intent, one intent_checks row per field (match, mismatch or not_evaluated, with expected and actual), the decoded transaction and commands, and where each output goes. matches_intent means the transaction does what the intent asks; it does not judge the tokens, router, price or anything on chain, and is never "safe" or advice to sign. Deterministic, no network, no AI model; nothing is signed, sent or stored. Always free (60/hour per caller).',
  inputSchema: {
    type: 'object',
    properties: {
      transaction: { type: 'string', maxLength: SWAP_INTENT_MAX_TX_HEX + 2, description: 'The EIP-1559 transaction (type 0x02), unsigned or signed, as 0x hex.' },
      expected_sha256: { type: 'string', pattern: '^(0x)?[0-9a-fA-F]{64}$', description: 'Optional: the SHA-256 you expect of the transaction bytes.' },
      intent: {
        type: 'object',
        description: 'The owner\'s instructions. Every field given is checked; fields left out are reported as not_evaluated.',
        properties: {
          chain_id: { type: 'integer', minimum: 1, description: 'Required. The chain the swap must be on (Base is 8453).' },
          recipient: { ...SWAP_ADDRESS, description: 'Required for a swap (optional when the intent asks for an approval and the transaction does not swap). The address that must receive the output.' },
          min_amount_out: { ...SWAP_AMOUNT, description: 'Required for a swap (optional when the intent asks for an approval and the transaction does not swap). The least output the owner accepts, in the output token\'s smallest units (e.g. "185000000" for 185 USDC).' },
          router: { oneOf: [SWAP_ADDRESS, { type: 'array', items: SWAP_ADDRESS, minItems: 1, maxItems: 20 }], description: 'The permitted router address, or a list.' },
          token_in: { ...SWAP_ADDRESS, description: 'The token the swap must spend.' },
          token_out: { ...SWAP_ADDRESS, description: 'The token the swap must buy (the floor is counted in it).' },
          amount_in: { ...SWAP_AMOUNT, description: 'The exact input amount, in the input token\'s smallest units.' },
          native_value: { ...SWAP_AMOUNT, description: 'The exact native coin value in wei the transaction may send (usually "0").' },
          fee_tier: { type: 'integer', minimum: 0, maximum: 16777215, description: 'The V3 pool fee tier every hop must use (e.g. 500).' },
          payer_is_user: { type: 'boolean', description: 'The payerIsUser flag every swap must have.' },
          signer: { ...SWAP_ADDRESS, description: 'The signing address, to compare output the router sends to msg.sender.' },
          as_of: { type: 'string', description: 'ISO 8601 reference time for the deadline check; now by default.' },
          max_deadline_seconds: { type: 'integer', minimum: 1, description: 'The latest the deadline may be after as_of, in seconds.' },
          max_fee_bips: { type: 'integer', minimum: 0, maximum: 10000, description: 'The most of the output, in basis points, that interface fees (PAY_PORTION) may take.' },
          approval: { type: 'boolean', description: 'true when the owner asks for a token approval (approve, increaseAllowance, Permit2 approve or setApprovalForAll). Giving expected_spender or max_approval_amount also asks for one. Without it, any approval in the transaction is APPROVAL_NOT_REQUESTED.' },
          expected_spender: { ...SWAP_ADDRESS, description: 'The address an approval must name as spender (or operator); default: router.' },
          max_approval_amount: { ...SWAP_AMOUNT, description: 'The most an approval may grant, in the token\'s smallest units; default: amount_in.' },
          allow_unlimited_approval: { type: 'boolean', description: 'true to accept an unlimited approval (max uint256, max uint160 for Permit2, or setApprovalForAll); default false.' }
        },
        // recipient and min_amount_out are required for a swap; an intent
        // that asks for an approval may leave them out (lib/swapIntent.mjs).
        required: ['chain_id'],
        additionalProperties: false
      }
    },
    required: ['transaction', 'intent'],
    additionalProperties: false
  },
  outputSchema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['matches_intent', 'review', 'does_not_match', 'not_evaluated'] },
      summary: { type: 'string' },
      transaction: { type: 'object' },
      call: { type: 'object' },
      deliveries: { type: 'array', items: { type: 'object' } },
      intent_checks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            check: { type: 'string' },
            result: { type: 'string', enum: ['match', 'mismatch', 'not_evaluated'] },
            expected: {},
            actual: {}
          },
          required: ['check', 'result']
        }
      },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: { code: { type: 'string', enum: [...SWAP_INTENT_CODES] }, severity: { type: 'string', enum: ['high', 'medium'] }, detail: { type: 'string' } },
          required: ['code', 'severity', 'detail']
        }
      },
      not_evaluated: { type: 'array', items: { type: 'string' } },
      approvals: { type: 'array', items: { type: 'object' }, description: 'Present when the transaction carries an approval call: where it is, the function, token, spender, amount, unlimited and revoke.' },
      rules_version: { type: 'string' },
      note: { type: 'string' },
      ...RESPONSE_META_OUTPUT_PROPERTIES
    },
    required: ['verdict', 'summary', 'transaction', 'intent_checks', 'findings', 'not_evaluated']
  }
};
const EDGE_TOOLS = [
  PREFLIGHT_DEF,
  {
    name: 'check_x402_endpoint',
    description: 'PG1 Sovereign Threat Intelligence: checks an x402-paid URL before you pay it. Fetches the URL once (https only; private addresses and redirects refused) and reads its x402 payment request: each option\'s network must be a known settlement network and its asset the known USDC contract there; the receiving wallet (payTo) is screened against the OFAC SDN list and its on-chain age read; TLS and the domain\'s age are checked. Always free (60/hour per caller). Returns status flagged / no_flags / unknown with reasons (X402_UNKNOWN_NETWORK, X402_UNKNOWN_ASSET, WALLET_SANCTIONED, WALLET_NEW_7D, ENDPOINT_TLS_FAILED, DOMAIN_NEWLY_REGISTERED_30D, X402_NO_PAYMENT_REQUEST). no_flags means no flags found, never "safe".',
    inputSchema: { type: 'object', properties: { url: { type: 'string', maxLength: 2048, description: 'The https URL of the paid resource.' } }, required: ['url'], additionalProperties: false }
  },
  {
    name: 'check_agent_card',
    description: 'PG1 Sovereign Threat Intelligence: checks another agent before you trust it. Fetches its /.well-known/agent-card.json (https only; private addresses and redirects refused): is it a valid A2A agent card, does its name claim a well-known brand the domain does not belong to, how old is the domain, is the hostname on the phishing blocklist or a look-alike. Always free (60/hour per caller). Give url or domain. Returns status flagged / no_flags / unknown; no_flags means no flags found, never "safe".',
    inputSchema: { type: 'object', properties: { url: { type: 'string', maxLength: 2048, description: 'The agent\'s https URL or its agent card URL.' }, domain: { type: 'string', maxLength: 253, description: 'Or just the agent\'s domain.' } }, additionalProperties: false }
  },
  AGENT_MESSAGE_DEF,
  REPO_TRAP_DEF,
  SWAP_INTENT_DEF,
  CRYPTO_USAGE_DEF,
  {
    name: 'verify_result',
    description: 'PG1 Sovereign Threat Intelligence: verifies that a result really came from PG1, unchanged. Every PG1 tool result is signed (Ed25519) over its request hash, result, sources, timestamp and PG1 version; the signature is in result._meta["pg1/signature"] (MCP), the task\'s metadata["pg1.signature"] (A2A) or "signature" (REST). Give the result object and the signature block; optionally tool and arguments to check it answers that exact request. Public keys: https://pg1-ai-agent.vercel.app/.well-known/pg1-signing-key (JWKS); you can verify offline without this tool. Always free.',
    inputSchema: { type: 'object', properties: { result: { type: 'object', description: 'The tool result as received (its signature field, if any, is ignored).' }, signature: { type: 'object', description: 'The signature block.' }, tool: { type: 'string', description: 'Optional: the tool that was called.' }, arguments: { type: 'object', description: 'Optional: the arguments it was called with.' } }, required: ['result', 'signature'], additionalProperties: false }
  },
  // P10: hosting_advisor (lib/hosting), paid like the CVE tools.
  HOSTING_DEF
];

// Every tool PG1 has a definition for, in order. TOOLS (below) is what is
// listed and served: the same array without the tools that are switched off.
export const TOOL_DEFINITIONS = [
  ...EDGE_TOOLS,
  {
    name: 'get_threat_indicators',
    description: 'PG1 Sovereign Threat Intelligence: returns a STIX 2.1 bundle of CVE records from NIST NVD, the only source PG1 may currently redistribute commercially. Today it contains no IP, domain, URL or file-hash indicators: every object is a STIX vulnerability with the CVE id and an NVD reference, without scores (use get_cve_details for CVSS and known-exploited status). ' + (FEED_PAID_AT_START ? 'Payment required: $0.01 via x402, sent in params._meta["x402/payment"] (the PAYMENT-SIGNATURE header is also accepted), or a valid PG1 license key (X-API-KEY header). ' : 'FREE (CVE records from NIST NVD); does not use the 5 free paid calls a day; no payment, no licence key (the operator\'s PG1_FEED_PAID switch can make it paid). ') + 'SIBLING DIFFERENTIATION: Use ONLY for bulk feed synchronizations. Do NOT use for single-item lookups (use get_ioc_context) or CVE analysis (use get_cve_details). USAGE EXCLUSIONS: Does not provide historical query archival beyond the active ingestion window. BEHAVIOR: Pagination is handled via the limit parameter (max 1000).' + (FEED_PAID_AT_START ? ' If payment is missing or fails, returns a normal tool result with isError: true, the x402 v2 PaymentRequired object in structuredContent and the same JSON in content[0].text; on success the settlement receipt is in result._meta["x402/payment-response"].' : ''),
    inputSchema: {
      type: 'object',
      properties: {
        since: { type: ['string', 'null'], description: 'ISO timestamp constraint (e.g., 2026-09-20T00:00:00Z); strictly filters and returns only indicators last seen after this exact timestamp.' },
        type: { type: ['string', 'null'], description: "Indicator category filter. Allowed enum-style values: 'IPv4', 'domain', 'URL', 'FileHash-MD5', 'FileHash-SHA1', or 'FileHash-SHA256'." },
        min_score: { type: ['integer', 'null'], description: 'Confidence score threshold integer ranging inclusively from 0 to 100 to filter low-confidence noise.' },
        limit: { type: ['integer', 'null'], description: 'Pagination boundary constraint defining the maximum number of indicators to return in a single payload (integer between 1 and 1000, defaulting to 500).', default: 500 }
      }
    }
  },
  {
    name: 'get_cve_details',
    description: 'PG1 Sovereign Threat Intelligence: enriched CVE lookup combining NVD (description, CVSS score/vector) and the CISA Known Exploited Vulnerabilities catalog (active wild exploitation status). The epss field (FIRST.org EPSS exploit-probability score and percentile) is present only when this server serves EPSS in paid responses. Payment required: $0.01 via x402, sent in params._meta["x402/payment"] (the PAYMENT-SIGNATURE header is also accepted), or a valid PG1 license key (X-API-KEY header). SIBLING DIFFERENTIATION: Use ONLY for specific CVE lookups. Do NOT use for IP/domain/hash enrichment (use get_ioc_context) or bulk feed ingestion (use get_threat_indicators). USAGE EXCLUSIONS: Does not support wildcard search or threat-actor dossier profiling. BEHAVIOR: If payment is missing or fails, returns a normal tool result with isError: true, the x402 v2 PaymentRequired object in structuredContent and the same JSON in content[0].text; on success the settlement receipt is in result._meta["x402/payment-response"]. Returns 404 if CVE is not found.',
    inputSchema: {
      type: 'object',
      properties: {
        cve_id: { type: 'string', description: "Mandatory official CVE identifier string strictly formatted as 'CVE-YYYY-NNNN' (e.g., 'CVE-2021-44228')." }
      },
      required: ['cve_id']
    }
  },
  {
    name: 'get_ioc_context',
    description: "PG1 Sovereign Threat Intelligence: looks up a single specific indicator value (IP, domain, URL, or hash) — the recommended pre-action safety check for AI agents before visiting, downloading, or connecting to something. PG1's commercially licensed records currently hold only CVE identifiers from NVD, so an IP, domain, URL or hash returns found: false (free) until other licensed sources are added. A match returns aggregated provenance — reporting sources, observation count, aggregated confidence score, known malware families, tags, and first/last seen timestamps. SIBLING DIFFERENTIATION: Use ONLY for point-lookup enrichment of a single indicator. Do NOT use for bulk intelligence downloads (use get_threat_indicators), multiple indicators at once (use get_ioc_batch), or software vulnerability analysis (use get_cve_details). BEHAVIOR: Returns a normal result shaped { found: true, indicator_type, provenance } or { found: false } — never an error for 'not found'. A found:false result means nothing bad is recorded in PG1's sources; it does NOT mean the indicator is safe, only that it isn't in this dataset. Lookups that return found:false are FREE — no payment or free-tier quota is consumed. Payment (x402 via params._meta['x402/payment'], with the PAYMENT-SIGNATURE header also accepted, or a PG1 license key in X-API-KEY) is only required when a real record is found. If payment is required but missing or fails, the result has isError: true with the x402 v2 PaymentRequired object in structuredContent.",
    inputSchema: {
      type: 'object',
      properties: {
        value: { type: 'string', description: 'Mandatory exact indicator string value to look up, such as an IPv4 address (198.51.100.1), fully qualified domain, complete URL, or SHA-256 hash string.' }
      },
      required: ['value']
    }
  },
  {
    name: 'get_cve_batch',
    description: "PG1 Sovereign Threat Intelligence: looks up multiple CVE identifiers in a single call, each enriched with NVD description/CVSS and CISA KEV status (plus the FIRST.org EPSS score when this server serves EPSS in paid responses) — same enrichment as get_cve_details, batched. Payment required: $0.01 via x402, sent in params._meta['x402/payment'] (the PAYMENT-SIGNATURE header is also accepted), or a valid PG1 license key (X-API-KEY header). SIBLING DIFFERENTIATION: Use for looking up several known CVE ids at once (e.g. from an SBOM or scan report). Do NOT use for a single CVE (use get_cve_details, lower overhead) or for discovering CVEs by vendor/product (use get_cve_by_product). BEHAVIOR: Accepts up to " + CVE_BATCH_MAX + " ids per call; malformed or not-found ids are reported per-entry rather than failing the whole batch.",
    inputSchema: {
      type: 'object',
      properties: {
        cve_ids: {
          type: 'array',
          items: { type: 'string' },
          description: "Array of CVE identifiers, each formatted 'CVE-YYYY-NNNN'. Max " + CVE_BATCH_MAX + " per call."
        }
      },
      required: ['cve_ids']
    }
  },
  {
    name: 'get_ioc_batch',
    description: "PG1 Sovereign Threat Intelligence: looks up multiple indicators (IPs, domains, URLs, hashes) in a single call — a batched pre-action safety check for AI agents. Each returns the same aggregated provenance as get_ioc_context from PG1's commercially licensed records, which currently hold only CVE identifiers from NVD (IPs, domains, URLs and hashes return found: false). SIBLING DIFFERENTIATION: Use for checking several indicators at once (e.g. all URLs an agent is about to visit). Do NOT use for a single indicator (use get_ioc_context, lower overhead) or bulk feed synchronization (use get_threat_indicators). BEHAVIOR: Accepts up to " + IOC_BATCH_MAX + " indicators per call. A found:false result for any indicator means nothing bad is recorded in PG1's sources — NOT that it's safe. If NONE of the submitted indicators are found, the whole batch is FREE — no payment or free-tier quota consumed. If at least one indicator is found, the normal payment gate (x402 via params._meta['x402/payment'], with the PAYMENT-SIGNATURE header also accepted, or a PG1 license key in X-API-KEY) applies to the full batch result.",
    inputSchema: {
      type: 'object',
      properties: {
        values: {
          type: 'array',
          items: { type: 'string' },
          description: "Array of indicator values (IPv4 addresses, domains, URLs, or hashes) to look up. Max " + IOC_BATCH_MAX + " per call."
        }
      },
      required: ['values']
    }
  },
  {
    name: 'get_threat_actor_profile',
    description: "PG1 Sovereign Threat Intelligence: returns a dossier for a known threat actor / APT group — aliases, description, associated MITRE ATT&CK techniques, and associated malware/tooling. Sourced from MITRE ATT&CK Enterprise. Payment required: $0.01 via x402, sent in params._meta['x402/payment'] (the PAYMENT-SIGNATURE header is also accepted), or a valid PG1 license key (X-API-KEY header). SIBLING DIFFERENTIATION: Use for actor/group-level profiling. Do NOT use for single-indicator lookups (use get_ioc_context) or vulnerability data (use get_cve_details / get_cve_batch). USAGE EXCLUSIONS: Coverage is limited to groups tracked in MITRE ATT&CK — not all threat actors have an entry. BEHAVIOR: Returns 404 if no matching group or alias is found.",
    inputSchema: {
      type: 'object',
      properties: {
        actor_name: {
          type: 'string',
          description: "Group name or known alias, e.g. 'APT29' or 'Cozy Bear'. Matching is case-insensitive against both the group's primary name and its known aliases."
        }
      },
      required: ['actor_name']
    }
  },
  {
    name: 'get_cve_by_product',
    description: 'PG1 Sovereign Threat Intelligence: returns CVEs affecting a given vendor/product (optionally a specific version), enriched with CVSS and CISA KEV status (plus EPSS when this server serves EPSS in paid responses), sorted by exploitation risk. Sourced from NVD keyword search. Payment required: $0.01 via x402, sent in params._meta["x402/payment"] (the PAYMENT-SIGNATURE header is also accepted), or a valid PG1 license key (X-API-KEY header). SIBLING DIFFERENTIATION: Use for discovering CVEs by vendor/product when you do not already have an exact CVE id. Do NOT use for a known CVE id (use get_cve_details / get_cve_batch). USAGE EXCLUSIONS: Uses NVD keyword search, not strict CPE matching — results may include near-matches. BEHAVIOR: Returns up to 50 results per call.',
    inputSchema: {
      type: 'object',
      properties: {
        vendor: { type: 'string', description: "Vendor name, e.g. 'apache'." },
        product: { type: 'string', description: "Product name, e.g. 'log4j'." },
        version: { type: 'string', description: "Optional specific version, e.g. '2.14.1'." },
        only_kev: { type: 'boolean', description: 'If true, only return CVEs on the CISA KEV list.' }
      },
      required: ['vendor', 'product']
    }
  },
  {
    name: 'get_usage_status',
    description: 'PG1 Sovereign Threat Intelligence: returns your remaining free-tier calls for today and current PG1 license status. No payment required — this tool is always free.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'Optional — the X-API-KEY or identifier to check usage for; defaults to the calling identifier if omitted.' },
        license_key: { type: 'string', description: 'Optional — check PG1 license status alongside free-tier usage.' }
      }
    }
  },
  {
    name: 'subscribe_alerts',
    description: "PG1 Sovereign Threat Intelligence: registers a standing filter (indicator type, min EPSS, or KEV-only). Matching new indicators are POSTed to the given webhook URL as they're ingested. Requires a valid PG1 license key (X-API-KEY header) — this tool is NOT available via per-query x402, since it establishes a recurring subscription rather than a single paid call.",
    inputSchema: {
      type: 'object',
      properties: {
        webhook_url: { type: 'string', description: 'HTTPS URL to receive POSTed alert payloads.' },
        filter: {
          type: 'object',
          description: 'Optional filter object: { indicator_type, min_epss, kev_only }',
          properties: {
            indicator_type: { type: 'string' },
            min_epss: { type: 'number' },
            kev_only: { type: 'boolean' }
          }
        }
      },
      required: ['webhook_url']
    }
  },
  {
    name: 'submit_indicator',
    description: 'PG1 Sovereign Threat Intelligence: submit an observed indicator for validation and possible inclusion in future query results. Requires a valid PG1 license key (X-API-KEY header) — this tool is NOT available via per-query x402. Submissions are staged for review, not immediately added to the live feed.',
    inputSchema: {
      type: 'object',
      properties: {
        indicator: { type: 'string' },
        indicator_type: { type: 'string' },
        malware_family: { type: 'string', description: 'Optional.' },
        confidence: { type: 'integer', description: "Submitter's own confidence, 0-100." },
        source_note: { type: 'string', description: 'Optional free-text on how this was observed.' }
      },
      required: ['indicator', 'indicator_type']
    }
  },
  {
    name: 'check_wallet_sanctions',
    description: 'PG1 Sovereign Threat Intelligence: checks a cryptocurrency wallet address against the OFAC SDN (Specially Designated Nationals) sanctions list, synced daily from US Treasury data. No payment required — this tool is always free. SIBLING DIFFERENTIATION: Use for wallet/address sanctions screening only. Do NOT use for IP/domain/hash/URL threat lookups (use get_ioc_context) or CVE data (use get_cve_details). BEHAVIOR: Returns { listed: true|false, matches, source, list_last_synced }. A listed:false result means the address is not on the OFAC SDN list as of the reported sync time — it is informational only, not legal or sanctions-compliance advice, and is never phrased as "safe" or "clean". Fails loudly (returns an error) if the sanctions data is empty or unreachable, rather than ever reporting listed:false on a data failure. VALIDATION: if the address does not match a recognised format for any supported currency (EVM, BTC/LTC/BCH/DOGE/DASH/ZEC base58 or bech32/cashaddr, TRON, Monero, Solana), returns an MCP tool error (isError: true, code invalid_address) instead of a result — it never reports listed:false for malformed input.',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Mandatory wallet address to screen, e.g. an EVM 0x address, a bech32 (bc1/tb1/ltc1...) address, or a base58 address.' },
        currency: { type: ['string', 'null'], description: "Optional currency/chain filter to narrow the match, e.g. 'BTC', 'ETH', 'XMR'." }
      },
      required: ['address']
    },
    outputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'The address exactly as submitted.' },
        address_normalized: { type: 'string', description: 'The address after normalization, used to match against sanctioned_wallets.' },
        listed: { type: 'boolean' },
        matches: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              sdn_name: { type: ['string', 'null'] },
              currency: { type: ['string', 'null'] },
              programs: { type: 'array', items: { type: 'string' } },
              sdn_uid: { type: ['string', 'number', 'null'] }
            }
          }
        },
        source: { type: 'string' },
        list_last_synced: { type: 'string' },
        message: { type: 'string' },
        disclaimer: { type: 'string' },
        ...RESPONSE_META_OUTPUT_PROPERTIES,
        ...TEST_FIXTURE_OUTPUT_PROPERTIES
      },
      required: ['address', 'address_normalized', 'listed', 'matches', 'source', 'list_last_synced']
    }
  },
  {
    name: 'check_domain_age',
    description: 'PG1 Sovereign Threat Intelligence: looks up a domain\'s registration age via RDAP (the IANA-standardized WHOIS successor), resolved through the IANA bootstrap registry for the correct per-TLD RDAP server. No payment required — this tool is always free. SIBLING DIFFERENTIATION: Use for domain registration/age checks only. Do NOT use for reputation/threat-feed lookups (use get_ioc_context) or sanctions screening (use check_wallet_sanctions). BEHAVIOR: Returns { found: true, available: true, registration_date, age_days, expiration_date, registrar, newly_registered, source } when available, or { found: false, available: false, reason, reason_code } when the lookup does not resolve — this tool never estimates or guesses an age. "available" is a deprecated alias of "found", kept for backward compatibility. reason_code is "unsupported_tld" when the TLD has no RDAP server in the IANA bootstrap registry, or "timeout" / "lookup_failed" for other lookup failures. A newly registered domain (age_days < 30) is reported as a common phishing signal, not as proof of malicious intent.',
    inputSchema: {
      type: 'object',
      properties: {
        domain: { type: 'string', description: "Mandatory domain name or URL to check, e.g. 'example.com' or 'https://example.com/path'. The registrable domain is extracted automatically." }
      },
      required: ['domain']
    },
    outputSchema: {
      type: 'object',
      properties: {
        found: { type: 'boolean', description: 'Whether a registration record was found. Same meaning as the deprecated "available" field.' },
        available: { type: 'boolean', description: 'Deprecated — use "found" instead. Kept for backward compatibility.' },
        domain: { type: 'string' },
        registration_date: { type: ['string', 'null'] },
        age_days: { type: ['integer', 'null'] },
        expiration_date: { type: ['string', 'null'] },
        registrar: { type: ['string', 'null'] },
        newly_registered: { type: ['boolean', 'null'] },
        note: { type: ['string', 'null'] },
        source: { type: ['string', 'null'] },
        reason: { type: ['string', 'null'] },
        reason_code: { type: ['string', 'null'], enum: ['invalid_domain', 'bootstrap_unavailable', 'unsupported_tld', 'timeout', 'lookup_failed', null] },
        ...RESPONSE_META_OUTPUT_PROPERTIES,
        ...TEST_FIXTURE_OUTPUT_PROPERTIES
      },
      required: ['found', 'available', 'domain']
    }
  },
  {
    name: 'check_hostname_reputation',
    description: 'PG1 Sovereign Threat Intelligence: checks a single hostname against the MetaMask eth-phishing-detect blocklist/allowlist and a lookalike/typosquat detector, synced daily by the sovereign-threat-pipeline. No payment required — this tool is always free. SIBLING DIFFERENTIATION: Use for phishing/lookalike-domain screening of a hostname only. Do NOT use for domain registration age (use check_domain_age), general threat-feed indicator lookups (use get_ioc_context), or wallet sanctions screening (use check_wallet_sanctions). BEHAVIOR: Returns { hostname, verdict, sources, lookalike_of, list_synced_at, checked_at, attribution }. verdict is one of "allowlisted", "listed", "lookalike", or "not_listed" — this tool never returns "safe" or "clean", and a not_listed result means the hostname is not on the eth-phishing-detect lists, not that it is safe. "listed" results include match_type "exact" or "parent_domain" in sources. "lookalike" flags a probable typosquat/homoglyph of a known brand — via confusable-character skeleton matching within the stored tolerance, or a brand keyword embedded with extra words (e.g. metamask-login.com) — even when the hostname itself is not directly listed, and sets lookalike_of to the matched brand domain. A brand\'s own real domain or a subdomain of it is never flagged as its own lookalike. VALIDATION: accepts exactly one bare hostname per call (no bulk input); a value containing a URL scheme, path, port, spaces, or a wildcard returns an MCP tool error (isError: true, code invalid_hostname) instead of a verdict. Fails loudly (returns an error) if the phishing list data is unreachable or times out, rather than ever reporting not_listed on a data failure. Rate-limited to 60 calls/hour per caller when unauthenticated; a valid PG1 license key (X-API-KEY header) exempts the limit, same as check_domain_age. List contents are never exposed beyond the single matched entry.',
    inputSchema: {
      type: 'object',
      properties: {
        hostname: { type: 'string', description: "Mandatory bare hostname to screen, e.g. 'example.com'. Not a URL — no scheme, path, port, spaces, or wildcards. One hostname per call." }
      },
      required: ['hostname']
    },
    outputSchema: {
      type: 'object',
      properties: {
        hostname: { type: 'string', description: 'The hostname after normalization (trimmed, lowercased, trailing dot stripped, IDN converted to punycode).' },
        verdict: { type: 'string', enum: ['allowlisted', 'listed', 'lookalike', 'not_listed'], description: 'Never "safe" or "clean".' },
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              url: { type: ['string', 'null'] },
              match_type: { type: 'string', enum: ['allowlist', 'exact', 'parent_domain', 'confusable', 'keyword'] }
            }
          }
        },
        lookalike_of: { type: ['string', 'null'], description: 'The matched brand/fuzzylist domain for a "lookalike" verdict, otherwise null.' },
        list_synced_at: { type: ['string', 'null'] },
        checked_at: { type: 'string' },
        attribution: { type: 'string' },
        ...RESPONSE_META_OUTPUT_PROPERTIES,
        ...TEST_FIXTURE_OUTPUT_PROPERTIES
      },
      required: ['hostname', 'verdict', 'sources', 'lookalike_of', 'list_synced_at', 'checked_at', 'attribution']
    }
  },
  {
    name: 'check_wallet_age',
    description: 'PG1 Sovereign Threat Intelligence: reports when an EVM wallet address first appeared on a given chain, based on its earliest on-chain transfer history (in or out), plus whether the address is a contract. No payment required — this tool is always free. SIBLING DIFFERENTIATION: Use for wallet age/history only. Do NOT use for sanctions screening (use check_wallet_sanctions), domain age (use check_domain_age), or hostname/phishing reputation (use check_hostname_reputation). BEHAVIOR: Returns { address, chain, found, first_seen, age_days, first_seen_block, first_direction, is_contract, note, source: "on-chain transfer history", cached }. A found:false result (with all other fields null except is_contract) means the address has no transfer history on that chain — a normal, common result for a brand-new or never-used address, not an error, and not evidence of legitimacy either way; this tool reports age and history only. Upstream lookup failures or timeouts return an MCP tool error (isError: true) instead of found:false, since a data-source outage must never be read as "brand-new wallet". VALIDATION: address must be a 0x-prefixed 40-hex-character EVM address (case-insensitive); chain, if given, must be one of the supported enum values. Malformed input returns an MCP tool error (isError: true, code invalid_address or invalid_chain) instead of a result. Rate-limited to 60 calls/hour per caller when unauthenticated; a valid PG1 license key (X-API-KEY header) exempts the limit, same as check_domain_age. A found result is cached permanently (it never changes); a found:false result is cached for 10 minutes only, since a wallet can become active at any time.',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: "Mandatory EVM wallet address to check, formatted '0x' followed by 40 hex characters (case-insensitive)." },
        chain: { type: ['string', 'null'], enum: ['base', 'ethereum', 'arbitrum', 'optimism', 'polygon', 'bsc', null], description: "Optional chain to check: 'base', 'ethereum', 'arbitrum', 'optimism', 'polygon', or 'bsc'. Defaults to 'base'.", default: 'base' }
      },
      required: ['address']
    },
    outputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'The address, lowercased.' },
        chain: { type: 'string' },
        found: { type: 'boolean' },
        first_seen: { type: ['string', 'null'], description: 'ISO timestamp of the earliest observed transfer in or out, or null if none found.' },
        age_days: { type: ['integer', 'null'] },
        first_seen_block: { type: ['integer', 'null'] },
        first_direction: { type: ['string', 'null'], enum: ['in', 'out', null] },
        is_contract: { type: 'boolean' },
        delegated: { type: ['boolean', 'null'], description: 'true when the address currently has an EIP-7702 delegation on this chain (its code is exactly 0xef0100 followed by a 20-byte delegate address), false when it does not, null when the code check did not complete. Checked live on every call, never cached. is_contract is unchanged and is still true for a delegated address.' },
        delegate_address: { type: ['string', 'null'], description: 'The lowercased delegate contract address when delegated is true, otherwise null.' },
        note: { type: ['string', 'null'] },
        source: { type: 'string' },
        cached: { type: 'boolean' },
        ...RESPONSE_META_OUTPUT_PROPERTIES,
        ...TEST_FIXTURE_OUTPUT_PROPERTIES
      },
      required: ['address', 'chain', 'found', 'first_seen', 'age_days', 'first_seen_block', 'first_direction', 'is_contract', 'source', 'cached']
    }
  },
  {
    name: 'check_ip_abuse',
    description: 'PG1 Sovereign Threat Intelligence: looks up one public IPv4 or IPv6 address in AbuseIPDB using YOUR OWN AbuseIPDB API key (free or paid), and returns its abuse confidence score and report counts with attribution to AbuseIPDB. BRING YOUR OWN KEY: send the key in the X-AbuseIPDB-Key HTTP request header on /api/mcp or /api/a2a - never as a tool argument. PG1 has no AbuseIPDB key of its own; without the header the call returns an MCP tool error (isError: true, code abuseipdb_key_required) and AbuseIPDB is not contacted. No PG1 payment required - lookups count against your own AbuseIPDB quota. SIBLING DIFFERENTIATION: Use for a live AbuseIPDB report lookup on a single IP only. Do NOT use for PG1\'s own threat-feed lookups (use get_ioc_context), hostnames (use check_hostname_reputation) or domains (use check_domain_age). BEHAVIOR: Returns { ip, abuse_confidence_score, total_reports, distinct_reporters, last_reported_at, country_code, usage_type, isp, domain, is_tor, is_whitelisted, attribution }. STATUS: "no_flags" when AbuseIPDB marks the address whitelisted (informational reason IP_WHITELISTED: AbuseIPDB does not count its reports against it); otherwise "flagged" when abuse_confidence_score > 0 (reason IP_ABUSE_REPORTED, with the score, report and reporter counts); otherwise "no_flags" (with informational reason IP_REPORTS_SCORED_ZERO when reports exist but AbuseIPDB scores them 0); "unknown" when the score or report count is missing. IP_TOR_EXIT_NODE is informational. abuse_confidence_score is AbuseIPDB\'s 0-100 confidence that the address is abusive; a score of 0 is not proof the address is harmless - this tool never returns "safe" or "clean". Results are returned only to the caller whose key was used, are never stored or shared, and are cached in memory for 15 minutes per key. ERRORS (isError: true): abuseipdb_key_required, invalid_abuseipdb_key (AbuseIPDB rejected the key), abuseipdb_rate_limited (your AbuseIPDB quota; retry_after passed through when AbuseIPDB sends it), upstream_unavailable (AbuseIPDB error or timeout), invalid_ip (not exactly one public address: private, reserved or malformed input is rejected without calling AbuseIPDB), invalid_max_age. Rate-limited to 60 calls/hour per caller when unauthenticated; a valid PG1 license key (X-API-KEY header) exempts the limit.',
    inputSchema: {
      type: 'object',
      properties: {
        ip: { type: 'string', description: "Mandatory single public IPv4 or IPv6 address, e.g. '8.8.8.8' or '2001:4860:4860::8888'. No port, CIDR range, brackets or zone id." },
        max_age_in_days: { type: ['integer', 'null'], minimum: 1, maximum: 365, description: 'Optional reporting window in days, 1 to 365. Only reports from this many days back are counted. Defaults to 90.' }
      },
      required: ['ip']
    },
    outputSchema: {
      type: 'object',
      properties: {
        ip: { type: 'string', description: 'The address checked (IPv6 in canonical compressed lowercase form).' },
        ip_version: { type: 'integer', enum: [4, 6] },
        max_age_in_days: { type: 'integer', minimum: 1, maximum: 365, description: 'The reporting window used.' },
        abuse_confidence_score: { type: ['integer', 'null'], minimum: 0, maximum: 100, description: 'AbuseIPDB\'s 0-100 confidence that the address is abusive. A score of 0 is not proof the address is harmless.' },
        total_reports: { type: ['integer', 'null'], description: 'Abuse reports received in the window.' },
        distinct_reporters: { type: ['integer', 'null'], description: 'Distinct users who reported the address in the window.' },
        last_reported_at: { type: ['string', 'null'], description: 'ISO timestamp of the most recent report, or null when there is none.' },
        country_code: { type: ['string', 'null'] },
        usage_type: { type: ['string', 'null'] },
        isp: { type: ['string', 'null'] },
        domain: { type: ['string', 'null'] },
        is_tor: { type: ['boolean', 'null'] },
        is_whitelisted: { type: ['boolean', 'null'] },
        cached: { type: 'boolean', description: 'true when served from the 15-minute in-memory cache for your own key.' },
        note: { type: 'string' },
        attribution: {
          type: 'object',
          description: 'Always present: the data source and a link to its page for this address.',
          properties: {
            text: { type: 'string' },
            url: { type: 'string' }
          },
          required: ['text', 'url']
        },
        ...RESPONSE_META_OUTPUT_PROPERTIES,
        ...TEST_FIXTURE_OUTPUT_PROPERTIES
      },
      required: ['ip', 'ip_version', 'max_age_in_days', 'abuse_confidence_score', 'total_reports', 'distinct_reporters', 'last_reported_at', 'country_code', 'usage_type', 'isp', 'domain', 'is_tor', 'is_whitelisted', 'cached', 'attribution']
    }
  },
  {
    name: 'check_package',
    description: 'PG1 Sovereign Threat Intelligence: a pre-install check for one npm or PyPI package - check before you install. No payment required - this tool is always free, and no AI model is involved. SIBLING DIFFERENTIATION: Use before installing or recommending a software package (npm or PyPI) only. Do NOT use for domains (use check_domain_age / check_hostname_reputation), CVE ids (use get_cve_details) or products by vendor name (use get_cve_by_product). BEHAVIOR: Returns { ecosystem, name, version_checked, exists, version_exists, first_published, age_days, latest_version, latest_published, reported_malicious, malicious_reports, vulnerabilities, lookalike_of, deprecated, install_scripts, attribution }. Signals: whether the package (and the version, if given) exists in the registry - a package that does not exist is a key signal, since names AI assistants invent get registered by attackers; first and latest publish dates; public malicious-package reports (OpenSSF Malicious Packages, via OSV.dev) for the version checked; known vulnerabilities for that version (OSV.dev: ids and severity only); whether the name looks like a popular package\'s (typosquat patterns); and, for npm only, the deprecated flag and install scripts (preinstall/install/postinstall). With no version, the latest version is checked. STATUS: "flagged" when the version is reported malicious (PACKAGE_REPORTED_MALICIOUS - worded "reported malicious" because such reports can be false positives), the package or version does not exist (PACKAGE_NOT_FOUND / PACKAGE_VERSION_NOT_FOUND), or the package is under 30 days old AND its name looks like a popular package\'s (PACKAGE_NEW_LOOKALIKE); otherwise "unknown" if any lookup did not complete (a failed registry lookup gives exists: null, never false); otherwise "no_flags". A look-alike name alone, a new package alone, known vulnerabilities (of MODERATE, LOW or unknown severity), deprecation and install scripts are informational reasons that never flag on their own. Since 1.24.0 a known vulnerability of severity HIGH or CRITICAL in the version checked (CVSS base score 7.0 or more, from the advisory\'s CVSS v3.x/v4.0 vector, or the database\'s own HIGH/CRITICAL label when no score is given) flags the result (PACKAGE_KNOWN_VULNERABILITIES_HIGH); the result also gives highest_severity, vulnerability_count, fixed_version_suggestion, a one-line summary, and per advisory severity_level, cvss_score and fixed_version. This tool never returns "safe" or "clean"; no_flags means nothing was found in the sources checked. VALIDATION: one package per call; malformed input returns an MCP tool error (isError: true, code invalid_ecosystem, invalid_package_name or invalid_version). Registry answers are cached for 1 hour and malicious/vulnerability answers for 15 minutes. Rate-limited to 60 calls/hour per caller when unauthenticated; a valid PG1 license key (X-API-KEY header) exempts the limit. Data sources and licences: https://pg1-ai-agent.vercel.app/docs/attributions',
    inputSchema: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', enum: ['npm', 'pypi'], description: "Mandatory package ecosystem: 'npm' or 'pypi'." },
        name: { type: 'string', description: "Mandatory package name, exactly one, e.g. 'lodash', '@types/node' or 'requests'." },
        version: { type: ['string', 'null'], description: "Optional exact version to check, e.g. '4.17.21'. No ranges or tags. Defaults to the latest published version." }
      },
      required: ['ecosystem', 'name']
    },
    outputSchema: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', enum: ['npm', 'pypi'] },
        name: { type: 'string', description: 'The name as given (trimmed).' },
        canonical_name: { type: ['string', 'null'], description: 'The name as the registry spells it, when the package exists.' },
        version_requested: { type: ['string', 'null'] },
        version_checked: { type: ['string', 'null'], description: 'The version the malicious-report, vulnerability, deprecation and install-script signals describe: the requested version, or the latest one.' },
        exists: { type: ['boolean', 'null'], description: 'Whether the package exists in the registry; null when the registry lookup did not complete (never false on a failure).' },
        version_exists: { type: ['boolean', 'null'], description: 'Whether version_checked is published; null when unknown.' },
        first_published: { type: ['string', 'null'], description: 'ISO timestamp of the first publish.' },
        age_days: { type: ['integer', 'null'], description: 'Days since the first publish.' },
        latest_version: { type: ['string', 'null'] },
        latest_published: { type: ['string', 'null'], description: 'ISO timestamp of the latest version\'s publish.' },
        reported_malicious: { type: ['boolean', 'null'], description: 'true when a public malicious-package report covers the version checked (or the package, when no version could be determined); null when that lookup did not complete. Reports can be false positives.' },
        malicious_reports: { type: ['array', 'null'], items: { type: 'string' }, description: 'Report ids (MAL-...).' },
        vulnerabilities: {
          type: ['array', 'null'],
          description: 'Known vulnerabilities for version_checked: id and severity only. null when not checked.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              severity: { type: ['string', 'null'], description: 'LOW, MODERATE, MEDIUM, HIGH or CRITICAL, when the advisory gives one.' },
              cvss_vector: { type: ['string', 'null'] },
              cvss_score: { type: ['number', 'null'], description: '1.24.0: the CVSS v3.x or v4.0 base score computed from cvss_vector; null when there is no vector PG1 can score.' },
              severity_level: { type: ['string', 'null'], enum: ['CRITICAL', 'HIGH', 'MODERATE', 'LOW', null], description: '1.24.0: the severity PG1 uses: from cvss_score (>= 9.0 CRITICAL, >= 7.0 HIGH, >= 4.0 MODERATE, else LOW), else the database label; null when unknown.' },
              fixed_version: { type: ['string', 'null'], description: '1.24.0: the first version after version_checked that fixes this advisory, when the database lists one.' }
            },
            required: ['id', 'severity', 'cvss_vector']
          }
        },
        vulnerabilities_omitted: { type: 'integer', description: 'Advisories left out because they come from a source outside PG1\'s licence-checked list.' },
        highest_severity: { type: ['string', 'null'], enum: ['CRITICAL', 'HIGH', 'MODERATE', 'LOW', null], description: '1.24.0: the highest severity_level among vulnerabilities; null when there are none or none has a known severity. HIGH or CRITICAL flags the result.' },
        vulnerability_count: { type: ['integer', 'null'], description: '1.24.0: how many known vulnerabilities the version checked has; null when not checked.' },
        fixed_version_suggestion: { type: ['string', 'null'], description: '1.24.0: the lowest version that fixes every listed advisory, when each lists a fix; else null.' },
        summary: { type: 'string', description: '1.24.0: one line for a person, e.g. "no_flags: 2 known vulnerabilities, highest MODERATE; consider 4.17.23 if available". Never "safe" or "clean".' },
        lookalike_of: { type: ['string', 'null'], description: 'The popular package this name looks like, if any.' },
        lookalike_pattern: { type: ['string', 'null'], enum: ['separator', 'confusable', 'affix', 'edit_distance', null] },
        deprecated: { type: ['boolean', 'null'], description: 'npm only: whether version_checked is deprecated. null for PyPI or when unknown.' },
        deprecation_message: { type: ['string', 'null'], description: 'npm only: the publisher\'s deprecation message (untrusted text, cut to 300 characters).' },
        install_scripts: { type: ['array', 'null'], items: { type: 'string', enum: ['preinstall', 'install', 'postinstall'] }, description: 'npm only: the install-time scripts version_checked runs. null for PyPI or when unknown.' },
        cached: { type: 'boolean' },
        note: { type: 'string' },
        attribution: {
          type: 'object',
          description: 'Always present: the data sources and a link to their licences.',
          properties: {
            text: { type: 'string' },
            url: { type: 'string' }
          },
          required: ['text', 'url']
        },
        ...RESPONSE_META_OUTPUT_PROPERTIES,
        ...TEST_FIXTURE_OUTPUT_PROPERTIES
      },
      required: ['ecosystem', 'name', 'version_requested', 'version_checked', 'exists', 'version_exists', 'first_published', 'age_days', 'latest_version', 'latest_published', 'reported_malicious', 'malicious_reports', 'vulnerabilities', 'lookalike_of', 'deprecated', 'install_scripts', 'cached', 'attribution']
    }
  }
];

// subscribe_alerts is OFF until alert delivery exists: nothing sends the
// webhooks yet, and the alert_subscriptions table is not in production. Off,
// it is not in tools/list, the agent card, the docs or the pricing, and a call
// gets a "not available" result before any licence check, payment or free-tier
// count. PG1_ALERTS=true brings the unchanged tool back.
export const ALERT_TOOLS = Object.freeze(['subscribe_alerts']);
export function alertsEnabled(env = process.env) {
  return ['true', '1', 'yes', 'on'].includes(String(env.PG1_ALERTS || '').trim().toLowerCase());
}
export function listedTools(env = process.env) {
  return alertsEnabled(env) ? TOOL_DEFINITIONS : TOOL_DEFINITIONS.filter((t) => !ALERT_TOOLS.includes(t.name));
}
export const TOOLS = listedTools();
// Alerts are served by watchlists (P8, lib/watchlists.mjs): the not-available
// answer points there instead.
export const ALERTS_NOT_AVAILABLE_MESSAGE = 'subscribe_alerts is not available. Use a watchlist instead: POST https://pg1-ai-agent.vercel.app/api/watchlists with {"items":[{"kind":"wallet|domain|package|cve_product","target":"..."}],"webhook_url":"https://..."} rechecks each item and POSTs a signed webhook when its status changes; 0.05 USD per item for 30 days, paid by x402. Nothing was charged and no free call was used.';
export const ALERTS_ALTERNATIVE = Object.freeze({ endpoint: 'POST https://pg1-ai-agent.vercel.app/api/watchlists', price_usd_per_item: 0.05, period_days: 30, payment: 'x402' });

// ---------------------------------------------------------------------
// get_threat_indicators
// ---------------------------------------------------------------------

async function handleThreatIndicators(args) {
  const { supUrl, supKey } = getSupabaseCreds();

  const minScore = args?.min_score ?? 0;
  const limit = Math.min(parseInt(args?.limit || 500, 10), 1000);
  const since = args?.since;
  const type = args?.type;

  const filters = [
    'select=*',
    `confidence_score=gte.${minScore}`,
    'order=last_seen.desc',
    `limit=${limit}`
  ];
  if (since) filters.push(`last_seen=gte.${since}`);
  if (type) filters.push(`indicator_type=eq.${type}`);

  // Switched-off sources (lib/sourcePolicy.mjs) are dropped inside
  // fetchThreatTelemetry, before and after the query.
  let result;
  try {
    result = await fetchThreatTelemetry(supUrl, supKey, filters);
  } catch (netErr) {
    const err = new Error('Threat data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  if (!result.ok) {
    const err = new Error('Threat data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  const rows = result.rows;

  const objects = rows.map((record) => {
    if (record.indicator_type === 'CVE') {
      return {
        type: 'vulnerability',
        spec_version: '2.1',
        id: `vulnerability--${crypto.randomUUID()}`,
        created: record.ingested_at || new Date().toISOString(),
        modified: record.last_seen || new Date().toISOString(),
        name: record.value,
        description: `Vulnerability sourced from ${record.verification_source || 'PG1 Sovereign Engine'}.`,
        external_references: [
          { source_name: 'cve', external_id: record.value }
        ]
      };
    }

    const safeValue = String(record.value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const indicatorTypeStr = String(record.indicator_type);
    let pattern = record.stix_pattern;
    if (pattern && String(pattern).startsWith('[custom-object')) pattern = null;
    if (!pattern) {
      if (record.indicator_type === 'IPv4') pattern = `[ipv4-addr:value = '${safeValue}']`;
      else if (record.indicator_type === 'IPv6') pattern = `[ipv6-addr:value = '${safeValue}']`;
      else if (record.indicator_type === 'domain') pattern = `[domain-name:value = '${safeValue}']`;
      else if (record.indicator_type === 'hostname') pattern = `[domain-name:value = '${safeValue}']`;
      else if (record.indicator_type === 'URL') pattern = `[url:value = '${safeValue}']`;
      else if (indicatorTypeStr.includes('FileHash-MD5')) pattern = `[file:hashes.MD5 = '${safeValue}']`;
      else if (indicatorTypeStr.includes('FileHash-SHA1')) pattern = `[file:hashes.'SHA-1' = '${safeValue}']`;
      else if (indicatorTypeStr.includes('FileHash-SHA256')) pattern = `[file:hashes.'SHA-256' = '${safeValue}']`;
      else if (indicatorTypeStr.includes('FileHash')) pattern = `[file:hashes.'SHA-256' = '${safeValue}']`;
      else {
        console.warn(`[STIX] Skipping indicator with unmappable indicator_type: ${indicatorTypeStr}`);
        return null;
      }
    }
    return {
      type: 'indicator',
      spec_version: '2.1',
      id: `indicator--${crypto.randomUUID()}`,
      created: record.ingested_at || new Date().toISOString(),
      modified: record.last_seen || new Date().toISOString(),
      name: `${record.indicator_type} Threat Indicator - ${record.value}`,
      description: `Threat indicator sourced from ${record.verification_source || 'PG1 Sovereign Engine'}.`,
      indicator_types: ['malicious-activity'],
      pattern,
      pattern_type: 'stix',
      valid_from: record.last_seen || new Date().toISOString(),
      confidence: parseInt(record.confidence_score, 10) || 50
    };
  }).filter(Boolean);

  const checks = [buildCheck('threat indicator feed', 'ok')];
  return withResponseMeta({
    type: 'bundle',
    id: `bundle--${crypto.randomUUID()}`,
    spec_version: '2.1',
    objects
  }, { reasons: [], checks });
}

// ---------------------------------------------------------------------
// get_cve_details / get_cve_batch / get_cve_by_product shared helpers
// ---------------------------------------------------------------------

// Notices the CVE tools and get_threat_actor_profile carry in every real
// response. NVD asks every service using its API to show the first
// sentence; FIRST asks EPSS users for attribution; the ATT&CK Terms of Use
// licence commercial use only when MITRE's copyright notice and licence go
// with each copy.
export const CVE_ATTRIBUTION = 'This product uses data from the NVD API but is not endorsed or certified by the NVD. Exploit prediction scores: EPSS by FIRST (https://www.first.org/epss). Known exploited status: CISA Known Exploited Vulnerabilities Catalog.';
// The notice when a response carries no EPSS score (paid responses while
// PG1_SOURCE_EPSS_PAID is off, lib/sourcePolicy.mjs).
export const CVE_ATTRIBUTION_NO_EPSS = 'This product uses data from the NVD API but is not endorsed or certified by the NVD. Known exploited status: CISA Known Exploited Vulnerabilities Catalog.';
const cveAttribution = (includeEpss) => (includeEpss ? CVE_ATTRIBUTION : CVE_ATTRIBUTION_NO_EPSS);
const epssField = (includeEpss, epss) => (includeEpss ? { epss: epss ? { score: epss.epss_score, percentile: epss.epss_percentile } : null } : {});
const NO_EPSS = Promise.resolve({ ok: true, value: null });

// The CVE handlers take { includeEpss }: true (the default) for free
// responses, isEpssPaidEnabled() for paid ones (paidResponseOptions). With
// includeEpss false, FIRST is never called and the response has no epss
// field, no EPSS check and no EPSS credit.
export function attackAttribution(year = new Date().getUTCFullYear()) {
  return `\u00a9 ${year} The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation. Licensed under the ATT&CK Terms of Use (https://attack.mitre.org/resources/legal-and-branding/terms-of-use/). MITRE ATT&CK\u00ae is a registered trademark of The MITRE Corporation.`;
}

var kevCache = null;
var kevCacheTime = 0;
const KEV_CACHE_TTL_MS = 60 * 60 * 1000;

async function getKevCatalog() {
  const now = Date.now();
  if (kevCache && (now - kevCacheTime) < KEV_CACHE_TTL_MS) return kevCache;
  const res = await fetch('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json');
  if (!res.ok) {
    if (kevCache) return kevCache;
    throw new Error('CISA KEV feed fetch failed: ' + res.status);
  }
  const data = await res.json();
  const map = {};
  (data.vulnerabilities || []).forEach((v) => { map[v.cveID] = v; });
  kevCache = map;
  kevCacheTime = now;
  return kevCache;
}

async function fetchEpssScore(cveId) {
  const res = await fetch(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(cveId)}`);
  if (!res.ok) return null;
  const data = await res.json();
  const record = data.data && data.data[0];
  if (!record) return null;
  return { epss_score: parseFloat(record.epss), epss_percentile: parseFloat(record.percentile) };
}

async function fetchNvdCveDetails(cveId) {
  const headers = {};
  if (process.env.NVD_API_KEY) headers.apiKey = process.env.NVD_API_KEY;
  const res = await fetch(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(cveId)}`, { headers });
  if (!res.ok) throw new Error('NVD lookup failed: ' + res.status);
  const data = await res.json();
  const vuln = data.vulnerabilities?.[0]?.cve;
  if (!vuln) return null;

  const enDesc = (vuln.descriptions || []).find((d) => d.lang === 'en');
  const metrics = vuln.metrics || {};
  let cvssData = null, cvssVersion = null;
  if (metrics.cvssMetricV31?.[0]) { cvssData = metrics.cvssMetricV31[0].cvssData; cvssVersion = '3.1'; }
  else if (metrics.cvssMetricV30?.[0]) { cvssData = metrics.cvssMetricV30[0].cvssData; cvssVersion = '3.0'; }
  else if (metrics.cvssMetricV2?.[0]) { cvssData = metrics.cvssMetricV2[0].cvssData; cvssVersion = '2.0'; }

  return {
    description: enDesc ? enDesc.value : null,
    published: vuln.published,
    last_modified: vuln.lastModified,
    cvss_version: cvssVersion,
    cvss_score: cvssData ? cvssData.baseScore : null,
    cvss_severity: cvssData ? cvssData.baseSeverity : null,
    cvss_vector: cvssData ? cvssData.vectorString : null
  };
}

export async function handleCveDetails(args, { includeEpss = true } = {}) {
  const cveId = args?.cve_id;
  if (!cveId || !/^CVE-\d{4}-\d{4,}$/i.test(String(cveId))) {
    const err = invalidInput({
      problem: cveId ? 'cve_id is not a valid CVE identifier' : 'cve_id is missing',
      expected: "a string formatted 'CVE-YYYY-NNNN' (a 4-digit year, then 4 or more digits)",
      example: 'CVE-2021-44228'
    });
    err.notFound = true;
    throw err;
  }
  const normalizedId = String(cveId).toUpperCase();

  const [nvd, epssOutcome, kevOutcome] = await Promise.all([
    fetchNvdCveDetails(normalizedId).catch((e) => ({ error: e.message })),
    includeEpss ? fetchEpssScore(normalizedId).then((value) => ({ ok: true, value })).catch(() => ({ ok: false, value: null })) : NO_EPSS,
    getKevCatalog().then((value) => ({ ok: true, value })).catch(() => ({ ok: false, value: {} }))
  ]);

  if (!nvd || nvd.error) {
    const err = new Error(`CVE not found or NVD lookup failed for ${normalizedId}.`);
    err.notFound = true;
    throw err;
  }

  const epss = epssOutcome.value;
  const kevCatalog = kevOutcome.value;
  const kevEntry = kevCatalog[normalizedId];
  const reasons = kevEntry ? [reason('CVE_KNOWN_EXPLOITED_KEV')] : [];
  const checks = [
    buildCheck('vulnerability database', 'ok', { dataAsOf: nvd.last_modified || nvd.published || null }),
    ...(includeEpss ? [buildCheck('exploit prediction score', epssOutcome.ok ? 'ok' : 'error')] : []),
    buildCheck('known exploited vulnerabilities catalog', kevOutcome.ok ? 'ok' : 'error')
  ];

  return withResponseMeta({
    cve_id: normalizedId,
    nvd: {
      description: nvd.description,
      cvss_v3_score: nvd.cvss_score,
      cvss_vector: nvd.cvss_vector,
      severity: nvd.cvss_severity,
      published: nvd.published,
      last_modified: nvd.last_modified
    },
    ...epssField(includeEpss, epss),
    cisa_kev: {
      is_known_exploited: !!kevEntry,
      date_added: kevEntry ? kevEntry.dateAdded : null,
      required_action: kevEntry ? kevEntry.requiredAction : null,
      due_date: kevEntry ? kevEntry.dueDate : null
    },
    attribution: cveAttribution(includeEpss)
  }, { reasons, checks });
}

export async function handleCveBatch(args, { includeEpss = true } = {}) {
  const cveIds = args?.cve_ids;
  if (!Array.isArray(cveIds) || cveIds.length === 0) {
    throw invalidInput({
      problem: Array.isArray(cveIds) ? 'cve_ids is an empty array' : 'cve_ids is missing or is not an array',
      expected: `a non-empty array of up to ${CVE_BATCH_MAX} CVE id strings, each formatted 'CVE-YYYY-NNNN'`,
      example: '["CVE-2021-44228", "CVE-2023-4863"]'
    });
  }
  if (cveIds.length > CVE_BATCH_MAX) {
    throw invalidInput({
      problem: `cve_ids has ${cveIds.length} entries, more than the maximum batch size of ${CVE_BATCH_MAX}`,
      expected: `at most ${CVE_BATCH_MAX} CVE ids per call (split larger lists into several calls)`,
      example: '["CVE-2021-44228", "CVE-2023-4863"]'
    });
  }

  const kevOutcome = await getKevCatalog().then((value) => ({ ok: true, value })).catch(() => ({ ok: false, value: {} }));
  const kevCatalog = kevOutcome.value;
  let anyEpssFailed = false;

  const results = await Promise.all(cveIds.map(async (rawId) => {
    const cveId = String(rawId || '').toUpperCase();
    if (!/^CVE-\d{4}-\d{4,}$/i.test(cveId)) {
      return { cve_id: rawId, found: false, error: "Malformed CVE id — expected 'CVE-YYYY-NNNN'." };
    }

    const [nvd, epssOutcome] = await Promise.all([
      fetchNvdCveDetails(cveId).catch((e) => ({ error: e.message })),
      includeEpss ? fetchEpssScore(cveId).then((value) => ({ ok: true, value })).catch(() => ({ ok: false, value: null })) : NO_EPSS
    ]);
    if (!epssOutcome.ok) anyEpssFailed = true;
    const epss = epssOutcome.value;

    if (!nvd || nvd.error) {
      return { cve_id: cveId, found: false, error: nvd?.error || 'CVE not found in NVD.' };
    }

    const kevEntry = kevCatalog[cveId];

    return {
      cve_id: cveId,
      found: true,
      nvd: {
        description: nvd.description,
        cvss_v3_score: nvd.cvss_score,
        cvss_vector: nvd.cvss_vector,
        severity: nvd.cvss_severity,
        published: nvd.published
      },
      ...epssField(includeEpss, epss),
      cisa_kev: {
        is_known_exploited: !!kevEntry,
        due_date: kevEntry ? kevEntry.dueDate : null
      }
    };
  }));

  const anyKev = results.some((r) => r.cisa_kev?.is_known_exploited);
  const reasons = anyKev ? [reason('CVE_KNOWN_EXPLOITED_KEV')] : [];
  const checks = [
    buildCheck('vulnerability database', 'ok'),
    ...(includeEpss ? [buildCheck('exploit prediction score', anyEpssFailed ? 'error' : 'ok')] : []),
    buildCheck('known exploited vulnerabilities catalog', kevOutcome.ok ? 'ok' : 'error')
  ];

  return withResponseMeta({
    total_requested: cveIds.length,
    total_found: results.filter((r) => r.found).length,
    results,
    attribution: cveAttribution(includeEpss)
  }, { reasons, checks });
}

export async function handleCveByProduct(args, { includeEpss = true } = {}) {
  const vendor = args?.vendor;
  const product = args?.product;
  const version = args?.version;
  const onlyKev = !!args?.only_kev;

  if (!vendor || !product) {
    const missing = [!vendor && 'vendor', !product && 'product'].filter(Boolean).join(' and ');
    throw invalidInput({
      problem: `${missing} ${missing.includes(' and ') ? 'are' : 'is'} missing`,
      expected: 'vendor and product as non-empty strings; version (string) and only_kev (boolean) are optional',
      example: '{"vendor": "apache", "product": "log4j", "version": "2.14.1"}'
    });
  }

  const keywords = [vendor, product, version].filter(Boolean).join(' ');
  const headers = {};
  if (process.env.NVD_API_KEY) headers.apiKey = process.env.NVD_API_KEY;

  const nvdRes = await fetch(`https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(keywords)}&resultsPerPage=50`, { headers });
  if (!nvdRes.ok) throw new Error('NVD lookup failed: ' + nvdRes.status);
  const nvdData = await nvdRes.json();
  const vulns = (nvdData.vulnerabilities || []).map((v) => v.cve).filter(Boolean);

  if (!vulns.length) {
    const checks = [buildCheck('vulnerability database', 'ok')];
    return withResponseMeta({ vendor, product, version: version || null, total_found: 0, cves: [], attribution: cveAttribution(includeEpss) }, { reasons: [], checks });
  }

  const kevOutcome = await getKevCatalog().then((value) => ({ ok: true, value })).catch(() => ({ ok: false, value: {} }));
  const kevCatalog = kevOutcome.value;
  let anyEpssFailed = false;

  const enriched = await Promise.all(vulns.map(async (vuln) => {
    const cveId = vuln.id;
    const enDesc = (vuln.descriptions || []).find((d) => d.lang === 'en');
    const metrics = vuln.metrics || {};
    let cvssData = null, cvssVersion = null;
    if (metrics.cvssMetricV31?.[0]) { cvssData = metrics.cvssMetricV31[0].cvssData; cvssVersion = '3.1'; }
    else if (metrics.cvssMetricV30?.[0]) { cvssData = metrics.cvssMetricV30[0].cvssData; cvssVersion = '3.0'; }
    else if (metrics.cvssMetricV2?.[0]) { cvssData = metrics.cvssMetricV2[0].cvssData; cvssVersion = '2.0'; }

    const epssOutcome = includeEpss ? await fetchEpssScore(cveId).then((value) => ({ ok: true, value })).catch(() => ({ ok: false, value: null })) : { ok: true, value: null };
    if (!epssOutcome.ok) anyEpssFailed = true;
    const epss = epssOutcome.value;
    const kevEntry = kevCatalog[cveId];

    return {
      cve_id: cveId,
      description: enDesc ? enDesc.value : null,
      published: vuln.published,
      cvss: cvssData ? { version: cvssVersion, score: cvssData.baseScore, severity: cvssData.baseSeverity } : null,
      ...epssField(includeEpss, epss),
      is_known_exploited: !!kevEntry,
      kev_due_date: kevEntry ? kevEntry.dueDate : null
    };
  }));

  const filtered = onlyKev ? enriched.filter((c) => c.is_known_exploited) : enriched;
  filtered.sort((a, b) => {
    if (a.is_known_exploited !== b.is_known_exploited) return a.is_known_exploited ? -1 : 1;
    const epssA = a.epss?.score || 0, epssB = b.epss?.score || 0;
    if (epssA !== epssB) return epssB - epssA;
    const cvssA = a.cvss?.score || 0, cvssB = b.cvss?.score || 0;
    return cvssB - cvssA;
  });

  const anyKev = filtered.some((c) => c.is_known_exploited);
  const reasons = anyKev ? [reason('CVE_KNOWN_EXPLOITED_KEV')] : [];
  const checks = [
    buildCheck('vulnerability database', 'ok'),
    ...(includeEpss ? [buildCheck('exploit prediction score', anyEpssFailed ? 'error' : 'ok')] : []),
    buildCheck('known exploited vulnerabilities catalog', kevOutcome.ok ? 'ok' : 'error')
  ];

  return withResponseMeta({ vendor, product, version: version || null, total_found: filtered.length, cves: filtered, attribution: cveAttribution(includeEpss) }, { reasons, checks });
}

// ---------------------------------------------------------------------
// get_ioc_context / get_ioc_batch shared helpers
// ---------------------------------------------------------------------

const IOC_VALUE_FIX_IT = {
  problem: 'value is missing, empty or not a string',
  expected: 'a single indicator string: an IPv4 address, domain, full URL, or MD5/SHA-1/SHA-256 hash',
  example: '198.51.100.1'
};

export async function handleIocContext(args) {
  const value = typeof args?.value === 'string' ? args.value.trim() : '';
  if (!value) {
    throw invalidInput(IOC_VALUE_FIX_IT);
  }

  const { supUrl, supKey } = getSupabaseCreds();
  const lookupResult = await lookupIocContext(value, supUrl, supKey);
  return withIocResponseMeta(lookupResult);
}

// Shared by both get_ioc_context call sites (the dispatch special case below
// calls lookupIocContext directly, this helper wraps handleIocContext's and
// handleIocBatch's own use of it) - found:true is the flag (a real record
// exists in the feed); found:false already completed the check and simply
// has nothing to report, so it's a clean no_flags, not unknown.
function withIocResponseMeta(lookupResult) {
  const reasons = lookupResult.found ? [reason('IOC_FOUND_IN_THREAT_FEED')] : [];
  const checks = [buildCheck('threat indicator feed', 'ok')];
  return withResponseMeta(lookupResult, { reasons, checks });
}

export async function handleIocBatch(args) {
  const values = args?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw invalidInput({
      problem: Array.isArray(values) ? 'values is an empty array' : 'values is missing or is not an array',
      expected: `a non-empty array of up to ${IOC_BATCH_MAX} indicator strings (IPv4 addresses, domains, URLs, or hashes)`,
      example: '["198.51.100.1", "example.com"]'
    });
  }
  if (values.length > IOC_BATCH_MAX) {
    throw invalidInput({
      problem: `values has ${values.length} entries, more than the maximum batch size of ${IOC_BATCH_MAX}`,
      expected: `at most ${IOC_BATCH_MAX} indicators per call (split larger lists into several calls)`,
      example: '["198.51.100.1", "example.com"]'
    });
  }

  const { supUrl, supKey } = getSupabaseCreds();

  const results = await Promise.all(values.map(async (rawValue) => {
    const value = String(rawValue || '').trim();
    if (!value) {
      return { indicator: rawValue, found: false, error: 'Empty indicator value.' };
    }
    return await lookupIocContext(value, supUrl, supKey);
  }));

  const totalFound = results.filter((r) => r.found).length;
  const reasons = totalFound > 0 ? [reason('IOC_FOUND_IN_THREAT_FEED', `${totalFound} of ${values.length} submitted indicators have a matching record in the threat indicator feed.`)] : [];
  const checks = [buildCheck('threat indicator feed', 'ok')];

  return withResponseMeta({
    total_requested: values.length,
    total_found: totalFound,
    results
  }, { reasons, checks });
}

// ---------------------------------------------------------------------
// get_threat_actor_profile
// ---------------------------------------------------------------------

let attackCache = null;
let attackCacheTime = 0;
const ATTACK_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

async function getAttackBundle() {
  const now = Date.now();
  if (attackCache && (now - attackCacheTime) < ATTACK_CACHE_TTL_MS) return attackCache;

  const res = await fetch('https://raw.githubusercontent.com/mitre/cti/master/enterprise-attack/enterprise-attack.json');
  if (!res.ok) {
    if (attackCache) return attackCache;
    throw new Error('MITRE ATT&CK STIX bundle fetch failed: ' + res.status);
  }
  const bundle = await res.json();
  attackCache = bundle;
  attackCacheTime = now;
  return attackCache;
}

export async function handleThreatActorProfile(args) {
  const actorName = args?.actor_name?.trim();
  if (!actorName) {
    throw invalidInput({
      problem: 'actor_name is missing or empty',
      expected: 'a threat actor group name or known alias (matched case-insensitively)',
      example: 'APT29'
    });
  }

  const bundle = await getAttackBundle();
  const objects = bundle.objects || [];
  const needle = actorName.toLowerCase();

  const group = objects.find((o) => {
    if (o.type !== 'intrusion-set') return false;
    if ((o.name || '').toLowerCase() === needle) return true;
    const aliases = (o.aliases || []).map((a) => a.toLowerCase());
    return aliases.includes(needle);
  });

  if (!group) {
    const err = new Error(`No ATT&CK group found matching '${actorName}'.`);
    err.notFound = true;
    throw err;
  }

  const attackId = (group.external_references || []).find((r) => r.source_name === 'mitre-attack');
  const relationships = objects.filter((o) => o.type === 'relationship' && o.source_ref === group.id);

  const techniquesById = {};
  const softwareById = {};
  objects.forEach((o) => {
    if (o.type === 'attack-pattern') {
      const ref = (o.external_references || []).find((r) => r.source_name === 'mitre-attack');
      if (ref) techniquesById[o.id] = { technique_id: ref.external_id, name: o.name };
    }
    if (o.type === 'malware' || o.type === 'tool') {
      softwareById[o.id] = { name: o.name, type: o.type };
    }
  });

  const techniques = [];
  const software = [];
  relationships.forEach((rel) => {
    if (rel.relationship_type === 'uses') {
      if (techniquesById[rel.target_ref]) techniques.push(techniquesById[rel.target_ref]);
      if (softwareById[rel.target_ref]) software.push(softwareById[rel.target_ref]);
    }
  });

  return withResponseMeta({
    actor_name: group.name,
    attack_group_id: attackId ? attackId.external_id : null,
    aliases: group.aliases || [],
    description: group.description || null,
    associated_techniques: techniques,
    associated_software: software,
    source: 'MITRE ATT&CK Enterprise',
    attribution: attackAttribution()
  }, { reasons: [], checks: [buildCheck('threat actor intelligence', 'ok')] });
}

// ---------------------------------------------------------------------
// get_usage_status — free, no payment gate
// ---------------------------------------------------------------------

export async function handleUsageStatus(args, requestIdentifier) {
  const identifier = args?.identifier || requestIdentifier;
  if (!identifier) {
    throw invalidInput({
      problem: 'identifier is missing and could not be derived from the request',
      expected: 'an identifier string, or omit it and call from a normal HTTP client so the caller can be identified',
      example: '{"identifier": "my-agent-01"}'
    });
  }

  const { supUrl, supKey } = getSupabaseCreds();
  const today = new Date().toISOString().slice(0, 10);
  // The counter is stored by the identifier's salted hash, never the IP
  // (lib/freeTier.mjs freeTierKey). No key (no salt configured) means the
  // free tier cannot run at all, so there is nothing true to report.
  const key = freeTierKey(identifier);
  if (!key) {
    const err = new Error('Usage records temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }

  let res;
  try {
    res = await fetch(
      `${supUrl}/rest/v1/free_tier_usage?identifier=eq.${key}&usage_date=eq.${today}&select=request_count`,
      { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` } }
    );
  } catch (netErr) {
    const err = new Error('Threat data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  if (!res.ok) {
    const err = new Error('Threat data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  const rows = await res.json();
  const callsToday = rows.length ? (rows[0].request_count || 0) : 0;
  const remaining = Math.max(0, FREE_TIER_DAILY_LIMIT - callsToday);

  let licenseStatus = null;
  const checks = [buildCheck('usage records', 'ok')];
  if (args?.license_key) {
    const check = await verifyGumroadLicense(args.license_key).catch(() => ({ valid: false, error: 'check failed' }));
    licenseStatus = check.valid ? 'active' : 'invalid_or_expired';
    checks.push(buildCheck('license verification', 'ok'));
  }

  return withResponseMeta({
    identifier,
    free_tier_daily_limit: FREE_TIER_DAILY_LIMIT,
    free_tier_calls_used_today: callsToday,
    free_tier_calls_remaining_today: remaining,
    license_status: licenseStatus,
    // Reliability of every public tool, last 24 hours (lib/statusMetrics.mjs; also /status).
    service_status: await serviceStatus({ supUrl, supKey, tools: TOOLS.map((t) => t.name), timeoutMs: 1500 }).then((st) => (st.available ? { window_hours: st.window_hours, tools: st.tools, page: 'https://pg1-ai-agent.vercel.app/status' } : null)).catch(() => null),
    checked_at: new Date().toISOString()
  }, { reasons: [], checks });
}

// ---------------------------------------------------------------------
// subscribe_alerts — license-key-only, writes a subscription row
// ---------------------------------------------------------------------

async function handleSubscribeAlerts(args, licenseKey) {
  const webhookUrl = args?.webhook_url;
  if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) {
    throw invalidInput({
      problem: webhookUrl ? 'webhook_url is not an https:// URL' : 'webhook_url is missing',
      expected: 'an absolute URL starting with https://',
      example: 'https://hooks.example.com/pg1-alerts'
    });
  }
  // SSRF guard (lib/netGuard.mjs): no private, loopback, metadata or
  // credentialed webhook URLs.
  try {
    checkUrlShape(webhookUrl);
  } catch (e) {
    throw invalidInput({
      problem: `webhook_url is not allowed: ${e.message}`,
      expected: 'a public https URL on a standard port, with no credentials',
      example: 'https://hooks.example.com/pg1-alerts'
    });
  }
  if (!licenseKey) {
    throw new Error('subscribe_alerts requires a valid PG1 license key (X-API-KEY header) — not available via per-query x402.');
  }

  const { supUrl, supKey } = getSupabaseCreds();
  const filter = args?.filter || {};

  const insertRes = await fetch(`${supUrl}/rest/v1/alert_subscriptions`, {
    method: 'POST',
    headers: {
      apikey: supKey,
      Authorization: `Bearer ${supKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify({ webhook_url: webhookUrl, filter, license_key: licenseKey })
  });

  if (!insertRes.ok) {
    throw new Error('Failed to create subscription: ' + insertRes.status);
  }
  const inserted = await insertRes.json();

  // No honest-status `status` field here: this tool already has its own
  // `status` ('active') meaning a subscription lifecycle state, and the
  // "additive only, never repurpose an existing field" rule wins - see the
  // PR description for issue #215.
  return withActionResponseMeta({
    subscription_id: inserted[0]?.id,
    webhook_url: webhookUrl,
    filter,
    status: 'active',
    created_at: inserted[0]?.created_at
  }, { reasons: [], checks: [buildCheck('alert subscription store', 'ok')] });
}

// ---------------------------------------------------------------------
// submit_indicator — license-key-only, writes to a staging table
// ---------------------------------------------------------------------

async function handleSubmitIndicator(args, licenseKey) {
  const indicator = args?.indicator;
  const indicatorType = args?.indicator_type;
  if (!indicator || !indicatorType) {
    const missing = [!indicator && 'indicator', !indicatorType && 'indicator_type'].filter(Boolean).join(' and ');
    throw invalidInput({
      problem: `${missing} ${missing.includes(' and ') ? 'are' : 'is'} missing`,
      expected: 'indicator and indicator_type as non-empty strings; malware_family, confidence (0-100) and source_note are optional',
      example: '{"indicator": "198.51.100.1", "indicator_type": "IPv4"}'
    });
  }
  if (!licenseKey) {
    throw new Error('submit_indicator requires a valid PG1 license key (X-API-KEY header) — contribution is a paid-tier feature.');
  }

  const { supUrl, supKey } = getSupabaseCreds();

  const dupCheck = await fetch(
    `${supUrl}/rest/v1/submitted_indicators_staging?indicator=eq.${encodeURIComponent(indicator)}&reviewed=eq.false&select=id`,
    { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` } }
  );
  const dupRows = dupCheck.ok ? await dupCheck.json() : [];
  if (dupRows.length) {
    return withActionResponseMeta(
      { status: 'duplicate_pending_review', indicator, staging_id: dupRows[0].id },
      { reasons: [], checks: [buildCheck('indicator submission queue', 'ok')] }
    );
  }

  const insertRes = await fetch(`${supUrl}/rest/v1/submitted_indicators_staging`, {
    method: 'POST',
    headers: {
      apikey: supKey,
      Authorization: `Bearer ${supKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify({
      indicator,
      indicator_type: indicatorType,
      malware_family: args?.malware_family || null,
      confidence: args?.confidence || null,
      source_note: args?.source_note || null,
      submitted_by: licenseKey.slice(0, 8) + '…'
    })
  });

  if (!insertRes.ok) throw new Error('Failed to submit indicator: ' + insertRes.status);
  const inserted = await insertRes.json();

  // No honest-status `status` field: same reason as handleSubscribeAlerts
  // above - this tool already has its own `status` field meaning a
  // submission lifecycle state.
  return withActionResponseMeta(
    { status: 'submitted_pending_review', indicator, staging_id: inserted[0]?.id },
    { reasons: [], checks: [buildCheck('indicator submission queue', 'ok')] }
  );
}

// ---------------------------------------------------------------------
// check_wallet_sanctions — free, no payment gate
// ---------------------------------------------------------------------

const SANCTIONS_DISCLAIMER = 'Informational only; not legal or sanctions-compliance advice.';
const SANCTIONS_SOURCE = 'OFAC SDN List (US Treasury)';

// The three invalid-input tool error classes below take fix-it parts
// ({ problem, expected, example }, see lib/invalidInput.mjs), never a
// message built from the caller's raw input.
class InvalidAddressError extends Error {
  constructor(fixIt) {
    super('');
    withFixIt(this, fixIt);
    this.name = 'InvalidAddressError';
    this.mcpToolError = true;
    this.code = 'invalid_address';
  }
}

const SANCTIONS_ADDRESS_FIX_IT = {
  problem: 'address does not match any recognised wallet address format; not screened',
  expected: 'a wallet address in a recognised format: EVM (0x + 40 hex characters), BTC/LTC/BCH/DOGE/DASH/ZEC base58 or bech32/cashaddr, TRON, Monero, or Solana base58',
  example: FIXTURE_VALUES.wallet.CLEAN
};

export async function handleCheckWalletSanctions(args) {
  const rawAddress = args?.address;
  if (typeof rawAddress !== 'string') {
    throw invalidInput({ problem: 'address is missing or is not a string', expected: SANCTIONS_ADDRESS_FIX_IT.expected, example: SANCTIONS_ADDRESS_FIX_IT.example });
  }
  if (!rawAddress.trim()) {
    throw new InvalidAddressError({ ...SANCTIONS_ADDRESS_FIX_IT, problem: 'address is empty; not screened' });
  }
  const currency = args?.currency ? String(args.currency).trim() : null;
  const normalized = normalizeWalletAddress(rawAddress);

  const { supUrl, supKey } = getSupabaseCreds();

  // Also doubles as an empty-table check: if the sanctions list itself has
  // zero rows, that's a data-quality failure, not a clean address — fail
  // loudly rather than silently reporting listed:false (see issue 93).
  let syncRes;
  try {
    syncRes = await fetch(
      `${supUrl}/rest/v1/sanctioned_wallets?select=updated_at&order=updated_at.desc&limit=1`,
      { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` } }
    );
  } catch (netErr) {
    const err = new Error('Sanctions data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  if (!syncRes.ok) {
    const err = new Error('Sanctions data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  const syncRows = await syncRes.json();
  if (!syncRows.length) {
    throw new Error('Sanctioned wallets list is empty or unavailable — refusing to report a result.');
  }
  const listLastSynced = syncRows[0].updated_at;

  const filters = [`address_normalized=eq.${encodeURIComponent(normalized)}`, 'select=*'];
  if (currency) filters.push(`currency=eq.${encodeURIComponent(currency)}`);

  let res;
  try {
    res = await fetch(`${supUrl}/rest/v1/sanctioned_wallets?${filters.join('&')}`, {
      headers: { apikey: supKey, Authorization: `Bearer ${supKey}` }
    });
  } catch (netErr) {
    const err = new Error('Sanctions data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  if (!res.ok) {
    const err = new Error('Sanctions data temporarily unavailable, please retry.');
    err.serviceUnavailable = true;
    throw err;
  }
  const rows = await res.json();

  if (!rows.length) {
    // Only reject unrecognised formats once we know they're not already a
    // sanctioned entry — a match against the live table always wins over
    // the format heuristic (see issue #106 follow-up).
    if (!isRecognizedWalletAddress(rawAddress)) {
      throw new InvalidAddressError(SANCTIONS_ADDRESS_FIX_IT);
    }
    return withResponseMeta({
      address: rawAddress,
      address_normalized: normalized,
      listed: false,
      matches: [],
      source: SANCTIONS_SOURCE,
      list_last_synced: listLastSynced,
      message: `Not on the OFAC SDN sanctions list as of ${listLastSynced}.`,
      disclaimer: SANCTIONS_DISCLAIMER
    }, { reasons: [], checks: [buildCheck('sanctions list', 'ok', { dataAsOf: listLastSynced })] });
  }

  return withResponseMeta({
    address: rawAddress,
    address_normalized: normalized,
    listed: true,
    matches: rows.map((r) => ({
      sdn_name: r.sdn_name,
      currency: r.currency,
      programs: r.programs || [],
      sdn_uid: r.sdn_uid
    })),
    source: SANCTIONS_SOURCE,
    list_last_synced: listLastSynced,
    disclaimer: SANCTIONS_DISCLAIMER
  }, { reasons: [reason('WALLET_SANCTIONED')], checks: [buildCheck('sanctions list', 'ok', { dataAsOf: listLastSynced })] });
}

// ---------------------------------------------------------------------
// check_domain_age — free, no payment gate
// ---------------------------------------------------------------------

let rdapBootstrapCache = null;
let rdapBootstrapCacheTime = 0;
const RDAP_BOOTSTRAP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const RDAP_LOOKUP_TIMEOUT_MS = 5000;

// In-memory cache of successful lookups, keyed by registrable domain. Lookup
// failures (timeouts, unsupported TLD, etc.) are deliberately not cached, so
// a transient blip doesn't turn into a day-long outage for that domain.
const RDAP_RESULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const rdapResultCache = new Map();

function getCachedDomainResult(registrable) {
  const entry = rdapResultCache.get(registrable);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    rdapResultCache.delete(registrable);
    return null;
  }
  return entry.result;
}

function setCachedDomainResult(registrable, result) {
  rdapResultCache.set(registrable, { result, expiresAt: Date.now() + RDAP_RESULT_CACHE_TTL_MS });
}

// Per-IP fixed-window rate limit so unauthenticated callers can't hammer
// public RDAP servers through PG1. Callers with a valid Gumroad license key
// are exempt (see handleCheckDomainAge) — the limit only protects against
// anonymous abuse, not legitimate licensed usage.
// DOMAIN_AGE_RATE_LIMIT_MAX lives in lib/x402Config.mjs (the chat quotes it).
const DOMAIN_AGE_RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const domainAgeRateLimitState = new Map();

class RateLimitedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RateLimitedError';
    this.mcpToolError = true;
    this.code = 'rate_limited';
  }
}

function enforceDomainAgeRateLimit(identifier) {
  const now = Date.now();
  const key = identifier || 'unknown';
  const state = domainAgeRateLimitState.get(key);
  if (!state || (now - state.windowStart) >= DOMAIN_AGE_RATE_LIMIT_WINDOW_MS) {
    domainAgeRateLimitState.set(key, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= DOMAIN_AGE_RATE_LIMIT_MAX) {
    const retryAfterMin = Math.ceil((DOMAIN_AGE_RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw new RateLimitedError(
      `check_domain_age is limited to ${DOMAIN_AGE_RATE_LIMIT_MAX} calls/hour per caller to avoid overloading public RDAP servers. Retry in about ${retryAfterMin} minute(s), or use a PG1 license key (X-API-KEY) to bypass this limit.`
    );
  }
  state.count += 1;
}

async function getRdapBootstrap() {
  const now = Date.now();
  if (rdapBootstrapCache && (now - rdapBootstrapCacheTime) < RDAP_BOOTSTRAP_CACHE_TTL_MS) return rdapBootstrapCache;
  const res = await fetch('https://data.iana.org/rdap/dns.json');
  if (!res.ok) {
    if (rdapBootstrapCache) return rdapBootstrapCache;
    throw new Error('IANA RDAP bootstrap fetch failed: ' + res.status);
  }
  const data = await res.json();
  const map = {};
  (data.services || []).forEach(([tlds, servers]) => {
    (tlds || []).forEach((tld) => {
      if (servers && servers.length && !map[tld.toLowerCase()]) map[tld.toLowerCase()] = servers[0];
    });
  });
  rdapBootstrapCache = map;
  rdapBootstrapCacheTime = now;
  return rdapBootstrapCache;
}

function extractRegistrarName(entities) {
  for (const entity of entities || []) {
    if (!(entity.roles || []).includes('registrar')) continue;
    const vcard = entity.vcardArray && entity.vcardArray[1];
    if (Array.isArray(vcard)) {
      const fnEntry = vcard.find((item) => item[0] === 'fn');
      if (fnEntry && fnEntry[3]) return fnEntry[3];
    }
    if (entity.handle) return entity.handle;
  }
  return null;
}

// A source that never resolved at all ('timeout'/'bootstrap_unavailable'/
// 'lookup_failed') means the check errored or timed out; 'invalid_domain'/
// 'unsupported_tld' mean the check was never attempted (bad input, or a TLD
// this tool has no RDAP server for) - either way, a found:false RDAP result
// is never a clean "no_flags", since we genuinely don't know the domain's
// age (see issue #215's honest-status rule).
function domainAgeCheckResult(reasonCode) {
  if (reasonCode === 'timeout') return 'timeout';
  if (reasonCode === 'bootstrap_unavailable' || reasonCode === 'lookup_failed') return 'error';
  return 'skipped';
}

function domainNotFound(domain, reasonText, reasonCode) {
  const checks = [buildCheck('domain registration records', domainAgeCheckResult(reasonCode))];
  return withResponseMeta({ found: false, available: false, domain, reason: reasonText, reason_code: reasonCode }, { reasons: [], checks });
}

export async function handleCheckDomainAge(args, identifier, licenseKey, { licensed: callerLicensed = false } = {}) {
  const raw = args?.domain;
  if (!raw || typeof raw !== 'string') {
    throw invalidInput({
      problem: 'domain is missing or is not a string',
      expected: 'a domain name or URL; the registrable domain is extracted automatically',
      example: 'example.com'
    });
  }

  const registrable = extractRegistrableDomain(raw);
  if (!registrable) {
    return domainNotFound(raw, 'Could not extract a registrable domain from the provided value.', 'invalid_domain');
  }

  const cached = getCachedDomainResult(registrable);
  if (cached) return cached;

  let licensed = callerLicensed === true;
  if (!licensed && licenseKey) {
    const check = await verifyGumroadLicense(licenseKey).catch(() => ({ valid: false }));
    licensed = !!check.valid;
  }
  if (!licensed) {
    enforceDomainAgeRateLimit(identifier);
  }

  let bootstrap;
  try {
    bootstrap = await getRdapBootstrap();
  } catch (e) {
    return domainNotFound(registrable, 'IANA RDAP bootstrap file unavailable: ' + e.message, 'bootstrap_unavailable');
  }

  const tld = registrable.split('.').pop().toLowerCase();
  const server = bootstrap[tld];
  if (!server) {
    return domainNotFound(registrable, `No RDAP server registered for the '.${tld}' TLD in the IANA bootstrap file.`, 'unsupported_tld');
  }

  const serverBase = server.endsWith('/') ? server : server + '/';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RDAP_LOOKUP_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${serverBase}domain/${encodeURIComponent(registrable)}`, { signal: controller.signal });
  } catch (e) {
    return e.name === 'AbortError'
      ? domainNotFound(registrable, 'RDAP lookup timed out after 5 seconds.', 'timeout')
      : domainNotFound(registrable, 'RDAP lookup failed: ' + e.message, 'lookup_failed');
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    return domainNotFound(registrable, `RDAP server responded with ${res.status} for '${registrable}'.`, 'lookup_failed');
  }

  let data;
  try {
    data = await res.json();
  } catch (e) {
    return domainNotFound(registrable, 'RDAP response was not valid JSON.', 'lookup_failed');
  }

  const events = data.events || [];
  const registrationEvent = events.find((e) => e.eventAction === 'registration');
  if (!registrationEvent || !registrationEvent.eventDate) {
    return domainNotFound(registrable, `RDAP response for '${registrable}' did not include a registration event.`, 'lookup_failed');
  }
  const expirationEvent = events.find((e) => e.eventAction === 'expiration');

  const registrationDate = registrationEvent.eventDate;
  const ageDays = Math.floor((Date.now() - new Date(registrationDate).getTime()) / (24 * 60 * 60 * 1000));
  const newlyRegistered = ageDays < 30;
  const serverHost = new URL(serverBase).host;

  const result = withResponseMeta({
    found: true,
    available: true,
    domain: registrable,
    registration_date: registrationDate,
    age_days: ageDays,
    expiration_date: expirationEvent ? expirationEvent.eventDate : null,
    registrar: extractRegistrarName(data.entities),
    newly_registered: newlyRegistered,
    note: newlyRegistered
      ? `This domain was registered ${ageDays} day(s) ago — a common phishing signal, not proof of malicious intent.`
      : null,
    source: `RDAP (${serverHost})`
  }, {
    reasons: newlyRegistered ? [reason('DOMAIN_NEWLY_REGISTERED_30D')] : [],
    checks: [buildCheck('domain registration records', 'ok', { dataAsOf: registrationDate })]
  });
  setCachedDomainResult(registrable, result);
  return result;
}

// ---------------------------------------------------------------------
// check_hostname_reputation — free, no payment gate
// ---------------------------------------------------------------------

const PHISHING_SOURCE_NAME = 'MetaMask eth-phishing-detect';
const PHISHING_SOURCE_URL = 'https://github.com/MetaMask/eth-phishing-detect';
const PHISHING_ATTRIBUTION = `Blocklist/allowlist/fuzzylist data sourced from ${PHISHING_SOURCE_NAME} (${PHISHING_SOURCE_URL}), used under the Don't Be A Dick (DBAD) Public License.`;
const LOOKALIKE_SOURCE_NAME = 'PG1 lookalike detection';
const DEFAULT_FUZZY_TOLERANCE = 3;
const MIN_BRAND_LABEL_LENGTH = 5;

class InvalidHostnameError extends Error {
  constructor(problem) {
    super('');
    withFixIt(this, { problem, expected: HOSTNAME_EXPECTED, example: 'example.com' });
    this.name = 'InvalidHostnameError';
    this.mcpToolError = true;
    this.code = 'invalid_hostname';
  }
}

const HOSTNAME_EXPECTED = 'one bare hostname: letters, digits, hyphens and dots only (IDN allowed), with no scheme, path, port, spaces or wildcards';

// Trim, lowercase, strip a trailing dot, convert IDN to punycode. Rejects
// anything containing a scheme, path, port, spaces, or wildcards — this is a
// single bare-hostname check, never a bulk/URL input (see issue #121).
function normalizeHostname(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new InvalidHostnameError('hostname is missing, empty, or not a string');
  }
  const original = raw.trim();
  if (/\s/.test(original)) {
    throw new InvalidHostnameError('hostname contains whitespace (only one hostname per call, not a list)');
  }
  if (original.includes('*')) {
    throw new InvalidHostnameError("hostname contains a wildcard ('*'), which is not supported");
  }
  if (original.includes('/') || original.includes('\\')) {
    throw new InvalidHostnameError('hostname contains a slash, so it looks like a URL or path rather than a bare hostname (strip any scheme and path)');
  }
  if (original.includes(':')) {
    throw new InvalidHostnameError('hostname contains a colon (a URL scheme or a port)');
  }

  let h = original.toLowerCase();
  if (h.endsWith('.')) h = h.slice(0, -1);
  if (!h) {
    throw new InvalidHostnameError('hostname is empty after removing the trailing dot');
  }

  let ascii;
  try {
    ascii = domainToASCII(h);
  } catch {
    ascii = '';
  }
  if (!ascii || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(ascii)) {
    throw new InvalidHostnameError('hostname contains characters or labels that are not valid in a hostname');
  }
  return ascii;
}

// The hostname itself plus every parent domain, most-specific first, down to
// (and including) the bare TLD — queried in a single "in" filter. A bare TLD
// candidate is harmless: it will never match a real phishing_domains row.
function hostnameAndParents(hostname) {
  const labels = hostname.split('.');
  const candidates = [];
  for (let i = 0; i < labels.length; i++) {
    candidates.push(labels.slice(i).join('.'));
  }
  return candidates;
}

const CONFUSABLE_MAP = {
  // Cyrillic lookalikes
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x',
  'і': 'i', 'ѕ': 's', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't', 'в': 'b',
  'ԁ': 'd', 'ѡ': 'w', 'ɡ': 'g', 'ϳ': 'j', 'ⅰ': 'i',
  // Greek lookalikes
  'α': 'a', 'ο': 'o', 'ρ': 'p', 'υ': 'y', 'ν': 'v', 'κ': 'k',
  'ι': 'i', 'η': 'n', 'τ': 't', 'ε': 'e', 'β': 'b', 'χ': 'x'
};

// Decode punycode back to unicode, map common confusable letters to their
// ASCII lookalike, then fold 0->o, 1->l, and rn->m (see issue #121).
function buildSkeleton(hostname) {
  let decoded;
  try {
    decoded = domainToUnicode(hostname);
  } catch {
    decoded = hostname;
  }
  let skeleton = '';
  for (const ch of decoded.toLowerCase()) {
    skeleton += CONFUSABLE_MAP[ch] || ch;
  }
  return skeleton.replace(/0/g, 'o').replace(/1/g, 'l').replace(/rn/g, 'm');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

// Rule 3(a): flag if the Levenshtein distance between the hostname (or its
// confusable-folded skeleton) and a fuzzylist domain is within tolerance and
// not an exact match (an exact match means it IS the brand's own domain).
function findConfusableLookalike(hostname, fuzzylist, tolerance) {
  const skeleton = buildSkeleton(hostname);
  let best = null;
  for (const fuzzyDomain of fuzzylist) {
    // "not an exact match" excludes the brand's own real domain, not a
    // skeleton that happens to fold exactly onto it (that IS the classic
    // homoglyph/confusable attack, e.g. "rnetamask.com" -> "metamask.com").
    if (hostname === fuzzyDomain) continue;
    const distance = Math.min(levenshtein(hostname, fuzzyDomain), levenshtein(skeleton, fuzzyDomain));
    if (distance > tolerance) continue;
    if (!best || distance < best.distance) best = { domain: fuzzyDomain, distance };
  }
  return best ? best.domain : null;
}

function brandLabel(fuzzyDomain) {
  const labels = fuzzyDomain.split('.');
  if (labels.length < 2) return null;
  return labels[labels.length - 2];
}

function isBrandDomainOrSubdomain(hostname, brandDomain) {
  return hostname === brandDomain || hostname.endsWith('.' + brandDomain);
}

// Rule 3(b): flag if a fuzzylist brand name (min 5 chars) appears as a token
// inside the hostname alongside other tokens, e.g. metamask-login.com — but
// never for the brand's own domain or a subdomain of it (see issue #121).
function findKeywordLookalike(hostname, fuzzylist) {
  const tokens = hostname.split(/[^a-z0-9]+/).filter(Boolean);
  for (const fuzzyDomain of fuzzylist) {
    const brand = brandLabel(fuzzyDomain);
    if (!brand || brand.length < MIN_BRAND_LABEL_LENGTH) continue;
    if (isBrandDomainOrSubdomain(hostname, fuzzyDomain)) continue;
    if (tokens.includes(brand) && tokens.length > 2) return fuzzyDomain;
  }
  return null;
}

// In-memory cache of full tool results, keyed by normalized hostname, for 1
// hour — mirrors check_domain_age's per-domain result cache.
const HOSTNAME_RESULT_CACHE_TTL_MS = 60 * 60 * 1000;
const hostnameResultCache = new Map();

function getCachedHostnameResult(hostname) {
  const entry = hostnameResultCache.get(hostname);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    hostnameResultCache.delete(hostname);
    return null;
  }
  return entry.result;
}

function setCachedHostnameResult(hostname, result) {
  hostnameResultCache.set(hostname, { result, expiresAt: Date.now() + HOSTNAME_RESULT_CACHE_TTL_MS });
}

// Per-IP fixed-window rate limit, identical shape to check_domain_age's.
// Callers with a valid Gumroad license key are exempt.
// HOSTNAME_REPUTATION_RATE_LIMIT_MAX lives in lib/x402Config.mjs (the chat quotes it).
const HOSTNAME_REPUTATION_RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const hostnameReputationRateLimitState = new Map();

function enforceHostnameReputationRateLimit(identifier) {
  const now = Date.now();
  const key = identifier || 'unknown';
  const state = hostnameReputationRateLimitState.get(key);
  if (!state || (now - state.windowStart) >= HOSTNAME_REPUTATION_RATE_LIMIT_WINDOW_MS) {
    hostnameReputationRateLimitState.set(key, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= HOSTNAME_REPUTATION_RATE_LIMIT_MAX) {
    const retryAfterMin = Math.ceil((HOSTNAME_REPUTATION_RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw new RateLimitedError(
      `check_hostname_reputation is limited to ${HOSTNAME_REPUTATION_RATE_LIMIT_MAX} calls/hour per caller. Retry in about ${retryAfterMin} minute(s), or use a PG1 license key (X-API-KEY) to bypass this limit.`
    );
  }
  state.count += 1;
}

function phishingDataUnavailableError(detail) {
  const err = new Error(`Phishing domain list ${detail}, please retry.`);
  err.serviceUnavailable = true;
  return err;
}

// Single "in" filter query for the hostname and every parent domain, against
// both the blocklist and allowlist rows (see issue #121).
async function queryPhishingCandidates(supUrl, supKey, candidates) {
  const inList = candidates.map((c) => encodeURIComponent(c)).join(',');
  let res;
  try {
    res = await fetch(
      `${supUrl}/rest/v1/phishing_domains?domain=in.(${inList})&list_type=in.(blocklist,allowlist)&select=domain,list_type,source,synced_at`,
      { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` } }
    );
  } catch {
    throw phishingDataUnavailableError('temporarily unavailable');
  }
  if (!res.ok) throw phishingDataUnavailableError('temporarily unavailable');
  return res.json();
}

// Fuzzylist domains + tolerance, cached in memory for 1 hour (see issue #121).
const PHISHING_LIST_CACHE_TTL_MS = 60 * 60 * 1000;
let phishingListCache = null;

async function getPhishingList(supUrl, supKey) {
  const now = Date.now();
  if (phishingListCache && now < phishingListCache.expiresAt) return phishingListCache;

  let metaRes;
  try {
    metaRes = await fetch(`${supUrl}/rest/v1/phishing_list_meta?select=source,tolerance,synced_at`, {
      headers: { apikey: supKey, Authorization: `Bearer ${supKey}` }
    });
  } catch {
    throw phishingDataUnavailableError('metadata temporarily unavailable');
  }
  if (!metaRes.ok) throw phishingDataUnavailableError('metadata temporarily unavailable');
  const metaRows = await metaRes.json();
  const meta = metaRows[0] || {};
  const tolerance = Number.isFinite(meta.tolerance) ? meta.tolerance : DEFAULT_FUZZY_TOLERANCE;
  const syncedAt = meta.synced_at || null;

  let fuzzyRes;
  try {
    fuzzyRes = await fetch(`${supUrl}/rest/v1/phishing_domains?list_type=eq.fuzzylist&select=domain`, {
      headers: { apikey: supKey, Authorization: `Bearer ${supKey}` }
    });
  } catch {
    throw phishingDataUnavailableError('fuzzylist temporarily unavailable');
  }
  if (!fuzzyRes.ok) throw phishingDataUnavailableError('fuzzylist temporarily unavailable');
  const fuzzyRows = await fuzzyRes.json();
  const fuzzylist = fuzzyRows.map((r) => r.domain);

  phishingListCache = { fuzzylist, tolerance, syncedAt, expiresAt: now + PHISHING_LIST_CACHE_TTL_MS };
  return phishingListCache;
}

function buildHostnameResult(hostname, verdict, sources, lookalikeOf, listSyncedAt) {
  const reasons = verdict === 'listed' ? [reason('HOSTNAME_PHISHING_LISTED')]
    : verdict === 'lookalike' ? [reason('HOSTNAME_LOOKALIKE', `Hostname is a probable lookalike/typosquat of '${lookalikeOf}'.`)]
    : [];
  const checks = [buildCheck('phishing domain list', 'ok', { dataAsOf: listSyncedAt })];
  return withResponseMeta({
    hostname,
    verdict,
    sources,
    lookalike_of: lookalikeOf || null,
    list_synced_at: listSyncedAt || null,
    checked_at: new Date().toISOString(),
    attribution: PHISHING_ATTRIBUTION
  }, { reasons, checks });
}

export async function handleCheckHostnameReputation(args, identifier, licenseKey, { licensed: callerLicensed = false } = {}) {
  const hostname = normalizeHostname(args?.hostname);

  const cached = getCachedHostnameResult(hostname);
  if (cached) return cached;

  let licensed = callerLicensed === true;
  if (!licensed && licenseKey) {
    const check = await verifyGumroadLicense(licenseKey).catch(() => ({ valid: false }));
    licensed = !!check.valid;
  }
  if (!licensed) {
    enforceHostnameReputationRateLimit(identifier);
  }

  const { supUrl, supKey } = getSupabaseCreds();
  const candidates = hostnameAndParents(hostname);
  const rows = await queryPhishingCandidates(supUrl, supKey, candidates);

  const rowsByDomain = new Map();
  for (const row of rows) {
    if (!rowsByDomain.has(row.domain)) rowsByDomain.set(row.domain, []);
    rowsByDomain.get(row.domain).push(row);
  }

  // Rule 1: allowlist wins, checked across all candidates before blocklist.
  for (const candidate of candidates) {
    const allow = (rowsByDomain.get(candidate) || []).find((r) => r.list_type === 'allowlist');
    if (allow) {
      const result = buildHostnameResult(
        hostname, 'allowlisted',
        [{ name: PHISHING_SOURCE_NAME, url: PHISHING_SOURCE_URL, match_type: 'allowlist' }],
        null, allow.synced_at
      );
      setCachedHostnameResult(hostname, result);
      return result;
    }
  }

  // Rule 2: blocklist, exact hostname match preferred over a parent match.
  for (const candidate of candidates) {
    const block = (rowsByDomain.get(candidate) || []).find((r) => r.list_type === 'blocklist');
    if (block) {
      const matchType = candidate === hostname ? 'exact' : 'parent_domain';
      const result = buildHostnameResult(
        hostname, 'listed',
        [{ name: PHISHING_SOURCE_NAME, url: PHISHING_SOURCE_URL, match_type: matchType }],
        null, block.synced_at
      );
      setCachedHostnameResult(hostname, result);
      return result;
    }
  }

  // Rule 3: lookalike detection against fuzzylist entries only.
  const { fuzzylist, tolerance, syncedAt: listSyncedAt } = await getPhishingList(supUrl, supKey);

  const confusableMatch = findConfusableLookalike(hostname, fuzzylist, tolerance);
  if (confusableMatch) {
    const result = buildHostnameResult(
      hostname, 'lookalike',
      [{ name: LOOKALIKE_SOURCE_NAME, url: null, match_type: 'confusable' }],
      confusableMatch, listSyncedAt
    );
    setCachedHostnameResult(hostname, result);
    return result;
  }

  const keywordMatch = findKeywordLookalike(hostname, fuzzylist);
  if (keywordMatch) {
    const result = buildHostnameResult(
      hostname, 'lookalike',
      [{ name: LOOKALIKE_SOURCE_NAME, url: null, match_type: 'keyword' }],
      keywordMatch, listSyncedAt
    );
    setCachedHostnameResult(hostname, result);
    return result;
  }

  // Rule 4: never "safe" or "clean" — just not present on any list.
  const result = buildHostnameResult(hostname, 'not_listed', [], null, listSyncedAt);
  setCachedHostnameResult(hostname, result);
  return result;
}

// ---------------------------------------------------------------------
// check_wallet_age — free, no payment gate
// ---------------------------------------------------------------------

const WALLET_AGE_SOURCE = 'on-chain transfer history';
// checks[] source label for the live EIP-7702 delegation (code) check.
const WALLET_DELEGATION_SOURCE = 'on-chain code';
// Per-attempt upstream timeout for the Alchemy calls: the transfer-history
// lookups (with their is_contract getCode) and, on a timer of the same
// length, the EIP-7702 delegation getCode. Default 5000ms: normal calls take ~1.0-1.1s,
// and 2500ms was too tight for the slow tail. Overridable with the
// WALLET_AGE_UPSTREAM_TIMEOUT_MS env var, clamped to 100-10000ms.
const WALLET_AGE_TIMEOUT_MS_DEFAULT = 5000;
const WALLET_AGE_TIMEOUT_MS_MIN = 100;
const WALLET_AGE_TIMEOUT_MS_MAX = 10000;
// Total wall-clock budget for one check_wallet_age call, measured from the
// start of handleCheckWalletAge (license check and cache read included).
// Every upstream timer (the first attempt, the cached-answer delegation
// check, and the single transfer-history retry, see handleCheckWalletAge)
// is cut to what is left of it, so upstream time never exceeds this.
// Default 2500ms: when it runs out, whatever part of the transfer history
// did come back is returned as a partial age (WALLET_AGE_PARTIAL, never
// cached) rather than an error - see walletAgePartialFallback. With the
// default the first attempt uses the whole budget, so there is no retry.
// Overridable with WALLET_AGE_TOTAL_BUDGET_MS, clamped to at most 20000ms
// so a misconfiguration still leaves 10s margin under the 30s maxDuration.
const WALLET_AGE_TOTAL_BUDGET_MS_DEFAULT = 2500;
const WALLET_AGE_TOTAL_BUDGET_MS_MAX = 20000;
// The retry is skipped unless at least this much budget is left (or the
// whole per-attempt timeout, if that is smaller) - a retry with only a
// sliver of time would just time out again.
const WALLET_AGE_MIN_RETRY_MS = 1000;

function readWalletAgeMsEnv(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

// Read on every call (not at module load) so a changed env var takes effect
// without a code change, and so tests can shrink the timings.
function walletAgeTimeoutMs() {
  return readWalletAgeMsEnv('WALLET_AGE_UPSTREAM_TIMEOUT_MS', WALLET_AGE_TIMEOUT_MS_DEFAULT, WALLET_AGE_TIMEOUT_MS_MIN, WALLET_AGE_TIMEOUT_MS_MAX);
}

function walletAgeTotalBudgetMs() {
  return readWalletAgeMsEnv('WALLET_AGE_TOTAL_BUDGET_MS', WALLET_AGE_TOTAL_BUDGET_MS_DEFAULT, WALLET_AGE_TIMEOUT_MS_MIN, WALLET_AGE_TOTAL_BUDGET_MS_MAX);
}

// The timeout a first attempt actually gets: the per-attempt timeout, cut
// to the total budget. This is the figure a timeout error reports.
function walletAgeEffectiveTimeoutMs() {
  return Math.min(walletAgeTimeoutMs(), walletAgeTotalBudgetMs());
}
const WALLET_AGE_NOT_FOUND_CACHE_TTL_MS = 10 * 60 * 1000;
const WALLET_AGE_ADDRESS_RE = /^0x[0-9a-f]{40}$/i;

// Alchemy network slugs, one per chain in the tool's input schema enum.
const WALLET_AGE_CHAIN_SLUGS = {
  base: 'base-mainnet',
  ethereum: 'eth-mainnet',
  arbitrum: 'arb-mainnet',
  optimism: 'opt-mainnet',
  polygon: 'polygon-mainnet',
  bsc: 'bnb-mainnet'
};

// alchemy_getAssetTransfers' "internal" category (trace-level ETH transfers)
// is documented as available on these chains per the current Alchemy docs
// (https://docs.alchemy.com/reference/alchemy-getassettransfers), verified
// 30 Sep 2026 — re-check before adding a chain here rather than assuming
// every chain supports it. The 'internal' category is also the slow part of
// the upstream lookup on high-volume addresses (observed timing out the
// whole upstream timeout on Base), so on these chains handleCheckWalletAge below
// runs the lookup with and without 'internal' in parallel rather than
// sequentially — a slow or rejected 'internal' query (docs drift, a chain
// losing support, or just latency) never costs the non-internal lookup its
// own time budget.
const WALLET_AGE_INTERNAL_SUPPORTED_CHAINS = new Set(['ethereum', 'polygon', 'base']);

class InvalidChainError extends Error {
  constructor(fixIt) {
    super('');
    withFixIt(this, fixIt);
    this.name = 'InvalidChainError';
    this.mcpToolError = true;
    this.code = 'invalid_chain';
  }
}

class WalletAgeUpstreamError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WalletAgeUpstreamError';
    this.mcpToolError = true;
    this.code = 'upstream_unavailable';
  }
}

// Per-IP fixed-window rate limit, identical shape to check_domain_age's.
// Callers with a valid Gumroad license key are exempt.
// WALLET_AGE_RATE_LIMIT_MAX lives in lib/x402Config.mjs (the chat quotes it).
const WALLET_AGE_RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const walletAgeRateLimitState = new Map();

function enforceWalletAgeRateLimit(identifier) {
  const now = Date.now();
  const key = identifier || 'unknown';
  const state = walletAgeRateLimitState.get(key);
  if (!state || (now - state.windowStart) >= WALLET_AGE_RATE_LIMIT_WINDOW_MS) {
    walletAgeRateLimitState.set(key, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= WALLET_AGE_RATE_LIMIT_MAX) {
    const retryAfterMin = Math.ceil((WALLET_AGE_RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw new RateLimitedError(
      `check_wallet_age is limited to ${WALLET_AGE_RATE_LIMIT_MAX} calls/hour per caller. Retry in about ${retryAfterMin} minute(s).`
    );
  }
  state.count += 1;
}

// check_wallet_sanctions over /api/a2a and /api/mcp tools/call: per-IP
// fixed-window rate limit, same shape and same rate_limited error as
// check_wallet_age's, and one counter per IP across both endpoints (as
// check_wallet_age's is). Fixture inputs are answered before it is reached.
// Callers with a valid Gumroad license key are exempt. The chat and the
// playground don't go through it (the playground has its own limits).
// While licence sales are paused, the message gives the retry time only.
// WALLET_SANCTIONS_RATE_LIMIT_MAX lives in lib/x402Config.mjs.
const WALLET_SANCTIONS_RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const walletSanctionsRateLimitState = new Map();

export async function enforceWalletSanctionsRateLimit(identifier, licenseKey) {
  if (licenseKey) {
    const check = await verifyGumroadLicense(licenseKey).catch(() => ({ valid: false }));
    if (check.valid) return;
  }
  const now = Date.now();
  const key = identifier || 'unknown';
  const state = walletSanctionsRateLimitState.get(key);
  if (!state || (now - state.windowStart) >= WALLET_SANCTIONS_RATE_LIMIT_WINDOW_MS) {
    walletSanctionsRateLimitState.set(key, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= WALLET_SANCTIONS_RATE_LIMIT_MAX) {
    const retryAfterMin = Math.ceil((WALLET_SANCTIONS_RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw new RateLimitedError(
      `check_wallet_sanctions is limited to ${WALLET_SANCTIONS_RATE_LIMIT_MAX} calls/hour per caller. Retry in about ${retryAfterMin} minute(s).`
    );
  }
  state.count += 1;
}

function normalizeWalletAgeAddress(raw) {
  if (typeof raw !== 'string' || !WALLET_AGE_ADDRESS_RE.test(raw.trim())) {
    throw new InvalidAddressError({
      problem: typeof raw === 'string' ? 'address is not a valid EVM address' : 'address is missing or is not a string',
      expected: "'0x' followed by exactly 40 hex characters (case-insensitive)",
      example: FIXTURE_VALUES.wallet.CLEAN
    });
  }
  return raw.trim().toLowerCase();
}

function normalizeWalletAgeChain(raw) {
  const chain = (raw === undefined || raw === null || raw === '') ? 'base' : String(raw).trim().toLowerCase();
  if (!WALLET_AGE_CHAIN_SLUGS[chain]) {
    throw new InvalidChainError({
      problem: 'chain is not a supported chain',
      expected: `one of ${Object.keys(WALLET_AGE_CHAIN_SLUGS).join(', ')} (or omit it for base)`,
      example: 'ethereum'
    });
  }
  return chain;
}

// Best-effort cache read — a missing table, an unconfigured Supabase, or a
// network failure all fall back to "no cache" so the tool still works
// uncached (see issue #209), never as a hard failure of the tool itself.
async function getWalletAgeCache(address, chain) {
  let creds;
  try {
    creds = getSupabaseCreds();
  } catch {
    return null;
  }
  const { supUrl, supKey } = creds;
  try {
    const res = await fetch(
      `${supUrl}/rest/v1/wallet_first_seen?address=eq.${address}&chain=eq.${encodeURIComponent(chain)}&select=*`,
      { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` } }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    return (Array.isArray(rows) && rows.length) ? rows[0] : null;
  } catch {
    return null;
  }
}

// Best-effort cache write (upsert on the (address, chain) primary key) — a
// caching failure must never affect the tool's response.
async function setWalletAgeCache(address, chain, row) {
  let creds;
  try {
    creds = getSupabaseCreds();
  } catch {
    return;
  }
  const { supUrl, supKey } = creds;
  try {
    await fetch(`${supUrl}/rest/v1/wallet_first_seen`, {
      method: 'POST',
      headers: {
        apikey: supKey,
        Authorization: `Bearer ${supKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify({ address, chain, ...row, checked_at: new Date().toISOString() })
    });
  } catch {
    // Best-effort — see function comment.
  }
}

// check_wallet_age has no age threshold anywhere in this file (callers
// choose their own) - its reasons/checks describe observed facts only,
// never a judgement (see lib/reasonCodes.mjs). `partial` is true exactly
// when internal transfers weren't checked in time (see skipCache in
// handleCheckWalletAge below) - a second, distinct checks entry for that
// sub-check, never silently folded into the main "ok" one. `partial` is
// 'history' instead for the partial age fallback (part of the plain
// transfer history itself didn't answer in time, see
// walletAgePartialFallback), which labels that entry and the reason to say
// so.
//
// `delegation` is the live EIP-7702 code check ({ delegated, delegate_address,
// checkResult }, see checkWalletDelegation below). It always gets its own
// checks entry ("ok" / "error" / "timeout"), so callers can see whether it
// completed; a failed code check reads as status "unknown" (never a clean
// "no_flags"), and WALLET_DELEGATED is added only when delegated is exactly
// true.
//
// `ageDataAsOf` is when the age was originally looked up: the cache row's
// checked_at on a cached answer, null on a fresh lookup (whose data is this
// request's own).
function walletAgeChecks(partial, delegation, ageDataAsOf) {
  const checks = [buildCheck(WALLET_AGE_SOURCE, 'ok', { dataAsOf: ageDataAsOf })];
  if (partial) checks.push(buildCheck(`${WALLET_AGE_SOURCE} (${partial === 'history' ? 'remaining lookups' : 'internal transfers'})`, 'timeout'));
  checks.push(buildCheck(WALLET_DELEGATION_SOURCE, delegation.checkResult));
  return checks;
}

// A cache row's checked_at as a normalised ISO string, or null if missing or
// unparseable (Postgres timestamptz round-trips as e.g. "...+00:00").
function walletAgeCacheDataAsOf(row) {
  const t = new Date(row.checked_at).getTime();
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

const WALLET_AGE_PARTIAL_HISTORY_NOTE = 'Part of the transfer history was not checked in time; the wallet may be older than shown.';

function walletAgePartialReason(partial) {
  return partial === 'history' ? reason('WALLET_AGE_PARTIAL', WALLET_AGE_PARTIAL_HISTORY_NOTE) : reason('WALLET_AGE_PARTIAL');
}

function walletDelegationFields(delegation) {
  return { delegated: delegation.delegated, delegate_address: delegation.delegate_address };
}

function walletDelegationReasons(delegation) {
  return delegation.delegated === true ? [reason('WALLET_DELEGATED')] : [];
}

function buildWalletAgeFoundResult(address, chain, row, cached, partial, delegation, ageDataAsOf = null) {
  // Normalises both the cached path (Postgres timestamptz round-trips as
  // e.g. "...+00:00") and the fresh path (already an ISO string from
  // Alchemy) through the same Date parse so the two are byte-identical.
  const firstSeen = new Date(row.first_seen).toISOString();
  const ageDays = Math.floor((Date.now() - new Date(firstSeen).getTime()) / (24 * 60 * 60 * 1000));
  return withResponseMeta({
    address,
    chain,
    found: true,
    first_seen: firstSeen,
    age_days: ageDays,
    first_seen_block: row.first_seen_block,
    first_direction: row.first_direction,
    is_contract: !!row.is_contract,
    ...walletDelegationFields(delegation),
    note: null,
    source: WALLET_AGE_SOURCE,
    cached
  }, {
    reasons: [...(partial ? [walletAgePartialReason(partial)] : []), ...walletDelegationReasons(delegation)],
    checks: walletAgeChecks(partial, delegation, ageDataAsOf)
  });
}

function buildWalletAgeNotFoundResult(address, chain, isContract, cached, partial, delegation, ageDataAsOf = null) {
  const reasons = [reason('WALLET_NO_HISTORY')];
  if (partial) reasons.push(walletAgePartialReason(partial));
  reasons.push(...walletDelegationReasons(delegation));
  return withResponseMeta({
    address,
    chain,
    found: false,
    first_seen: null,
    age_days: null,
    first_seen_block: null,
    first_direction: null,
    is_contract: !!isContract,
    ...walletDelegationFields(delegation),
    note: `'${address}' has no transfer history on '${chain}' — a normal result for a brand-new or never-used address, not an error.`,
    source: WALLET_AGE_SOURCE,
    cached
  }, { reasons, checks: walletAgeChecks(partial, delegation, ageDataAsOf) });
}

async function alchemyRpcCall(url, body, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('Upstream on-chain data source responded with ' + res.status);
  const data = await res.json();
  if (data.error) throw new Error('Upstream on-chain data source error: ' + data.error.message);
  return data.result;
}

async function fetchEarliestTransfer(url, address, categories, direction, signal) {
  const params = [{
    fromBlock: '0x0',
    order: 'asc',
    maxCount: '0x1',
    withMetadata: true,
    category: categories,
    [direction === 'out' ? 'fromAddress' : 'toAddress']: address
  }];
  const result = await alchemyRpcCall(
    url,
    { jsonrpc: '2.0', id: direction === 'out' ? 1 : 2, method: 'alchemy_getAssetTransfers', params },
    signal
  );
  const transfer = result && Array.isArray(result.transfers) ? result.transfers[0] : null;
  if (!transfer || !transfer.metadata || !transfer.metadata.blockTimestamp) return null;
  return { direction, timestamp: transfer.metadata.blockTimestamp, block: transfer.blockNum };
}

// Picks the earlier of two resolved "earliest transfer" candidates (either
// may be null if that side found nothing).
function pickEarliestTransfer(a, b) {
  if (a && b) return new Date(a.timestamp).getTime() <= new Date(b.timestamp).getTime() ? a : b;
  return a || b || null;
}

// EIP-7702 delegation designator: an EOA with a delegation set has code of
// exactly 23 bytes, 0xef0100 followed by the 20-byte delegate address. Any
// other code (empty, an ordinary contract, or something that merely starts
// with 0xef0100 at the wrong length) is not a delegation.
const EIP7702_DELEGATION_CODE_RE = /^0xef0100([0-9a-f]{40})$/i;

// Parses eth_getCode's result into { delegated, delegate_address }. A
// non-string result means the check didn't produce an answer, so it's
// reported as unknown (null), never guessed as false.
export function parseWalletDelegation(code) {
  if (typeof code !== 'string') return { delegated: null, delegate_address: null };
  const match = EIP7702_DELEGATION_CODE_RE.exec(code);
  if (!match) return { delegated: false, delegate_address: null };
  return { delegated: true, delegate_address: '0x' + match[1].toLowerCase() };
}

// The live delegation check: its own eth_getCode on the requested chain (a
// distinct JSON-RPC id from the age lookups' eth_getCode, id 3), sharing
// the caller's AbortController so it stays inside the same upstream timeout.
// Never throws - any failure becomes delegated: null with a checks result
// of 'timeout' or 'error', so a failed code check can never fail, or change,
// the age answer it's attached to. Never cached (see handleCheckWalletAge).
async function checkWalletDelegation(url, address, signal) {
  try {
    const code = await alchemyRpcCall(url, { jsonrpc: '2.0', id: 4, method: 'eth_getCode', params: [address, 'latest'] }, signal);
    const parsed = parseWalletDelegation(code);
    return { ...parsed, checkResult: parsed.delegated === null ? 'error' : 'ok' };
  } catch (err) {
    return { delegated: null, delegate_address: null, checkResult: err && err.name === 'AbortError' ? 'timeout' : 'error' };
  }
}

// Same, for the cached-answer path: a timer of its own for just this one
// call, cut to what is left of the call's total budget.
async function checkWalletDelegationStandalone(chain, address, deadline) {
  const apiKey = process.env.ALCHEMY_API_KEY;
  if (!apiKey) return { delegated: null, delegate_address: null, checkResult: 'error' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(0, Math.min(walletAgeTimeoutMs(), deadline - Date.now())));
  try {
    return await checkWalletDelegation(walletAgeUpstreamUrl(chain, apiKey), address, controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

function walletAgeUpstreamUrl(chain, apiKey) {
  return `https://${WALLET_AGE_CHAIN_SLUGS[chain]}.g.alchemy.com/v2/${apiKey}`;
}

// One arm's three calls ([out, in, code]). Resolves and rejects like
// Promise.all - an upstream error rejects at once - except that a timeout
// (AbortError) waits for the other calls to settle and carries their
// allSettled results as `parts`, so the partial age fallback can use
// whatever part did answer (see walletAgePartialFallback).
function runWalletAgeUpstreamCalls(url, address, categories, signal) {
  const calls = [
    fetchEarliestTransfer(url, address, categories, 'out', signal),
    fetchEarliestTransfer(url, address, categories, 'in', signal),
    alchemyRpcCall(url, { jsonrpc: '2.0', id: 3, method: 'eth_getCode', params: [address, 'latest'] }, signal)
  ];
  return new Promise((resolve, reject) => {
    for (const call of calls) call.catch((err) => { if (!(err && err.name === 'AbortError')) reject(err); });
    Promise.allSettled(calls).then((parts) => {
      const failed = parts.find((p) => p.status !== 'fulfilled');
      if (!failed) return resolve(parts.map((p) => p.value));
      if (failed.reason && typeof failed.reason === 'object') failed.reason.parts = parts;
      reject(failed.reason);
    });
  });
}

// One attempt at the transfer-history lookups (plain, plus internal-inclusive
// on chains that support it), all on one AbortController that fires after
// timeoutMs. Never rejects: returns the two allSettled results.
async function runWalletAgeHistoryAttempt(url, address, plainCategories, supportsInternal, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const attempts = [runWalletAgeUpstreamCalls(url, address, plainCategories, controller.signal)];
    if (supportsInternal) {
      attempts.push(runWalletAgeUpstreamCalls(url, address, [...plainCategories, 'internal'], controller.signal));
    }
    const [plainSettled, internalSettled] = await Promise.allSettled(attempts);
    return { plainSettled, internalSettled };
  } finally {
    clearTimeout(timeout);
  }
}

function walletAgeHistoryFailed({ plainSettled, internalSettled }, supportsInternal) {
  return plainSettled.status !== 'fulfilled' && !(supportsInternal && internalSettled.status === 'fulfilled');
}

function walletAgeHistoryTimedOut({ plainSettled, internalSettled }, supportsInternal) {
  const reasons = supportsInternal ? [plainSettled.reason, internalSettled.reason] : [plainSettled.reason];
  return reasons.some((r) => r && r.name === 'AbortError');
}

// Partial age fallback, for a transfer-history lookup that ran out of time
// with neither arm complete: the earliest transfer among the calls that did
// answer, plus is_contract from an answered code check. Returns null (so
// the caller still throws upstream_unavailable) unless a transfer was
// actually found and is_contract is known - a partial view never reports
// found:false (an unchecked direction is not "no history") and never
// guesses is_contract.
function walletAgePartialFallback({ plainSettled, internalSettled }, supportsInternal) {
  const arms = supportsInternal ? [plainSettled, internalSettled] : [plainSettled];
  let earliest = null;
  let isContract = null;
  for (const arm of arms) {
    const [outPart, inPart, codePart] = arm.reason?.parts || [];
    if (outPart?.status === 'fulfilled') earliest = pickEarliestTransfer(earliest, outPart.value);
    if (inPart?.status === 'fulfilled') earliest = pickEarliestTransfer(earliest, inPart.value);
    if (codePart?.status === 'fulfilled') isContract = !!isContract || (!!codePart.value && codePart.value !== '0x');
  }
  if (!earliest || isContract === null) return null;
  return { earliest, isContract };
}

export async function handleCheckWalletAge(args, identifier, licenseKey, { licensed: callerLicensed = false } = {}) {
  const startedAt = Date.now();
  const timeoutMs = walletAgeTimeoutMs();
  const deadline = startedAt + walletAgeTotalBudgetMs();
  const effectiveTimeoutMs = walletAgeEffectiveTimeoutMs();
  const address = normalizeWalletAgeAddress(args?.address);
  const chain = normalizeWalletAgeChain(args?.chain);

  // Every call now makes at least one upstream call (a cached age answer
  // still gets a live delegation check, below), so the rate limit applies
  // before the cache read: cached calls count too. Licensed callers stay
  // exempt.
  let licensed = callerLicensed === true;
  if (!licensed && licenseKey) {
    const check = await verifyGumroadLicense(licenseKey).catch(() => ({ valid: false }));
    licensed = !!check.valid;
  }
  if (!licensed) {
    enforceWalletAgeRateLimit(identifier);
  }

  // Only the age (first_seen and friends) is ever cached. Delegation can be
  // added or removed by the owner at any time, so a cached age answer still
  // gets a live delegation check on every call.
  const cachedRow = await getWalletAgeCache(address, chain);
  if (cachedRow) {
    if (cachedRow.first_seen) {
      const delegation = await checkWalletDelegationStandalone(chain, address, deadline);
      return buildWalletAgeFoundResult(address, chain, cachedRow, true, false, delegation, walletAgeCacheDataAsOf(cachedRow));
    }
    const checkedAt = new Date(cachedRow.checked_at).getTime();
    if (!Number.isNaN(checkedAt) && (Date.now() - checkedAt) < WALLET_AGE_NOT_FOUND_CACHE_TTL_MS) {
      const delegation = await checkWalletDelegationStandalone(chain, address, deadline);
      return buildWalletAgeNotFoundResult(address, chain, cachedRow.is_contract, true, false, delegation, walletAgeCacheDataAsOf(cachedRow));
    }
  }

  const apiKey = process.env.ALCHEMY_API_KEY;
  if (!apiKey) {
    throw new WalletAgeUpstreamError('Wallet age lookups are not configured on this deployment.');
  }
  const url = walletAgeUpstreamUrl(chain, apiKey);
  const plainCategories = ['external', 'erc20', 'erc721', 'erc1155'];
  const supportsInternal = WALLET_AGE_INTERNAL_SUPPORTED_CHAINS.has(chain);

  // On chains where 'internal' is supported, the plain (non-internal) and
  // internal-inclusive lookups run in parallel rather than sequentially, so
  // the slow/rejected 'internal' query never eats into the non-internal
  // query's share of the upstream timeout (see
  // WALLET_AGE_INTERNAL_SUPPORTED_CHAINS above). The live delegation check
  // runs alongside both, on its own timer of the same length, and never
  // rejects (see checkWalletDelegation). Each attempt's timeout is capped at
  // what is left of the total budget.
  const firstTimeoutMs = Math.max(0, Math.min(timeoutMs, deadline - Date.now()));
  const delegationController = new AbortController();
  const delegationTimeout = setTimeout(() => delegationController.abort(), firstTimeoutMs);
  let history, delegation;
  try {
    [history, delegation] = await Promise.all([
      runWalletAgeHistoryAttempt(url, address, plainCategories, supportsInternal, firstTimeoutMs),
      checkWalletDelegation(url, address, delegationController.signal)
    ]);
  } finally {
    clearTimeout(delegationTimeout);
  }

  // ONE quick retry, only when the transfer-history lookup failed outright
  // because it timed out (never on an upstream error, never on a partial
  // internal-only timeout, never for the delegation check), and only when
  // enough of the total budget is left; the retry's timeout is cut to the
  // remaining budget so it can never run past it.
  if (walletAgeHistoryFailed(history, supportsInternal) && walletAgeHistoryTimedOut(history, supportsInternal)) {
    const remainingMs = deadline - Date.now();
    if (remainingMs >= Math.min(timeoutMs, WALLET_AGE_MIN_RETRY_MS)) {
      history = await runWalletAgeHistoryAttempt(url, address, plainCategories, supportsInternal, Math.min(timeoutMs, remainingMs));
    }
  }

  const { plainSettled, internalSettled } = history;
  const plainOk = plainSettled.status === 'fulfilled';
  const internalOk = supportsInternal && internalSettled.status === 'fulfilled';

  if (!plainOk && !internalOk) {
    const timedOut = walletAgeHistoryTimedOut(history, supportsInternal);
    const fallback = timedOut ? walletAgePartialFallback(history, supportsInternal) : null;
    if (fallback) {
      const row = {
        first_seen: fallback.earliest.timestamp,
        first_seen_block: parseInt(fallback.earliest.block, 16),
        first_direction: fallback.earliest.direction,
        is_contract: fallback.isContract
      };
      // Never cached: the missing part may hold an earlier transfer.
      const result = buildWalletAgeFoundResult(address, chain, row, false, 'history', delegation);
      result.note = WALLET_AGE_PARTIAL_HISTORY_NOTE;
      return result;
    }
    const message = timedOut
      ? `Wallet age lookup timed out after ${effectiveTimeoutMs}ms.`
      : 'Wallet age lookup failed: upstream on-chain data source unavailable.';
    throw new WalletAgeUpstreamError(message);
  }

  let earliest = null;
  let isContract = false;
  let note = null;
  let skipCache = false;

  if (plainOk && internalOk) {
    const [plainOut, plainIn, plainCode] = plainSettled.value;
    const [intOut, intIn, intCode] = internalSettled.value;
    earliest = pickEarliestTransfer(pickEarliestTransfer(plainOut, plainIn), pickEarliestTransfer(intOut, intIn));
    isContract = (!!plainCode && plainCode !== '0x') || (!!intCode && intCode !== '0x');
  } else if (internalOk) {
    const [intOut, intIn, intCode] = internalSettled.value;
    earliest = pickEarliestTransfer(intOut, intIn);
    isContract = !!intCode && intCode !== '0x';
  } else {
    // Only the non-internal lookup succeeded. On a chain that doesn't
    // support 'internal' at all this is the normal path (no note needed);
    // on a chain that does, the internal-inclusive lookup didn't make it
    // back in time, so the result may be missing an earlier internal
    // transfer — flag that, and never let this partial view overwrite the
    // permanent cache with a possibly-too-late first_seen.
    const [plainOut, plainIn, plainCode] = plainSettled.value;
    earliest = pickEarliestTransfer(plainOut, plainIn);
    isContract = !!plainCode && plainCode !== '0x';
    if (supportsInternal) {
      note = 'Internal transfers were not checked in time; the wallet may be older than shown.';
      skipCache = true;
    }
  }

  if (!earliest) {
    // found:false only for a fully completed lookup. If the internal-transfers
    // lookup didn't complete, "no history" is unproven: report the outage
    // (upstream_unavailable, nothing cached), never found:false.
    if (skipCache) {
      const internalTimedOut = internalSettled.reason && internalSettled.reason.name === 'AbortError';
      throw new WalletAgeUpstreamError(internalTimedOut
        ? `Wallet age lookup timed out after ${effectiveTimeoutMs}ms.`
        : 'Wallet age lookup failed: upstream on-chain data source unavailable.');
    }
    await setWalletAgeCache(address, chain, { first_seen: null, first_seen_block: null, first_direction: null, is_contract: isContract });
    return buildWalletAgeNotFoundResult(address, chain, isContract, false, false, delegation);
  }

  const row = {
    first_seen: earliest.timestamp,
    first_seen_block: parseInt(earliest.block, 16),
    first_direction: earliest.direction,
    is_contract: isContract
  };
  if (!skipCache) {
    await setWalletAgeCache(address, chain, row);
  }
  const result = buildWalletAgeFoundResult(address, chain, row, false, skipCache, delegation);
  if (note) result.note = note;
  return result;
}

// ---------------------------------------------------------------------
// check_ip_abuse — free, bring-your-own AbuseIPDB key (lib/abuseIpdb.mjs)
// ---------------------------------------------------------------------
// The key comes only from the caller's X-AbuseIPDB-Key header (the
// dispatchers read it and pass it in as `abuseIpdbKey`); there is no
// environment key and no fallback. This tool is deliberately not in
// READ_ONLY_TOOL_RUNNERS: the chat and the playground have no customer key
// to send, so they never reach it.

const IP_ABUSE_SOURCE = 'IP abuse reports';
const IP_ABUSE_RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const ipAbuseRateLimitState = new Map();

function enforceIpAbuseRateLimit(identifier) {
  const now = Date.now();
  const key = identifier || 'unknown';
  const state = ipAbuseRateLimitState.get(key);
  if (!state || (now - state.windowStart) >= IP_ABUSE_RATE_LIMIT_WINDOW_MS) {
    ipAbuseRateLimitState.set(key, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= IP_ABUSE_RATE_LIMIT_MAX) {
    const retryAfterMin = Math.ceil((IP_ABUSE_RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw new RateLimitedError(
      `check_ip_abuse is limited to ${IP_ABUSE_RATE_LIMIT_MAX} calls/hour per caller. Retry in about ${retryAfterMin} minute(s).`
    );
  }
  state.count += 1;
}

// `fields` are the renamed upstream fields (lib/abuseIpdb.mjs pickFields).
// No score threshold is invented here; status follows AbuseIPDB's own
// judgement of its reports:
//   - whitelisted by AbuseIPDB: "no_flags", with informational
//     IP_WHITELISTED (AbuseIPDB does not count its reports against it);
//   - otherwise abuse_confidence_score > 0: "flagged", IP_ABUSE_REPORTED;
//   - score 0 with reports: "no_flags", informational IP_REPORTS_SCORED_ZERO;
//   - no reports: "no_flags".
// A response missing the score or the report count is "unknown", never
// "no_flags". checks[0].data_as_of is the most recent report when there is
// one.
function buildIpAbuseResult(ip, version, maxAgeDays, fields, { cached = false, fetchedAt = null, attributionText = ABUSEIPDB_ATTRIBUTION_TEXT } = {}) {
  const complete = fields.abuse_confidence_score !== null && fields.total_reports !== null;
  const reasons = [];
  const reporters = fields.distinct_reporters ?? 'an unknown number of';
  if (fields.is_whitelisted === true) {
    reasons.push(reason('IP_WHITELISTED', `AbuseIPDB marks this address as whitelisted; it has ${fields.total_reports ?? 'an unknown number of'} report(s) in the last ${maxAgeDays} day(s), which AbuseIPDB does not count against it.`));
  } else if (fields.abuse_confidence_score > 0) {
    reasons.push(reason('IP_ABUSE_REPORTED', `IP address has an abuse confidence score of ${fields.abuse_confidence_score}, from ${fields.total_reports ?? 'an unknown number of'} abuse report(s) by ${reporters} distinct reporter(s) in the last ${maxAgeDays} day(s).`));
  } else if (fields.abuse_confidence_score === 0 && fields.total_reports > 0) {
    reasons.push(reason('IP_REPORTS_SCORED_ZERO', `IP address has ${fields.total_reports} abuse report(s) from ${reporters} distinct reporter(s) in the last ${maxAgeDays} day(s), but AbuseIPDB scores them 0, so it is not flagged.`));
  }
  if (fields.is_tor === true) reasons.push(reason('IP_TOR_EXIT_NODE'));
  const note = 'abuse_confidence_score is AbuseIPDB\'s 0-100 confidence that the address is abusive. A score of 0 is not proof the address is harmless.';
  return withResponseMeta({
    ip,
    ip_version: version,
    max_age_in_days: maxAgeDays,
    ...fields,
    cached,
    note,
    attribution: { text: attributionText, url: abuseIpdbCheckUrlFor(ip) }
  }, {
    reasons,
    checks: [buildCheck(IP_ABUSE_SOURCE, complete ? 'ok' : 'error', { dataAsOf: fields.last_reported_at || fetchedAt })]
  });
}

export async function handleCheckIpAbuse(args, { identifier, licenseKey, licensed: callerLicensed = false, abuseIpdbKey } = {}) {
  if (!abuseIpdbKey) throw keyRequiredError();
  const { ip, version } = normalizePublicIp(args?.ip);
  const maxAgeDays = normalizeMaxAgeDays(args?.max_age_in_days);

  let licensed = callerLicensed === true;
  if (!licensed && licenseKey) {
    const check = await verifyGumroadLicense(licenseKey).catch(() => ({ valid: false }));
    licensed = !!check.valid;
  }
  if (!licensed) {
    enforceIpAbuseRateLimit(identifier);
  }

  const cached = getCachedLookup(abuseIpdbKey, ip, maxAgeDays);
  if (cached) return buildIpAbuseResult(ip, version, maxAgeDays, cached.fields, { cached: true, fetchedAt: cached.fetchedAt });

  const fields = await fetchAbuseIpdbCheck(abuseIpdbKey, ip, maxAgeDays);
  setCachedLookup(abuseIpdbKey, ip, maxAgeDays, { fields, fetchedAt: new Date().toISOString() });
  return buildIpAbuseResult(ip, version, maxAgeDays, fields);
}

// ---------------------------------------------------------------------
// check_package (1.17.0) — see lib/packageCheck.mjs
// ---------------------------------------------------------------------
// Free, the usual 60/hour anonymous limit (a licence key or the operator's
// standing exempts it), counted on every call, cached answers included,
// after the input is validated. Lookups that do not complete never become
// an isError result: the response says which check did not complete and
// status is "unknown" (unless something flags it). The dispatchers log
// those to pg1_errors with fixed reasons (logPackageCheckFailures).

const PACKAGE_CHECK_RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const packageCheckRateLimitState = new Map();

function enforcePackageCheckRateLimit(identifier) {
  const now = Date.now();
  const key = identifier || 'unknown';
  const state = packageCheckRateLimitState.get(key);
  if (!state || (now - state.windowStart) >= PACKAGE_CHECK_RATE_LIMIT_WINDOW_MS) {
    packageCheckRateLimitState.set(key, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= PACKAGE_CHECK_RATE_LIMIT_MAX) {
    const retryAfterMin = Math.ceil((PACKAGE_CHECK_RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw new RateLimitedError(
      `check_package is limited to ${PACKAGE_CHECK_RATE_LIMIT_MAX} calls/hour per caller. Retry in about ${retryAfterMin} minute(s).`
    );
  }
  state.count += 1;
}

export async function handleCheckPackage(args, identifier, licenseKey, { licensed: callerLicensed = false } = {}) {
  // Validate first: a malformed call never reaches a registry or OSV, and
  // never uses up the caller's hourly budget.
  normalizePackageInput(args);
  let licensed = callerLicensed === true;
  if (!licensed && licenseKey) {
    const check = await verifyGumroadLicense(licenseKey).catch(() => ({ valid: false }));
    licensed = !!check.valid;
  }
  if (!licensed) enforcePackageCheckRateLimit(identifier);
  return checkPackage(args);
}

// One pg1_errors row per check_package lookup that did not complete, under
// the request's own request_id. Fixed reasons only, never the package.
export function logPackageCheckFailures(route, result, requestId, record = recordToolError) {
  for (const { reason: why, category } of packageCheckFailureReasons(result)) {
    record(`${route}:check_package`, null, why, category, requestId);
  }
}

// ---------------------------------------------------------------------
// Integration test fixtures (issue #215 part B) — see lib/fixtures.mjs
// ---------------------------------------------------------------------
// resolveTestFixture is called by the MCP and A2A dispatchers straight after
// the tool name is known and before any licence check, payment gate, rate
// limit, cache, upstream call or error logging, so a fixture call never
// touches any of them and is free for every caller. Responses are built with
// each tool's real result builders (same shape as a real response), then
// every checks[] source is relabelled "fixture" and test_fixture: true is
// added. UNKNOWN fixtures reproduce exactly what a real upstream failure
// looks like for that tool - including a JSON-RPC 503 or an isError tool
// result where that's what the real failure is - never a found:false.

const DAY_MS = 24 * 60 * 60 * 1000;

// Every fixture check's data_as_of equals its checked_at, including checks
// built by a tool's real result builder (which would otherwise carry that
// tool's own data_as_of, e.g. the phishing list sync time).
function asFixtureResult(result) {
  return {
    ...result,
    checks: result.checks.map((c) => ({ ...c, source: FIXTURE_CHECK_SOURCE, data_as_of: c.checked_at })),
    test_fixture: true
  };
}

function fixtureCheck(result) {
  const now = new Date().toISOString();
  return buildCheck(FIXTURE_CHECK_SOURCE, result, { checkedAt: now, dataAsOf: now });
}

function fixtureCveRecord(cveId, kind) {
  const kev = kind === 'FLAGGED';
  return {
    nvd: {
      description: 'PG1 integration test fixture - not a real vulnerability.',
      cvss_v3_score: kev ? 9.8 : 5.3,
      cvss_vector: kev ? 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' : 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N',
      severity: kev ? 'CRITICAL' : 'MEDIUM',
      published: FIXTURE_DATA_AS_OF,
      last_modified: FIXTURE_DATA_AS_OF
    },
    epss: kind === 'UNKNOWN' ? null : { score: kev ? 0.97 : 0.01, percentile: kev ? 0.99 : 0.2 },
    kev: kev ? { dateAdded: '2026-01-01', requiredAction: 'PG1 test fixture - no action required.', dueDate: '2026-01-22' } : null
  };
}

function fixtureCveChecks(kind) {
  const enrichment = kind === 'UNKNOWN' ? 'error' : 'ok';
  return [fixtureCheck('ok'), fixtureCheck(enrichment), fixtureCheck(enrichment)];
}

// `callerArgs` supplies the fields a real response echoes back from the
// caller's own input (the address exactly as submitted, the chain, the
// product version/only_kev filters); the fixture's own arguments supply the
// normalised lookup value, which is identical by construction.
function buildFixtureOutcome(fixture, callerArgs) {
  const { tool, kind, arguments: args } = fixture;
  const result = (r) => ({ type: 'result', result: r });

  switch (tool) {
    case 'check_wallet_sanctions': {
      if (kind === 'UNKNOWN') return { type: 'service_unavailable', mcpErrorCode: -32003, message: 'Sanctions data temporarily unavailable, please retry.' };
      const address = callerArgs.address;
      const base = { address, address_normalized: normalizeWalletAddress(address), source: SANCTIONS_SOURCE, list_last_synced: FIXTURE_DATA_AS_OF };
      if (kind === 'CLEAN') {
        return result(withResponseMeta({
          ...base, listed: false, matches: [],
          message: `Not on the OFAC SDN sanctions list as of ${FIXTURE_DATA_AS_OF}.`,
          disclaimer: SANCTIONS_DISCLAIMER
        }, { reasons: [], checks: [fixtureCheck('ok')] }));
      }
      return result(withResponseMeta({
        ...base, listed: true,
        matches: [{ sdn_name: 'PG1 TEST FIXTURE (not a real SDN entry)', currency: 'ETH', programs: ['PG1-TEST-FIXTURE'], sdn_uid: null }],
        disclaimer: SANCTIONS_DISCLAIMER
      }, { reasons: [reason('WALLET_SANCTIONED')], checks: [fixtureCheck('ok')] }));
    }

    case 'check_domain_age': {
      const domain = args.domain;
      if (kind === 'UNKNOWN') return result(domainNotFound(domain, 'RDAP lookup timed out after 5 seconds.', 'timeout'));
      const nowMs = Date.now();
      const registrationDate = kind === 'FLAGGED'
        ? fixtureDaysAgoMidnightUtc(FIXTURE_DOMAIN_FLAGGED_AGE_DAYS, nowMs)
        : FIXTURE_DOMAIN_CLEAN_REGISTERED;
      const ageDays = Math.floor((nowMs - new Date(registrationDate).getTime()) / DAY_MS);
      const newlyRegistered = ageDays < 30;
      return result(withResponseMeta({
        found: true,
        available: true,
        domain,
        registration_date: registrationDate,
        age_days: ageDays,
        expiration_date: '2099-01-01T00:00:00.000Z',
        registrar: 'PG1 Test Fixture Registrar',
        newly_registered: newlyRegistered,
        note: newlyRegistered
          ? `This domain was registered ${ageDays} day(s) ago — a common phishing signal, not proof of malicious intent.`
          : null,
        source: 'RDAP (rdap.pg1-test.invalid)'
      }, {
        reasons: newlyRegistered ? [reason('DOMAIN_NEWLY_REGISTERED_30D')] : [],
        checks: [fixtureCheck('ok')]
      }));
    }

    case 'check_hostname_reputation': {
      if (kind === 'UNKNOWN') return { type: 'service_unavailable', mcpErrorCode: -32003, message: phishingDataUnavailableError('temporarily unavailable').message };
      const hostname = args.hostname;
      const r = kind === 'FLAGGED'
        ? buildHostnameResult(hostname, 'listed', [{ name: PHISHING_SOURCE_NAME, url: PHISHING_SOURCE_URL, match_type: 'exact' }], null, FIXTURE_DATA_AS_OF)
        : kind === 'LOOKALIKE'
          ? buildHostnameResult(hostname, 'lookalike', [], FIXTURE_LOOKALIKE_OF, FIXTURE_DATA_AS_OF)
          : buildHostnameResult(hostname, 'not_listed', [], null, FIXTURE_DATA_AS_OF);
      return result(r);
    }

    case 'check_wallet_age': {
      if (kind === 'UNKNOWN') {
        return { type: 'tool_error', code: 'upstream_unavailable', message: `Wallet age lookup timed out after ${walletAgeEffectiveTimeoutMs()}ms.`, checks: [fixtureCheck('timeout')] };
      }
      const address = args.address.trim().toLowerCase();
      const chain = normalizeWalletAgeChain(callerArgs.chain);
      // Fixtures never consult chain data, so the delegation check is a
      // fixed, completed answer: delegated only for the DELEGATED fixture
      // (which, like a real delegated wallet, has code, so is_contract true).
      const delegated = kind === 'DELEGATED';
      const delegation = delegated
        ? { delegated: true, delegate_address: FIXTURE_DELEGATE_ADDRESS, checkResult: 'ok' }
        : { delegated: false, delegate_address: null, checkResult: 'ok' };
      const r = kind === 'FLAGGED'
        ? buildWalletAgeNotFoundResult(address, chain, false, false, false, delegation)
        : buildWalletAgeFoundResult(address, chain, { first_seen: '2023-09-01T00:00:00.000Z', first_seen_block: 1000000, first_direction: 'in', is_contract: delegated }, false, false, delegation);
      return result(r);
    }

    case 'check_ip_abuse': {
      // Synthetic data only: no key needed, AbuseIPDB never contacted, and
      // the attribution says the data is not AbuseIPDB's.
      if (kind === 'UNKNOWN') {
        return { type: 'tool_error', code: 'upstream_unavailable', message: `AbuseIPDB lookup timed out after ${ABUSEIPDB_TIMEOUT_MS}ms.`, checks: [fixtureCheck('timeout')] };
      }
      const days = callerArgs.max_age_in_days ?? MAX_AGE_DAYS_DEFAULT;
      const fields = kind === 'FLAGGED'
        ? { abuse_confidence_score: 100, total_reports: 42, distinct_reporters: 17, last_reported_at: FIXTURE_DATA_AS_OF, country_code: 'ZZ', usage_type: 'PG1 test fixture', isp: 'PG1 Test Fixture ISP', domain: 'pg1-test.invalid', is_tor: false, is_whitelisted: false }
        : { abuse_confidence_score: 0, total_reports: 0, distinct_reporters: 0, last_reported_at: null, country_code: 'ZZ', usage_type: 'PG1 test fixture', isp: 'PG1 Test Fixture ISP', domain: 'pg1-test.invalid', is_tor: false, is_whitelisted: false };
      return result(buildIpAbuseResult(args.ip, 4, days, fields, { attributionText: 'PG1 test fixture: synthetic data, not from AbuseIPDB' }));
    }

    case 'check_package': {
      // Synthetic answers built by the real result builder; no registry or
      // OSV request is made. The names start with "_", which neither npm
      // nor PyPI accepts, so none can ever be a real package.
      // The same three names work for both ecosystems; the response echoes
      // the caller's ecosystem, name and version.
      const input = { ecosystem: String(callerArgs.ecosystem).trim().toLowerCase(), name: callerArgs.name.trim(), lookupName: args.name, version: typeof callerArgs.version === 'string' && callerArgs.version.trim() ? callerArgs.version.trim() : null };
      const now = new Date().toISOString();
      const nowMs = Date.now();
      const version = input.version || '1.0.0';
      if (kind === 'MISSING') {
        return result(buildPackageResult(input, { registry: { result: 'ok', data: { exists: false }, fetchedAt: now, cached: false }, osv: { result: 'skipped' }, osvScope: 'version', lookalike: null, nowMs, attributionText: 'PG1 test fixture: synthetic data, not from any registry or advisory database' }));
      }
      const firstPublished = kind === 'FLAGGED' ? fixtureDaysAgoMidnightUtc(FIXTURE_PACKAGE_FLAGGED_AGE_DAYS, nowMs) : FIXTURE_DATA_AS_OF;
      const data = {
        exists: true,
        canonical_name: input.lookupName,
        versions: [version],
        latest_version: version,
        first_published: firstPublished,
        latest_published: firstPublished,
        deprecated: input.ecosystem === 'npm' ? {} : null,
        install_scripts: input.ecosystem === 'npm' ? {} : null
      };
      const registry = { result: 'ok', data, fetchedAt: now, cached: false };
      const osv = kind === 'UNKNOWN'
        ? { result: 'timeout' }
        : { result: 'ok', malicious: kind === 'FLAGGED' ? [FIXTURE_PACKAGE_MALICIOUS_REPORT] : [], vulnerabilities: [], omitted: 0, fetchedAt: now, cached: false };
      return result(buildPackageResult(input, { registry, osv, osvScope: 'version', lookalike: null, nowMs, attributionText: 'PG1 test fixture: synthetic data, not from any registry or advisory database' }));
    }

    case 'get_ioc_context':
    case 'get_ioc_batch': {
      const values = tool === 'get_ioc_context' ? [args.value.trim()] : args.values.map((v) => v.trim());
      if (kind === 'UNKNOWN') {
        return { type: 'service_unavailable', mcpErrorCode: tool === 'get_ioc_context' ? -32603 : -32003, message: 'Threat data temporarily unavailable, please retry.' };
      }
      // MIXED: each value answers as its own fixture (the FLAGGED value found,
      // the CLEAN one not).
      const foundFor = (value) => (kind === 'MIXED' ? value === FIXTURE_VALUES.ipv6.FLAGGED : kind !== 'CLEAN');
      const lookups = values.map((value) => (!foundFor(value) ? { indicator: value, found: false } : {
        indicator: value,
        found: true,
        indicator_type: value.includes(':') ? 'IPv6' : detectIndicatorType(value),
        provenance: {
          sources: ['pg1-test-fixture'],
          observation_count: 1,
          confidence_score: 90,
          malware_families: ['PG1-Test-Fixture'],
          tags: ['test-fixture'],
          first_seen: FIXTURE_DATA_AS_OF,
          last_seen: FIXTURE_DATA_AS_OF
        }
      }));
      if (tool === 'get_ioc_context') return result(withIocResponseMeta(lookups[0]));
      const totalFound = lookups.filter((l) => l.found).length;
      return result(withResponseMeta({ total_requested: values.length, total_found: totalFound, results: lookups }, {
        reasons: totalFound > 0 ? [reason('IOC_FOUND_IN_THREAT_FEED', `${totalFound} of ${values.length} submitted indicators have a matching record in the threat indicator feed.`)] : [],
        checks: [fixtureCheck('ok')]
      }));
    }

    case 'get_cve_details': {
      const cveId = args.cve_id.toUpperCase();
      const rec = fixtureCveRecord(cveId, kind);
      return result(withResponseMeta({
        cve_id: cveId,
        nvd: rec.nvd,
        epss: rec.epss,
        cisa_kev: {
          is_known_exploited: !!rec.kev,
          date_added: rec.kev ? rec.kev.dateAdded : null,
          required_action: rec.kev ? rec.kev.requiredAction : null,
          due_date: rec.kev ? rec.kev.dueDate : null
        }
      }, { reasons: rec.kev ? [reason('CVE_KNOWN_EXPLOITED_KEV')] : [], checks: fixtureCveChecks(kind) }));
    }

    case 'get_cve_batch': {
      const results = args.cve_ids.map((raw) => {
        const cveId = raw.toUpperCase();
        // MIXED: each id answers as its own fixture.
        const rec = fixtureCveRecord(cveId, kind === 'MIXED' ? (cveId === FIXTURE_VALUES.cve.FLAGGED ? 'FLAGGED' : 'CLEAN') : kind);
        const { last_modified: _lastModified, ...nvd } = rec.nvd;
        return { cve_id: cveId, found: true, nvd, epss: rec.epss, cisa_kev: { is_known_exploited: !!rec.kev, due_date: rec.kev ? rec.kev.dueDate : null } };
      });
      const anyKev = results.some((r) => r.cisa_kev.is_known_exploited);
      return result(withResponseMeta({ total_requested: results.length, total_found: results.length, results }, {
        reasons: anyKev ? [reason('CVE_KNOWN_EXPLOITED_KEV')] : [],
        checks: fixtureCveChecks(kind)
      }));
    }

    case 'get_cve_by_product': {
      const { vendor, product } = args;
      const version = callerArgs.version || null;
      if (kind === 'CLEAN') {
        return result(withResponseMeta({ vendor, product, version, total_found: 0, cves: [] }, { reasons: [], checks: [fixtureCheck('ok')] }));
      }
      const cveId = FIXTURE_VALUES.cve[kind];
      const rec = fixtureCveRecord(cveId, kind);
      const cves = [{
        cve_id: cveId,
        description: rec.nvd.description,
        published: rec.nvd.published,
        cvss: { version: '3.1', score: rec.nvd.cvss_v3_score, severity: rec.nvd.severity },
        epss: rec.epss,
        is_known_exploited: !!rec.kev,
        kev_due_date: rec.kev ? rec.kev.dueDate : null
      }];
      const filtered = callerArgs.only_kev ? cves.filter((c) => c.is_known_exploited) : cves;
      const anyKev = filtered.some((c) => c.is_known_exploited);
      return result(withResponseMeta({ vendor, product, version, total_found: filtered.length, cves: filtered }, {
        reasons: anyKev ? [reason('CVE_KNOWN_EXPLOITED_KEV')] : [],
        checks: fixtureCveChecks(kind)
      }));
    }

    default:
      return null;
  }
}

// Returns null when (toolName, args) is not an exact fixture match.
// Otherwise one of:
//   { type: 'result', result }                       - a normal tool result
//   { type: 'tool_error', code, message, checks }    - an isError tool result
//   { type: 'service_unavailable', mcpErrorCode, message } - a JSON-RPC 503
// A 'result' already carries test_fixture: true; the dispatchers add it to
// the other two shapes in the protocol-appropriate place.
export function resolveTestFixture(toolName, args) {
  const fixture = matchFixture(toolName, args);
  if (!fixture) return null;
  const outcome = buildFixtureOutcome(fixture, args || {});
  if (outcome.type === 'result') outcome.result = asFixtureResult(outcome.result);
  return outcome;
}

const STRUCTURED_CONTENT_TOOLS = new Set(['check_wallet_sanctions', 'check_domain_age', 'check_hostname_reputation', 'check_wallet_age', 'check_ip_abuse', 'check_package', 'check_agent_message', 'check_repo_trap', 'check_swap_intent', 'check_crypto_usage']);

function sendMcpFixtureResponse(res, toolName, outcome, requestId, pg1RequestId) {
  if (outcome.type === 'service_unavailable') {
    return res.status(503).json({ jsonrpc: '2.0', error: { code: outcome.mcpErrorCode, message: outcome.message, data: { test_fixture: true, request_id: pg1RequestId } }, id: requestId });
  }
  if (outcome.type === 'tool_error') {
    return res.status(200).json({
      jsonrpc: '2.0',
      result: {
        content: [{ type: 'text', text: JSON.stringify({ error: true, code: outcome.code, message: outcome.message, ...errorResponseMeta(outcome.checks, pg1RequestId), test_fixture: true }, null, 2) }],
        isError: true
      },
      id: requestId
    });
  }
  const toolResult = outcome.result;
  toolResult.request_id = pg1RequestId;
  const result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
  if (STRUCTURED_CONTENT_TOOLS.has(toolName)) result.structuredContent = toolResult;
  return res.status(200).json({ jsonrpc: '2.0', result, id: requestId });
}

// ---------------------------------------------------------------------
// AUTHORIZATION
// ---------------------------------------------------------------------
// verifyGumroadLicense lives in lib/paymentGate.mjs, shared with
// api/chat.mjs and api/ioc/context.js so all Gumroad verify call sites
// behave identically (increment_uses_count=false, subscription-lapse
// checks, 10min success cache, 2s timeout with cache fallback).

const X402_PAY_TO = (process.env.X402_PAY_TO_ADDRESS || '').trim();
// X402_NETWORK, X402_SCHEME and X402_PRICE live in lib/x402Config.mjs.
// The resource every paid MCP tool's 402 names. The STIX feed tool is free
// while PG1_FEED_PAID is off, so this describes the tools that are paid.
const X402_RESOURCE_DESCRIPTION = 'PG1 Threat Intelligence MCP server: paid tools, 0.01 USD per call - CVE enrichment from NIST NVD and the CISA Known Exploited Vulnerabilities catalog, MITRE ATT&CK threat actor profiles, and lookups that find a record in PG1\'s licensed data (currently CVE identifiers from NVD only).';
const X402_RESOURCE_MIME_TYPE = 'application/json';

// Facilitator client factory, overridable only by tests (see
// __setX402FacilitatorForTests below) so the x402 v2 payment path can be
// exercised against a fake facilitator instead of real CDP credentials.
let x402FacilitatorFactory = createCdpFacilitatorClient;
let x402Server = null;
let x402SetupAttempted = false;
let x402InitPromise = null;
let x402Initialized = false;

if (!X402_PAY_TO) {
  console.warn('[X402] X402_PAY_TO_ADDRESS not set — x402 payment path disabled on this deployment.');
}

// Lazily builds (and memoizes) the x402ResourceServer used to drive the v2
// payment flow directly — verify/settle are invoked as plain method calls
// (see runX402Gate below) rather than through the Express-style
// paymentMiddleware, so a tools/call result can be shaped as a normal
// JSON-RPC MCP result (isError/structuredContent/content) instead of a raw
// HTTP 402, per the x402 v2 MCP transport spec.
function getX402Server() {
  if (!X402_PAY_TO) return null;
  if (!x402SetupAttempted) {
    x402SetupAttempted = true;
    try {
      const facilitatorClient = x402FacilitatorFactory();
      x402Server = new x402ResourceServer(facilitatorClient).register(X402_NETWORK, new ExactEvmScheme());
    } catch (e) {
      console.error('[X402] Setup failed, payment path disabled:', e.message);
      x402Server = null;
    }
  }
  return x402Server;
}

function ensureX402Initialized() {
  const server = getX402Server();
  if (!server) return Promise.resolve(false);
  if (x402Initialized) return Promise.resolve(true);
  if (!x402InitPromise) {
    x402InitPromise = Promise.race([
      server.initialize(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('facilitator init timeout')), 8000))
    ]).then(() => { x402Initialized = true; return true; })
      .catch((err) => { console.error('[X402] init failed:', err.message); x402InitPromise = null; return false; });
  }
  return x402InitPromise;
}

// Test-only seam: substitutes the facilitator client so the x402 v2 payment
// path (verify/settle) can be exercised without real CDP credentials, JWT
// signing, or network access. Never called outside tests/mcp-x402-v2.test.mjs.
export function __setX402FacilitatorForTests(facilitatorClientFactory) {
  x402FacilitatorFactory = facilitatorClientFactory || createCdpFacilitatorClient;
  x402Server = null;
  x402SetupAttempted = false;
  x402Initialized = false;
  x402InitPromise = null;
}

function ensureExpressCompat(req) {
  if (typeof req.header !== 'function') {
    req.header = req.get = (name) => {
      const v = req.headers[String(name).toLowerCase()];
      return Array.isArray(v) ? v[0] : v;
    };
  }
  if (req.path === undefined) req.path = (req.url || '/').split('?')[0];
  if (req.originalUrl === undefined) req.originalUrl = req.url;
  if (req.protocol === undefined) {
    const fp = req.headers['x-forwarded-proto'];
    req.protocol = (Array.isArray(fp) ? fp[0] : fp) || 'https';
  }
}

function buildX402ResourceInfo(req) {
  ensureExpressCompat(req);
  return {
    // 1.27.0: without the query string, so a GET's arguments (a wallet, a
    // domain) never reach the payment request or a Bazaar listing.
    url: `${req.protocol}://${req.headers.host || ''}${String(req.originalUrl).split('?')[0]}`,
    description: X402_RESOURCE_DESCRIPTION,
    mimeType: X402_RESOURCE_MIME_TYPE
  };
}

// Used when the real x402ResourceServer isn't available at all (deployment
// misconfigured, or the facilitator is unreachable) — keeps the same v2
// PaymentRequired shape (x402Version, resource, accepts, error) that a
// caller gets from a real facilitator, just with an empty accepts list.
function buildFallbackPaymentRequired(resourceInfo, error) {
  return { x402Version: X402_VERSION, error, resource: resourceInfo, accepts: [] };
}

// Drives the x402 v2 payment flow directly against x402ResourceServer:
// build requirements, read a payment payload from params._meta["x402/payment"]
// (preferred) or the PAYMENT-SIGNATURE/X-Payment header, match it against
// accepts, and verify via the facilitator. Never runs the tool or settles —
// callers run the tool first and invoke the returned `settle` function only
// on tool success, per the x402 v2 MCP transport spec.
// Tests swap in a verified-payment stand-in (__setX402GateForTests).
let x402GateOverride = null;
export function __setX402GateForTests(fn) {
  x402GateOverride = fn || null;
}

async function runX402Gate(req, params, { price = X402_PRICE, description = null, extensions } = {}) {
  if (x402GateOverride) return x402GateOverride(req, params, { price, description, extensions });
  const resourceInfo = buildX402ResourceInfo(req);
  if (description) resourceInfo.description = String(description).slice(0, 200);
  const server = getX402Server();
  if (!server) {
    return { authorized: false, paymentRequired: buildFallbackPaymentRequired(resourceInfo, 'x402 payment path is not configured on this deployment. Use a PG1 license key (X-API-KEY header) instead: ' + PRICING_URL + '.') };
  }
  const ready = await ensureX402Initialized();
  if (!ready) {
    return { authorized: false, paymentRequired: buildFallbackPaymentRequired(resourceInfo, 'x402 payment path temporarily unavailable. Retry, or use a PG1 license key (X-API-KEY header): ' + PRICING_URL + '.') };
  }

  let requirements;
  try {
    requirements = await server.buildPaymentRequirements({ scheme: X402_SCHEME, price, network: X402_NETWORK, payTo: X402_PAY_TO });
  } catch (e) {
    return { authorized: false, paymentRequired: buildFallbackPaymentRequired(resourceInfo, 'x402 payment path misconfigured: ' + e.message) };
  }

  const metaPayment = params?._meta?.['x402/payment'];
  let paymentPayload = null;
  if (metaPayment && typeof metaPayment === 'object') {
    paymentPayload = metaPayment;
  } else {
    const rawHeader = req.headers['payment-signature'] || req.headers['x-payment'];
    if (rawHeader) {
      try {
        paymentPayload = decodePaymentSignatureHeader(String(rawHeader));
      } catch (e) {
        const paymentRequired = await server.createPaymentRequiredResponse(requirements, resourceInfo, 'Malformed payment signature.', extensions);
        return { authorized: false, paymentRequired };
      }
    }
  }

  if (!paymentPayload) {
    const paymentRequired = await server.createPaymentRequiredResponse(requirements, resourceInfo, 'Payment required', extensions);
    return { authorized: false, paymentRequired };
  }

  const matchingRequirements = server.findMatchingRequirements(requirements, paymentPayload);
  if (!matchingRequirements) {
    const paymentRequired = await server.createPaymentRequiredResponse(requirements, resourceInfo, 'No matching payment requirements', extensions, undefined, paymentPayload);
    return { authorized: false, paymentRequired };
  }

  let verifyResult;
  try {
    verifyResult = await server.verifyPayment(paymentPayload, matchingRequirements);
  } catch (e) {
    const paymentRequired = await server.createPaymentRequiredResponse(requirements, resourceInfo, 'Payment verification failed: ' + e.message, extensions, undefined, paymentPayload);
    return { authorized: false, paymentRequired };
  }
  if (!verifyResult.isValid) {
    const paymentRequired = await server.createPaymentRequiredResponse(requirements, resourceInfo, verifyResult.invalidReason || 'Payment verification failed', extensions, undefined, paymentPayload);
    return { authorized: false, paymentRequired };
  }

  return {
    authorized: true,
    payer: payerOfPayment(paymentPayload),
    settle: () => server.settlePayment(paymentPayload, matchingRequirements),
    settlementFailurePaymentRequired: (message) => server.createPaymentRequiredResponse(requirements, resourceInfo, message, extensions, undefined, paymentPayload)
  };
}

// P11: the screening every x402 payer gets (lib/screening.mjs).
export function screenPaymentPayer(wallet, context) {
  let creds = {};
  try { creds = getSupabaseCreds(); } catch (e) { creds = {}; }
  return screenPayer(wallet, { ...creds, notify: notifyOperator, context });
}

// The paying wallet of an x402 v2 "exact" PaymentPayload: the EIP-3009
// authorization's from (EVM) or the payload's own payer field. Lowercased;
// null when absent. Used for the A2A job limits and sanctions screening;
// stored only as a salted hash.
export function payerOfPayment(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const inner = p.payload && typeof p.payload === 'object' ? p.payload : {};
  const from = (inner.authorization && inner.authorization.from) || inner.from || p.payer || null;
  return typeof from === 'string' && /^0x[0-9a-fA-F]{40}$/.test(from) ? from.toLowerCase() : (typeof from === 'string' && from.length >= 26 && from.length <= 64 ? from : null);
}

// A2A jobs (lib/a2aJobs): the same x402 gate at the job's own price. The
// payment is verified here and settled only by the caller, when the job is
// accepted to run.
// The x402 price of one paid tool call: preflight_check has its own
// (lib/preflight.mjs PREFLIGHT_PRICE); every other paid tool X402_PRICE.
export function x402PriceForTool(toolName) {
  return toolName === PREFLIGHT_TOOL ? PREFLIGHT_PRICE : X402_PRICE;
}

export async function runPricedX402Gate(req, { payment, priceUsd, description }) {
  const price = `$${Number(priceUsd).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')}`;
  return runX402Gate(req, payment ? { _meta: { 'x402/payment': payment } } : undefined, { price, description });
}

// Shared by the get_ioc_context and get_ioc_batch special cases, and by
// every other paid tool: runs the full license -> free tier -> x402 gate.
// Returns { authorized: true, settle? } when the caller may proceed (settle,
// if present, MUST be invoked after the tool succeeds, never before), or
// { authorized: false, handled: true } when a response has already been
// written directly (licence-key failures — see below — are unchanged), or
// { authorized: false, paymentRequired } when the caller should send the x402
// v2 MCP payment-required tool result (HTTP 200, isError: true).
//
// FIX (1.9.1): free tier used to be checked regardless of whether a
// payment header was present, so a real payer with free-tier quota
// remaining got silently served for free — their payment was captured
// but never verified. Free tier now only runs when there's NO payment
// offered at all (header or _meta); if one is present, x402 verification
// runs first, always.
//
// 1.9.2 made the free tier opt-in ("x-free-tier: 1") so discovery
// crawlers probing without credentials would see the payment challenge.
// Phase 2 reverses that: almost no client sends the header, so callers went
// straight to the 402 and the free tier was never used. It is automatic
// again, and a crawler that wants the challenge sends "X-Free-Tier: 0"
// (lib/freeTier.mjs).
// The transport-neutral half of the gate, shared by /api/mcp (runPaymentGate
// below) and /api/a2a: licence key, then the automatic free tier, then x402.
// Writes nothing. `endpoint` labels the settlement log line only; the free
// tier is one 5/day counter per caller (lib/freeTier.mjs free_tier_usage),
// whichever of /api/mcp, /api/ioc or /api/a2a spends it. `payment` is an
// x402 v2 PaymentPayload the transport already extracted (MCP
// params._meta["x402/payment"], A2A message metadata "x402.payment.payload");
// otherwise the PAYMENT-SIGNATURE / X-Payment header is read.
// Returns one of:
//   { authorized: true }                              valid licence key
//   { authorized: true, consumeFreeTier }             free tier granted
//   { authorized: true, settle, ... }                 x402 payment verified
//   { authorized: false, licenseUnavailable: true }   Gumroad unreachable
//   { authorized: false, licenseError }               licence key rejected
//   { authorized: false, paymentRequired, freeLimitReached? }
// `price` (optional) is the x402 price for this call (x402PriceForTool);
// it only sets the amount of the x402 challenge, never who is authorized.
// `extensions` (1.27.0): x402 extensions declared on the payment request,
// such as the Bazaar discovery details (lib/bazaarDiscovery.mjs). They only
// change what an unpaid caller is shown; who pays is unchanged.
// `description` (1.27.0): the payment request's resource description for a
// tool that has its own (preflight_check, hosting_advisor); likewise display
// only.
export async function resolvePaidAccess(req, { licenseKey, identifier, payment, endpoint = '/api/mcp', price, extensions, description } = {}) {
  // A PG1 free key (lib/apiKeys.mjs) is for the metered checks only: on the
  // paid tools it is treated as no key, so its holder keeps the 5/day free
  // tier and the x402 path exactly as without one.
  if (licenseKey && !isPg1Key(licenseKey)) {
    const check = await verifyGumroadLicense(licenseKey);
    if (check.valid) return { authorized: true };
    if (check.reason === 'verification_unavailable') return { authorized: false, licenseUnavailable: true };
    return { authorized: false, licenseError: check.error };
  }

  const rawPayment = payment || req.headers['x-payment'] || req.headers['payment-signature'];
  // The free tier is automatic (lib/freeTier.mjs): it runs before any
  // payment challenge unless the caller pays, sends X-Free-Tier: 0 or is a
  // scanner by its User-Agent.
  const wantsFreeTier = freeTierWanted(req.headers);
  // Set when today's free quota is used up, so the payment challenge is
  // recorded as free_limit_reached.
  let freeLimitReached = false;

  if (!rawPayment && wantsFreeTier) {
    try {
      const { supUrl, supKey } = getSupabaseCreds();
      const freeTierAvailability = await checkFreeTierAvailable(supUrl, supKey, identifier);
      if (freeTierAvailability.allowed) {
        // Deferred like x402's settle(): the caller must invoke this only
        // after the gated tool call actually succeeds, so a failed lookup
        // doesn't burn one of the 5/day for nothing.
        return {
          authorized: true,
          freeTierRemaining: freeTierAvailability.remaining,
          consumeFreeTier: async () => {
            await consumeFreeTier(supUrl, supKey, identifier, freeTierAvailability);
            logSettlementOutcome(endpoint, 'free_tier', identifier, 'remaining=' + freeTierAvailability.remaining);
          }
        };
      }
      freeLimitReached = freeTierAvailability.reason === 'limit_exceeded';
    } catch (e) {}
  }

  const gateOptions = price || extensions || description ? { ...(price ? { price } : {}), ...(extensions ? { extensions } : {}), ...(description ? { description } : {}) } : undefined;
  const x402Gate = await runX402Gate(req, payment ? { _meta: { 'x402/payment': payment } } : undefined, gateOptions);
  // P11: a verified payment's wallet is screened before anything is served
  // or settled. A match is refused outright (no 402 to retry); screening
  // that cannot run refuses for now (fail closed).
  if (x402Gate.authorized && x402Gate.settle) {
    const screened = await screenPaymentPayer(x402Gate.payer, `per-call ${endpoint}`);
    if (!screened.allowed) return { authorized: false, payerRefused: screened.refused, screeningUnavailable: screened.unavailable, message: screened.message };
  }
  return freeLimitReached && !x402Gate.authorized ? { ...x402Gate, freeLimitReached: true, freeTierRemaining: 0 } : x402Gate;
}

async function runPaymentGate(req, res, requestId, licenseKey, mcpRequestIdentifier, params, toolName, pg1RequestId) {
  const metaPayment = params?._meta?.['x402/payment'];
  const gate = await resolvePaidAccess(req, {
    licenseKey,
    identifier: mcpRequestIdentifier,
    // Any _meta payment, even a malformed one, means "paying, not free tier";
    // runX402Gate only reads an object one.
    payment: metaPayment || undefined,
    endpoint: '/api/mcp',
    price: x402PriceForTool(toolName),
    // 1.27.0: Bazaar discovery details on the payment request for the tools
    // that have them (preflight_check, hosting_advisor); none for the rest.
    extensions: mcpDiscoveryExtensions(toolName),
    description: bazaarResourceDescription(toolName)
  });
  if (gate.licenseUnavailable) {
    res.setHeader('Retry-After', '5');
    recordToolError(`/api/mcp:${toolName}`, 503, `${toolName}_license_verification_unavailable`, 'upstream', pg1RequestId);
    res.status(503).json({ jsonrpc: '2.0', error: { code: -32003, message: 'License verification temporarily unavailable, please retry.', data: { request_id: pg1RequestId } }, id: requestId });
    return { authorized: false, handled: true };
  }
  if (gate.licenseError) {
    res.status(402).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Payment Required: ' + gate.licenseError, data: { request_id: pg1RequestId } }, id: requestId });
    return { authorized: false, handled: true };
  }
  if (gate.payerRefused || gate.screeningUnavailable) {
    if (gate.screeningUnavailable) res.setHeader('Retry-After', '60');
    res.status(200).json({ jsonrpc: '2.0', result: { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: gate.message, code: gate.payerRefused ? 'payer_refused' : 'screening_unavailable', request_id: pg1RequestId }) }] }, id: requestId });
    return { authorized: false, handled: true, payerRefused: gate.payerRefused };
  }
  if (gate.freeTierRemaining !== undefined) setFreeTierHeaders(res, gate.freeTierRemaining);
  return gate;
}

// Writes the x402 v2 MCP payment-required tool result: HTTP 200 (never 402)
// with isError: true, structuredContent set to the PaymentRequired object,
// and content[0].text carrying the same object as JSON text — per the x402
// v2 MCP transport spec. Also sends PAYMENT-REQUIRED for backward
// compatibility with clients that only read the header.
function sendPaymentRequiredResult(res, requestId, paymentRequired, pg1RequestId) {
  res.setHeader('PAYMENT-REQUIRED', encodePaymentRequiredHeader(paymentRequired));
  return res.status(200).json({
    jsonrpc: '2.0',
    result: {
      isError: true,
      structuredContent: paymentRequired,
      content: [{ type: 'text', text: JSON.stringify(paymentRequired) }]
    },
    id: requestId
  });
}

// Pay per check (lib/plans.mjs): the payment challenge for a metered check
// carries the /keys and /pricing links, in its error text and in a
// "pg1-plans" extension.
export function payPerCheckDescription(toolName) {
  return `PG1 ${toolName}: pay per check, 0.002 USD. Free daily checks: ${KEYS_URL}; plans: ${PRICING_URL}`;
}
export function withPlanLinks(paymentRequired, meterErr = null) {
  const pr = paymentRequired && typeof paymentRequired === 'object' ? { ...paymentRequired } : {};
  const base = meterErr && meterErr.message ? meterErr.message : `Pay per check: 0.002 USD in USDC on Base. Or get 500 free checks a day with a key at ${KEYS_URL}; plans at ${PRICING_URL}.`;
  // A verification failure ("No matching payment requirements") is kept in
  // front; a plain "Payment required" or a fallback pointing to a licence key
  // (x402 not configured or unavailable, see runX402Gate) is not.
  const prior = !meterErr && typeof pr.error === 'string' && pr.error && !/^payment required$|\blicen[cs]e key\b/i.test(pr.error) ? `${pr.error.replace(/\.$/, '')}. ` : '';
  pr.error = prior + base;
  pr.extensions = { ...(pr.extensions || {}), 'pg1-plans': { ...limitLinks(), pay_per_check_usd: PAY_PER_CHECK_USD, ...(meterErr && meterErr.meter ? { plan: meterErr.meter.plan, quota: meterErr.meter.quota, resets_at: meterErr.meter.resets_at } : {}) } };
  return pr;
}
function setHeaders(res, headers) {
  for (const [k, v] of Object.entries(headers || {})) {
    try { res.setHeader(k, v); } catch (e) { /* headers already sent */ }
  }
}

// Settles a verified x402 payment after the tool has already run
// successfully. On success, sets the PAYMENT-RESPONSE header (unchanged
// behaviour) and returns the settlement object to attach to
// result._meta["x402/payment-response"]. On failure, writes the same
// payment-required tool result as an unpaid call and returns null so the
// caller does not also send its own response.
//
// Each settle attempt also records a 'settlement' telemetry row (latency is
// the facilitator settle call only; a settled row carries the price in USD
// as amount_usd, for /usage revenue) and marks the surrounding tool call's
// telemetry as settlement_failed on failure - both fire-and-forget (the
// write is kept alive past the response by waitUntil in lib/telemetry.mjs).
async function settleAndRespondOnFailure(res, requestId, gate, pg1RequestId, callTelemetry, priceUsd = x402PriceUsd(X402_PRICE)) {
  let settleResult;
  const settleStartedAt = Date.now();
  const recordSettlement = (status) => {
    if (callTelemetry && status !== 'settled') callTelemetry.status = 'settlement_failed';
    recordTelemetry({ eventType: 'settlement', endpoint: '/api/mcp', toolName: callTelemetry?.toolName, paymentType: 'x402', status, latencyMs: Date.now() - settleStartedAt, callerHash: callTelemetry?.callerHash, countryCode: callTelemetry?.countryCode, callerKind: callTelemetry?.callerKind, plan: callTelemetry?.plan, amountUsd: status === 'settled' ? priceUsd : null });
  };
  try {
    settleResult = await gate.settle();
  } catch (e) {
    recordSettlement('error');
    const paymentRequired = await gate.settlementFailurePaymentRequired('Settlement failed: ' + e.message);
    sendPaymentRequiredResult(res, requestId, paymentRequired, pg1RequestId);
    return null;
  }
  recordSettlement(settleResult.success ? 'settled' : 'failed');
  if (!settleResult.success) {
    const paymentRequired = await gate.settlementFailurePaymentRequired(settleResult.errorMessage || settleResult.errorReason || 'Settlement failed');
    sendPaymentRequiredResult(res, requestId, paymentRequired, pg1RequestId);
    return null;
  }
  res.setHeader('PAYMENT-RESPONSE', encodePaymentResponseHeader(settleResult));
  return settleResult;
}

// Options every paid tool handler gets (the CVE tools read includeEpss;
// the rest ignore it). Read per call, so the switch needs no redeploy.
export function paidResponseOptions(env = process.env) {
  return { includeEpss: isEpssPaidEnabled(env) };
}

export const STANDARD_TOOL_HANDLERS = {
  // P8: one paid call that runs every relevant check (lib/preflight.mjs).
  [PREFLIGHT_TOOL]: (args) => runPreflight(args, { runTool: internalRunTool }),
  // P10: the curated dataset from storage, or the bundled seed.
  [HOSTING_TOOL]: async (args) => {
    let creds = {};
    try { creds = getSupabaseCreds(); } catch (e) { creds = {}; }
    const data = await loadHostingData(creds);
    return hostingAdvice(args, { data, dataSource: data.source });
  },
  get_threat_indicators: handleThreatIndicators,
  get_cve_details: handleCveDetails,
  get_cve_batch: handleCveBatch,
  get_threat_actor_profile: handleThreatActorProfile,
  get_cve_by_product: handleCveByProduct
};

// get_ioc_context and get_ioc_batch are handled as special cases in
// tools/call (see below) because their payment gate depends on the
// lookup result — not applied uniformly before the tool runs, like every
// other STANDARD_TOOL_HANDLERS entry.

const FREE_TOOLS = new Set([...FREE_MCP_TOOLS, ...EDGE_FREE_TOOLS]);

// One entry point per read-only tool, used by tools/call for the free tools
// below and by the chat's tool loop (lib/chatTools.mjs) for every read-only
// tool, so a check asked for in chat runs the exact handler an MCP client
// gets - never an HTTP round trip to this endpoint. `ctx.licensed` is the
// operator's standing (lib/chatTools.mjs): it exempts the 60/hour anonymous
// rate limit the same way a valid Gumroad key does; upstream timeouts and
// caches inside each handler apply to everyone. The two write tools
// (subscribe_alerts, submit_indicator) and the paid feed are deliberately
// not here: nothing the chat can reach writes, pays or changes state.
export const READ_ONLY_TOOL_RUNNERS = Object.freeze({
  get_usage_status: (args, ctx) => handleUsageStatus(args, ctx.identifier),
  check_wallet_sanctions: (args) => handleCheckWalletSanctions(args),
  check_domain_age: (args, ctx) => handleCheckDomainAge(args, ctx.identifier, ctx.licenseKey, { licensed: ctx.licensed }),
  check_hostname_reputation: (args, ctx) => handleCheckHostnameReputation(args, ctx.identifier, ctx.licenseKey, { licensed: ctx.licensed }),
  check_wallet_age: (args, ctx) => handleCheckWalletAge(args, ctx.identifier, ctx.licenseKey, { licensed: ctx.licensed }),
  check_package: (args, ctx) => handleCheckPackage(args, ctx.identifier, ctx.licenseKey, { licensed: ctx.licensed }),
  get_ioc_context: (args) => handleIocContext(args),
  get_ioc_batch: (args) => handleIocBatch(args),
  get_cve_details: (args) => handleCveDetails(args),
  get_cve_batch: (args) => handleCveBatch(args),
  get_cve_by_product: (args) => handleCveByProduct(args),
  get_threat_actor_profile: (args) => handleThreatActorProfile(args),
  check_x402_endpoint: (args, ctx) => edgeCheck('check_x402_endpoint', args, ctx),
  check_agent_card: (args, ctx) => edgeCheck('check_agent_card', args, ctx),
  check_agent_message: (args, ctx) => handleCheckAgentMessage(args, ctx),
  check_repo_trap: (args, ctx) => handleCheckRepoTrap(args, ctx),
  check_swap_intent: (args, ctx) => handleCheckSwapIntent(args, ctx),
  check_crypto_usage: (args, ctx) => handleCheckCryptoUsage(args, ctx),
  verify_result: (args) => handleVerifyResult(args)
});

// The Foundry store, or null where storage is not configured.
function foundryStoreOrNull() {
  try {
    const { supUrl, supKey } = getSupabaseCreds();
    return createFoundryStore({ supUrl, supKey, timeoutMs: 1500 });
  } catch (e) {
    return null;
  }
}

// The agent-economy checks call PG1's own checks as a licensed caller (the
// outer call is the one that is rate-limited, 60/hour per caller).
const edgeLimits = new Map();
function edgeRateLimited(identifier, licensed) {
  if (licensed || !identifier || identifier === 'unknown') return false;
  const now = Date.now();
  const e = edgeLimits.get(identifier);
  if (!e || e.start + RATE_LIMIT_WINDOW_MS < now) {
    if (edgeLimits.size > 20000) edgeLimits.clear(); // bounded memory per instance
    edgeLimits.set(identifier, { start: now, n: 1 });
    return false;
  }
  e.n++;
  return e.n > 60;
}
// Test fixtures (lib/fixtures.mjs) answer first, so a preflight or a
// watchlist on a fixture target is deterministic and makes no upstream call.
export const internalRunTool = async (name, args) => {
  const fx = resolveTestFixture(name, args);
  if (fx) {
    if (fx.type === 'result') return fx.result;
    throw Object.assign(new Error(fx.message || 'fixture error'), { code: fx.code || 'fixture_error', mcpToolError: true });
  }
  return runReadOnlyTool(name, args, { identifier: 'pg1-internal', licensed: true });
};
async function edgeCheck(name, args, ctx = {}) {
  if (edgeRateLimited(ctx.identifier, ctx.licensed)) throw Object.assign(new Error(`${name} is limited to 60 calls/hour per caller. Retry later.`), { mcpToolError: true, code: 'rate_limited', retryAfter: 600 });
  const run = name === 'check_x402_endpoint' ? checkX402Endpoint : checkAgentCard;
  // Short-TTL cache of completed results (lib/resultCache.mjs).
  return cachedCheck(name, args, () => run(args, { runTool: internalRunTool }));
}
// check_agent_message: its own 60/hour counter per caller, the same
// rate_limited error as the other free checks. Never cached
// (lib/resultCache.mjs would hold the content in memory).
const agentMessageRateLimitState = new Map();
// The hourly abuse limit of the two metered checks. `max` comes from the
// caller's plan (lib/plans.mjs hourlyLimitFor); null means none.
function enforceHourly(stateMap, toolName, identifier, licensed, max) {
  if (licensed || max == null || !identifier || identifier === 'unknown') return;
  const now = Date.now();
  const state = stateMap.get(identifier);
  if (!state || (now - state.windowStart) >= RATE_LIMIT_WINDOW_MS) {
    if (stateMap.size > 20000) stateMap.clear(); // bounded memory per instance
    stateMap.set(identifier, { count: 1, windowStart: now });
    return;
  }
  if (state.count >= max) {
    const retryAfterMin = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - state.windowStart)) / 60000);
    throw Object.assign(new RateLimitedError(`${toolName} is limited to ${max} calls/hour per caller. Retry in about ${retryAfterMin} minute(s), or send a free key from ${KEYS_URL} in X-API-KEY for a higher limit; plans at ${PRICING_URL}.`), { retryAfter: retryAfterMin * 60, meter: limitLinks() });
  }
  state.count += 1;
}
export function resetAgentMessageRateLimit() { agentMessageRateLimitState.clear(); }

// The two metered checks (lib/plans.mjs, lib/checkMeter.mjs). With
// ctx.metered (the public transports) the caller's plan sets the hourly
// limit and one use of the shared quota is taken before the check runs and
// given back if it fails; ctx.meterOut receives the plan for the response
// headers and telemetry. Without it (chat, playground, internal calls) the
// check runs exactly as in 1.22.0: 60/hour, a valid licence key exempt.
async function runMeteredCheck(toolName, stateMap, defaultMax, ctx, run, deps) {
  if (!ctx.metered) {
    let licensed = ctx.licensed === true;
    if (!licensed && ctx.licenseKey) {
      const check = await verifyGumroadLicense(ctx.licenseKey).catch(() => ({ valid: false }));
      licensed = !!check.valid;
    }
    enforceHourly(stateMap, toolName, ctx.identifier, licensed, defaultMax);
    return run();
  }
  const meter = await meterCheck({ licenseKey: ctx.licenseKey, identifier: ctx.identifier, licensed: ctx.licensed, paid: ctx.paid }, deps.meterDeps || {});
  if (ctx.meterOut) Object.assign(ctx.meterOut, { tier: meter.tier, headers: meter.headers, paid: !!meter.paid, note: meter.note || null });
  try {
    enforceHourly(stateMap, toolName, ctx.identifier, false, meter.hourly);
  } catch (e) {
    await meter.refund();
    throw e;
  }
  try {
    return await run();
  } catch (e) {
    await meter.refund();
    throw e;
  }
}

export async function handleCheckAgentMessage(args, ctx = {}, deps = {}) {
  const { meterDeps, ...checkDeps } = deps;
  return runMeteredCheck('check_agent_message', agentMessageRateLimitState, AGENT_MESSAGE_RATE_LIMIT_MAX, ctx, () => checkAgentMessage(args, { runTool: internalRunTool, ...checkDeps }), { meterDeps });
}
// check_repo_trap: its own 60/hour counter per caller. Never cached (the
// listing may carry file text) and never stored.
const repoTrapRateLimitState = new Map();
export function resetRepoTrapRateLimit() { repoTrapRateLimitState.clear(); }
export async function handleCheckRepoTrap(args, ctx = {}, deps = {}) {
  const { meterDeps, ...checkDeps } = deps;
  return runMeteredCheck('check_repo_trap', repoTrapRateLimitState, REPO_TRAP_RATE_LIMIT_MAX, ctx, () => checkRepoTrap(args, checkDeps), { meterDeps });
}
// check_swap_intent (1.25.0): always free, its own 60/hour counter per
// caller. Pure (no network); never cached or stored.
const swapIntentLimits = new Map();
export function resetSwapIntentRateLimit() { swapIntentLimits.clear(); }
function swapIntentRateLimited(identifier, licensed) {
  if (licensed || !identifier || identifier === 'unknown') return false;
  const now = Date.now();
  const e = swapIntentLimits.get(identifier);
  if (!e || e.start + RATE_LIMIT_WINDOW_MS < now) {
    if (swapIntentLimits.size > 20000) swapIntentLimits.clear(); // bounded memory per instance
    swapIntentLimits.set(identifier, { start: now, n: 1 });
    return false;
  }
  e.n++;
  return e.n > 60;
}
// check_crypto_usage (1.26.0): always free, its own 60/hour counter per
// caller. Pure (no network); never cached (the files may hold secrets).
const cryptoUsageLimits = new Map();
export function resetCryptoUsageRateLimit() { cryptoUsageLimits.clear(); }
// The free tools' hourly cap (60 calls per caller) does not apply to a valid
// licence (partner, builder or team), the same as check_domain_age. The
// licence is only verified once a caller is over the cap, so ordinary calls
// never wait on the licence service. A pg1_ key is not a licence.
async function freeCapLiftedByLicence(ctx = {}, deps = {}) {
  const key = ctx.licenseKey;
  if (!key || isPg1Key(key)) return false;
  const verify = deps.verifyLicence || verifyGumroadLicense;
  const check = await verify(key).catch(() => ({ valid: false }));
  return !!(check && check.valid);
}
export async function handleCheckCryptoUsage(args, ctx = {}, deps = {}) {
  if (!ctx.licensed && ctx.identifier && ctx.identifier !== 'unknown') {
    const now = Date.now();
    const e = cryptoUsageLimits.get(ctx.identifier);
    if (!e || e.start + RATE_LIMIT_WINDOW_MS < now) {
      if (cryptoUsageLimits.size > 20000) cryptoUsageLimits.clear(); // bounded memory per instance
      cryptoUsageLimits.set(ctx.identifier, { start: now, n: 1 });
    } else if (++e.n > 60 && !(await freeCapLiftedByLicence(ctx, deps))) {
      throw Object.assign(new Error(`${CRYPTO_USAGE_TOOL} is limited to 60 calls/hour per caller without a licence. Retry later.`), { mcpToolError: true, code: 'rate_limited', retryAfter: 600 });
    }
  }
  return checkCryptoUsage(args, deps);
}
export async function handleCheckSwapIntent(args, ctx = {}, deps = {}) {
  if (swapIntentRateLimited(ctx.identifier, ctx.licensed) && !(await freeCapLiftedByLicence(ctx, deps))) throw Object.assign(new Error(`${SWAP_INTENT_TOOL} is limited to 60 calls/hour per caller without a licence. Retry later.`), { mcpToolError: true, code: 'rate_limited', retryAfter: 600 });
  return checkSwapIntent(args, deps);
}
function handleVerifyResult(args) {
  const out = verifySignedResult({ result: args && args.result, signature: args && args.signature, jwks: publicJwks(), tool: args && typeof args.tool === 'string' ? args.tool : null, args: args && args.arguments });
  return withResponseMeta({ valid: out.valid, reason: out.reason, kid: out.kid || null, jwks_url: 'https://pg1-ai-agent.vercel.app/.well-known/pg1-signing-key' }, { reasons: [], checks: [buildCheck('PG1 signing keys', 'ok')], requestId: null });
}

export async function runReadOnlyTool(toolName, args, ctx = {}) {
  const runner = READ_ONLY_TOOL_RUNNERS[toolName];
  if (!runner) throw new Error(`${toolName} is not a read-only tool`);
  return runner(args || {}, { identifier: ctx.identifier || 'unknown', licenseKey: ctx.licenseKey, licensed: ctx.licensed === true, metered: ctx.metered === true, paid: ctx.paid === true, meterOut: ctx.meterOut });
}

const LICENSE_ONLY_TOOLS = new Set(['subscribe_alerts', 'submit_indicator']);

// Telemetry for one tools/call (lib/telemetry.mjs). Status comes from an
// explicit override set along the way (payment_required, free_limit_reached,
// tool_error, rate_limited, settlement_failed, unknown_tool) or else from
// the HTTP status already sent. An unrecognised tool name is caller input:
// it is never stored as tool_name, only as requested_tool, cut down by
// lib/telemetry.mjs sanitizeRequestedTool. The caller IP is only ever passed
// on as a salted hash.
// Called from the handler's finally, after the response is written; the
// unawaited insert is registered with Vercel's waitUntil inside
// recordTelemetry, so it still completes before the function is frozen.
const TOOL_NAMES = TOOLS.map((t) => t.name);
// A switched-off tool is still a known name (recorded as itself, not as an
// unknown tool); the did-you-mean list only offers listed tools.
const KNOWN_TOOL_NAMES = new Set(TOOL_DEFINITIONS.map((t) => t.name));

function paymentTypeForGate(gate) {
  if (!gate.authorized) return 'none';
  if (gate.settle) return 'x402';
  if (gate.consumeFreeTier) return 'free_tier';
  return 'license';
}

function noteGateTelemetry(callTelemetry, gate) {
  callTelemetry.paymentType = paymentTypeForGate(gate);
  if (!gate.authorized && !gate.handled) callTelemetry.status = gate.freeLimitReached ? 'free_limit_reached' : 'payment_required';
}

// Salted hash of the caller IP for telemetry; null when there is none.
// Never throws (a request without headers still gets its response).
export function requestCallerHash(req) {
  try {
    return callerHash(getRequestIdentifier(req));
  } catch {
    return null;
  }
}

function statusFromHttp(statusCode) {
  if (statusCode >= 200 && statusCode < 300) return 'ok';
  if (statusCode === 402) return 'payment_required';
  if (statusCode === 429) return 'rate_limited';
  if (statusCode >= 400 && statusCode < 500) return 'client_error';
  if (statusCode >= 500) return 'server_error';
  return 'unknown';
}

// One 'mcp_request' row for a JSON-RPC request that is neither initialize
// nor tools/call (those have their own rows), so /usage can count every MCP
// request. A method that is not one of lib/telemetry.mjs MCP_METHODS is
// stored reduced (sanitizeMcpMethod), so /usage can name it.
function recordMcpRequestTelemetry(req, method, status) {
  try {
    recordTelemetry({ eventType: 'mcp_request', endpoint: '/api/mcp', mcpMethod: method, status, callerHash: requestCallerHash(req), countryCode: requestCountry(req), callerKind: callerKindOf(req) });
  } catch {
    // Best-effort - telemetry never affects the response.
  }
}

function recordToolCallTelemetry(callTelemetry, res) {
  try {
    // A Tool Foundry name with no such tool (or no store) is unknown too.
    const known = callTelemetry.status !== 'unknown_tool' && (KNOWN_TOOL_NAMES.has(callTelemetry.toolName) || isFoundryToolName(callTelemetry.toolName));
    recordTelemetry({
      eventType: 'tool_call',
      endpoint: '/api/mcp',
      toolName: known ? callTelemetry.toolName : null,
      requestedTool: known ? null : callTelemetry.toolName,
      paymentType: callTelemetry.paymentType,
      status: known ? (callTelemetry.status || statusFromHttp(res.statusCode)) : 'unknown_tool',
      latencyMs: Date.now() - callTelemetry.startedAt,
      callerHash: callTelemetry.callerHash,
      countryCode: callTelemetry.countryCode,
      callerKind: callTelemetry.callerKind,
      plan: callTelemetry.plan,
      isFixture: callTelemetry.isFixture === true
    });
  } catch {
    // Best-effort - telemetry never affects the response.
  }
}

// Generic (never vendor-named) `checks[].source` labels used when a tool
// call fails before producing a result (issue #215) - keyed by tool name so
// the single shared catch blocks below can build the right checks entry
// without duplicating per-tool logic.
export const TOOL_SOURCE_LABELS = {
  hosting_advisor: 'PG1 hosting dataset',
  get_threat_indicators: 'threat indicator feed',
  get_cve_details: 'vulnerability database',
  get_cve_batch: 'vulnerability database',
  get_cve_by_product: 'vulnerability database',
  get_threat_actor_profile: 'threat actor intelligence',
  get_ioc_context: 'threat indicator feed',
  get_ioc_batch: 'threat indicator feed',
  get_usage_status: 'usage records',
  check_wallet_sanctions: 'sanctions list',
  check_domain_age: 'domain registration records',
  check_hostname_reputation: 'phishing domain list',
  check_wallet_age: 'on-chain transfer history',
  check_ip_abuse: IP_ABUSE_SOURCE,
  check_package: PACKAGE_SOURCES.registry,
  preflight_check: 'PG1 checks',
  check_x402_endpoint: 'x402 endpoint',
  check_agent_card: 'agent card',
  check_agent_message: 'PG1 message rules',
  check_repo_trap: 'PG1 repo rules',
  check_swap_intent: 'PG1 transaction decoder',
  check_crypto_usage: 'PG1 crypto rules',
  verify_result: 'PG1 signing keys'
};

// What initialize declares: tools, plus prompts and resources (both always
// empty lists, so a client that lists them gets an answer, not -32601).
// No list ever changes while a session is open, and nothing can be
// subscribed to.
export const MCP_SERVER_CAPABILITIES = Object.freeze({
  tools: { listChanged: false },
  prompts: { listChanged: false },
  resources: { subscribe: false, listChanged: false }
});

// The MCP protocol versions PG1 serves, newest first. PG1 is dual-era:
//   modern (2026-07-28): stateless, version and client info in each
//     request's _meta, MCP-Protocol-Version / Mcp-Method / Mcp-Name headers
//     checked against the body, every result tagged resultType "complete";
//   legacy (2025-11-25 and earlier): the initialize handshake, as before.
export const MCP_MODERN_PROTOCOL_VERSIONS = Object.freeze(['2026-07-28']);
export const MCP_LEGACY_PROTOCOL_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = Object.freeze([...MCP_MODERN_PROTOCOL_VERSIONS, ...MCP_LEGACY_PROTOCOL_VERSIONS]);
const MCP_PROTOCOL_VERSION_META = 'io.modelcontextprotocol/protocolVersion';
const MCP_SERVER_INFO_META = 'io.modelcontextprotocol/serverInfo';
// Results that carry cache hints in 2026-07-28 (CacheableResult).
const MCP_CACHEABLE_METHODS = new Set(['server/discover', 'tools/list', 'prompts/list', 'resources/list', 'resources/templates/list', 'resources/read']);
const MCP_NAMED_METHODS = { 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri' };

// A Mcp-Name / Mcp-Param value, Base64 sentinel decoded (=?base64?...?=).
function decodeMcpHeaderValue(v) {
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(String(v));
  if (!m) return String(v);
  try { return Buffer.from(m[1], 'base64').toString('utf8'); } catch { return null; }
}

// Is this a modern (2026-07-28) request, and is it well formed?
//   -> null (legacy: initialize era, nothing to check)
//   -> { version } (modern and valid)
//   -> { status, error } (reject: header mismatch or unsupported version)
export function modernMcpRequest(headers, method, params) {
  const h = (name) => { const v = headers && (headers[name] ?? headers[name.toLowerCase()]); return Array.isArray(v) ? v[0] : v; };
  const meta = params && typeof params === 'object' && params._meta && typeof params._meta === 'object' ? params._meta : null;
  const bodyVersion = meta ? meta[MCP_PROTOCOL_VERSION_META] : undefined;
  const headerVersion = h('mcp-protocol-version');
  const mismatch = (message) => ({ status: 400, error: { code: -32020, message: `Header mismatch: ${message}` } });
  // server/discover is how a client finds out what PG1 speaks: always
  // answered (modern-shaped when the body is modern), never rejected.
  if (method === 'server/discover') return MCP_MODERN_PROTOCOL_VERSIONS.includes(String(bodyVersion)) ? { version: String(bodyVersion) } : null;
  // Lenient by design: PG1 answers every client it can. A request with no
  // modern _meta version is served the legacy way whatever its headers say
  // (initialize always is), and a missing mirrored header is accepted; only
  // a header that contradicts the body is rejected, since that is what the
  // check exists to stop.
  if (bodyVersion === undefined || method === 'initialize') return null;
  // A legacy version named in _meta: serve it the legacy way.
  if (MCP_LEGACY_PROTOCOL_VERSIONS.includes(String(bodyVersion))) return null;
  if (!MCP_MODERN_PROTOCOL_VERSIONS.includes(String(bodyVersion))) {
    return { status: 400, error: { code: -32022, message: 'Unsupported protocol version', data: { supported: [...MCP_SUPPORTED_PROTOCOL_VERSIONS], requested: String(bodyVersion) } } };
  }
  if (headerVersion && String(headerVersion) !== String(bodyVersion)) return mismatch(`MCP-Protocol-Version header ${headerVersion} does not match the body's ${bodyVersion}`);
  const headerMethod = h('mcp-method');
  if (headerMethod && String(headerMethod) !== method) return mismatch(`Mcp-Method header '${headerMethod}' does not match body value '${method}'`);
  const field = MCP_NAMED_METHODS[method];
  if (field) {
    const headerName = h('mcp-name');
    const decoded = headerName === undefined || headerName === null || headerName === '' ? undefined : decodeMcpHeaderValue(headerName);
    const bodyName = params ? params[field] : undefined;
    if (decoded !== undefined && (decoded === null || decoded !== String(bodyName))) return mismatch(`Mcp-Name header value does not match body value '${String(bodyName).slice(0, 80)}'`);
  }
  return { version: String(bodyVersion) };
}

// A modern request's response: every result gets resultType "complete" and
// serverInfo in its _meta, list results get cache hints, and an unknown
// method is HTTP 404 (JSON-RPC -32601), as 2026-07-28 says.
function modernizeResponse(res, method) {
  const origStatus = res.status.bind(res);
  const origJson = res.json.bind(res);
  const origEnd = res.end.bind(res);
  let pending = null;
  res.status = (c) => { pending = c; return res; };
  res.end = (...a) => { if (pending !== null) origStatus(pending); return origEnd(...a); };
  res.json = (b) => {
    let code = pending === null ? 200 : pending;
    if (b && typeof b === 'object' && !Array.isArray(b)) {
      if (b.result && typeof b.result === 'object' && !Array.isArray(b.result)) {
        const r = { resultType: 'complete', ...b.result };
        r._meta = { ...(b.result._meta || {}), [MCP_SERVER_INFO_META]: { name: 'pg1-threat-intel', version: pg1Version() } };
        if (MCP_CACHEABLE_METHODS.has(method)) { if (r.ttlMs === undefined) r.ttlMs = 3600000; if (r.cacheScope === undefined) r.cacheScope = 'public'; }
        b = { ...b, result: r };
      } else if (b.error && b.error.code === -32601) {
        code = 404;
      }
    }
    origStatus(code);
    return origJson(b);
  };
  return res;
}
export const MCP_DISCOVER_INSTRUCTIONS = 'PG1 Sovereign Threat Intelligence: threat-intelligence and pre-sign checks for AI agents (wallets, domains, swaps, agent cards, messages, code). Call tools/list for the tools; the free checks need no key. Guide: https://pg1-ai-agent.vercel.app/llms.txt';

// server/discover (MCP 2026-07-28, which servers MUST implement): identity,
// capabilities and supported versions in one sessionless answer.
export function mcpDiscoverResult() {
  return {
    resultType: 'complete',
    supportedVersions: [...MCP_SUPPORTED_PROTOCOL_VERSIONS],
    capabilities: MCP_SERVER_CAPABILITIES,
    _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'pg1-threat-intel', version: pg1Version() } },
    instructions: MCP_DISCOVER_INSTRUCTIONS,
    ttlMs: 3600000,
    cacheScope: 'public'
  };
}

// A JSON-RPC batch: each message through the handler with a capturing
// response; notifications give nothing back; an empty batch, or one with
// nothing to answer, is answered as JSON-RPC says (an error / 202).
export const MCP_BATCH_MAX = 20;

function captureResponse() {
  const cap = { statusCode: 200, body: undefined, headers: {} };
  cap.res = {
    setHeader(k, v) { cap.headers[String(k).toLowerCase()] = v; },
    getHeader(k) { return cap.headers[String(k).toLowerCase()]; },
    status(c) { cap.statusCode = c; return this; },
    json(b) { cap.body = b; return this; },
    end() { return this; },
    get headersSent() { return cap.body !== undefined; }
  };
  return cap;
}

async function handleBatch(req, res, messages, pg1RequestId) {
  if (!messages.length || messages.length > MCP_BATCH_MAX) {
    return res.status(200).json({ jsonrpc: '2.0', error: { code: -32600, message: messages.length ? `Invalid Request: at most ${MCP_BATCH_MAX} messages per batch` : 'Invalid Request: empty batch', data: { request_id: pg1RequestId } }, id: null });
  }
  const answers = [];
  for (const message of messages) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      answers.push({ jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request', data: { request_id: pg1RequestId } }, id: null });
      continue;
    }
    const cap = captureResponse();
    await handler({ ...req, method: 'POST', headers: req.headers, socket: req.socket, body: message }, cap.res);
    if (cap.body && typeof cap.body === 'object') {
      for (const [k, v] of Object.entries(cap.headers)) if (k.startsWith('payment-') || k === 'retry-after') res.setHeader(k, v);
      answers.push(cap.body);
    }
  }
  if (!answers.length) return res.status(202).end();
  return res.status(200).json(answers);
}

// ---------------------------------------------------------------------
// HTTP HANDLER
// ---------------------------------------------------------------------

export default async function handler(req, res) {
  // A UUID unique to this request (issue #215), distinct from the JSON-RPC
  // `requestId` below (that's the caller's own `id` field, echoed back
  // as-is). Set as a response header immediately so it's present on every
  // response this handler can produce, including ones returned before the
  // body is even parsed.
  const pg1RequestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', pg1RequestId);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', `Content-Type, Authorization, x-api-key, PAYMENT-SIGNATURE, X-Payment, X-Free-Tier, ${ABUSEIPDB_KEY_HEADER}`);
  res.setHeader('Access-Control-Expose-Headers', 'X-Payment, Payment-Signature, x-free-tier, X-API-KEY, PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-Request-Id, Retry-After, X-Free-Tier-Limit, X-Free-Tier-Remaining, Link');

  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'HEAD') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      name: 'pg1-threat-intel',
      version: pg1Version(),
      status: 'healthy',
      protocol: 'Model Context Protocol over Streamable HTTP',
      endpoint: 'https://pg1-ai-agent.vercel.app/api/mcp',
      request_id: pg1RequestId
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed. Use POST for MCP JSON-RPC requests.', request_id: pg1RequestId });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object') {
    recordMcpRequestTelemetry(req, 'invalid_json', 'parse_error');
    return res.status(400).json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error: Invalid JSON', data: { request_id: pg1RequestId } }, id: null });
  }

  // A JSON-RPC batch (MCP 2025-03-26): each message is handled on its own
  // and the answers come back as one array, without the notifications'.
  // Each message in it is recorded on its own, not the batch.
  if (Array.isArray(body)) return handleBatch(req, res, body, pg1RequestId);

  const { id, method, params } = body;
  const requestId = (id !== undefined && id !== null) ? id : '1';

  if (typeof method !== 'string' || !method) {
    recordMcpRequestTelemetry(req, 'invalid_request', 'client_error');
    return res.status(200).json({ jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request: method is missing or not a string', data: { request_id: pg1RequestId } }, id: id === undefined ? null : id });
  }

  // A notification (JSON-RPC: no id; MCP: every notifications/* method) is
  // never answered, never with an error: 202 Accepted with no body
  // (Streamable HTTP). notifications/initialized, notifications/cancelled,
  // notifications/progress, notifications/roots/list_changed and any other
  // all end here.
  if (id === undefined || method.startsWith('notifications/')) {
    recordMcpRequestTelemetry(req, method, 'ok');
    return res.status(202).end();
  }
  // MCP 2026-07-28 (modern) requests carry their version in _meta; check
  // the mirrored headers, then tag every answer the modern way.
  const modern = modernMcpRequest(req.headers || {}, method, params);
  if (modern && modern.error) {
    recordMcpRequestTelemetry(req, method, 'client_error');
    return res.status(modern.status).json({ jsonrpc: '2.0', error: { ...modern.error, data: { ...(modern.error.data || {}), request_id: pg1RequestId } }, id: requestId });
  }
  if (modern) modernizeResponse(res, method);
  // Set for every tools/call (fixtures included); recorded in the finally
  // below, after the response has been written.
  let callTelemetry = null;

  try {
    if (method === 'initialize') {
      // One 'initialize' telemetry row: the client's self-reported name and
      // version (sanitised and cut short in lib/telemetry.mjs) and a salted
      // hash of the caller IP - nothing else from the request.
      const clientInfo = params && typeof params.clientInfo === 'object' && params.clientInfo ? params.clientInfo : {};
      recordTelemetry({ eventType: 'initialize', endpoint: '/api/mcp', status: 'ok', clientName: clientInfo.name, clientVersion: clientInfo.version, callerHash: requestCallerHash(req), countryCode: requestCountry(req), callerKind: callerKindOf(req) });
      return res.status(200).json({
        jsonrpc: '2.0',
        result: { protocolVersion: MCP_LEGACY_PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : MCP_LEGACY_PROTOCOL_VERSIONS[0], capabilities: MCP_SERVER_CAPABILITIES, serverInfo: { name: 'pg1-threat-intel', version: pg1Version() } },
        id: requestId
      });
    }

    // server/discover: what PG1 is and which versions it speaks, before any
    // initialize. Answered for every caller, no key needed.
    if (method === 'server/discover') {
      recordMcpRequestTelemetry(req, method, 'ok');
      return res.status(200).json({ jsonrpc: '2.0', result: mcpDiscoverResult(), id: requestId });
    }

    // ping (basic utility): an empty result.
    if (method === 'ping') {
      recordMcpRequestTelemetry(req, method, 'ok');
      return res.status(200).json({ jsonrpc: '2.0', result: {}, id: requestId });
    }

    // PG1 serves tools only; prompts and resources are declared (so clients
    // that list them get an answer) and always empty.
    if (method === 'prompts/list' || method === 'resources/list' || method === 'resources/templates/list') {
      recordMcpRequestTelemetry(req, method, 'ok');
      const key = method === 'prompts/list' ? 'prompts' : method === 'resources/list' ? 'resources' : 'resourceTemplates';
      return res.status(200).json({ jsonrpc: '2.0', result: { [key]: [] }, id: requestId });
    }
    if (method === 'prompts/get') {
      recordMcpRequestTelemetry(req, method, 'client_error');
      return res.status(200).json({ jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params: unknown prompt (this server has no prompts; see prompts/list)', data: { request_id: pg1RequestId } }, id: requestId });
    }
    if (method === 'resources/read') {
      recordMcpRequestTelemetry(req, method, 'client_error');
      return res.status(200).json({ jsonrpc: '2.0', error: { code: -32002, message: 'Resource not found (this server has no resources; see resources/list)', data: { request_id: pg1RequestId } }, id: requestId });
    }

    if (method === 'tools/list') {
      recordMcpRequestTelemetry(req, method, 'ok');
      // Public Tool Foundry tools follow PG1's own (lib/foundry/tools.mjs).
      const foundryTools = await publicFoundryToolDefs({ loadStore: foundryStoreOrNull });
      const tools = listedTools();
      return res.status(200).json({ jsonrpc: '2.0', result: { tools: foundryTools.length ? [...tools, ...foundryTools] : tools }, id: requestId });
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      // SIGNED RESULTS (lib/signing.mjs): every successful tool result gets
      // result._meta["pg1/signature"] over its request hash, result,
      // sources, timestamp and PG1 version.
      const sendJson = res.json.bind(res);
      res.json = (out) => {
        try {
          const r = out && out.result;
          if (r && !r.isError && Array.isArray(r.content) && r.content[0] && typeof r.content[0].text === 'string') {
            const parsed = JSON.parse(r.content[0].text);
            // PG1 Kingdom Defence (lib/defenseEvents.mjs): a defence verdict
            // in the result (a flagged check, a malicious message) is one
            // row: check, verdict and reason codes only, never what was checked.
            if (callTelemetry) recordDefenseEvent({ toolName, endpoint: '/api/mcp', result: parsed, country: callTelemetry.countryCode, callerHash: callTelemetry.callerHash, callerKind: callTelemetry.callerKind, isFixture: callTelemetry.isFixture });
            const sig = signResult({ tool: toolName, args: toolArgs, result: parsed });
            if (sig) { r._meta = { ...(r._meta || {}), [MCP_SIGNATURE_META]: sig }; addJwksLink(res); }
          }
        } catch (e) { /* an unparseable result is sent unsigned */ }
        return sendJson(out);
      };

      // Integration test fixtures (issue #215 part B): an exact fixture
      // input is answered here, before any licence check, payment gate,
      // rate limit, cache, upstream call or error logging below - always
      // free, for every caller, key or no key.
      // Fixture calls are recorded too, flagged is_fixture, so the usage
      // stats can leave them out.
      callTelemetry = { toolName, paymentType: 'none', status: null, startedAt: Date.now(), callerHash: requestCallerHash(req), countryCode: requestCountry(req), callerKind: callerKindOf(req) };
      const fixtureOutcome = resolveTestFixture(toolName, toolArgs);
      if (fixtureOutcome) {
        callTelemetry.isFixture = true;
        callTelemetry.paymentType = 'free';
        if (fixtureOutcome.type === 'tool_error') callTelemetry.status = 'tool_error';
        return sendMcpFixtureResponse(res, toolName, fixtureOutcome, requestId, pg1RequestId);
      }

      // A switched-off tool (PG1_ALERTS): answered before any licence check,
      // payment gate or free-tier count, so it costs the caller nothing.
      if (ALERT_TOOLS.includes(toolName) && !alertsEnabled()) {
        callTelemetry.paymentType = 'none';
        callTelemetry.status = 'not_available';
        const body = { error: true, code: 'not_available', message: ALERTS_NOT_AVAILABLE_MESSAGE, use_instead: ALERTS_ALTERNATIVE, charged: false, free_tier_used: false, request_id: pg1RequestId };
        return res.status(200).json({ jsonrpc: '2.0', result: { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }], isError: true }, id: requestId });
      }

      const licenseKey = req.headers['x-api-key'];
      const mcpRequestIdentifier = getRequestIdentifier(req);

      if (FREE_TOOLS.has(toolName)) {
        callTelemetry.paymentType = 'free';
        // check_agent_message and check_repo_trap are metered (lib/plans.mjs):
        // with PG1_PAID_CHECKS on, a call that offers an x402 payment pays
        // per check (0.002 USD), and a caller over its free limit gets the
        // payment challenge at that price.
        const metered = isMeteredTool(toolName);
        const meterOut = {};
        let checkGate = null;
        if (metered && isPaidChecksOn()) {
          const metaPayment = params?._meta?.['x402/payment'];
          if (metaPayment || req.headers['payment-signature'] || req.headers['x-payment']) {
            checkGate = await runPricedX402Gate(req, { payment: metaPayment || undefined, priceUsd: PAY_PER_CHECK_USD, description: payPerCheckDescription(toolName) });
            if (!checkGate.authorized) {
              callTelemetry.status = 'payment_required';
              return sendPaymentRequiredResult(res, requestId, withPlanLinks(checkGate.paymentRequired), pg1RequestId);
            }
            const screened = await screenPaymentPayer(checkGate.payer, 'per-check /api/mcp');
            if (!screened.allowed) {
              callTelemetry.status = screened.refused ? 'payer_refused' : 'server_error';
              if (screened.unavailable) res.setHeader('Retry-After', '60');
              return res.status(200).json({ jsonrpc: '2.0', result: { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: screened.message, code: screened.refused ? 'payer_refused' : 'screening_unavailable', request_id: pg1RequestId }) }] }, id: requestId });
            }
          }
        }
        let toolResult;
        try {
          if (toolName === 'check_wallet_sanctions') await enforceWalletSanctionsRateLimit(mcpRequestIdentifier, licenseKey);
          toolResult = toolName === 'check_ip_abuse'
            ? await handleCheckIpAbuse(toolArgs, { identifier: mcpRequestIdentifier, licenseKey, abuseIpdbKey: readCustomerKey(req.headers) })
            : await runReadOnlyTool(toolName, toolArgs, { identifier: mcpRequestIdentifier, licenseKey, metered, paid: !!checkGate, meterOut });
        } catch (toolErr) {
          if (meterOut.tier) callTelemetry.plan = meterOut.tier;
          if (meterOut.headers) setHeaders(res, meterOut.headers);
          if (metered && toolErr.code === 'payment_required') {
            callTelemetry.status = 'free_limit_reached';
            const challenge = await runPricedX402Gate(req, { priceUsd: PAY_PER_CHECK_USD, description: payPerCheckDescription(toolName) });
            return sendPaymentRequiredResult(res, requestId, withPlanLinks(challenge.paymentRequired, toolErr), pg1RequestId);
          }
          if (toolErr.serviceUnavailable) {
            recordToolError(`/api/mcp:${toolName}`, 503, `${toolName}_upstream_unavailable`, 'upstream', pg1RequestId);
            return res.status(503).json({ jsonrpc: '2.0', error: { code: -32003, message: toolErr.message, data: { request_id: pg1RequestId } }, id: requestId });
          }
          if (toolErr.mcpToolError) {
            // Only 'upstream_unavailable' (a genuine data-source outage or
            // timeout, e.g. check_wallet_age) is logged here - caller
            // mistakes (invalid_address/invalid_chain/invalid_hostname) and
            // rate_limited are normal, expected isError results, not bugs.
            // check_ip_abuse's upstream failures carry their own fixed
            // logReason (lib/abuseIpdb.mjs) - never the key or the body.
            if (toolErr.logReason) {
              recordToolError(`/api/mcp:${toolName}`, toolErr.logStatus ?? null, toolErr.logReason, toolErr.logCategory || 'upstream', pg1RequestId);
            } else if (toolErr.code === 'upstream_unavailable') {
              const isTimeout = /timed out/i.test(toolErr.message);
              recordToolError(`/api/mcp:${toolName}`, null, `${toolName}_${isTimeout ? 'timeout' : 'upstream_unavailable'}`, isTimeout ? 'timeout' : 'upstream', pg1RequestId);
            }
            callTelemetry.status = toolErrorTelemetryStatus(toolErr);
            const errorChecks = [buildCheck(TOOL_SOURCE_LABELS[toolName] || toolName, classifyToolErrorCheckResult(toolErr))];
            const errorBody = { error: true, code: toolErr.code, message: invalidInputMessage(toolErr, pg1RequestId), ...errorResponseMeta(errorChecks, pg1RequestId), ...(metered && toolErr.meter ? toolErr.meter : {}) };
            if (toolErr.retryAfter) {
              errorBody.retry_after = toolErr.retryAfter;
              res.setHeader('Retry-After', String(toolErr.retryAfter));
            }
            return res.status(200).json({
              jsonrpc: '2.0',
              result: {
                content: [{ type: 'text', text: JSON.stringify(errorBody, null, 2) }],
                isError: true
              },
              id: requestId
            });
          }
          return res.status(400).json({ jsonrpc: '2.0', error: { code: -32602, message: invalidInputMessage(toolErr, pg1RequestId), data: { request_id: pg1RequestId } }, id: requestId });
        }
        toolResult.request_id = pg1RequestId;
        if (toolName === 'check_package') logPackageCheckFailures('/api/mcp', toolResult, pg1RequestId);
        if (meterOut.tier) callTelemetry.plan = meterOut.tier;
        if (meterOut.headers) setHeaders(res, meterOut.headers);
        const result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
        if (STRUCTURED_CONTENT_TOOLS.has(toolName)) {
          result.structuredContent = toolResult;
        }
        // The free-key line (lib/plans.mjs freeKeyNote) is its own text block:
        // the check's JSON and its schema stay exactly as they were.
        if (meterOut.note) result.content.push({ type: 'text', text: meterOut.note });
        if (checkGate && checkGate.settle) {
          callTelemetry.paymentType = 'x402';
          const settlement = await settleAndRespondOnFailure(res, requestId, checkGate, pg1RequestId, callTelemetry, PAY_PER_CHECK_USD);
          if (!settlement) return;
          result._meta = { 'x402/payment-response': settlement };
        }
        return res.status(200).json({ jsonrpc: '2.0', result, id: requestId });
      }

      if (LICENSE_ONLY_TOOLS.has(toolName)) {
        if (!licenseKey) {
          return res.status(402).json({
            jsonrpc: '2.0',
            error: { code: -32001, message: `${toolName} requires a valid PG1 license key in X-API-KEY. Not available via x402. Plans: ${PRICING_URL}` },
            id: requestId
          });
        }
        const check = await verifyGumroadLicense(licenseKey);
        if (check.reason === 'verification_unavailable') {
          res.setHeader('Retry-After', '5');
          recordToolError(`/api/mcp:${toolName}`, 503, `${toolName}_license_verification_unavailable`, 'upstream', pg1RequestId);
          return res.status(503).json({ jsonrpc: '2.0', error: { code: -32003, message: 'License verification temporarily unavailable, please retry.', data: { request_id: pg1RequestId } }, id: requestId });
        }
        if (!check.valid) {
          return res.status(402).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Payment Required: ' + check.error, data: { request_id: pg1RequestId } }, id: requestId });
        }
        callTelemetry.paymentType = 'license';
        let toolResult;
        try {
          toolResult = toolName === 'subscribe_alerts'
            ? await handleSubscribeAlerts(toolArgs, licenseKey)
            : await handleSubmitIndicator(toolArgs, licenseKey);
        } catch (toolErr) {
          return res.status(400).json({ jsonrpc: '2.0', error: { code: -32602, message: invalidInputMessage(toolErr, pg1RequestId), data: { request_id: pg1RequestId } }, id: requestId });
        }
        toolResult.request_id = pg1RequestId;
        return res.status(200).json({
          jsonrpc: '2.0',
          result: { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] },
          id: requestId
        });
      }

      // SPECIAL CASE: get_ioc_context — free when not found, gated when found.
      if (toolName === 'get_ioc_context') {
        const value = typeof toolArgs?.value === 'string' ? toolArgs.value.trim() : '';
        if (!value) {
          callTelemetry.status = 'invalid_input';
          return res.status(400).json({ jsonrpc: '2.0', error: { code: -32602, message: formatFixIt(IOC_VALUE_FIX_IT, pg1RequestId), data: { request_id: pg1RequestId } }, id: requestId });
        }
        let lookupResult;
        try {
          const { supUrl, supKey } = getSupabaseCreds();
          lookupResult = withIocResponseMeta(await lookupIocContext(value, supUrl, supKey));
        } catch (e) {
          const status = e.serviceUnavailable ? 503 : 500;
          recordToolError('/api/mcp:get_ioc_context', status, 'ioc_context_lookup_failed', e.serviceUnavailable ? 'upstream' : 'js_error', pg1RequestId);
          return res.status(status).json({ jsonrpc: '2.0', error: { code: -32603, message: e.message, data: { request_id: pg1RequestId } }, id: requestId });
        }
        lookupResult.request_id = pg1RequestId;

        if (!lookupResult.found) {
          callTelemetry.paymentType = 'free';
          return res.status(200).json({
            jsonrpc: '2.0',
            result: { content: [{ type: 'text', text: JSON.stringify(lookupResult, null, 2) }] },
            id: requestId
          });
        }

        const gate = await runPaymentGate(req, res, requestId, licenseKey, mcpRequestIdentifier, params, 'get_ioc_context', pg1RequestId);
        noteGateTelemetry(callTelemetry, gate);
        if (gate.handled) return;
        if (!gate.authorized) return sendPaymentRequiredResult(res, requestId, gate.paymentRequired, pg1RequestId);

        const result = { content: [{ type: 'text', text: JSON.stringify(lookupResult, null, 2) }] };
        if (gate.settle) {
          const settlement = await settleAndRespondOnFailure(res, requestId, gate, pg1RequestId, callTelemetry);
          if (!settlement) return;
          result._meta = { 'x402/payment-response': settlement };
        }
        if (gate.consumeFreeTier) await gate.consumeFreeTier();
        return res.status(200).json({ jsonrpc: '2.0', result, id: requestId });
      }

      // SPECIAL CASE: get_ioc_batch — free only if NONE of the values were
      // found; gated (for the whole batch result) if at least one was found.
      if (toolName === 'get_ioc_batch') {
        let batchResult;
        try {
          batchResult = await handleIocBatch(toolArgs);
        } catch (toolErr) {
          if (toolErr.serviceUnavailable) {
            recordToolError('/api/mcp:get_ioc_batch', 503, 'get_ioc_batch_upstream_unavailable', 'upstream', pg1RequestId);
            return res.status(503).json({ jsonrpc: '2.0', error: { code: -32003, message: toolErr.message, data: { request_id: pg1RequestId } }, id: requestId });
          }
          return res.status(400).json({ jsonrpc: '2.0', error: { code: -32602, message: invalidInputMessage(toolErr, pg1RequestId), data: { request_id: pg1RequestId } }, id: requestId });
        }
        batchResult.request_id = pg1RequestId;

        if (batchResult.total_found === 0) {
          callTelemetry.paymentType = 'free';
          return res.status(200).json({
            jsonrpc: '2.0',
            result: { content: [{ type: 'text', text: JSON.stringify(batchResult, null, 2) }] },
            id: requestId
          });
        }

        const gate = await runPaymentGate(req, res, requestId, licenseKey, mcpRequestIdentifier, params, 'get_ioc_batch', pg1RequestId);
        noteGateTelemetry(callTelemetry, gate);
        if (gate.handled) return;
        if (!gate.authorized) return sendPaymentRequiredResult(res, requestId, gate.paymentRequired, pg1RequestId);

        const result = { content: [{ type: 'text', text: JSON.stringify(batchResult, null, 2) }] };
        if (gate.settle) {
          const settlement = await settleAndRespondOnFailure(res, requestId, gate, pg1RequestId, callTelemetry);
          if (!settlement) return;
          result._meta = { 'x402/payment-response': settlement };
        }
        if (gate.consumeFreeTier) await gate.consumeFreeTier();
        return res.status(200).json({ jsonrpc: '2.0', result, id: requestId });
      }

      // Tool Foundry: a commissioned ft_* tool, paid per call via x402.
      if (isFoundryToolName(toolName)) {
        const store = foundryStoreOrNull();
        if (!store) {
          callTelemetry.status = 'unknown_tool';
          return res.status(200).json({ jsonrpc: '2.0', error: { code: -32602, message: 'Unknown tool.', data: { request_id: pg1RequestId, unknown_tool: true } }, id: requestId });
        }
        const metaPayment = params?._meta?.['x402/payment'];
        try {
          const called = await callFoundryTool({ name: toolName, args: toolArgs, toolKey: req.headers[TOOL_KEY_HEADER] || null }, {
            store,
            gate: (priceUsd, description) => runPricedX402Gate(req, { payment: metaPayment || undefined, priceUsd, description }),
            paymentOffered: !!(metaPayment || req.headers['payment-signature'] || req.headers['x-payment']),
            subscriberHash: walletHash,
            runTool: internalRunTool,
            screen: async (wallet, context) => {
              const r = await screenPaymentPayer(wallet, context);
              if (r.unavailable) throw Object.assign(new Error(r.message), { foundryCall: true, status: 503, code: 'screening_unavailable' });
              return r;
            }
          });
          if (called.paymentRequired) {
            callTelemetry.status = 'payment_required';
            return sendPaymentRequiredResult(res, requestId, called.paymentRequired, pg1RequestId);
          }
          callTelemetry.paymentType = 'x402';
          if (called.result.checks.some((c) => c.result !== 'ok')) callTelemetry.status = 'upstream_error';
          const result = { content: [{ type: 'text', text: JSON.stringify({ ...called.result, request_id: pg1RequestId }, null, 2) }] };
          if (called.settlement) {
            res.setHeader('PAYMENT-RESPONSE', encodePaymentResponseHeader(called.settlement));
            result._meta = { 'x402/payment-response': called.settlement };
          }
          return res.status(200).json({ jsonrpc: '2.0', result, id: requestId });
        } catch (err) {
          if (err && (err.foundryCall || err.mcpToolError)) {
            callTelemetry.status = err.status >= 500 ? 'server_error' : 'invalid_input';
            if (err.code === 'unknown_tool') callTelemetry.status = 'unknown_tool';
            if (err.code === 'unknown_tool') return res.status(200).json({ jsonrpc: '2.0', error: { code: -32602, message: 'Unknown tool.', data: { request_id: pg1RequestId, unknown_tool: true } }, id: requestId });
            return res.status(200).json({ jsonrpc: '2.0', result: { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: err.message, code: err.code, request_id: pg1RequestId }) }] }, id: requestId });
          }
          throw err;
        }
      }

      const toolHandler = STANDARD_TOOL_HANDLERS[toolName];
      if (!toolHandler) {
        // MCP spec (server/tools, "Error Handling"): an unknown tool is a
        // JSON-RPC -32602 protocol error. The message never echoes the
        // requested name; data.suggestion is one of our own names, when one
        // is close (lib/toolNames.mjs). Telemetry records it as
        // unknown_tool, a caller mistake, not a PG1 error (/usage).
        const suggestion = suggestToolName(toolName, TOOL_NAMES);
        const unknownTool = {
          problem: suggestion ? `Unknown tool: params.name is not a tool on this server. Did you mean ${suggestion}?` : 'Unknown tool: params.name is not a tool on this server',
          expected: `one of ${TOOL_NAMES.join(', ')} (see tools/list)`,
          example: suggestion || 'check_domain_age'
        };
        return res.status(200).json({ jsonrpc: '2.0', error: { code: -32602, message: formatFixIt(unknownTool, pg1RequestId), data: { request_id: pg1RequestId, unknown_tool: true, suggestion } }, id: requestId });
      }

      // The STIX feed is free while PG1_FEED_PAID is off (lib/x402Config.mjs):
      // no gate at all, so no 402, no free-tier call spent, nothing settled.
      const feedFree = toolName === 'get_threat_indicators' && !isFeedPaid();
      const gate = feedFree ? { authorized: true } : await runPaymentGate(req, res, requestId, licenseKey, mcpRequestIdentifier, params, toolName, pg1RequestId);
      noteGateTelemetry(callTelemetry, gate);
      if (feedFree) callTelemetry.paymentType = 'free';
      if (gate.handled) return;
      if (!gate.authorized) return sendPaymentRequiredResult(res, requestId, gate.paymentRequired, pg1RequestId);

      let toolResult;
      try {
        toolResult = await toolHandler(toolArgs, paidResponseOptions());
      } catch (toolErr) {
        if (toolErr.serviceUnavailable) {
          recordToolError(`/api/mcp:${toolName}`, 503, `${toolName}_upstream_unavailable`, 'upstream', pg1RequestId);
          return res.status(503).json({ jsonrpc: '2.0', error: { code: -32003, message: toolErr.message, data: { request_id: pg1RequestId } }, id: requestId });
        }
        const code = toolErr.notFound ? 404 : 400;
        return res.status(code).json({ jsonrpc: '2.0', error: { code: toolErr.notFound ? -32004 : -32602, message: invalidInputMessage(toolErr, pg1RequestId), data: { request_id: pg1RequestId } }, id: requestId });
      }
      toolResult.request_id = pg1RequestId;

      const result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
      if (gate.settle) {
        const settlement = await settleAndRespondOnFailure(res, requestId, gate, pg1RequestId, callTelemetry, x402PriceUsd(x402PriceForTool(toolName)));
        if (!settlement) return;
        result._meta = { 'x402/payment-response': settlement };
      }
      if (gate.consumeFreeTier) await gate.consumeFreeTier();
      return res.status(200).json({ jsonrpc: '2.0', result, id: requestId });
    }

    recordMcpRequestTelemetry(req, method, 'method_not_found');
    return res.status(200).json({ jsonrpc: '2.0', error: { code: -32601, message: `Method not found: ${method || 'unknown'}`, data: { request_id: pg1RequestId } }, id: requestId });
  } catch (err) {
    // This is the catch-all for anything the specific handlers above didn't
    // already turn into a sanitized message (a genuine bug, not an expected
    // failure) — err.message here can be a raw internal (stack detail,
    // ENOTFOUND, upstream response text). Log it server-side only; never
    // echo it back into the response body.
    console.error('[MCP] unhandled tools/call exception:', err.message);
    recordToolError('/api/mcp', 500, 'unhandled_exception', 'js_error', pg1RequestId);
    return res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error', data: { request_id: pg1RequestId } }, id: requestId });
  } finally {
    if (callTelemetry) recordToolCallTelemetry(callTelemetry, res);
  }
}