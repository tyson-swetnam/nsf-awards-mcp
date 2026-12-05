---
type: MCP Tool
title: get_award_details
description: "Lookup tool that returns the full normalized record of one NSF award, found by its numeric award ID."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
tags: [lookup, awards, tools]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: tool-handler
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: get_award_details handler
  - id: tool-schema
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF API client
  - id: normalize
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
    title: Award normalization, summary fields and field projection
  - id: details-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/tools/get-award-details.test.ts
    title: get_award_details tests
  - id: schema-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/tools/schemas.test.ts
    title: Input and output schema tests
  - id: award-fixture
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/fixtures/award-1114898.json
    title: Trimmed live record of award 1114898
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Live API behaviour notes in CLAUDE.md
---

# get_award_details

`get_award_details` returns the full record of one NSF award by its ID: abstract, PI and Co-PIs, institution,
program, dates, amounts, yearly obligations, status, place of performance and program officer.[^tool-handler]
[^usage-guide] The record is normalized: amounts are numbers, flags are booleans and people are parsed into objects.

Use it after a search, when a summary record is not enough, or when you already know the award ID. Publications are
left out unless you ask for them, because they can be large. The Project Outcomes Report is never included: use
[get_project_outcomes](get-project-outcomes.md), and check `hasOutcomesReport` first.[^tool-handler] The
[nsf://award/{id}](../resources/award.md) resource template returns the same record (always without publications) for
clients that read resources.

The description that clients see in `tools/list` is:[^tool-handler]

> Get the full record of one NSF award by ID: abstract, PI and Co-PIs, institution, program, dates, amounts, yearly
> obligations and status. Publications are omitted unless includePublications is true; use get_project_outcomes for
> the outcomes report (hasOutcomesReport says whether one exists).

## Schema

Descriptions are the exact strings in the Zod schema.[^tool-schema]

| Parameter | Type | Required | Default | Constraints | NSF API mapping | Description |
|---|---|---|---|---|---|---|
| `awardId` | string | yes | | trimmed; must match `^\d{1,10}$` | path segment of `GET /awards/{id}.json` | NSF award ID, e.g. 2632685 |
| `includeAbstract` | boolean | no | `true` | | none (applied by the server) | Include the award abstract |
| `includePublications` | boolean | no | `false` | | none (applied by the server) | Include publications (jrnl, publicationResearch, publicationConference); can be large |

An `awardId` that is not 1 to 10 digits after trimming fails validation with the message
`Award IDs are numeric (e.g. 2632685)`, before any API call.[^tool-schema] [^schema-tests]

## Output

```json
{ "award": { "...": "..." } }
```

`award` is the normalized full record, with these changes:[^tool-handler]

- `projectOutComesReport` (the report HTML) is always removed.
- `abstractText` is removed when `includeAbstract` is `false`.
- `jrnl`, `publicationResearch` and `publicationConference` are removed unless `includePublications` is
  `true`.[^normalize]

Normalization, which the client applies to every record, turns `estimatedTotalAmt` and `fundsObligatedAmt` into
numbers; `activeAwd`, `histAwd` and `publicAccessMandate` into booleans; `primaryProgram` into an array; `pi` and
`coPDPI` into lists of `{ name, email, former }`; renames the API's `piMiddeInitial` to `piMiddleInitial`; drops fields
the API sends as `""`; and adds `hasOutcomesReport`.[^normalize] `fundsObligated` stays a list of strings such as
`"FY 2011 = $1,498,027.00"`, and dates stay `mm/dd/yyyy`.[^usage-guide] Every field is described in
[Award record](../reference/award-record.md).

The output schema is loose: it lists the common fields as optional and lets other fields through, so new fields from
the API do not cause tool errors.[^tool-schema]

## Behaviour

- **Endpoint.** The client calls [GET /awards/{id}.json](../nsf-api/award-by-id.md) with the ID URL-encoded in the
  path.[^api-client]
- **Missing award.** The API answers a missing ID with HTTP 200 and an empty `award` list, not a 404.[^api-behaviour]
  The client returns no record for that, and the tool fails with `No NSF award found with ID <awardId>`.[^api-client]
  [^tool-handler] An HTTP 404 is not read as a missing award: it fails with
  `NSF API award lookup failed (HTTP 404)` and is not retried, because it means the API has moved or broken. A body
  without a `response` object (an HTML page, `{}`, a JSON error object) fails with
  `Unexpected NSF API response (no "response" object, content-type <type>)`.[^api-client]
- **Other failures.** Transport errors and API error notices propagate unchanged as tool errors, for example
  `NSF API award lookup failed (HTTP 503)` after the client's retries.[^api-client] [^details-tests] See
  [Errors](../reference/errors.md).
- The handler copies the record before removing fields, so it never changes the client's own copy.[^details-tests]

## Examples

The record of award 1114898 without the abstract:

```json
{ "awardId": "1114898", "includeAbstract": false }
```

Abridged result, built from the trimmed live record of award 1114898. Person names and emails are elided
here.[^award-fixture] [^details-tests]

```json
{
  "award": {
    "id": "1114898",
    "title": "CNH: Long-Term Vulnerability and Resilience of Coupled Human-Natural Ecosystems to Fire Regime and Climate Changes at an Ancient Wildland Urban Interface",
    "agency": "NSF",
    "transType": "Standard Grant",
    "cfdaNumber": "47.050",
    "awardeeName": "University of Arizona",
    "awardeeCity": "TUCSON",
    "awardeeStateCode": "AZ",
    "awardeeDistrictCode": "AZ07",
    "pdPIName": "...",
    "pi": [{ "name": "...", "email": "...", "former": false }],
    "coPDPI": [{ "name": "...", "email": "...", "former": false }, "..."],
    "startDate": "09/01/2011",
    "expDate": "02/29/2016",
    "date": "08/16/2011",
    "estimatedTotalAmt": 1498027,
    "fundsObligatedAmt": 1498027,
    "fundsObligated": ["FY 2011 = $1,498,027.00"],
    "fundProgramName": "DYN COUPLED NATURAL-HUMAN",
    "dirAbbr": "GEO",
    "divAbbr": "GEO",
    "orgLongName": "Directorate for Geosciences",
    "primaryProgram": ["01001112DB NSF RESEARCH & RELATED ACTIVIT"],
    "activeAwd": false,
    "histAwd": false,
    "publicAccessMandate": false,
    "perfLocation": "University of Arizona",
    "perfStateCode": "AZ",
    "hasOutcomesReport": true,
    "...": "..."
  }
}
```

The same award with its publications. The result adds `jrnl` and `publicationResearch`, but still has no
`projectOutComesReport`:[^details-tests]

```json
{ "awardId": "1114898", "includePublications": true }
```

A missing award returns an error result (`isError: true`) whose text is:[^usage-guide]

```text
No NSF award found with ID 0000000
```

[^tool-handler]: get_award_details handler
[^tool-schema]: Tool input and output schemas
[^api-client]: NSF API client
[^normalize]: Award normalization, summary fields and field projection
[^details-tests]: get_award_details tests
[^schema-tests]: Input and output schema tests
[^award-fixture]: Trimmed live record of award 1114898
[^usage-guide]: User guide
[^api-behaviour]: Live API behaviour notes in CLAUDE.md
