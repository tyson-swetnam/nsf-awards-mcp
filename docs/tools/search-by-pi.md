---
type: MCP Tool
title: search_by_pi
description: "Search tool that lists the NSF awards led by a Principal Investigator, optionally merged with the awards where the same person is a Co-PI."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/search-by-pi.ts
tags: [search, pi, co-pi, awards, tools]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: tool-handler
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/search-by-pi.ts
    title: search_by_pi handler
  - id: tool-schema
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: shared-tools
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Shared tool helpers (record shaping, status mapping, search envelope)
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF API client
  - id: pi-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/tools/search-by-pi.test.ts
    title: search_by_pi tests
  - id: schema-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/tools/schemas.test.ts
    title: Input and output schema tests
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: readme
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/README.md
    title: Project README
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Live API behaviour notes in CLAUDE.md
  - id: live-api-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/live/api.live.test.ts
    title: Live NSF API tests (name parameter matching)
  - id: live-mcp-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/live/mcp.live.test.ts
    title: Live MCP server tests
---

# search_by_pi

`search_by_pi` lists the NSF awards led by a Principal Investigator. The last name is required. First name,
institution, state, start and expiration date ranges and status narrow the search.[^tool-handler]

By default it runs one API search on the PI's name and pages like the other search tools. With
`includeCoPIs: true` it also finds awards where the person is a Co-PI, current or former. The API cannot page the
union of a PI search and a Co-PI search, so in that mode the server fetches both result sets in full (at most 250
matches each), merges them, keeps only awards that name the person, sorts them, and pages the merged list
itself.[^tool-handler] [^usage-guide]

The description that clients see in `tools/list` is:[^tool-handler]

> List NSF awards led by a Principal Investigator (last name required; first name, institution and state narrow it).
> With includeCoPIs, also lists awards where the person is a Co-PI. Returns up to 25 compact summaries per call,
> newest first; page with offset/nextOffset.

## Schema

Descriptions are the exact strings in the Zod schema.[^tool-schema] The tool also takes `offset`, `limit`, `detail`,
`printFields`, `status`, `startDateFrom`, `startDateTo`, `expDateFrom` and `expDateTo`, which are documented in
[Shared search parameters](shared-search-parameters.md). It has no amount filters.

| Parameter | Type | Required | Default | Constraints | NSF API parameter | Description |
|---|---|---|---|---|---|---|
| `lastName` | string | yes | | trimmed; at least 1 character | alone: `pdPIName` and `piLastName`; with `firstName`: part of `pdPIName`; with `includeCoPIs`, also part of `coPDPI` | Principal Investigator last name (required). Alone, it matches every PI with that surname |
| `firstName` | string | no | none | trimmed; at least 1 character when given | part of `pdPIName`; with `includeCoPIs`, also part of `coPDPI` | First name; searched together with lastName as the PI's full name |
| `institution` | string | no | none | quoted by the client when it has a space | `awardeeName` | Awardee institution name, matched as a phrase |
| `stateCode` | string | no | none | | `awardeeStateCode` | Awardee two-letter state code |
| `includeCoPIs` | boolean | no | `false` | | none (selects the merged search) | Also include awards where the person is a Co-PI. Merges two searches (up to 250 matches each), so give firstName, institution or a date range for common surnames |

A blank `firstName` (only spaces) is rejected rather than ignored.[^schema-tests] The date ranges and `status` map as
on the [shared page](shared-search-parameters.md). `offset` and `limit` are sent as `offset` and `rpp` only in the
default mode. With `includeCoPIs`, the tool's `offset` and `limit` are not passed to the API (the client pages through each full
result set itself). They slice the merged list.[^tool-handler] [^pi-tests] [^api-client]

## Output

The same search envelope as the other search tools: `awards`, `totalResults`, `offset`, `limit`, `returned`,
`hasMore`, `nextOffset` (when `hasMore`), `capped`, `pageSummary` and the paging `hint`.[^shared-tools] See
[Search results](../reference/search-results.md).

With `includeCoPIs`, `totalResults` is the number of awards in the merged list, not an API count, and `hasMore` is
true while `offset + returned` is below that number.[^tool-handler] [^usage-guide] Because each side is limited to 250
matches, the merged count stays far below 10,000 and `capped` is false.

## Default mode: PI search

Without `includeCoPIs`, the handler makes one API request with the name parameters, the filters, `offset` and
`rpp`. `piNameParams` picks the name parameters:[^tool-handler]

| Input | NSF API parameters |
|---|---|
| `firstName` and `lastName` | `pdPIName="<firstName> <lastName>"`, unquoted |
| `lastName` alone | `pdPIName=<lastName>` and `piLastName=<lastName>` |

The tool does not send `piFirstName`. On the live API, `pdPIName` matches whole words of the PI's name, so a full
name finds that person. `piLastName` is a prefix match: `Roos` also finds every PI named Roosevelt. `piFirstName` is
fuzzy, so `piFirstName` plus `piLastName` can return other people whose surname starts with the searched
one.[^tool-handler] [^live-api-tests] For a surname alone, `pdPIName` plus `piLastName` keeps only whole-word
matches that are also surnames, so `Roos` no longer finds the Roosevelts. The live MCP suite checks that every award
a `Christopher Roos` search returns has both words in `pdPIName`.[^live-api-tests] [^live-mcp-tests]

## Merged mode: includeCoPIs

With `includeCoPIs: true` the handler works like this:[^tool-handler]

1. It runs two searches in parallel with the same filters (`awardeeName`, `awardeeStateCode`, the date ranges and the
   status flag):
   - a PI search with the same name parameters as the default mode (`pdPIName`, plus `piLastName` when no first
     name is given);
   - a Co-PI search with `coPDPI` set to `"firstName lastName"`, or to the last name alone when no first name is
     given.
2. Each search goes through the client's `searchAllPages`. It fetches a first page of 25. If the API reports more than
   250 matches, it fails. Otherwise it fetches the rest, usually in one large request.[^api-client]
3. The handler combines both lists, drops duplicate award IDs, and keeps only awards that name the person.
4. It sorts the merged list by start date, newest first. Ties are broken by award ID, higher first, and undated awards
   come last, so the merged list pages the same way every time.[^pi-tests]
5. It returns the slice from `offset` to `offset + limit`.

**Name check.** The Co-PI search is loose on the API: a last name alone matches every Co-PI with that
surname.[^api-behaviour] So each merged award is checked against the name. The name words (first and last) must all appear among
the words of one person on the award: `pdPIName`, a `pi` entry or a `coPDPI` entry. Both sides are split into words
the same way: the name is normalized to Unicode NFC and lower-cased, a typographic apostrophe (`’` or `‘`) becomes a
plain `'`, and the text is split at spaces, commas, periods, parentheses, hyphens and dashes.[^tool-handler]
Consequences, all covered by tests:[^pi-tests]

- Without `firstName`, every award whose PI or Co-PI has that surname is kept, whoever the person is.
- A former Co-PI still matches; the summary shows the name with ` (Former)`.
- Whole words must match: a search for "Smith" does not keep a person named "Smithson", and a nickname does not match
  a full first name.
- Hyphenated surnames match: `Jimenez-Sandoval` (or `Jimenez` or `Sandoval` alone) matches a PI listed as
  `Saul JIMENEZ-SANDOVAL`, but `Jimenez-Lopez` does not. Before hyphens were split, such a person's own PI awards were
  dropped from the merged list.
- `O'Brien` and `O’Brien` match each other.

**The 250 limit.** If either search matches more than 250 awards, the call fails with this error (the number is the
API's match count):[^api-client]

```text
Search matches 300 awards, more than the 250 that can be merged; narrow it (e.g. add firstName, institution, stateCode or a date range)
```

For common surnames, add `firstName` plus `institution` or a date range.[^usage-guide]

**Cache.** Each full result set is cached for 5 minutes by default, so paging through a merged result does not fetch
it again. `NSF_API_CACHE_TTL_MS` sets the lifetime, and `0` disables the cache. Concurrent calls for the same search
share one fetch, a failed fetch is never cached, and cancelling one call only abandons that call's
wait.[^api-client] [^readme] See [Configuration](../reference/configuration.md) and
[NSF API client](../architecture/nsf-api-client.md).

If either search fails, the whole call fails with that error.[^pi-tests]

## Examples

A PI search in the default mode:

```json
{ "lastName": "Smith", "firstName": "Ann", "stateCode": "AZ", "status": "active" }
```

The handler sends `pdPIName=Ann Smith`, `awardeeStateCode=AZ`, `ActiveAwards=true`, `offset=0` and `rpp=25` in one
request.[^tool-handler] With `lastName` alone it would send `pdPIName=Smith` and `piLastName=Smith`.

The same person, including Co-PI awards:

```json
{ "lastName": "Smith", "firstName": "Ann", "includeCoPIs": true }
```

The handler runs two full searches: one with `pdPIName=Ann Smith`, one with `coPDPI=Ann Smith`.[^tool-handler] In the offline test for this call, the mocked PI search returns awards 3000001 and
3000002 (both starting 01/01/2020) and 3000009 (no start date). The mocked Co-PI search returns 3000003 (starting
12/31/2019), where Ann Smith is a Co-PI. The abridged merged result:[^pi-tests]

```json
{
  "awards": [
    { "id": "3000002", "startDate": "01/01/2020", "...": "..." },
    { "id": "3000001", "startDate": "01/01/2020", "...": "..." },
    { "id": "3000003", "startDate": "12/31/2019", "...": "..." },
    { "id": "3000009", "...": "..." }
  ],
  "totalResults": 4,
  "offset": 0,
  "limit": 25,
  "returned": 4,
  "hasMore": false,
  "capped": false,
  "pageSummary": { "...": "..." },
  "hint": "Showing 4 of 4 matching awards (offset 0)."
}
```

[^tool-handler]: search_by_pi handler
[^tool-schema]: Tool input and output schemas
[^shared-tools]: Shared tool helpers (record shaping, status mapping, search envelope)
[^api-client]: NSF API client
[^pi-tests]: search_by_pi tests
[^schema-tests]: Input and output schema tests
[^usage-guide]: User guide
[^readme]: Project README
[^api-behaviour]: Live API behaviour notes in CLAUDE.md
[^live-api-tests]: Live NSF API tests (name parameter matching)
[^live-mcp-tests]: Live MCP server tests
