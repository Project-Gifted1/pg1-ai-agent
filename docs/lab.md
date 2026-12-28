# PG1 lab and promotion pipeline

The lab is where PG1 tries things: research, skill drafts with evals, and code
changes. It runs only on GitHub Actions (`.github/workflows/lab.yml`), never on
the production server, with keys that are scoped to the lab.

## What the lab can and cannot touch

| | Lab | Production |
|---|---|---|
| Model keys | `PG1_LAB_ANTHROPIC_API_KEY`, `PG1_LAB_GEMINI_API_KEY` (set a low spend limit at each provider); when unset, the repository's `ANTHROPIC_API_KEY` / `GEMINI_API_KEY_PAID` | the deployment's own keys |
| Data | none: mocks and the repository's fixtures | Supabase (service role) |
| Payments / wallet | none | x402, CDP |
| GitHub | `PG1_LAB_GITHUB_TOKEN` (or, when unset, the pull job's built-in token): push a `lab/<id>` branch and open a **draft** PR | `GITHUB_TOKEN` dispatches the workflow and reads its result |
| Network | GET public https pages and the free search APIs through `lib/netGuard.mjs` (no private addresses, no redirects); POST only to the model APIs | — |
| Limits | `PG1_LAB_BUDGET_USD` (default 2) per experiment, `PG1_LAB_DAILY_USD` (default 5) per UTC day, 15 minutes per experiment, 20 per job | — |

The workflow has three jobs on three fresh runners:

1. **experiment** has the model keys only. It writes the result, plus the proposed files for a code experiment.
2. **test** runs for code experiments only. It applies the files and runs `npm test` with **no secrets** and the network blocked.
3. **pull** runs for code experiments only, and only when job 2 passed. A fresh checkout commits exactly the proposed files and opens a **draft** pull request. PG1 never merges it.

## The gate is the only stop

The lab is free to research, test and build on its own. It does that without asking first, and nothing it does reaches the product until the gate and you let it through:

- **Code** reaches GitHub only as a **draft pull request**, opened by the workflow's pull job, and only after the test job ran the whole test suite with **no secrets and the network blocked**. PG1 never merges.
- **Promotion** needs the gate (evals or CI, safety, licence, cost) **and** your approval on the card, then `/promote` to make it public.
- **The lab keeps no production keys**, no production database, no wallet and no payment secrets. Its network stays **GET only**, plus POSTs to the model APIs and the one draft pull request.

## The living lab: a continuous research loop

While Autonomous mode is ON (`/auto on`), PG1 runs lab experiments back to back from its **research agenda**, one at a time, of every kind (research, skill and code). The Autonomous tick runs every 10 minutes and starts the next experiment when:

- **one at a time:** nothing is queued, and nothing running has yet to reach its gate. A code experiment that is only waiting on CI for its gate does not hold the loop.
- **the gap** of `PG1_LAB_GAP_MINUTES` (default 10) has passed since the last one ended.
- **the daily cap** of `PG1_LAB_MAX_PER_DAY` (default 24) experiments in a UTC day has not been reached. Every experiment counts, including your own `/lab start`.
- **backing off:** the free engines are not cooling down (the quota cool-downs from #350). After runs that ended on an engine's quota or rate limit, the gap doubles for each one in a row, up to 4 hours.

**Cost.** At the $0 default (`PG1_DAILY_SPEND_CAP_USD` unset), a lab run uses only the free engines and records $0, so its estimate is $0 and the $0 Autonomous budget (`/auto budget`) does not refuse it. Only a run that will call a paid engine carries the lab's per-experiment budget (`PG1_LAB_BUDGET_USD`) as its estimate, which the Autonomous budget must cover. The Autonomous switch, and its automatic safety OFF, are unchanged.

**Free search.** At $0 the lab's web search is a free search step (`lib/lab/freeSearch.mjs`). It sends GET requests through `lib/netGuard.mjs` to public APIs whose terms allow it:

- the Wikipedia (Wikimedia) API
- the arXiv API, 3 s apart
- the GitHub search API
- the npm registry search
- the PyPI JSON API, for packages the goal names
- OSV, by id, for CVE or GHSA ids the goal names
- Crossref
- the Hacker News (Algolia) API

It sends one request per source per experiment, with an identifying User-Agent and at least 1 s between requests to the same host. A source that answers 429 is skipped for that search. It never scrapes a search engine's result pages. Every finding cites the numbered results it rests on (`[n]`), and the report ends with the source list. The GitHub search uses `PG1_LAB_SEARCH_GITHUB_TOKEN` when you set one (a fine-grained token with **no permissions** beyond public read). Without it, the search runs unauthenticated (10 searches a minute). The experiment job never gets the lab's write token. Set `PG1_LAB_FREE_SEARCH=off` to turn the step off. When it finds nothing, the report says the search was skipped.

**The agenda and memory.** The agenda is the table `pg1_lab_agenda` (migration `supabase/migrations/20261112120000_pg1_lab_agenda.sql`; **run it by hand**). Until then it is kept in memory. It has one row per goal, de-duplicated by the goal's normalised text: goal, kind, priority, status (open, running, done, dropped), `continued_from` (an experiment id), notes and attempts. On its first run after deploy, the loop builds the agenda from `pg1_lab_experiments`:

- Experiments that ended `failed`, `timeout` or `over_budget`, or `done` with the search skipped, become **continue** items carrying their previous findings.
- Finished research findings are proposed as PG1 lessons (`pg1_core_lessons`, status proposed) unless they are already there.
- Experiments that passed the gate and are not promoted **stay as they are**, approval cards included. Their goal is marked done on the agenda.
- Goals are de-duplicated by their normalised text.

After that, every new experiment receives the most relevant earlier findings (the one it continues first, then up to three by shared words, each cut to 1,500 characters) as untrusted notes, and records `continued_from` (on the row once the migration has run, and always in its result). When an experiment ends, its item closes. If it ended unfinished, the item reopens with its findings, up to 3 runs per goal. When nothing is open, PG1 adds its own items from its active missions and its approved lessons.

| Command | What it does |
|---|---|
| `/lab agenda` | The agenda: open and running items first, with their ids. |
| `/lab agenda add "<goal>" [--kind research\|skill\|code]` | Adds a goal at high priority (or reopens it, keeping its findings). |
| `/lab agenda drop <id>` | Drops an item. |
| `/lab agenda top <id>` | Moves an item to the top. |

## From an idea to a merged prototype

What PG1 does by itself, and the two times it asks (since 28 Dec 2026; before that ten ideas were proposed and none was ever built):

1. **Idea.** The Monday scan searches the free public sources on two themes a week, reads PG1's own usage counts, and proposes up to three checks. Code, not the model, then drops an idea that repeats something PG1 has or was proposed before, that names data PG1 does not have (`lib/lab/ideas.mjs` holds the only allowed sources), or that has no evidence PG1 can check.
2. **You are asked: "Build a prototype?"** One card at a time, with a push. Nothing is built before the yes. Declining closes the idea.
3. **Exam, then build.** First an engine that never sees the code writes the input and 12 to 24 cases from the idea alone (`EXAM_SYSTEM`, only for checks on what the caller sends). Four are practice cases; for the rest the builder only ever hears a case's title and the right answer. A tool needs every practice case, 80% of them all and at most one false alarm, and the final card shows the score. This was added because the first tool the lab finished passed every rule and still missed four of five attacks: it had written its own examples. Titles are scrubbed of quoted words and file names, and a second, silent FINAL exam by another engine follows: 75%, at most two false alarms, and the builder only ever hears its score (the lab's second tool had passed the first exam by copying words out of the titles). The exams are written by engines too, so they show a tool is worth looking at, not that it catches everything. Then another free engine writes one self-contained module to a fixed contract (`lib/lab/prototype.mjs`). It is checked without being run; each problem goes back word for word, up to 6 tries in a run.
4. **Test.** PG1's own rules (`lib/prototypes/harness.mjs`), which the lab cannot change, run in the job with no secrets and no network (the whole suite then runs on the pull request). A failure starts another run with the exact failure, up to 5 runs. Then PG1 says plainly that it could not build it.
   For some tools there is also a tougher exam written by hand (`tests/fixtures/prototypes/hand/`): 90% of the attacks and at most 5% false alarms. The builder only hears its score. It was added after a third tool got 13 of 16 on its engine-written exam, then caught 2 of 14 new attacks and flagged 9 of 22 ordinary tools. `check_mcp_server_security` itself is now written by hand.
5. **Checks.** The pull job opens the draft PR and starts the Tests workflow on its branch.
6. **You are asked: merge?** Only after the gate passed. Approving merges it, watches the deploy for an hour and rolls it back if it fails.
7. **Try it.** `/opportunities try <name> {"field":"value"}`, for the signed-in operator only. A prototype is not an MCP, A2A or paid tool. Making it one is separate work.

A merged prototype never runs in PG1's own process. `lib/prototypes/run.mjs` starts a separate one with an empty environment and Node's permission model: no key to read, no file outside `lib/`, no writing, no starting programs, stopped after 15 seconds. Not covered: Node 22's permission model does not block the network, so a hostile module could send out the input the operator typed.

## Secrets and settings to create

In GitHub, under *Settings → Environments → New environment*, create an environment named `lab`. Add these environment secrets to it:

| Secret | What |
|---|---|
| `PG1_LAB_DISPATCH_SECRET` | 32+ random characters. Set the **same value** in Vercel as `PG1_LAB_DISPATCH_SECRET`. |
| `PG1_LAB_ANTHROPIC_API_KEY` and/or `PG1_LAB_GEMINI_API_KEY` | Separate keys for the lab, each with a provider-side spend cap. |
| `PG1_LAB_GITHUB_TOKEN` | The fine-grained token below. |

`PG1_LAB_DISPATCH_SECRET` is always required, in GitHub and in Vercel. The others are optional:

- **Model keys.** With no `PG1_LAB_*` model key, the experiment job uses the repository secrets `ANTHROPIC_API_KEY` and `GEMINI_API_KEY_PAID` (else `GEMINI_API_KEY`) (the ones `claude.yml` and the render workflows already use). The signed per-experiment budget and `PG1_LAB_DAILY_USD` still cap spend, but those keys have no lab-only cap at the provider, so a separate lab key is still the safer choice.
- **Free engines.** At the $0 default the experiment job runs on the free engines only, falling back from one to the next when one is resting or busy: `GEMINI_API_KEY_FREE` (else `GEMINI_API_KEY2`, where the free key is saved today), `GROQ_API_KEY`, `MISTRAL_API_KEY`, `PG1_MODELS_TOKEN` (GitHub Models) and `CLOUDFLARE_AI_TOKEN` with `CLOUDFLARE_ACCOUNT_ID`, each read from the `lab` environment or the repository under exactly that name. A free key saved under any other name is not seen. The more of them are set, the less a run stalls on one engine's per-minute limit.
- **GitHub token.** With no `PG1_LAB_GITHUB_TOKEN`, the pull job uses the built-in `GITHUB_TOKEN` with `contents: write` and `pull-requests: write` (that job only; the workflow default stays `contents: read`). Turn on *Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests*, or the PR call is refused. GitHub never starts workflows for pushes and PRs made with the built-in token, so the pull job starts the Tests workflow on the lab branch itself (`actions: write`, that job only). The promotion gate requires an `npm test` check on the PR head and treats its absence as `CI none`, a failure, so nothing reaches the approval card untested. To start CI, close and reopen the draft PR (or push a commit to `lab/<id>`) yourself; the next `/lab status` re-reads the checks. A fine-grained `PG1_LAB_GITHUB_TOKEN` avoids that step: its PRs trigger Tests normally.

The Supabase service-role key, the wallet and the payment secrets (`SUPABASE_*`, `CDP_*`, `X402_*`) are never given to the lab, whether or not the `PG1_LAB_*` secrets are set.

In Vercel, set `PG1_LAB_DISPATCH_SECRET`, and optionally `PG1_LAB_BUDGET_USD`, `PG1_LAB_DAILY_USD`, `PG1_LAB_GAP_MINUTES` and `PG1_LAB_MAX_PER_DAY`. Optionally add `PG1_LAB_SEARCH_GITHUB_TOKEN` to the `lab` environment in GitHub: a read-only token for the free search's GitHub API calls. The existing `GITHUB_TOKEN` (Actions: read and write) dispatches the workflow and reads its results. To keep these lab permissions on their own token, set `PG1_LAB_DISPATCH_GITHUB_TOKEN` instead.

### Minimal fine-grained token for self-PRs (`PG1_LAB_GITHUB_TOKEN`)

Create it under *GitHub → Settings → Developer settings → Fine-grained tokens*:

- **Resource owner:** `Project-Gifted1`
- **Repository access:** *Only select repositories* → `pg1-ai-agent`
- **Repository permissions:**
  - **Contents: Read and write**, to push the `lab/<id>` branch
  - **Pull requests: Read and write**, to open the draft PR
  - **Metadata: Read-only** (GitHub adds this automatically)
  - everything else: **No access**. That includes no Administration, no Actions, no Workflows, no Secrets and no Environments.
- **Organization permissions:** none
- **Expiration:** 90 days or less. Rotate it before it expires.

This token cannot change branch protection, cannot edit workflows (the Workflows permission is off, so a push that touches `.github/workflows` is refused), and cannot reach any other repository.

### Branch protection to enable on `main`

None of this is assumed to exist today. Under *Settings → Branches → Add branch ruleset* (or *Add rule*) for `main`:

- **Require a pull request before merging**, with at least 1 approval.
- **Dismiss stale approvals** when new commits are pushed.
- **Require status checks to pass**, with the branch up to date. Required checks:
  - `npm test`
  - `browser tests`
- **Block force pushes** and **restrict deletions**.
- **Do not allow bypassing the above settings**: no bypass list, and admins are included.
- **Restrict who can push to matching branches**: only you (the lab token can then push `lab/*` branches but never `main`).

With this in place, a lab pull request reaches `main` only through your review and green CI.

## How a code experiment builds a change

- **The real code first** (`lib/lab/codeContext.mjs`). Before the build call, the runner looks through `lib/`, `api/`, `scripts/` and `tests/` for the names in the goal: identifiers, protocol methods, routes and tool names. It skips files the lab may not change, and puts the matching functions into the prompt with line numbers, about 7,000 tokens at most, as untrusted context.
- **Targeted edits, not whole files** (`lib/lab/edits.mjs`). The model replies `{"summary","edits":[{"path","search","replace"}],"new_files":[{"path","content"}],"tests"}`.
  - Each `search` must match its file **exactly once**, the rule of APPLY_SURGICAL_PATCH. Zero or several matches are refused, naming the file and the edit.
  - New files may be whole.
  - These still hold: the path allow-list, the size limit (counted over what the change writes), and every change needs a test under `tests/`.
  - `scripts/lab-apply.mjs` applies the edits with the same rule on the test and PR jobs.
- **Failures explain themselves.** Each has its own code, in `stages.build.failure`:
  - `no_json`, `truncated` (the engine stopped at its output limit), `empty_edits`, `bad_fields`;
  - `no_match`, `multiple_match` (with the file and edit);
  - `refused_path`, `too_large`, `no_test`.
  - The model's raw reply is kept as `build_reply`, with the engine and model that answered. Secret values and key patterns are scrubbed, and it is capped at 20 KB.
- **Engines.** Free first.
  - A reply cut off or with no JSON on a free engine is retried once on the next free engine, with the format said again.
  - With `PG1_LAB_PAID_BUILD=on` (a repository variable; default off), the build step alone may then use the operator-confirmed, signed budget on a paid engine.
  - The report's "Build calls" list says which engine answered each try, and whether the paid build was off, not needed or used.
- **Don't chase correct behaviour** (`lib/lab/specCheck.mjs`). Before an error PG1 returns to callers becomes a task or an opportunity, PG1 checks it against the spec: JSON-RPC 2.0, the current MCP spec, A2A 1.0 or x402.
  - When the error is the correct answer, it becomes a weekly report line: "correct behaviour, no change", with the source. An unknown method's -32601 is one example.
  - A real, adopted spec method that PG1 doesn't answer becomes a task to support it. For example, `server/discover`, which MCP 2026-07-28 says servers MUST implement.
- **Next step** after a failure (`lib/lab/nextStep.mjs`) says what a retry would do differently, or why it would fail the same way.

## Commands

| Command | What it does |
|---|---|
| `/lab start <goal> [--kind research\|skill\|code] [--skill <name>] [--url <https url>]` | Checks the budgets, records the experiment, and dispatches the workflow with a signed token. |
| `/lab status` | Lists the latest experiments. A finished one is read back: its spend goes on the usage ledger (task `lab`), skill drafts are stored with status `lab`, and the gate runs. |
| `/lab stop <id>` | Cancels the run. |
| `/lab report [id]` | Shows the findings, the spend and the gate's evidence. With no id, the latest experiment. An unfinished experiment is synced with its run first. |

## The lab card

**Kinds and stages.** Without `--kind`, the goal's words choose the kind (`classifyLabKind` in `lib/lab/policy.mjs`). A goal that implements, builds, prototypes or drafts code (a tool, an endpoint, middleware, a component) is a **code** experiment, even when `--kind research` was given. A goal about a skill is a **skill** experiment, and anything else is **research**. Each kind has required stages: research needs research only; skill needs build, test (its evals) and gate; code needs research (a short search-grounded step), build, test (the lab's test run and the draft PR) and gate. A Foundry build's gate is `/foundry approve`. An experiment is `done` only when every required stage passed. A code or skill experiment stays `running` while the gate waits on CI, then ends `done` (gate passed) or `failed` (gate failed, or CI silent for 7 days). Research that comes back empty fails (`research: ...`), never `done`. Every error names the stage it stopped in, and `/lab report` lists what each stage did.

`/lab status` (the latest six), `/lab report` and every lab watch report show a card built from the experiment's row on the server (`lib/lab/card.mjs`). Each card shows the PG1 lab mascot in the pose of the real status (queued taps its clipboard, running stirs its flask, done holds up the result, failed puffs smoke and shrugs, a budget stop turns out an empty pocket). It has a beaker filled to the spend over the budget cap (red from 90%), and the stage track research → build → test → gate, which always agrees with the status. A queued card has no active stage. On a failed card, the stage it stopped at is red and the rest are empty dots. "Over budget" means the spend passed the budget. The runner stops before a call that could cross the budget, so a stop under it reads "near budget" with its stop threshold. On `/lab status` each card carries its own Report button (and Stop while it runs), and no text list repeats the cards. The page keys cards by lab id, so a later card for the same lab replaces the earlier one. Finished states play once and rest; a card restored from a saved chat does not move. Nothing moves under reduced motion.

## How a result gets back

The runner never writes to Supabase or to the Vercel deployment. It uploads its result as the run's artifact `lab-result-<id>`. The deployment pulls it from GitHub with its own token (`PG1_LAB_DISPATCH_GITHUB_TOKEN` or `GITHUB_TOKEN`, which needs Actions: read). The artifact download redirects to blob storage, and the deployment follows that redirect without the token. It then writes the result to `pg1_lab_experiments`. This happens on `/lab status`, on `/lab report`, and every hour from `/api/flags/monitor`.

A finished run always ends as `done`, as the runner's own `failed`, `over_budget` or `timeout`, or as `failed` with the reason in `error`. Possible reasons: no artifact, the artifact list refused (HTTP 401/403/404 means the token lacks Actions: read), an unreadable zip, or no `result.json`. Only a transient read failure (network, 429, 5xx) waits, for at most 30 minutes after the run ended. The reason is shown in `/lab report` while it waits. A result Postgres cannot store as is gets cleaned (NUL characters removed). If the full result still cannot be stored, the outcome and spend are stored with the report cut to 8000 characters. Spend goes on the ledger only after the record is written, so a retry never counts it twice.
| `/promote` | Lists the feature flags. |
| `/promote <flag>` | Moves a flag from operator-only to public. |

## The promotion gate

A candidate reaches your approval card only after passing all four checks. The card shows the evidence for each:

1. **Evals or CI:** for a skill, every lab eval passed; for code, CI is green on the draft PR's head.
2. **Safety:** no secrets, no override or injection phrasing, no code in skills, `allowed_tools` within the allowlist, and changed files only in allowed paths.
3. **Licence:** every new data source cites its resale terms (a licence and an https terms URL).
4. **Cost:** when the candidate is priced, the price is at least 1.5 × the worst-case cost.

Approving turns the candidate on **for the operator only**: a skill becomes active, and a code change is marked approved for you to merge. A feature flag is created at stage `operator`. `/promote <flag>` makes it public.

Every hour, `/api/flags/monitor` checks each live flag over the last hour. If its error rate is over its threshold (default 25%, from 5 calls), or its cost per call is over its threshold, the monitor switches the flag off and adds an alert to your error log.
