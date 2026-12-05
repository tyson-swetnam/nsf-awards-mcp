---
type: API Endpoint
title: "GET /awards/{id}.json"
description: The NSF Award API detail endpoint, which returns the full record of one award by its numeric id, or an empty list when the id matches nothing.
resource: "https://www.research.gov/awardapi-service/v1/awards/{id}.json"
tags: [nsf-api, award, endpoint, upstream]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: nsf-api-docs
    resource: https://www.research.gov/common/webapi/awardapisearch-v1.htm
    title: NSF Award API documentation (research.gov)
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: NSF API Integration and Live API behaviour notes in CLAUDE.md
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF API client
  - id: live-api-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/live/api.live.test.ts
    title: Live tests of the NSF API client
  - id: client-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/client/nsf-api-client.test.ts
    title: Unit tests of the NSF API client
  - id: fixtures
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/tests/fixtures
    title: Trimmed real API responses used as test fixtures
  - id: probe-script
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/scripts/probe-nsf-api.sh
    title: Raw curl probes of API parameters
  - id: details-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: get_award_details handler
  - id: tool-schema
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: server
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: Server factory and resource templates
---

# GET /awards/{id}.json

`/awards/{id}.{format}` returns the full record of one award. The server asks for the JSON format: `https://www.research.gov/awardapi-service/v1/awards/{id}.json`, where `{id}` is the award id (for example `2632685`).[^nsf-api-docs][^api-client]

The body uses the same envelope as [the search endpoint](award-search.md): `response.award` is a list, here with at most one record. The record has the full field set, including `abstractText`, publications (`jrnl`, `publicationResearch`, `publicationConference`)[^tool-schema] and, when one was filed, the outcomes report HTML in `projectOutComesReport`. The detail endpoint and the [outcomes endpoint](project-outcomes.md) return the same full record.[^api-behaviour]

Caveat: a missing award id is not a 404. The API returns HTTP 200 with `award: []`.[^api-behaviour] The client
therefore reads only that empty list as "not found"; a 404 means the API has moved or broken, and is an
error.[^api-client]

## Request

| Part | Value |
|---|---|
| Method | `GET` |
| URL | `https://www.research.gov/awardapi-service/v1/awards/{id}.json` |
| Path parameter | `id`: the award id. The client URL-encodes it with `encodeURIComponent`.[^client-tests] |
| Query | None. The server sends no query parameters. The API ignores `printFields` and always returns full records. The probe script also sends it to this endpoint (`award_detail_printFields`).[^api-behaviour][^probe-script] |
| Headers sent by the client | `Accept: application/json` and `User-Agent: nsf-awards-mcp/<version>` |

Callers check the id before they call the client. The tool schema accepts a trimmed string of 1 to 10 digits (`/^\d{1,10}$/`) and otherwise fails with `Award IDs are numeric (e.g. 2632685)`.[^tool-schema] The resource template accepts only `/^\d+$/`. Any other id becomes "not found" without a request.[^server]

## Response

| Case | Body | Client result (`getAward`) |
|---|---|---|
| Award exists | `response.award` holds one full record. The client treats a single record object as a one-item list. | The record after `normalizeAward`. See [Response format](response-format.md#normalization). |
| Id matches nothing | HTTP 200, `{"response": {"award": [], "metadata": {"offset": 0, "rpp": 25, "totalCount": 0}}}` (fixture `award-missing.json`)[^fixtures] | `null` |
| HTTP 404 | The live API answers a missing id with HTTP 200 instead, so a 404 means the API has moved or broken. | Throws `NSF API award lookup failed (HTTP 404)`, without a retry[^client-tests] |
| `serviceNotification` of type `ERROR` or `FATAL` | HTTP 200 with notices | Throws `<code>: <message>` |
| Other failure | Network error, timeout, 429 or 5xx (retried first), or any other status | Throws `NSF API award lookup failed (<reason>)`, or `NSF API award lookup was cancelled` |
| Unparseable body | Not JSON or XML, or an empty or `null` body | Throws `Failed to parse NSF API response` (or `Unexpected NSF API response format`) |
| No `response` object | An HTML page, `{}`, a JSON error object, or a `response` that is not an object | Throws `Unexpected NSF API response (no "response" object, content-type <type>)` instead of returning `null`[^client-tests] |

The retry rules are the same as for [the search endpoint](award-search.md#failures-and-retries).[^api-client]

## How the server uses it

| Caller | What it does with the record |
|---|---|
| [get_award_details](../tools/get-award-details.md) | Throws `No NSF award found with ID <id>` on `null`. Always removes `projectOutComesReport`. Removes `abstractText` unless `includeAbstract` (default `true`). Removes `jrnl`, `publicationResearch` and `publicationConference` unless `includePublications` (default `false`). Returns `{ award: record }`.[^details-tool] |
| [nsf://award/{id}](../resources/award.md) | Fails with `No NSF award with ID <id>` on `null`. Removes the report and the publication fields, and returns the record as `application/json`.[^server] |

The record keeps `hasOutcomesReport`, so a caller can tell whether [get_project_outcomes](../tools/get-project-outcomes.md) will find a report without fetching it.

## Live verification

These checks run in the weekly live suite:[^live-api-tests]

- `getAward('2632685')` returns the full record of award 2632685. The awardee is `University of New Mexico`, `estimatedTotalAmt` is a number, and the abstract is longer than 200 characters.
- `getAward('0000000')` returns `null`.
- The record of 1114898 has numeric amounts, a boolean `activeAwd`, `piMiddleInitial` instead of `piMiddeInitial`, Co-PIs parsed into objects with a `name` that has no email in it and a boolean `former`, and no `""` values.

The project uses three fixture awards: 2632685 (full field set), 1114898 (has an outcomes report) and 9307607 (no report).[^api-behaviour]

## Examples

```bash
curl -s https://www.research.gov/awardapi-service/v1/awards/2632685.json
curl -s https://www.research.gov/awardapi-service/v1/awards/0000000.json   # HTTP 200, "award": []
```

Both requests appear in the probe script as `award_detail` and `award_detail_missing`.[^probe-script]

A trimmed full record of award 1114898, as the API sends it (fixture `award-1114898.json`). People and long text fields are left out:[^fixtures]

```json
{
  "id": "1114898",
  "agency": "NSF",
  "awardeeName": "University of Arizona",
  "awardeeCity": "TUCSON",
  "awardeeStateCode": "AZ",
  "awardeeZipCode": "85721",
  "awardeeDistrictCode": "AZ07",
  "cfdaNumber": "47.050",
  "date": "08/16/2011",
  "startDate": "09/01/2011",
  "expDate": "02/29/2016",
  "estimatedTotalAmt": "1498027",
  "fundsObligatedAmt": "1498027",
  "fundsObligated": ["FY 2011 = $1,498,027.00"],
  "activeAwd": "false",
  "histAwd": "false",
  "publicAccessMandate": "0",
  "primaryProgram": ["01001112DB NSF RESEARCH & RELATED ACTIVIT"],
  "fundProgramName": "DYN COUPLED NATURAL-HUMAN",
  "dirAbbr": "GEO",
  "transType": "Standard Grant",
  "piMiddeInitial": "W",
  "poEmail": "",
  "projectOutComesReport": "<div class=\"porColContainerWBG\">..."
}
```

[^nsf-api-docs]: NSF Award API documentation (research.gov)
[^api-behaviour]: NSF API Integration and Live API behaviour notes in CLAUDE.md
[^api-client]: NSF API client
[^live-api-tests]: Live tests of the NSF API client
[^client-tests]: Unit tests of the NSF API client
[^fixtures]: Trimmed real API responses used as test fixtures
[^probe-script]: Raw curl probes of API parameters
[^details-tool]: get_award_details handler
[^tool-schema]: Tool input and output schemas
[^server]: Server factory and resource templates
