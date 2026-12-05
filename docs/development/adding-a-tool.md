---
type: Guide
title: Adding or changing a tool
description: The steps, contracts and checklist for adding a new MCP tool to nsf-awards-mcp or changing an existing one.
tags: [development, tools, zod, schemas, contributing]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: development-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Developer guide
  - id: claude-md
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Project guidance for Claude Code (Architecture, NSF API Integration)
  - id: tool-schemas
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: tools-shared
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Shared tool definition, shaping and search envelope
  - id: tools-index
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/index.ts
    title: Tool exports
  - id: server-ts
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: Server factory and tool registration
  - id: example-tools
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/src/tools
    title: Existing tool modules
  - id: api-types
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/nsf-api.types.ts
    title: NSF API types (NSFSearchParams)
  - id: tests-dir
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/tests
    title: Test suites
  - id: validate-live
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/scripts/validate-live.mjs
    title: Live smoke check of the built server
  - id: verify-skill
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/.claude/skills/verify/SKILL.md
    title: The verify skill
  - id: readme
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/README.md
    title: Project README
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
---

# Adding or changing a tool

A tool in this server is a plain object with a name, a title, a description, a Zod input schema, a Zod
output schema and an async handler. `src/server.ts` registers it with read-only annotations and wraps
whatever the handler returns as an MCP result.[^claude-md] Adding a tool therefore touches four
places in `src/` (schemas, the tool module, the export, the registration), plus tests and docs.

This page gives the steps, the contracts a handler must meet, the reusable schema pieces, and a
checklist of the places that list every tool by name. For the existing tools, see
[Tools](../tools/index.md). For where a tool sits in the request path, see
[Request flow](../architecture/request-flow.md).

## Steps

1. **Schemas.** In `src/types/mcp-tools.types.ts`, add a Zod input schema and an output schema.
   Put `.describe()` on every input field, because the descriptions are what the model reads.
   Reuse the shared pieces (see [Reusable schema pieces](#reusable-schema-pieces)) and add
   `.superRefine(checkRanges)` when the input has ranges.[^development-guide]
2. **Tool module.** Write `src/tools/<tool>.ts` and export a `ToolDefinition` (template below).
   Return plain data; `server.ts` wraps it. Search tools should return `buildSearchOutput(...)` so
   they share the result envelope and paging hint.[^development-guide]
3. **Export and register.** Export the tool from `src/tools/index.ts`, and register it in
   `createServer()` in `src/server.ts` with `registerTool(server, yourTool)`.[^development-guide]
4. **Update the tool lists.** Several tests and scripts assert the exact set of tool names (see the
   [checklist](#places-that-list-every-tool)).
5. **Test** with fixtures (see [Testing](testing.md)), and add a live check if the tool uses new API
   parameters.[^development-guide]
6. **Document** it in `USAGE.md` (parameters and output) and `README.md` (the tools table). If it
   changes behaviour that assistants should know about, update `SERVER_INSTRUCTIONS` in
   `src/server.ts`.[^development-guide]

## Tool module template

This is the template from the developer guide. It looks up one award and reports a missing one as an
error:[^development-guide]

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

Relative imports in `src/` end in `.js`, because the package compiles with `module:
NodeNext`.[^claude-md] For real examples, compare `get-award-details.ts` (one lookup) and
`search-by-institution.ts` (a search that maps inputs to API parameters and returns
`buildSearchOutput`).[^example-tools]

## The tool contract

`ToolDefinition` in `src/tools/shared.ts` has this shape:[^tools-shared]

```ts
export interface ToolDefinition<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  inputSchema: I;
  outputSchema: O;
  handler: (args: z.output<I>, ctx?: ToolContext) => Promise<z.output<O>>;
}
```

**Input is already validated.** The SDK validates arguments against the input schema and applies
defaults before the handler runs, so handlers must not parse them again.[^claude-md] Invalid
arguments never reach the handler: the client gets an error result such as
`Input validation error: Invalid arguments for tool search_by_pi: lastName: ...`.[^verify-skill]

**Cancellation.** `ctx.signal` is the request's `AbortSignal`. Pass it to every client call
(`{ signal: ctx?.signal }`) so a client cancellation reaches axios.[^tools-shared][^claude-md]

**Return data or throw.** The registration wrapper in `server.ts` does the rest:[^server-ts]

- On success it returns `structuredContent` set to the data plus a text block with the same data as
  JSON. If the data has a string `hint` (as every `buildSearchOutput` result does), it adds a second
  text block with that hint. The hint lives in the data because some clients, Claude Code among
  them, forward only the structured content or the first block to the model.
- On a thrown error it returns `isError: true` with the error message as the only text block. Throw
  `NotFoundError` from `tools/shared.ts` for a missing award or report.
- It logs `Tool call completed` or `Tool call failed` with the tool name and duration.

For the exact result and error shapes, see [Search results](../reference/search-results.md) and
[Errors](../reference/errors.md).

**Annotations are fixed.** Every tool is registered with the same annotations:[^server-ts]

| Annotation | Value |
| --- | --- |
| `title` | the tool's `title` |
| `readOnlyHint` | `true` |
| `destructiveHint` | `false` |
| `idempotentHint` | `true` |
| `openWorldHint` | `true` |

A tool that writes anything would not fit this registration. See
[MCP protocol](../reference/mcp-protocol.md).

**Output schemas are loose on purpose.** The client validates `structuredContent` against the output
schema, so a strict schema would turn upstream data drift into tool errors. The existing schemas use
`z.looseObject` and mostly optional fields.[^claude-md] `AwardRecordSchema`, for example, is a
`z.looseObject` in which every field is optional.[^tool-schemas]

## Reusable schema pieces

`src/types/mcp-tools.types.ts` defines these spreadable pieces for input schemas.[^tool-schemas] They
are module-private constants, so a new schema has to live in the same file to use them.

| Piece | Fields | Rules |
| --- | --- | --- |
| `pagination` | `offset`, `limit` | `offset`: integer 0 to 9999, default 0. `limit`: integer 1 to 25, default 25. |
| `output` | `detail`, `printFields` | `detail`: `summary` or `full`, default `summary`. `printFields`: comma-separated field names. |
| `status` | `status` | `active`, `expired` or `all`; optional. |
| `startDates` | `startDateFrom`, `startDateTo` | Date strings checked by `nsfDate`. |
| `expDates` | `expDateFrom`, `expDateTo` | Date strings checked by `nsfDate`. |
| `estimatedAmounts` | `estimatedTotalAmtFrom`, `estimatedTotalAmtTo` | Non-negative numbers in US dollars. |

Two helpers build single fields:[^tool-schemas]

- `nsfDate(description)` is an optional string that must normalize to an NSF date. Otherwise it
  fails with `Invalid date: expected mm/dd/yyyy or yyyy-mm-dd`. The field description gets
  ` (mm/dd/yyyy or yyyy-mm-dd)` appended.
- `amount(description)` is an optional non-negative number, described as `<description> in US
  dollars`.

`checkRanges` rejects reversed ranges for the date pairs `startDateFrom`/`startDateTo`,
`expDateFrom`/`expDateTo` and `dateStart`/`dateEnd`, and for the amount pairs
`estimatedTotalAmtFrom`/`estimatedTotalAmtTo` and `fundsObligatedAmtFrom`/`fundsObligatedAmtTo`.
The issue is reported on the `To` field with a message such as
`startDateFrom (01/01/2021) is after startDateTo (01/01/2020)` or
`estimatedTotalAmtFrom (5) is greater than estimatedTotalAmtTo (1)`.[^tool-schemas] The schemas
reject bad dates and reversed ranges up front so that a typo errors instead of silently widening a
search.[^claude-md]

Award ids use a shared `awardId` field: a trimmed string matching `^\d{1,10}$`, with the message
`Award IDs are numeric (e.g. 2632685)`.[^tool-schemas]

For how these parameters behave for callers, see
[Shared search parameters](../tools/shared-search-parameters.md).

## Mapping tool inputs to API parameters

Tool inputs are not API parameters. Handlers translate the friendlier names:[^claude-md]

| Tool input | NSF API parameter |
| --- | --- |
| `startDateFrom`, `startDateTo` | `startDateStart`, `startDateEnd` |
| `expDateFrom`, `expDateTo` | `expDateStart`, `expDateEnd` |
| `limit` | `rpp` |
| `status` (and the deprecated `includeExpired`) | `ActiveAwards` or `ExpiredAwards` |

Use `statusParams(status, includeExpired)` from `tools/shared.ts` for the status mapping. It returns
`{ ActiveAwards: true }` for `active`, `{ ExpiredAwards: true }` for `expired`, and nothing for `all`.
When `status` is absent, `includeExpired: false` means `active`.[^tools-shared]

The client handles everything else about the upstream API: date normalization, `rpp` clamping,
phrase quoting, error notifications and retries. A tool does not need to repeat
it.[^claude-md] See [NSF API client](../architecture/nsf-api-client.md).

**New API parameters.** Add a parameter to `NSFSearchParams` in `src/types/nsf-api.types.ts` only
after you check it against the live API. The API answers unknown names with HTTP 200 and
`AwardAPI-002`, and it accepts some names that it then ignores.[^development-guide] The comment on
`NSFSearchParams` lists the names known to be rejected or useless.[^api-types] For the verified
parameter list and how to probe a new one, see [Search parameters](../nsf-api/search-parameters.md)
and [Testing](testing.md#comparing-with-the-raw-api).

## Search tools

A search tool should call the client, then pass the result to `buildSearchOutput` together with the
tool's `offset`, `limit`, `detail` and `printFields`:[^tools-shared]

```ts
return buildSearchOutput({
  ...result,
  offset: input.offset,
  limit: input.limit,
  detail: input.detail,
  printFields: input.printFields
});
```

`buildSearchOutput` shapes each award (`printFields` projection, full record, or summary), computes
`returned`, `hasMore`, `nextOffset` and `capped` against the 10,000 record cap, and builds
`pageSummary` (`totalEstimatedAmt`, `byInstitution`, `byProgram`) over the page.[^tools-shared] Use
`SearchOutputSchema` as the output schema. The envelope is described in
[Search results](../reference/search-results.md).

## Places that list every tool

These places name every tool and must change when you add or rename one:

| File | What to update |
| --- | --- |
| `src/tools/index.ts` | The named export list and the `allTools` array.[^tools-index] |
| `src/server.ts` | A `registerTool(server, yourTool)` line in `createServer()`.[^server-ts] |
| `tests/server/server.test.ts` | `TOOL_NAMES`; the `tools/list` test expects exactly these names, sorted.[^tests-dir] |
| `tests/server/http.test.ts` | The inline name list in the `lists the five tools` test (sorted), checked over Streamable HTTP.[^tests-dir] |
| `tests/live/mcp.live.test.ts` | `TOOL_NAMES`, checked the same way against the built server.[^tests-dir] |
| `scripts/validate-live.mjs` | `TOOLS` (compared as sorted JSON) and, if wanted, a case in `cases`.[^validate-live] |
| `USAGE.md`, `README.md` | Parameters, output, the tools table, and the tool count (README.md "5 read-only tools", USAGE.md "lists 5 tools" and "All five tools").[^development-guide][^readme][^usage-guide] |
| `CLAUDE.md` | The project overview names the five tools and gives their count.[^claude-md] |
| `DEVELOPMENT.md` | The project layout says `server.ts` registers "the 5 tools".[^development-guide] |

The `tools/list` test in `server.test.ts` also checks that every tool has a non-empty title, a
description longer than 20 characters, object input and output schemas, and the read-only
annotations.[^tests-dir]

## Testing a new tool

- Add `tests/tools/<tool>.test.ts`. Build data from `tests/fixtures/` through `normalizeAward`, and
  mock with `jest.spyOn(nsfApiClient, ...)`.
- Call the handler with `Schema.parse(input)` or a complete object, because handlers expect
  validated input.
- Add schema cases to `tests/tools/schemas.test.ts` (defaults, bounds, rejected input).
- Add protocol cases to `tests/server/server.test.ts`, which run on both protocol eras.
- If the tool uses new API parameters, add a live check in `tests/live/`.

[Testing](testing.md) covers these conventions in detail.[^development-guide]

[^development-guide]: Developer guide (DEVELOPMENT.md)
[^claude-md]: Project guidance for Claude Code (CLAUDE.md)
[^tool-schemas]: Tool input and output schemas
[^tools-shared]: Shared tool definition, shaping and search envelope
[^tools-index]: Tool exports
[^server-ts]: Server factory and tool registration
[^example-tools]: Existing tool modules
[^api-types]: NSF API types (NSFSearchParams)
[^tests-dir]: Test suites
[^validate-live]: Live smoke check of the built server
[^verify-skill]: The verify skill
[^readme]: Project README
[^usage-guide]: User guide
