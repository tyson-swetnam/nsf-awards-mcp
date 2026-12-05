---
type: Guide
title: Migrating from 1.x
description: "The breaking changes in version 2.0.0 (result envelopes, summary records, normalized values, removed and deprecated parameters, stricter input) and how to update callers."
tags: [migration, breaking-changes, upgrade, v2]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: readme
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/README.md
    title: Project README (Migrating from 1.x)
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide (USAGE.md)
  - id: tool-schemas
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: tools-shared
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Shared tool helpers (src/tools/shared.ts)
  - id: normalize
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
    title: Record normalization (src/utils/normalize.ts)
  - id: award-details-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: get_award_details handler
  - id: server-factory
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory (src/server.ts)
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json
---

# Migrating from 1.x

Version 2.0.0 changes what the tools return and tightens what they accept.[^package-json] Tool names do not change: `search_nsf_awards`, `search_by_institution`, `search_by_pi`, `get_award_details` and `get_project_outcomes`. Code that parses tool results, and prompts that rely on fields that are now omitted by default, need the updates below.[^readme]

To upgrade, pull and rebuild ([Installation](installation.md#update)), then restart the client.

## Summary of breaking changes

The README's migration notes list these changes.[^readme]

| Change in 2.0.0 | What to do |
|---|---|
| Search output is an object envelope, `{ awards, totalResults, ... }`, not a bare array | Read `structuredContent.awards`, or parse `content[0].text`, which is now the whole envelope |
| Search records are summaries by default | Pass `detail: "full"` or `printFields`, or call `get_award_details` |
| `get_award_details` returns `{ "award": { ... } }`, without publications or the outcome report HTML | Read `.award`; pass `includePublications: true`; use `get_project_outcomes` for the report |
| `get_project_outcomes` returns plain text only | Pass `includeHtml: true` to get `outcomesReportHtml` too |
| Amounts are numbers (they were strings) | Stop converting them |
| `activeAwd`, `histAwd` and `publicAccessMandate` are booleans | Compare with `true`, not `"true"` |
| `pi` and `coPDPI` are arrays of objects in full records | Read `.name`, `.email` and `.former` |
| `piMiddeInitial` is renamed `piMiddleInitial` | Rename the field in your code |
| `agency` is removed from `search_nsf_awards` | Drop the argument |
| `includeExpired` is deprecated | Use `status` |
| Invalid dates and reversed ranges are rejected instead of dropped; `awardId` must be numeric; `offset` stops at 9999 | Fix the arguments |

## Search results are an object

Search tools now return an envelope as `structuredContent`. `content[0]` holds the same object as JSON text, and `content[1]` is a paging hint for text-only clients.[^readme] The same hint is also the envelope's `hint` field, because some clients pass only the structured content or the first block to the model:[^tools-shared] [^server-factory]

```json
{
  "awards": [ { "id": "2535052", "title": "...", "estimatedTotalAmt": 1113000, "activeAwd": true } ],
  "totalResults": 981,
  "offset": 0,
  "limit": 25,
  "returned": 25,
  "hasMore": true,
  "nextOffset": 25,
  "capped": false,
  "pageSummary": { "totalEstimatedAmt": 12345678, "byInstitution": { "...": 3 }, "byProgram": { "...": 2 } },
  "hint": "Showing 25 of 981 matching awards (offset 0). More results are available: call again with offset=25."
}
```

```text
Showing 25 of 981 matching awards (offset 0). More results are available: call again with offset=25.
```

The paging fields are `totalResults`, `hasMore`, `nextOffset` and `capped`. To get the next page, pass `nextOffset` as `offset`.[^readme] `capped: true` means the API's 10,000-match cap was reached; narrow the search to reach the rest.[^server-factory] See [Search results](../reference/search-results.md) for every field.

## Search records are summaries by default

Each search record now carries only these fields, in this order (absent values are omitted):[^normalize]

`id`, `title`, `pdPIName`, `coPDPI`, `awardeeName`, `awardeeCity`, `awardeeStateCode`, `startDate`, `expDate`, `estimatedTotalAmt`, `fundsObligatedAmt`, `fundProgramName`, `dirAbbr`, `divAbbr`, `transType`, `activeAwd`, `hasOutcomesReport`

In summaries, `coPDPI` is a list of names, with ` (Former)` appended for Co-PIs who left the award.[^normalize] To get more:

- `detail: "full"` returns every field the API sends, including the abstract, except the publications (`jrnl`, `publicationResearch`, `publicationConference`) and the outcome report HTML (`projectOutComesReport`). Without them a record is about 3-5 KB, so lower `limit` for full pages.[^tools-shared] [^tool-schemas]
- `printFields: "id,title,abstractText,estimatedTotalAmt"` returns only the named fields of the normalized full record, including `jrnl` or `projectOutComesReport` when you name them. Use normalized names (`piMiddleInitial`, `hasOutcomesReport`); unknown names are ignored.[^usage-guide] [^tool-schemas]
- `get_award_details` returns one full record.

The search tools share these parameters; see [Shared search parameters](../tools/shared-search-parameters.md).

## get_award_details returns { award }

`get_award_details` returns `{ "award": { ... } }`.[^readme] The record never includes the outcome report HTML (`projectOutComesReport`). Publications (`jrnl`, `publicationResearch`, `publicationConference`) are omitted unless `includePublications: true`. The abstract (`abstractText`) is included unless `includeAbstract: false`.[^award-details-tool] For the report, call `get_project_outcomes`; `hasOutcomesReport` in any record says whether one exists.[^readme] See [get_award_details](../tools/get-award-details.md).

## get_project_outcomes returns plain text

`get_project_outcomes` returns `{ awardId, title, pdPIName, awardeeName, startDate, expDate, outcomesReport }`, where `outcomesReport` is plain text. `includeHtml: true` adds `outcomesReportHtml`.[^readme] See [get_project_outcomes](../tools/get-project-outcomes.md).

## Values are normalized

Every record goes through the same normalization:[^readme]

| Field | 2.0.0 value |
|---|---|
| `estimatedTotalAmt`, `fundsObligatedAmt` | Numbers in US dollars (they were strings) |
| `activeAwd`, `histAwd`, `publicAccessMandate` | Booleans |
| `primaryProgram` | Always an array |
| `pi`, `coPDPI` | Arrays of `{ name, email?, former }` in full records; summaries list Co-PI names |
| `piMiddleInitial` | The API's misspelled `piMiddeInitial`, renamed |
| `hasOutcomesReport` | New: `true` when the award has a Project Outcomes Report |
| Fields the API sends as `""` | Dropped |

Dates stay `mm/dd/yyyy`, and `fundsObligated` stays a list of strings such as `"FY 2011 = $1,498,027.00"`.[^usage-guide] Each `pi` and `coPDPI` entry in a full record has this shape (the values here are placeholders):

```json
{ "name": "First M Last", "email": "name@example.edu", "former": false }
```

See [Award record](../reference/award-record.md) for every field.

## Removed and deprecated parameters

- **`agency` is removed** from `search_nsf_awards`. The API accepts it, but it has no effect.[^readme]
- **`includeExpired` is deprecated.** It remains on `search_nsf_awards` only. Use `status` instead: `"active"`, `"expired"` or `"all"` (the default).[^tool-schemas] `includeExpired: false` still means `"active"`. When both are given, `status` wins.[^tools-shared] `status` is also on `search_by_institution` and `search_by_pi`.[^readme]

```json
{ "keyword": "wildfire", "status": "active" }
```

## Stricter input

Arguments are validated before any API call, and invalid ones are rejected with an `isError` result instead of being dropped silently:[^readme] [^usage-guide]

- Dates must be valid `mm/dd/yyyy` or `yyyy-mm-dd` values.
- A date or amount range whose start is after its end is rejected.
- `awardId` must be numeric: 1 to 10 digits, for example `2632685`.[^tool-schemas]
- `offset` stops at 9999, because the API serves nothing past record 10,000. `limit` is 1 to 25.[^tool-schemas]

For example:[^usage-guide]

```text
Input validation error: Invalid arguments for tool search_nsf_awards: startDateTo: startDateFrom (12/31/2024) is after startDateTo (01/01/2020)
```

Tool failures (an unknown award, an API error) also come back as `isError: true` results with a message in `content[0].text`.[^usage-guide] See [Errors](../reference/errors.md).

## New in 2.0.0

These additions are not breaking, but you may want to use them:[^readme]

- `expDateFrom` and `expDateTo` on `search_by_institution` and `search_by_pi`.
- `city` and `estimatedTotalAmtFrom` and `estimatedTotalAmtTo` on `search_by_institution`.
- `status` on all three search tools.
- Resource templates `nsf://award/{id}` and `nsf://award/{id}/outcomes` (see [Award resource](../resources/award.md) and [Award outcomes resource](../resources/award-outcomes.md)).
- The Streamable HTTP transport (see [HTTP transport](http-transport.md)).
- Output schemas on every tool, so clients receive `structuredContent`.[^server-factory]

[^readme]: Project README (Migrating from 1.x)
[^usage-guide]: User guide (USAGE.md)
[^tool-schemas]: Tool input and output schemas
[^tools-shared]: Shared tool helpers (src/tools/shared.ts)
[^normalize]: Record normalization (src/utils/normalize.ts)
[^award-details-tool]: get_award_details handler
[^server-factory]: MCP server factory (src/server.ts)
[^package-json]: package.json
