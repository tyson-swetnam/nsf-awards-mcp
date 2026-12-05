---
type: Architecture
title: Request flow
description: "How a tool call travels from the transport through createServer, the tool handler and the NSF API client, and how results, errors and output schemas are shaped on the way back."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
tags: [architecture, server, tools, errors, output-schema]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: src/server.ts (createServer, registerTool, toCallToolResult)
  - id: tools-shared
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: src/tools/shared.ts (ToolDefinition, NotFoundError, shapeAward, statusParams, buildSearchOutput, pagingHint)
  - id: tools-index
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/index.ts
    title: src/tools/index.ts
  - id: tool-modules
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/src/tools
    title: Tool modules in src/tools
  - id: tool-schemas
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process server tests on both protocol eras
  - id: logger
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/logger.ts
    title: src/utils/logger.ts
  - id: claude-md
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: CLAUDE.md, Architecture section
  - id: dev-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Developer guide (Setup, Architecture, Troubleshooting)
---

# Request flow

Every MCP request follows one path through the code: the transport in [`src/index.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts) (or [`src/http.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts)) hands the request to a server built by `createServer()` in [`src/server.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts). The server dispatches a tool call to a handler in [`src/tools/`](https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/src/tools), which calls the shared `nsfApiClient` in [`src/client/nsf-api-client.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts), which calls the NSF Award API.[^claude-md]

```text
src/index.ts  (stdio)         src/http.ts  (Streamable HTTP, /mcp)
        \                           /
         createServer()  in src/server.ts
                 |
         registerTool wrapper  ->  tool.handler(args, { signal })   src/tools/*.ts
                                          |
                                   nsfApiClient                     src/client/nsf-api-client.ts
                                          |
                     https://www.research.gov/awardapi-service/v1/
```

This page covers the middle of that path: how tools are defined and registered, what a handler may assume, how its return value becomes an MCP result, and the three ways a call can fail. The transport layer is in [Transports](transports.md), the client in [NSF API client](nsf-api-client.md), and record shaping in [Normalization](normalization.md).

## The server factory

`createServer()` builds a fresh `McpServer` with `SERVER_INFO` and `SERVER_INSTRUCTIONS`, registers the five tools, then registers the two resource templates. It has no process or transport concerns, so the stdio entry, the HTTP entry and the tests all build identical servers from it.[^server-source]

The tools are registered in this order: `search_nsf_awards`, `get_award_details`, `get_project_outcomes`, `search_by_institution`, `search_by_pi`. Each is registered by name through `registerTool(server, tool)`; [`src/tools/index.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/index.ts) also exports an `allTools` array, but `createServer()` does not use it.[^server-source][^tools-index]

`SERVER_INFO` is:

| Field | Value |
|---|---|
| `name` | `PACKAGE_NAME` from `package.json` (`nsf-awards-mcp`) |
| `title` | `NSF Awards` |
| `version` | `VERSION` from `package.json` |
| `description` | `Search and read U.S. National Science Foundation awards via the NSF Award API` |
| `websiteUrl` | `https://www.research.gov/common/webapi/awardapisearch-v1.htm` |

The name and version come from [`src/version.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/version.ts), which reads `package.json`; it is the only version source and also feeds the client User-Agent.[^server-source][^claude-md] `SERVER_INSTRUCTIONS` is the text the server sends to the model about the API's quirks; see [MCP protocol](../reference/mcp-protocol.md).

## Tool definitions

A tool is a plain object of type `ToolDefinition<I, O>` from [`src/tools/shared.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts):[^tools-shared]

| Field | Type | Meaning |
|---|---|---|
| `name` | `string` | Tool name, e.g. `search_nsf_awards` |
| `title` | `string` | Display title, also used as the `title` annotation |
| `description` | `string` | What the model reads to choose the tool |
| `inputSchema` | Zod schema `I` | Validated by the SDK before the handler runs |
| `outputSchema` | Zod schema `O` | `structuredContent` is validated against it |
| `handler` | `(args: z.output<I>, ctx?: ToolContext) => Promise<z.output<O>>` | Returns data or throws |

`ToolContext` has a single optional field, `signal?: AbortSignal`, which is aborted when the client cancels the request.[^tools-shared]

The schemas live in [`src/types/mcp-tools.types.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts). The per-tool pages are [search_nsf_awards](../tools/search-nsf-awards.md), [search_by_institution](../tools/search-by-institution.md), [search_by_pi](../tools/search-by-pi.md), [get_award_details](../tools/get-award-details.md) and [get_project_outcomes](../tools/get-project-outcomes.md). To add one, follow [Adding a tool](../development/adding-a-tool.md).

## Registration and annotations

`registerTool()` in `server.ts` passes each definition to `McpServer.registerTool` with the same annotations for every tool:[^server-source]

| Annotation | Value |
|---|---|
| `title` | the tool's `title` |
| `readOnlyHint` | `true` |
| `destructiveHint` | `false` |
| `idempotentHint` | `true` |
| `openWorldHint` | `true` |

`McpServer.registerTool` has overloads that tie the callback's result type to the specific output schema. `server.ts` casts it to a looser signature (`LooseRegisterTool`) so that one helper can register every tool.[^server-source]

## What a handler can assume

The SDK validates the arguments against the Zod input schema and applies its defaults before the handler runs, so a handler receives complete, typed input and must not parse it again.[^claude-md][^dev-guide] For example, `offset` arrives as `0` and `limit` as `25` when the caller left them out, and `detail` arrives as `summary`.[^tool-schemas]

Tool inputs are not API parameters. Handlers map the friendlier tool names to the names the API accepts:[^claude-md][^tool-modules]

| Tool input | API parameter |
|---|---|
| `startDateFrom` / `startDateTo` | `startDateStart` / `startDateEnd` |
| `expDateFrom` / `expDateTo` | `expDateStart` / `expDateEnd` |
| `limit` | `rpp` |
| `status` (and the deprecated `includeExpired`) | `ActiveAwards` / `ExpiredAwards` via `statusParams()` |
| `institutionName` (search_by_institution), `institution` (search_by_pi) | `awardeeName` |
| `stateCode` | `awardeeStateCode` |
| `city` (search_by_institution) | `awardeeCity` |
| `firstName` / `lastName` (search_by_pi) | `pdPIName="<firstName> <lastName>"`; with `lastName` alone, `pdPIName` and `piLastName`; `coPDPI` for the Co-PI search |

`statusParams(status, includeExpired)` resolves `status`, falling back to `active` when `includeExpired` is `false` and to `all` otherwise. It returns `{ ActiveAwards: true }` for `active`, `{ ExpiredAwards: true }` for `expired`, and no flag for `all`.[^tools-shared] The full parameter lists are in [Shared search parameters](../tools/shared-search-parameters.md).

## From data to a tool result

A handler returns plain data. Search tools build it with `buildSearchOutput()`, which produces `{awards, totalResults, offset, returned, hasMore, nextOffset?, capped, limit, pageSummary, hint}` and shapes each record with `shapeAward()` (see [Normalization](normalization.md) and [Search results](../reference/search-results.md)).[^tools-shared]

The `registerTool` wrapper times the call, logs `Tool call completed` with the tool name and elapsed milliseconds, and passes the data to `toCallToolResult()`:[^server-source]

```json
{
  "content": [
    { "type": "text", "text": "<JSON.stringify(data)>" },
    { "type": "text", "text": "<data.hint, search results only>" }
  ],
  "structuredContent": "<data>"
}
```

The second text block repeats `data.hint`, and is appended only when `data.hint` is a string. `buildSearchOutput()` sets `hint` with `pagingHint()` (both in `src/tools/shared.ts`), so only the search envelope has one.[^server-source][^tools-shared] The hint is in the data itself because some clients, Claude Code among them, forward only the structured content or the first block to the model, so a hint only in the second block never reached it.[^server-source] It reads:

```text
Showing <returned> of <total> matching awards (offset <offset>). More results are available: call again with offset=<nextOffset>. The NSF API caps counts and paging at 10,000; narrow the search to reach the rest.
```

The middle sentence appears only when `hasMore` is true and `nextOffset` is defined. The last sentence and the `10000+` form of `<total>` appear only when `capped` is true.[^tools-shared][^server-tests]

## Errors

A tool call can fail in three places. All three reach the client as a tool result with `isError: true` and a text message, not as a JSON-RPC protocol error.[^server-tests]

| Where | Cause | Message |
|---|---|---|
| Input validation (SDK, before the handler) | Arguments fail the Zod input schema, e.g. a bad date, a reversed range, `limit` 0, a missing `lastName`, a non-numeric award id, a `keyword` with an unmatched quote or two quoted phrases | The Zod issue, e.g. `Invalid date: expected mm/dd/yyyy or yyyy-mm-dd`, `startDateFrom (06/01/2024) is after startDateTo (01/01/2024)`, `Award IDs are numeric (e.g. 2632685)`, `keyword has an unmatched double quote` |
| The handler | The handler or the client throws: `NotFoundError`, a rejected API parameter, a transport failure, a cancellation | The thrown error's `message` |
| Output validation (SDK, after the handler) | `structuredContent` does not match the output schema | Contains `Output validation error` |

For input validation failures the handler never runs and the NSF API is not called.[^server-tests]

Handler errors are caught by the `registerTool` wrapper in `server.ts`. It logs `Tool call failed` at warn level with the tool name, message and elapsed time, and returns `{ content: [{ type: 'text', text: message }], isError: true }`. A non-`Error` value is converted with `String(error)`.[^server-source] Handlers throw `NotFoundError` (from `tools/shared.ts`) when the client returns `null` for a missing award or report; the client's own error messages are listed in [NSF API client](nsf-api-client.md#errors) and all messages in [Errors](../reference/errors.md).[^tools-shared]

## Output schemas are loose

The award record schema (`AwardRecordSchema`, and the person entries in `pi`/`coPDPI`) uses `z.looseObject` with optional fields on purpose. Clients validate `structuredContent` against it, so a strict schema would turn upstream data drift into tool errors, and the loose one lets new or missing record fields pass through. The envelopes around the records (`SearchOutputSchema`, `AwardDetailsOutputSchema`, `ProjectOutcomesOutputSchema`) are plain `z.object` schemas with required fields that the server itself fills in.[^claude-md][^tool-schemas]

They still check types. `AwardRecordSchema` expects `estimatedTotalAmt` and `fundsObligatedAmt` to be numbers, `activeAwd` and `hasOutcomesReport` to be booleans, and each `coPDPI` entry to be either a string (summary records) or a person object `{name, email?, former}` (full records). A record that skipped [normalization](normalization.md), for example one carrying the raw string amount `"1498027"`, fails output validation and becomes a tool error.[^tool-schemas][^server-tests]

## Resources

`createServer()` also registers two resource templates, `nsf://award/{id}` (`nsf-award`) and `nsf://award/{id}/outcomes` (`nsf-award-outcomes`). Both are registered with `list: undefined`, so they are not enumerated. They take the first value of the `id` variable, call `nsfApiClient.getAward` or `nsfApiClient.getProjectOutcomes` with the request's signal, and throw `ResourceNotFoundError` when the id is not all digits (`^\d+$`) or nothing is found. Unlike tools, a resource failure is thrown, not returned as an `isError` result.[^server-source]

The award resource returns the full record as `application/json` without `projectOutComesReport` and the publication fields; the outcomes resource returns the plain-text report as `text/plain`. See [nsf://award/{id}](../resources/award.md) and [nsf://award/{id}/outcomes](../resources/award-outcomes.md).[^server-source]

## Logging

Logging uses winston ([`src/utils/logger.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/logger.ts)). Its console transport writes the levels the server uses (`error`, `warn`, `info`, `debug`, `verbose`, listed in `stderrLevels`) to stderr, because stdout carries the stdio protocol. Never `console.log` in `src/`.[^claude-md][^logger] The level comes from `LOG_LEVEL` (default `info`); `LOG_LEVEL=debug` also logs every NSF API request.[^logger][^dev-guide] With `NODE_ENV=production` the logger also writes `logs/error.log` (errors only) and `logs/combined.log`, each rotated at 5 MB with at most 5 files.[^logger] See [Configuration](../reference/configuration.md).

## Module system

The package is an ES module (`"type": "module"`) compiled by `tsc` with `module: NodeNext` from `src/` to `build/`, so relative imports in `src/` must end in `.js` (for example `import { createServer } from './server.js'`).[^dev-guide][^claude-md]

Jest runs the code as CommonJS through ts-jest with `isolatedModules`. Its `moduleNameMapper` strips the `.js` suffix from imports, and maps `src/version.ts`, which uses `import.meta`, to `tests/support/version.ts`, which reads the same `package.json`.[^claude-md][^dev-guide] If Jest fails on `import.meta`, something imports `src/version.ts` through a path the mapper does not match; import it as `./version.js` or `../version.js`.[^dev-guide] See [Testing](../development/testing.md).

[^server-source]: src/server.ts (createServer, registerTool, toCallToolResult)
[^tools-shared]: src/tools/shared.ts (ToolDefinition, NotFoundError, shapeAward, statusParams, buildSearchOutput, pagingHint)
[^tools-index]: src/tools/index.ts
[^tool-modules]: Tool modules in src/tools
[^tool-schemas]: Tool input and output schemas
[^server-tests]: In-process server tests on both protocol eras
[^logger]: src/utils/logger.ts
[^claude-md]: CLAUDE.md, Architecture section
[^dev-guide]: Developer guide (Setup, Architecture, Troubleshooting)
