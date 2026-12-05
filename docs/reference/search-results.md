---
type: Reference
title: Search results
description: "The result envelope that every search tool returns: the award page, counts, paging fields, the cap flag, per-page aggregates and the paging hint text."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
tags: [search, paging, results, output-schema]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: shared-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Shared tool helpers, buildSearchOutput and pagingHint
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory and toCallToolResult
  - id: tool-schema
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF Award API client
  - id: search-by-pi-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/search-by-pi.ts
    title: search_by_pi tool handler
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process MCP protocol tests
  - id: wildfire-fixture
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/fixtures/search-wildfire-page.json
    title: Trimmed live search page for keyword=wildfire
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Live API behaviour notes in CLAUDE.md
---

# Search results

The three search tools, [search_nsf_awards](../tools/search-nsf-awards.md),
[search_by_institution](../tools/search-by-institution.md) and [search_by_pi](../tools/search-by-pi.md), all return
the same envelope. `buildSearchOutput` in `src/tools/shared.ts` builds it, and `SearchOutputSchema` in
`src/types/mcp-tools.types.ts` declares it as the tools' output schema.[^shared-source] [^tool-schema] The envelope
holds one page of award records, the total match count, the paging state, a flag for the API's 10,000-match cap, and
aggregates over the page, plus a one-line paging hint.

Use this page to read a search result and to page through a long one. The request side of paging (`offset`,
`limit`, `detail`, `printFields`, `status`) is in [Shared search parameters](../tools/shared-search-parameters.md).
The fields of each record in `awards` are in [Award record](award-record.md).

## Result layout

Every successful tool call returns the data twice: as `structuredContent`, and as compact JSON text
(`JSON.stringify(data)`) in the first content item. Search results carry a paging hint in the envelope's `hint`
field and repeat it as a second text item, for clients that show only text.[^server-source] [^shared-source] The
hint is in the envelope too because some clients, Claude Code among them, pass only the structured content or the
first content block to the model, so a hint only in `content[1]` never reached it.[^server-source]

| Part | Content |
|---|---|
| `structuredContent` | The envelope object. The client validates it against `SearchOutputSchema`. |
| `content[0]` | `{ "type": "text", "text": "<the envelope as JSON>" }` |
| `content[1]` | `{ "type": "text", "text": "<paging hint>" }`, the same text as `hint` (see [Paging hint](#paging-hint)) |

`toCallToolResult` adds the second block only when the data has a string `hint`, which only `buildSearchOutput`
sets, so the two lookup tools never get one.[^server-source] [^server-tests] A failed call has neither `structuredContent` nor a hint;
see [Errors](errors.md).

## Schema

| Field | Type | Meaning |
|---|---|---|
| `awards` | array of award records | The records on this page, in API order. Summary records by default; full records without the outcomes report and publications with `detail: "full"`; a projection with `printFields`. |
| `totalResults` | integer | Total matching awards. The API caps this at 10000. For `search_by_pi` with `includeCoPIs`, the size of the merged, de-duplicated list, counting only awards that name the person as PI or Co-PI. |
| `offset` | integer | The `offset` of the request (default 0). |
| `limit` | integer | The `limit` of the request (default 25). |
| `returned` | integer | Number of records in `awards`. Can be lower than `limit` on the last page or near the cap. |
| `hasMore` | boolean | `true` when another page can be fetched. |
| `nextOffset` | integer, optional | Present only when `hasMore` is `true`: `offset + returned`. Pass it as `offset` for the next page. |
| `capped` | boolean | `true` when `totalResults` is 10000 or more, which means the API stopped counting. Narrow the search to reach the rest. |
| `pageSummary` | object | Aggregates over this page only: `totalEstimatedAmt`, `byInstitution`, `byProgram`. |
| `hint` | string, optional | One-line paging guidance for this result; see [Paging hint](#paging-hint). Every search result has it. |

Field list from `buildSearchOutput` and `SearchOutputSchema`.[^shared-source] [^tool-schema] `buildSearchOutput`
emits the fields in the order `awards`, `totalResults`, `offset`, `returned`, `hasMore`, `nextOffset` (when present),
`capped`, `limit`, `pageSummary`, `hint`; `content[0]` keeps that order.[^shared-source]

### pageSummary

| Field | Type | Meaning |
|---|---|---|
| `totalEstimatedAmt` | number | Sum of `estimatedTotalAmt` over the awards on this page, in US dollars. An award without an amount counts as 0. |
| `byInstitution` | object of counts | Number of awards on this page per institution. The key is `awardeeName`, else `awardee`, else `Unknown`. |
| `byProgram` | object of counts | Number of awards on this page per funding program. The key is `fundProgramName`, else `Unknown`. |

The aggregates are computed from the full normalized records before they are shaped, so they are present even when
`printFields` leaves out the fields they are based on. They cover the page, not the whole result set.[^shared-source]
[^tool-schema]

## How the paging fields are computed

- **`totalResults`** is `response.metadata.totalCount` from the API. If the API sends no count, the client uses
  `offset + returned` instead.[^api-client]
- **`hasMore`** is `true` only when all three hold:[^shared-source] [^api-client]
  1. The upstream page reports more: `offset + returned < min(totalCount, 10000)`. Without a count, the page was full
     (`returned` equals the page size requested).
  2. The page is not empty.
  3. `offset + returned` is below 10000.
- **`nextOffset`** is `offset + returned`, and only appears with `hasMore`.[^shared-source]
- **`capped`** is `totalResults >= 10000`.[^shared-source]
- **Pages near the cap.** The API answers a request with `offset + rpp > 10000` with no records and a FATAL
  notification (AwardAPI-004). The client therefore shortens such a page to end at record 10000, so `offset: 9990`
  returns the last 10 records instead of an error. The schema stops `offset` at 9999.[^api-client] [^api-behaviour]
  [^tool-schema] See [Paging and limits](../nsf-api/paging-and-limits.md).

For `search_by_pi` with `includeCoPIs`, the server fetches both searches in full, merges them, drops duplicates and
awards that do not name the person, sorts them by start date (newest first, ties broken by award id, descending), and slices the page itself. Then
`totalResults` is the merged count, `hasMore` is `offset + returned < totalResults`, and `capped` is never `true`
because each side is limited to 250 matches.[^search-by-pi-source] See [search_by_pi](../tools/search-by-pi.md).

## Paging hint

`pagingHint` in `src/tools/shared.ts` builds the hint from three parts. `buildSearchOutput` stores it as `hint`, and
`toCallToolResult` repeats it as `content[1]`. `src/server.ts` re-exports `pagingHint`.[^shared-source]
[^server-source]

```text
Showing <returned> of <total> matching awards (offset <offset>).
```

- `<total>` is `totalResults`, or `10000+` when `capped` is `true`.
- When `hasMore` is `true` and `nextOffset` is present, it appends
  ` More results are available: call again with offset=<nextOffset>.`
- When `capped` is `true`, it appends
  ` The NSF API caps counts and paging at 10,000; narrow the search to reach the rest.`

The tests pin these outputs:[^server-tests]

```text
Showing 3 of 981 matching awards (offset 0). More results are available: call again with offset=3.
Showing 6 of 31 matching awards (offset 25).
Showing 25 of 10000+ matching awards (offset 50). More results are available: call again with offset=75. The NSF API caps counts and paging at 10,000; narrow the search to reach the rest.
```

## Paging through results

1. Call the search with `offset` 0 (the default).
2. While `hasMore` is `true`, call again with the same arguments and `offset` set to `nextOffset`.
3. When `capped` is `true`, stop and narrow the search (a keyword, state or date range); the API serves no record past
   number 10,000.[^usage-guide]

The API orders results by `startDate`, newest first, but the order of awards with equal start dates is not stable
between calls. A page boundary may therefore repeat or skip an award.[^api-behaviour] [^server-source] The
`includeCoPIs` merge does not have this problem, because the server sorts it with an id tie-breaker.[^search-by-pi-source]

## Output schema validation

`SearchOutputSchema` declares exact types for the envelope fields (integers for the counts), but each award record uses
`AwardRecordSchema`, a loose object whose fields are mostly optional. A record with unexpected extra fields passes. A
record whose known field has the wrong type, such as a string amount, fails validation and the call becomes an
`isError` result with an `Output validation error` message.[^tool-schema] [^server-tests] See
[Award record](award-record.md#output-schema) and [Errors](errors.md).

## Examples

A `search_nsf_awards` call with `keyword: "wildfire"` and `limit: 3`, built from the trimmed live fixture (people
replaced by placeholders and the Co-PI list shortened; the other two records abbreviated):[^wildfire-fixture] [^server-tests]

```json
{
  "awards": [
    {
      "id": "2535052",
      "title": "EPSCoR Graduate Fellowship Program (EGFP): Graduate fellowships to propel wildfire research in Montana",
      "pdPIName": "First Last",
      "coPDPI": ["First M Last", "First Last"],
      "awardeeName": "University of Montana",
      "awardeeCity": "MISSOULA",
      "awardeeStateCode": "MT",
      "startDate": "03/15/2027",
      "expDate": "02/28/2030",
      "estimatedTotalAmt": 1113000,
      "fundsObligatedAmt": 1113000,
      "fundProgramName": "EGF-EPSCoR Graduate Fellowship",
      "dirAbbr": "EDU",
      "divAbbr": "SFT",
      "transType": "Standard Grant",
      "activeAwd": true,
      "hasOutcomesReport": false
    },
    { "id": "2623880", "...": "..." },
    { "id": "2539349", "...": "..." }
  ],
  "totalResults": 981,
  "offset": 0,
  "returned": 3,
  "hasMore": true,
  "nextOffset": 3,
  "capped": false,
  "limit": 3,
  "pageSummary": {
    "totalEstimatedAmt": 2207849,
    "byInstitution": {
      "University of Montana": 1,
      "University of Wyoming": 1,
      "Boise State University": 1
    },
    "byProgram": {
      "EGF-EPSCoR Graduate Fellowship": 1,
      "Fire Science Innovations": 1,
      "WaLCZ-Water, Land, & Crit Zone": 1
    }
  },
  "hint": "Showing 3 of 981 matching awards (offset 0). More results are available: call again with offset=3."
}
```

The paging hint for this result, in `hint` and in `content[1]`:

```text
Showing 3 of 981 matching awards (offset 0). More results are available: call again with offset=3.
```

[^shared-source]: Shared tool helpers, buildSearchOutput and pagingHint
[^server-source]: MCP server factory and toCallToolResult
[^tool-schema]: Tool input and output schemas
[^api-client]: NSF Award API client
[^search-by-pi-source]: search_by_pi tool handler
[^server-tests]: In-process MCP protocol tests
[^wildfire-fixture]: Trimmed live search page for keyword=wildfire
[^usage-guide]: User guide
[^api-behaviour]: Live API behaviour notes in CLAUDE.md
