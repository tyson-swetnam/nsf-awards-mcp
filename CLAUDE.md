# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MCP server (TypeScript, ESM, `@modelcontextprotocol/server` v2.4) for the public U.S. NSF Award API.
It exposes five read-only tools: `search_nsf_awards`, `search_by_institution`, `search_by_pi`,
`get_award_details` and `get_project_outcomes`. It also offers two resource templates,
`nsf://award/{id}` and `nsf://award/{id}/outcomes`. It serves MCP 2025-11-25 and 2026-07-28 over
stdio (the default) or Streamable HTTP (`--http` or `MCP_TRANSPORT=http`). `.mcp.json` registers
the built server with Claude Code.

## Commands

```bash
npm run build                 # tsc -> build/
npm run dev                   # tsx watch src/index.ts
npm test                      # offline Jest suite (NSF client mocked); tests/live is excluded
npx jest tests/tools/search-by-pi.test.ts   # one file
npx jest -t "includeCoPIs"                  # tests matching a name
npm run test:live             # builds, then NSF_LIVE=1 Jest against the real API (slow, serial)
npm run validate:live         # fast live smoke test of the built server over stdio
npm run lint                  # eslint over src/ and tests/
npm run type-check            # tsc for src (tsconfig.json) and tests (tsconfig.test.json)
npm run format:check          # prettier check, as in CI; npm run format fixes it
MCP_TRANSPORT=http PORT=3000 node build/index.js     # HTTP mode: /mcp and /health
scripts/probe-nsf-api.sh [outdir]   # raw curl probes of API parameters (default outdir live-probe/, git-ignored)
scripts/check-docs.sh [--build]     # validate docs/ as an OKF 0.3 bundle; --build renders it with Pages' Jekyll (Docker)
```

CI (`.github/workflows/ci.yml`) gates on type-check, lint, prettier, test and build. It then smoke-tests
the Docker image's MCP handshake over stdio and HTTP. `.github/workflows/live-api.yml` runs
`test:live` weekly and on demand. `.github/workflows/pages.yml` validates and builds `docs/`, and deploys it to
GitHub Pages from `main`. For end-to-end checks, use the `/verify` skill
(`.claude/skills/verify/SKILL.md`).

## Architecture

Request flow: `src/index.ts` (transport) → `src/server.ts` (`createServer` factory) → `src/tools/*`
→ `nsfApiClient` (`src/client/nsf-api-client.ts`) → NSF API.

- **Entry and transports.** `index.ts` calls `serveStdio(factory)` or `startHttpServer()` in
  `http.ts`. The HTTP server is `createMcpHandler` + `toNodeHandler` from
  `@modelcontextprotocol/node`, plus `/health` and Host/Origin checks. It is configured by `HOST`
  (default 127.0.0.1), `PORT`, `MCP_ALLOWED_HOSTS` and `MCP_ALLOWED_ORIGINS`. Both transports pick
  the protocol era per connection or request and build servers from the same factory.
- **Server (`server.ts`).** Registers each tool with its Zod `inputSchema` and `outputSchema` and
  read-only annotations. `toCallToolResult` returns `structuredContent` plus a text copy, and search
  results also get a paging-hint line. A handler that throws becomes an `isError` result.
  `SERVER_INSTRUCTIONS` tells the model the API's quirks. The resource templates are registered here
  too.
- **Tools** are `{ name, title, description, inputSchema, outputSchema, handler(args, ctx) }`.
  - The SDK has already validated `args` and applied defaults, so handlers must not re-parse them.
  - Handlers return data or throw (`NotFoundError` in `tools/shared.ts`). `ctx.signal` carries
    client cancellation down to axios.
  - Search tools share `buildSearchOutput`, which produces
    `{awards, totalResults, offset, limit, returned, hasMore, nextOffset?, capped, pageSummary, hint}`.
    Records are summaries by default (`detail: 'full'` or `printFields` override that). Full
    search records leave out the outcomes report and publications, which `printFields` can still
    name. The paging hint is in the data as `hint` and repeated as a second text block, because
    some clients forward only one block.
  - To add a tool: put its schemas in `src/types/mcp-tools.types.ts`, write `src/tools/<tool>.ts`,
    export it from `tools/index.ts` and register it in `createServer`.
- **Tool inputs are not API params.** Handlers map the friendlier names:
  - `startDateFrom/To` → `startDateStart/End` and `expDateFrom/To` → `expDateStart/End`
  - `limit` → `rpp`
  - `status` (and the deprecated `includeExpired`) → `ActiveAwards` / `ExpiredAwards`

  The schemas reject bad dates and reversed ranges up front, so a typo errors instead of silently
  widening a search.
- **Client.** Owns every upstream quirk:
  - Normalizes dates and clamps `rpp`.
  - Phrase-quotes `PHRASE_FIELDS`.
  - Turns HTTP-200 `serviceNotification` errors into thrown errors.
  - Retries network errors, 5xx and 429, but not cancellations.
  - Normalizes every record through `normalizeAward` (`src/utils/normalize.ts`): amounts become
    numbers, flags become booleans, `pi`/`coPDPI` become `{name, email, former}`,
    `piMiddeInitial` becomes `piMiddleInitial`, and it adds `hasOutcomesReport`.
  - `searchAllPages`, used by `search_by_pi` with `includeCoPIs`, refuses searches over 250
    matches.
    - It fetches a first page of 25, then the remainder in one large page.
    - It caches merged results for 5 minutes, and concurrent callers share one fetch.
    - Each caller's `AbortSignal` only abandons its own wait.
  - Configured by `NSF_API_BASE_URL`, `NSF_API_TIMEOUT_MS`, `NSF_API_MAX_RETRIES` and
    `NSF_API_CACHE_TTL_MS`.
- **Output schemas are loose** (`z.looseObject`, mostly optional fields) on purpose. Clients validate
  `structuredContent` against them, so a strict schema would turn upstream data drift into tool
  errors.
- **Logging** (`src/utils/logger.ts`, winston) goes entirely to **stderr**, because stdout carries
  the stdio protocol. Never `console.log` in `src/`.
- **ESM, `NodeNext`.** Relative imports in `src/` need the `.js` extension. Jest runs CommonJS
  (ts-jest, `isolatedModules`): its `moduleNameMapper` strips `.js` and maps `src/version.ts`
  (which uses `import.meta`) to `tests/support/version.ts`.
- **Version.** `package.json` is the only version source. `src/version.ts` feeds both `SERVER_INFO`
  and the client User-Agent.

## Testing

- Unit tests (`tests/client`, `tests/tools`, `tests/utils`) build data from real, trimmed API
  responses in `tests/fixtures/` run through `normalizeAward`. Don't hand-write numeric amounts:
  the live API sends strings.
- `tests/server/` drives `createServer()` in process on both eras:
  - **Legacy:** `InMemoryTransport` + `server.connect`.
  - **Modern:** `serveStdio(factory, { transport })` with a client pinned to `2026-07-28`.

  It also tests the HTTP app on an ephemeral port.
- Mock the API by `jest.spyOn(nsfApiClient, ...)` or with axios-mock-adapter on the client's axios
  instance.
- `tests/setup.ts` mocks the logger. Unless `NSF_LIVE=1`, it also points the client at a closed
  local port, so an unmocked request fails instead of reaching the real API.
- `tests/live/` only runs with `NSF_LIVE=1`.
  - Use discriminating assertions: the filtered total is below the `keyword=wildfire` baseline,
    and every record satisfies the filter.
  - Never assert exact counts, because the data changes.
  - Fixture awards: 2632685 (full field set), 1114898 (has an outcomes report), 9307607 (no report).

## Documentation site (`docs/`)

`docs/` is an Open Knowledge Format (OKF) v0.3 bundle, rendered by Jekyll at
https://tyson-swetnam.github.io/nsf-awards-mcp/. Keep it OKF-conformant:
- A concept is a `.md` file whose frontmatter has `type`. Each records `sources` (GitHub URLs of the files its facts
  come from), cites claims with footnotes whose labels are source ids, and has `generated: { by, at }`.
- Never add `verified` or a `human:` actor unless that person confirmed the page and gave their id.
- `index.md` (below the root) and `log.md` have no frontmatter. Add a dated `log.md` entry for each change.
- Body links are file-relative `.md` links, because the site lives under `/nsf-awards-mcp/`. Never write `{{` or `{%`
  (Liquid), and escape `|` in table cells.
- When code behaviour changes, update the matching pages, then run `scripts/check-docs.sh`. The Jekyll layout in
  `docs/_layouts/` and `docs/_includes/` renders the OKF frontmatter, so concept files need no Jekyll keys.

## NSF API Integration

**Base URL:** `https://www.research.gov/awardapi-service/v1/`

**Key Endpoints:**
- `/awards.{format}`: search awards
- `/awards/{id}.{format}`: get a specific award
- `/awards/{id}/projectoutcomes.{format}`: get project outcomes

**Important API Constraints:**
- Date format must be mm/dd/yyyy
- No authentication required
- Public data only
- Tools page 25 records at a time (to keep results small). The API itself serves larger pages:
  `rpp=250` returns 250 records (verified 2026-12-04). `searchAllPages` uses this to fetch a merged
  search in two requests.

**Live API behaviour** (verified 2026-10-11 to 2026-12-04; see `scripts/probe-nsf-api.sh`):
- **Rejected parameters** come back as HTTP 200 with `response.serviceNotification`
  (`AwardAPI-002 Invalid parameter(s) {...}`), not an error status. The client turns these into
  errors.
- **Parameter names.**
  - Date ranges are `startDateStart/End`, `expDateStart/End` and `dateStart/End`.
  - Invalid: the `*From/*To` date spellings, `awardsDateStart/End`, `awardeeOrganization`,
    `nsfOrganization`, `nsfDirectorateName`, `awardType`, `fundingAgencyCode`,
    `awardingAgencyCode`, `perfState`, `sortBy`, `sortDir` and `estimatedAwardAmountFrom/To`.
  - `dateStart/End` filter the record's `date` (award action date), not `startDate`.
- **Accepted but useless:**
  - `printFields` is ignored (full records always return).
  - `agency=NSF` changes nothing.
  - `awardAgencyCode` and `primaryProgram` return 0 for every value (verified 2026-10-20).
  - `projectOutcomesOnly=true` returns 0.

  The tools don't offer any of these.
- **Verified filters:** `awardeeZipCode`, `awardeeDistrictCode` (e.g. AZ07), `cfdaNumber`,
  `parentUeiNumber`, `id`, and both country codes (2026-12-04).
- **Phrase quoting.** Unquoted multi-word `awardeeName`, `perfLocation` and `fundProgramName` match
  any word; quoting them matches the phrase (the client does this). Quoting is per field: quoted
  `pdPIName`/`coPDPI` return nothing, quoted `piLastName` matches more, and `awardeeCity` matches
  any word either way.
- **Name matching.** `coPDPI` with a full name ("First Last") matches that person; a last name alone
  matches every Co-PI with the surname. `piFirstName` on its own is fuzzy, and `piLastName` is a
  prefix match ("Roos" also finds Roosevelt). Unquoted `pdPIName` matches whole words, so "First
  Last" finds that person (Christopher Roos: `pdPIName` 4, `piFirstName` + `piLastName` 6;
  verified 2026-12-05). `search_by_pi` therefore sends `pdPIName`, plus `piLastName` for a surname
  alone.
- **Keyword syntax.** Space-separated words match any of them; uppercase `AND` requires all. The API
  reads everything from the first `"` to the last as one phrase, so two quoted phrases match almost
  nothing, and an unmatched quote or parenthesis fails with FATAL `AwardAPI-004`. The keyword
  schema rejects all three.
- **Status.** `ActiveAwards=true` and `ExpiredAwards=true` filter by status, and the two counts sum
  to the unfiltered count.
- **Paging.**
  - `offset` is a 0-based record offset.
  - `response.metadata.totalCount` gives the total (capped at 10000).
  - Results are ordered by `startDate` descending, but ties are not stable between calls.
  - A request with `offset + rpp > 10000` returns HTTP 200 with no records and a
    `notificationType: "FATAL"` notice (AwardAPI-004). The client shortens such pages to end at
    record 10000, and treats FATAL notices like ERROR ones.
- **Missing records.** A missing award id returns HTTP 200 with `award: []`, not a 404. The client
  therefore treats a 404, or any body without a `response` object, as an error rather than "not
  found".
- **Record values.**
  - Every value is a string: amounts (`"1498027"`), `activeAwd`/`histAwd` (`"true"`) and
    `publicAccessMandate` (`"1"`). Absent values are often `""`.
  - `primaryProgram` is an array.
  - `pi`/`coPDPI` entries are `"Name email"` and may contain `(Former)`.
  - The API spells the field `piMiddeInitial`.
  - The detail and outcomes endpoints return the same full record.
- **Outcomes report.** `/awards/{id}/projectoutcomes.json` returns `response.award[]`. The report is
  the HTML field `projectOutComesReport` (capital C), which older awards and active awards lack.

## Git Workflow

After each successful prompt completion, commit changes to track development progress. Use
conventional prefixes (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`), a summary line
of 50 characters or less, a blank line, then a detailed body covering:
- what changed
- why
- important technical decisions
- which files are affected

This keeps a clear state history to revert to and resume from across sessions.
