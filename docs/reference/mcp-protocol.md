---
type: Reference
title: MCP protocol
description: "The MCP protocol revisions the server speaks, its server info and instructions, the tools and resource templates it registers, and the annotations and result format of every tool."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
tags: [mcp, protocol, annotations, instructions]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory, SERVER_INFO, SERVER_INSTRUCTIONS and tool registration
  - id: index-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts
    title: Server entry point and transport selection
  - id: http-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
    title: Streamable HTTP transport
  - id: version-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/version.ts
    title: Package name and version
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: Package manifest
  - id: shared-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Tool definition shape and context
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF Award API client
  - id: tools-dir
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/src/tools
    title: Tool modules
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process MCP protocol tests
  - id: http-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/http.test.ts
    title: Streamable HTTP transport tests
  - id: development-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Development guide
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
---

# MCP protocol

The server implements the Model Context Protocol with the MCP TypeScript SDK (`@modelcontextprotocol/server`
`^2.4.0`, plus `@modelcontextprotocol/node` for HTTP).[^package-json] It serves two protocol revisions, **2025-11-25**
and **2026-07-28**, over both stdio and Streamable HTTP, from one server factory, so older and newer clients get the
same tools.[^development-guide] [^usage-guide]

This page describes what a client sees at the protocol level: the handshake, the server info and instructions, the
registered tools and resource templates, the tool annotations and the result format. For the transports themselves,
see [Transports](../architecture/transports.md) and [HTTP transport](../guides/http-transport.md).

## Protocol revisions

| Revision | How a client selects it |
|---|---|
| 2025-11-25 | The client opens with `initialize`. |
| 2026-07-28 | Each request carries the 2026-07-28 `_meta` envelope (protocol version and client capabilities). The client can probe the server with `server/discover`. |

The SDK chooses the era per connection (stdio) or per request (HTTP). `src/index.ts` hands the `createServer` factory
to `serveStdio`; `src/http.ts` hands it to `createMcpHandler`, served through `toNodeHandler`. A 2025-era client that
opens with `initialize` is pinned to an instance from the same factory.[^index-source] [^http-source]
[^development-guide] The tests negotiate both revisions in process and over HTTP.[^server-tests] [^http-tests]

## Server info

`SERVER_INFO` in `src/server.ts` is sent in the handshake:[^server-source]

| Field | Value |
|---|---|
| `name` | `nsf-awards-mcp` (the `name` in `package.json`) |
| `title` | `NSF Awards` |
| `version` | The `version` in `package.json` (`2.0.0` at the time of writing) |
| `description` | `Search and read U.S. National Science Foundation awards via the NSF Award API` |
| `websiteUrl` | `https://www.research.gov/common/webapi/awardapisearch-v1.htm` |

`package.json` is the only source of the version; `src/version.ts` reads it for both the server info and the NSF API
client's `User-Agent` header (`nsf-awards-mcp/<version>`).[^version-source] [^package-json] The HTTP transport's
`/health` endpoint reports the same version.[^http-source]

## Server instructions

The server sends `SERVER_INSTRUCTIONS` as the `instructions` of the handshake, so a model learns the API's quirks
before it calls a tool. The text, verbatim:[^server-source]

```text
Tools for the public U.S. National Science Foundation (NSF) Award API.

- Searches return at most 25 awards per call, newest start date first. Page with offset (use nextOffset from the result). The API counts and serves at most 10,000 matches; "capped": true means narrow the search.
- Records are compact summaries by default. Ask for detail "full" (about 3-5 KB per record, so lower limit), use printFields, or call get_award_details for the abstract and other fields. Amounts are numbers in US dollars; dates are mm/dd/yyyy. Inputs accept mm/dd/yyyy or yyyy-mm-dd.
- Name matching: awardeeName/institutionName, perfLocation and fundProgramName match the whole phrase; use full official names (not abbreviations such as MIT). pdPIName takes an unquoted full name. A first name alone is fuzzy, so always pair it with a last name. coPDPI with a last name alone matches every Co-PI with that surname.
- keyword matches awards containing any of the words; join words with uppercase AND to require all of them. Put one phrase in double quotes to match it exactly (only one quoted phrase per search). CAREER and similar award types are keywords, not program names.
- The order of awards with equal start dates can change between calls, so a page boundary may repeat or skip one.
- Project Outcomes Reports exist only for completed awards (roughly 2010 on). hasOutcomesReport in a record says whether get_project_outcomes will find one.
```

The facts behind each line are on [Search parameters](../nsf-api/search-parameters.md),
[Paging and limits](../nsf-api/paging-and-limits.md) and [Search results](search-results.md).

## What the server registers

`createServer` registers five tools, in this order, and then two resource templates. It registers no prompts.
[^server-source]

### Tools

| Name | Title | Page |
|---|---|---|
| `search_nsf_awards` | Search NSF Awards | [search_nsf_awards](../tools/search-nsf-awards.md) |
| `get_award_details` | Get NSF Award Details | [get_award_details](../tools/get-award-details.md) |
| `get_project_outcomes` | Get NSF Project Outcomes Report | [get_project_outcomes](../tools/get-project-outcomes.md) |
| `search_by_institution` | Search NSF Awards by Institution | [search_by_institution](../tools/search-by-institution.md) |
| `search_by_pi` | Search NSF Awards by PI | [search_by_pi](../tools/search-by-pi.md) |

Titles from the tool modules.[^tools-dir] Each tool is registered with its `title`, `description`, a Zod
`inputSchema`, a Zod `outputSchema` and the annotations below. In `tools/list`, both schemas appear as JSON Schema
objects, and the required arguments are `institutionName` for `search_by_institution`, `lastName` for `search_by_pi`
and `awardId` for the two lookups.[^server-source] [^server-tests]

### Resource templates

| URI template | Name | MIME type |
|---|---|---|
| [nsf://award/{id}](../resources/award.md) | `nsf-award` | `application/json` |
| [nsf://award/{id}/outcomes](../resources/award-outcomes.md) | `nsf-award-outcomes` | `text/plain` |

Both templates have no list callback, so they appear in `resources/templates/list` but `resources/list` offers no
concrete resources. Clients build the URI from an award ID.[^server-source] [^usage-guide]

## Tool annotations

Every tool gets the same annotations:[^server-source]

| Annotation | Value |
|---|---|
| `title` | The tool's title |
| `readOnlyHint` | `true` |
| `destructiveHint` | `false` |
| `idempotentHint` | `true` |
| `openWorldHint` | `true` |

All five tools only read public data from the NSF Award API.[^usage-guide] The tests check the four hint values for
all five tools on both protocol revisions.[^server-tests]

## Tool calls

The SDK validates the arguments against the input schema and applies the defaults before the handler runs, so
handlers never re-parse their input.[^shared-source] [^development-guide] The handler returns data or throws:

- **Success.** `toCallToolResult` returns the data as `structuredContent` and as JSON text in `content[0]`. Search
  results carry a paging hint in their `hint` field, and `toCallToolResult` repeats any string `hint` as
  `content[1]`. The hint is in the data because some clients, Claude Code among them, forward only the structured
  content or the first block to the model. The SDK validates `structuredContent` against the output schema.
  [^server-source] See [Search results](search-results.md) and [Award record](award-record.md).
- **Failure.** A thrown error becomes `{ content: [{ type: "text", text: <message> }], isError: true }`. Invalid
  arguments and output that fails its schema are also `isError` results. See [Errors](errors.md).

Each call is logged to stderr with the tool name and the elapsed milliseconds (`Tool call completed` at `info`,
`Tool call failed` at `warn`).[^server-source]

### Cancellation

The server passes the request's abort signal (`ctx.mcpReq.signal`) to the handler, which passes it to the NSF API
client and on to the HTTP request. When a client cancels a call, the upstream request is aborted and is not retried.
Resource reads pass the same signal.[^server-source] [^shared-source] One exception: the full result sets that
`search_by_pi` with `includeCoPIs` merges are shared between concurrent callers and cached, so a cancellation only abandons
that caller's wait and the shared fetch continues. This holds only while the cache is on: with
`NSF_API_CACHE_TTL_MS=0` the fetch uses the caller's own signal, nothing is shared, and a cancellation aborts it.
[^api-client] See
[NSF API client](../architecture/nsf-api-client.md).

## Examples

The annotations of `search_nsf_awards` as listed by `tools/list`:[^server-source]

```json
{
  "name": "search_nsf_awards",
  "title": "Search NSF Awards",
  "annotations": {
    "title": "Search NSF Awards",
    "readOnlyHint": true,
    "destructiveHint": false,
    "idempotentHint": true,
    "openWorldHint": true
  }
}
```

A tool call in the 2025-11-25 form:

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "search_nsf_awards",
    "arguments": { "keyword": "wildfire", "limit": 3 }
  }
}
```

Under 2026-07-28 the same request also carries `params._meta` with `io.modelcontextprotocol/protocolVersion`
(`"2026-07-28"`) and `io.modelcontextprotocol/clientCapabilities`. SDK clients add these keys automatically. Over HTTP,
the SDK handles a request without them as a 2025-11-25 request, unless its `MCP-Protocol-Version` header names
2026-07-28, in which case it rejects the request as invalid params.

[^server-source]: MCP server factory, SERVER_INFO, SERVER_INSTRUCTIONS and tool registration
[^index-source]: Server entry point and transport selection
[^http-source]: Streamable HTTP transport
[^version-source]: Package name and version
[^package-json]: Package manifest
[^shared-source]: Tool definition shape and context
[^api-client]: NSF Award API client
[^tools-dir]: Tool modules
[^server-tests]: In-process MCP protocol tests
[^http-tests]: Streamable HTTP transport tests
[^development-guide]: Development guide
[^usage-guide]: User guide
