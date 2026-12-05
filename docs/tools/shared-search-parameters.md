---
type: Reference
title: Shared search parameters
description: "Paging, record shaping, status and date and amount range parameters that the three search tools share, with their defaults, limits and NSF API mappings."
tags: [search, paging, parameters, tools]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: tool-schema
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: shared-tools
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Shared tool helpers (record shaping, status mapping, search envelope, paging hint)
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF API client
  - id: normalize
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
    title: Award normalization, summary fields and field projection
  - id: date-utils
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/date-utils.ts
    title: Date parsing and normalization
  - id: schema-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/tools/schemas.test.ts
    title: Input and output schema tests
  - id: shared-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/tools/shared.test.ts
    title: Shared tool helper tests
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Live API behaviour notes in CLAUDE.md
---

# Shared search parameters

The three search tools, [search_nsf_awards](search-nsf-awards.md), [search_by_institution](search-by-institution.md)
and [search_by_pi](search-by-pi.md), are built from the same Zod schema pieces: paging (`offset`, `limit`), record
shaping (`detail`, `printFields`), the `status` filter, and the start and expiration date ranges. Two of them also
share the estimated amount range.[^tool-schema] This page documents those parameters once. Each tool page lists only
its own parameters and links here.

The MCP SDK validates arguments against these schemas and applies the defaults before a handler runs. A bad date, a
reversed range, a `limit` outside 1 to 25 or an unknown `status` is rejected as a tool error before any request reaches
the NSF API.[^schema-tests] Unknown argument names, for example the removed `agency`, are stripped silently rather than
rejected.[^schema-tests]

Tool argument names are not always NSF API parameter names. The handlers rename them: `limit` becomes `rpp`, the
`*From`/`*To` date bounds become `*Start`/`*End`, and `status` becomes `ActiveAwards` or `ExpiredAwards`. `detail` and
`printFields` are never sent to the API, because the server applies them to the records it gets back.[^shared-tools]
For the API side of these parameters, see [Search parameters](../nsf-api/search-parameters.md) and
[Paging and limits](../nsf-api/paging-and-limits.md).

## Availability

| Parameter | search_nsf_awards | search_by_institution | search_by_pi |
|---|---|---|---|
| `offset`, `limit` | yes | yes | yes |
| `detail`, `printFields` | yes | yes | yes |
| `status` | yes | yes | yes |
| `startDateFrom`, `startDateTo` | yes | yes | yes |
| `expDateFrom`, `expDateTo` | yes | yes | yes |
| `estimatedTotalAmtFrom`, `estimatedTotalAmtTo` | yes | yes | no |

`search_nsf_awards` also has the action date range (`dateStart`, `dateEnd`), the obligated amount range
(`fundsObligatedAmtFrom`, `fundsObligatedAmtTo`) and the deprecated `includeExpired` flag. Those are documented on its
own page.[^tool-schema]

## Schema

Descriptions are the exact strings in the Zod schemas, which clients see in `tools/list`.[^tool-schema]

| Parameter | Type | Default | Constraints | NSF API parameter | Description |
|---|---|---|---|---|---|
| `offset` | integer | `0` | `0` to `9999` | `offset` | 0-based record offset for paging (use nextOffset from the previous result) |
| `limit` | integer | `25` | `1` to `25` | `rpp` | Results per page (1-25) |
| `detail` | `"summary" \| "full"` | `"summary"` | one of the two values | none (applied by the server) | summary (default): compact records (id, title, PI, institution, dates, amounts, program, status). full: complete records with the abstract, about 3-5 KB each, so lower limit; publications and the outcomes report are left out (name them in printFields, or use get_award_details / get_project_outcomes) |
| `printFields` | string | none | comma-separated field names | none (applied by the server) | Comma-separated fields to return instead of the detail preset, e.g. "id,title,abstractText,estimatedTotalAmt" (any field of the full record, including jrnl and projectOutComesReport) |
| `status` | `"active" \| "expired" \| "all"` | none (treated as `all`) | one of the three values | `ActiveAwards` or `ExpiredAwards` | Award status filter (default all) |
| `startDateFrom` | string (date) | none | valid date; not after `startDateTo` | `startDateStart` | Award start date on or after (mm/dd/yyyy or yyyy-mm-dd) |
| `startDateTo` | string (date) | none | valid date | `startDateEnd` | Award start date on or before (mm/dd/yyyy or yyyy-mm-dd) |
| `expDateFrom` | string (date) | none | valid date; not after `expDateTo` | `expDateStart` | Award expiration date on or after (mm/dd/yyyy or yyyy-mm-dd) |
| `expDateTo` | string (date) | none | valid date | `expDateEnd` | Award expiration date on or before (mm/dd/yyyy or yyyy-mm-dd) |
| `estimatedTotalAmtFrom` | number | none | `>= 0`; not greater than `estimatedTotalAmtTo` | `estimatedTotalAmtFrom` | Minimum estimated total award amount in US dollars |
| `estimatedTotalAmtTo` | number | none | `>= 0` | `estimatedTotalAmtTo` | Maximum estimated total award amount in US dollars |

## Paging: offset and limit

Each call returns one page of at most 25 records. To get the next page, call again with `offset` set to the
`nextOffset` of the previous result. `nextOffset` is `offset + returned`, and it is present only when `hasMore` is
true.[^shared-tools]

- `offset` is a 0-based record offset. Its maximum is `9999` because the API serves no record past record
  10,000.[^tool-schema]
- `limit` is sent to the API as `rpp`. The client clamps `rpp` to 1 to 25. It also shortens a page that would reach
  past record 10,000 so that it ends at the cap, because the API answers such a request with an `AwardAPI-004` error
  and no records. For example, `offset: 9990` returns the last 10 records.[^api-client] [^usage-guide]
- `hasMore` is false for an empty page and when the next offset would be at or past record 10,000, even if more
  records match.[^shared-tests]
- `totalResults` is the API's `metadata.totalCount`, which the API caps at 10,000. `capped` is true when
  `totalResults >= 10000`. Then narrow the search (a keyword, a state or a date range) to reach the rest.[^shared-tools]
- The API orders results by `startDate`, newest first, but the order of awards with equal start dates is not stable
  between calls. A page boundary can therefore repeat or skip an award.[^api-behaviour] [^usage-guide]

`search_by_pi` with `includeCoPIs: true` pages differently: it fetches the whole merged result and applies `offset`
and `limit` to it locally. See [search_by_pi](search-by-pi.md).

The full envelope (`awards`, `totalResults`, `offset`, `limit`, `returned`, `hasMore`, `nextOffset`, `capped`,
`pageSummary`, `hint`) and the paging hint text are documented in [Search results](../reference/search-results.md).

## Record shaping: detail and printFields

Every search record starts as the normalized full record (see [Award record](../reference/award-record.md)). The
server then shapes each record in this order:[^shared-tools]

1. If `printFields` is set, keep only the named fields. `printFields` wins over `detail`.
2. Otherwise, with `detail: "full"`, return the normalized record without the outcomes report HTML
   (`projectOutComesReport`) and the publication fields (`jrnl`, `publicationResearch`, `publicationConference`).
   With them, one record could reach about 75 KB; without them it is about 3-5 KB.[^shared-tools] [^tool-schema]
3. Otherwise (the default `detail: "summary"`), return a summary record.

**Summary records** keep these fields, in this fixed order, and omit absent values: `id`, `title`, `pdPIName`,
`coPDPI`, `awardeeName`, `awardeeCity`, `awardeeStateCode`, `startDate`, `expDate`, `estimatedTotalAmt`,
`fundsObligatedAmt`, `fundProgramName`, `dirAbbr`, `divAbbr`, `transType`, `activeAwd`, `hasOutcomesReport`. In a
summary, `coPDPI` is a list of names (no emails), with ` (Former)` appended for Co-PIs who left the
award.[^normalize]

**`printFields`** is split at commas, each name is trimmed, and empty names are dropped. Names that are not fields of
the record are ignored. The projection reads the whole normalized record, so it can still name the fields that
`detail: "full"` leaves out, such as `jrnl` or `projectOutComesReport`.[^shared-tests] Use normalized names such as
`piMiddleInitial` and `hasOutcomesReport`, and expect `coPDPI` as a list of `{ name, email, former }`
objects.[^normalize] [^usage-guide] Use `printFields` when you need one or two extra fields across many awards: a
`detail: "full"` record includes the abstract and every other field except the outcomes report and
publications.[^usage-guide] [^shared-tools] For those, name them in `printFields` or call
[get_award_details](get-award-details.md) (`includePublications`) or
[get_project_outcomes](get-project-outcomes.md).

The NSF API has its own `printFields` parameter, but it is ignored (full records always come back), so the server
never sends it.[^api-behaviour]

`pageSummary` is computed from the full records before shaping. Its `totalEstimatedAmt` is therefore correct even when
`printFields` leaves `estimatedTotalAmt` out of the returned records.[^shared-tests]

## Status

`status` maps to the API's status flags:[^shared-tools]

| `status` | API parameters sent |
|---|---|
| `"active"` | `ActiveAwards=true` |
| `"expired"` | `ExpiredAwards=true` |
| `"all"` or absent | neither flag |

On the live API, `ActiveAwards=true` and `ExpiredAwards=true` filter by status, and the two counts add up to the
unfiltered count.[^api-behaviour] `search_nsf_awards` also accepts the deprecated `includeExpired` boolean. An explicit
`status` always wins over it.[^shared-tests]

## Date ranges

Date parameters accept `mm/dd/yyyy` or `yyyy-mm-dd`. The validator also accepts `m/d/yyyy` and ISO 8601 date-times.
A date-time with an explicit zone (for example `2024-01-15T00:00:00Z`) stands for its UTC calendar day. Impossible
dates such as `2020-02-30` or `13/01/2020` are rejected, never rolled over.[^date-utils] The schema keeps the value as
given, and the client converts it to the `mm/dd/yyyy` form the API requires.[^schema-tests] [^api-client]

An invalid date fails validation with the message `Invalid date: expected mm/dd/yyyy or yyyy-mm-dd`, so a typo cannot
silently turn into an unfiltered search.[^tool-schema]

Both bounds of a range are optional. When both are given, the start must not be after the end. A single-day range
(equal bounds) is allowed.[^schema-tests] A reversed range fails with this message, reported on the `*To`
field:[^tool-schema]

```text
startDateFrom (06/01/2024) is after startDateTo (01/01/2024)
```

`startDate` and `expDate` are the award's start and expiration dates. The action date range `dateStart`/`dateEnd`
(only on `search_nsf_awards`) filters the record's `date` field instead.[^api-behaviour]

## Amount ranges

Amounts are non-negative numbers in US dollars.[^tool-schema] Equal bounds are allowed, and a negative amount is
rejected.[^schema-tests] When both bounds are given and the minimum is larger, validation fails with a message such
as:[^tool-schema]

```text
estimatedTotalAmtFrom (2000000) is greater than estimatedTotalAmtTo (100000)
```

## Examples

A second page of 10 active awards that started in 2024, with three extra fields per record:

```json
{
  "keyword": "wildfire",
  "status": "active",
  "startDateFrom": "2024-01-01",
  "startDateTo": "12/31/2024",
  "printFields": "id,title,estimatedTotalAmt",
  "offset": 10,
  "limit": 10
}
```

The `search_nsf_awards` handler sends these NSF API parameters (the client then rewrites the dates as
`01/01/2024` and `12/31/2024`):[^shared-tools] [^api-client]

```text
keyword=wildfire  startDateStart=2024-01-01  startDateEnd=12/31/2024  ActiveAwards=true  offset=10  rpp=10
```

An invalid argument is reported as a tool error before any API call. With a reversed start date range, the error text
reads:[^usage-guide]

```text
Input validation error: Invalid arguments for tool search_nsf_awards: startDateTo: startDateFrom (12/31/2024) is after startDateTo (01/01/2020)
```

[^tool-schema]: Tool input and output schemas
[^shared-tools]: Shared tool helpers (record shaping, status mapping, search envelope, paging hint)
[^api-client]: NSF API client
[^normalize]: Award normalization, summary fields and field projection
[^date-utils]: Date parsing and normalization
[^schema-tests]: Input and output schema tests
[^shared-tests]: Shared tool helper tests
[^usage-guide]: User guide
[^api-behaviour]: Live API behaviour notes in CLAUDE.md
