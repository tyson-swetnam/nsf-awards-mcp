# Developer Guide

How the NSF Awards MCP Server is put together, how to test it, and how to change it.

## Contents

- [Setup](#setup)
- [Scripts](#scripts)
- [Project layout](#project-layout)
- [Architecture](#architecture)
- [Testing](#testing)
- [Code quality](#code-quality)
- [Adding or changing a tool](#adding-or-changing-a-tool)
- [Releasing](#releasing)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)

## Setup

Requires Node.js 20 or later (CI uses 22).

```bash
git clone https://github.com/tyson-swetnam/nsf-awards-mcp.git
cd nsf-awards-mcp
npm install
npm run build
npm test
```

The project is an ES module package (`"type": "module"`) compiled by `tsc` with `module: NodeNext` from `src/` to `build/`. Relative imports in `src/` therefore end in `.js`.

## Scripts

| Command                 | What it does                                                                   |
| ----------------------- | ------------------------------------------------------------------------------ |
| `npm run build`         | Compile `src/` to `build/` (`tsc`)                                             |
| `npm run dev`           | Run `src/index.ts` with `tsx watch` (stdio; add `MCP_TRANSPORT=http` for HTTP) |
| `npm start`             | `node build/index.js`                                                          |
| `npm test`              | Offline Jest suite (API mocked)                                                |
| `npm run test:watch`    | Jest in watch mode                                                             |
| `npm run test:live`     | Build, then run the live tests against the real NSF API (`NSF_LIVE=1`)         |
| `npm run validate:live` | Fast live smoke run of the built server (`scripts/validate-live.mjs`)          |
| `npm run lint`          | ESLint over `src/` and `tests/`                                                |
| `npm run type-check`    | `tsc` for `src/` (`tsconfig.json`) and `tests/` (`tsconfig.test.json`)         |
| `npm run format`        | Prettier `--write` over `src/` and `tests/`                                    |
| `npm run format:check`  | Prettier `--check` over `src/` and `tests/`, as CI runs it                     |

## Project layout

```
src/
  index.ts                 Entry point: stdio by default, HTTP with --http or MCP_TRANSPORT=http
  server.ts                createServer(): McpServer with SERVER_INFO and SERVER_INSTRUCTIONS,
                           the 5 tools and 2 resource templates; toCallToolResult(), pagingHint()
  http.ts                  createHttpApp() / startHttpServer(): /mcp, GET /health, Host/Origin
                           checks; httpOptionsFromEnv()
  version.ts               PACKAGE_NAME and VERSION, read from package.json (single version source)
  client/
    nsf-api-client.ts      NSFApiClient: all NSF API quirks, retries, normalization, cache
  tools/
    shared.ts              ToolDefinition, NotFoundError, shapeAward, statusParams, buildSearchOutput
    search-awards.ts       search_nsf_awards (toSearchParams maps tool args to API params)
    search-by-institution.ts
    search-by-pi.ts        includes the PI + Co-PI merge (namesPerson, byStartDateDesc)
    get-award-details.ts
    get-project-outcomes.ts
    index.ts               exports every tool
  types/
    mcp-tools.types.ts     Zod input schemas (with range checks) and output schemas
    nsf-api.types.ts       RawNSFAward (as the API sends it), NSFAward (normalized), params
  utils/
    normalize.ts           normalizeAward, parsePerson, toSummary, SUMMARY_FIELDS, PUBLICATION_FIELDS,
                           pickFields, parseFieldList
    date-utils.ts          normalizeToNSFDate and friends (time-zone independent)
    html-utils.ts          htmlToText for outcome reports (entities decoded by the `entities` package)
    logger.ts              winston logger, stderr only
tests/
  client/ tools/ server/ utils/   offline unit tests
  live/                    live API tests (only run by npm run test:live)
  fixtures/                real, trimmed NSF API responses
  support/                 Jest stand-ins (version.ts)
  setup.ts                 mocks the logger; points the client at a closed port unless NSF_LIVE=1
scripts/
  validate-live.mjs        live smoke run of the built server
  probe-nsf-api.sh         raw API probes behind the documented API behaviour
deployment/                Cloud Run, AWS, nginx and systemd examples
```

## Architecture

**One server factory, two transports.** `createServer()` in `server.ts` builds a complete `McpServer` and has no process or transport concerns. `index.ts` hands the factory to `serveStdio` from `@modelcontextprotocol/server/stdio`; `http.ts` hands it to `createMcpHandler` and serves it through `toNodeHandler` from `@modelcontextprotocol/node`. The SDK (2.4) picks the protocol era per connection: 2026-07-28 clients negotiate with `server/discover`, 2025-11-25 clients with `initialize`, and both get identical tools.

**Tools are plain definitions.** Each tool module exports a `ToolDefinition` (`name`, `title`, `description`, `inputSchema`, `outputSchema`, `handler`). `server.ts` registers them with read-only annotations. The SDK validates arguments against the Zod input schema and applies defaults before the handler runs, so handlers receive complete, typed input. A handler returns data matching its output schema or throws; `toCallToolResult()` turns data into `{ structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }, pagingHint?] }`, and the registration wrapper in `server.ts` turns a thrown error into `{ isError: true, content: [{ type: 'text', text: message }] }`. The paging hint is added only for search envelopes.

**The client owns the API's quirks** so tools see clean records:

- dates normalized to `mm/dd/yyyy` (an invalid date throws instead of silently dropping the filter)
- `rpp` clamped to 1-25 for tool pages (`searchAllPages` asks for larger pages) and never past record 10000; empty parameters dropped
- multi-word `awardeeName`, `perfLocation` and `fundProgramName` wrapped in quotes (the API otherwise matches any word)
- HTTP-200 `serviceNotification` errors (`AwardAPI-002`, and `FATAL` notices such as `AwardAPI-004`) thrown as errors
- an empty `award` list for a single award mapped to `null` (tools turn that into `NotFoundError`); a 404, or any body without a `response` object, is an error, never "not found"
- records passed through `normalizeAward()` (numbers, booleans, parsed people, `piMiddleInitial`, `hasOutcomesReport`)
- retries via `axios-retry` for network errors, timeouts, 5xx and 429, never for cancellations; tool calls pass the request's `AbortSignal`
- `searchAllPages()` fetches a whole search (refusing more than 250 matches): a first page of 25 to learn the total, then the remainder in one larger request (the API serves pages above 25 when asked). It caches the result for `cacheTtlMs` and shares one fetch between concurrent callers, so a caller's cancellation only abandons its own wait. Only the `includeCoPIs` merge uses it.

`CLAUDE.md` records the verified live API behaviour (accepted parameter names, quoting rules per field, the 10,000 cap). Check new parameters against the live API before relying on them; `scripts/probe-nsf-api.sh` shows how.

**Output shaping** lives in `tools/shared.ts`: `shapeAward()` returns a summary (`toSummary`), the full record, or a `printFields` projection; `buildSearchOutput()` builds the envelope (`awards`, `totalResults`, `offset`, `limit`, `returned`, `hasMore`, `nextOffset`, `capped`, `pageSummary`).

## Testing

### Offline suite

```bash
npm test                                   # everything under tests/ except live tests
npx jest tests/tools/search-by-pi.test.ts  # one file
npx jest -t "includeCoPIs"                 # tests whose name matches
npm test -- --coverage                     # coverage report in coverage/
```

Jest runs through `ts-jest` as CommonJS (`jest.config.cjs`). `src/version.ts` uses `import.meta`, so a `moduleNameMapper` swaps in `tests/support/version.ts`, which reads the same `package.json`. `tests/setup.ts` mocks the logger and, unless `NSF_LIVE=1`, points the client at a closed local port with no retries, so a request a test forgot to mock fails fast instead of reaching the real API.

Conventions:

- **Build test data from fixtures.** `tests/fixtures/` holds real, trimmed API responses (award 1114898 with an outcomes report and Co-PIs, a former Co-PI, 9307607 without a report, a 3-award search page, a missing award, an `AwardAPI-002` error, an XML page). Use `normalizeAward(fixture.response.award[0])` so mocks carry real shapes; hand-written numeric amounts once hid a string-concatenation bug.
- **Mock at the client boundary.** For tool and server tests, `jest.spyOn(nsfApiClient, 'searchAwards' | 'searchAllPages' | 'getAward' | 'getProjectOutcomes')`. Don't automock the client module; that also mocks constants such as `NSF_RESULT_CAP`.
- **Mock HTTP for client tests** with `axios-mock-adapter` on the client's private axios instance:

  ```ts
  import MockAdapter from 'axios-mock-adapter';
  import type { AxiosInstance } from 'axios';
  import { NSFApiClient } from '../../src/client/nsf-api-client';

  const client = new NSFApiClient({ maxRetries: 0, cacheTtlMs: 0 });
  const mock = new MockAdapter((client as unknown as { client: AxiosInstance }).client);
  mock.onGet('/awards.json').reply(200, fixture);
  ```

- **Parse before calling a handler.** Handlers expect validated input, so call `Schema.parse(input)` first (or pass a complete object).
- **Drive the real server in-process** with `InMemoryTransport` and `McpServer` from `@modelcontextprotocol/server` and `Client` from `@modelcontextprotocol/client`, or `createHttpApp()` on an ephemeral port with `StreamableHTTPClientTransport`.

### Live tests

```bash
npm run test:live       # builds, then runs the live tests against the real NSF API (NSF_LIVE=1)
npm run validate:live   # builds, then a quick end-to-end smoke run over stdio
```

Live tests need network access and are skipped by `npm test`. The weekly workflow `.github/workflows/live-api.yml` runs them in CI to catch upstream API changes. Known-good fixtures: award 2632685 (full field set), 1114898 (has a Project Outcomes Report), 9307607 (no report).

For ad-hoc end-to-end checks of the built server with a real MCP client (stdio and HTTP), see `.claude/skills/verify/SKILL.md`.

## Code quality

CI (`.github/workflows/ci.yml`, Node 22) runs, in order:

```bash
npm ci
npm run type-check
npm run lint
npm run format:check
npm test
npm run build
```

It then builds the Docker image and smoke-tests it over stdio (an `initialize` handshake) and over HTTP (`/health` plus an `initialize` POST to `/mcp`). Run the same commands locally before pushing; `npm run format` fixes formatting.

Style: TypeScript strict mode, no `any`, Prettier settings in `.prettierrc` (single quotes, no trailing commas, 100 columns), ESLint 10 flat config in `eslint.config.js`. Comments explain why, not what.

## Adding or changing a tool

1. **Schemas** in `src/types/mcp-tools.types.ts`: a Zod input schema (with `.describe()` on every field, since descriptions are what the model reads) and an output schema. Reuse the shared pieces (`pagination`, `output`, `status`, date and amount helpers) and add `.superRefine(checkRanges)` for ranges.
2. **Tool module** in `src/tools/your-tool.ts`:

   ```ts
   import { YourToolSchema, YourToolOutputSchema } from '../types/mcp-tools.types.js';
   import { nsfApiClient } from '../client/nsf-api-client.js';
   import { NotFoundError, type ToolDefinition } from './shared.js';

   export const yourTool: ToolDefinition<typeof YourToolSchema, typeof YourToolOutputSchema> = {
     name: 'your_tool',
     title: 'Your Tool',
     description: 'What it does and when to use it.',
     inputSchema: YourToolSchema,
     outputSchema: YourToolOutputSchema,
     handler: async (input, ctx) => {
       const award = await nsfApiClient.getAward(input.awardId, { signal: ctx?.signal });
       if (!award) {
         throw new NotFoundError(`No NSF award found with ID ${input.awardId}`);
       }
       return { award };
     }
   };
   ```

   Return plain data; `server.ts` wraps it. Search tools should return `buildSearchOutput(...)` so they share the envelope and paging hint.

3. **Export** it from `src/tools/index.ts` and **register** it in `createServer()` in `src/server.ts` with `registerTool(server, yourTool)`.
4. **Test** it with fixtures (see [Testing](#testing)), and add a live check if it uses new API parameters.
5. **Document** it in `USAGE.md` (parameters and output) and `README.md` (tools table). If it changes server behaviour assistants should know about, update `SERVER_INSTRUCTIONS` in `server.ts`.

New API parameters go in `NSFSearchParams` (`src/types/nsf-api.types.ts`) only after checking them against the live API: it answers unknown names with HTTP 200 and `AwardAPI-002`, and accepts some names it then ignores.

## Releasing

1. Bump `version` in `package.json`. It is the only version the code reads: `src/version.ts` uses it for the server info, the `/health` response and the API client's User-Agent. The static version labels in `Dockerfile`, `docker-compose.yml` and `deployment/gcp/cloud-run.yaml` are separate; bump them by hand.
2. Run the [CI commands](#code-quality) and `npm run test:live`.
3. Commit (`chore: release vX.Y.Z`), tag `vX.Y.Z` and push the tag. CI builds and pushes the multi-arch image to GHCR and creates a GitHub release for `v*` tags.

## Troubleshooting

- **`Cannot find module '@modelcontextprotocol/server'`**: `rm -rf node_modules && npm install`.
- **`MODULE_NOT_FOUND` for `build/index.js`**: run `npm run build`.
- **Jest fails on `import.meta`**: something imports `src/version.ts` through a path the `moduleNameMapper` in `jest.config.cjs` doesn't match; import it as `./version.js` / `../version.js`.
- **A live test fails but unit tests pass**: compare with the raw API (`curl -s -G https://www.research.gov/awardapi-service/v1/awards.json --data-urlencode keyword=wildfire --data-urlencode rpp=1`) to tell a server bug from an upstream change.
- **Debug logging**: `LOG_LEVEL=debug npm run dev` logs every API request. Logs go to stderr; never write to stdout in stdio mode.
- **HTTP mode locally**: `MCP_TRANSPORT=http PORT=3917 npm run dev`, then `curl http://127.0.0.1:3917/health`.

## Contributing

1. Fork, then branch from `main` (`feat/...`, `fix/...`).
2. Make the change with tests; keep `src/` and `tests/` passing type-check, lint and Prettier.
3. Use conventional commit prefixes: `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`.
4. Open a pull request against `main`; CI must pass.

## Resources

- [MCP specification](https://modelcontextprotocol.io/)
- [MCP TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/)
- [NSF Award API](https://www.research.gov/common/webapi/awardapisearch-v1.htm)
