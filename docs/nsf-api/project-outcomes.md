---
type: API Endpoint
title: "GET /awards/{id}/projectoutcomes.json"
description: The NSF Award API outcomes endpoint, which returns an award's full record including the Project Outcomes Report HTML when the PI has filed one.
resource: "https://www.research.gov/awardapi-service/v1/awards/{id}/projectoutcomes.json"
tags: [nsf-api, outcomes, endpoint, upstream]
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
  - id: api-types
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/nsf-api.types.ts
    title: NSF API type definitions
  - id: html-utils
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/html-utils.ts
    title: HTML to text conversion
  - id: normalize
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
    title: Record normalization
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
  - id: outcomes-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-project-outcomes.ts
    title: get_project_outcomes handler
  - id: server
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: Server factory, instructions and resource templates
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json (runtime dependencies, including entities)
---

# GET /awards/{id}/projectoutcomes.json

`/awards/{id}/projectoutcomes.{format}` returns the Project Outcomes Report of one award. A Project Outcomes Report is the public summary of results that a PI files after an award ends. The server asks for the JSON format: `https://www.research.gov/awardapi-service/v1/awards/{id}/projectoutcomes.json`.[^nsf-api-docs][^api-client]

The response is not a separate report object. It is `response.award[]` with the award's full record, the same record as [the detail endpoint](award-by-id.md). The report is the HTML field `projectOutComesReport`, spelled with a capital C. Older awards and active awards don't have this field.[^api-behaviour] The tool description and the server instructions say that only completed awards from roughly 2010 on have a report.[^outcomes-tool][^server]

Search and detail records carry the same field when a report exists. The client derives `hasOutcomesReport` from it for every record, so a caller can check that flag before calling this endpoint.[^normalize][^live-api-tests]

## Request

| Part | Value |
|---|---|
| Method | `GET` |
| URL | `https://www.research.gov/awardapi-service/v1/awards/{id}/projectoutcomes.json` |
| Path parameter | `id`: the award id, URL-encoded by the client |
| Query | None |
| Headers sent by the client | `Accept: application/json` and `User-Agent: nsf-awards-mcp/<version>` |

The tool and the resource template check the id before the request, as described for [the detail endpoint](award-by-id.md#request).

## Response handling

`getProjectOutcomes` reads the first record of `response.award` and returns `null` in each of these cases:[^api-client][^client-tests]

- The list is empty (the award does not exist). An HTTP 404 is not one of these cases: it throws
  `NSF API project outcomes lookup failed (HTTP 404)` without a retry, because the API never answers a missing award
  with 404.
- The record has no `projectOutComesReport`, or the field is empty.

Otherwise it returns an `NSFProjectOutcome`:[^api-types]

| Field | Taken from |
|---|---|
| `awardId` | `id` |
| `title` | `title` |
| `pdPIName` | `pdPIName` |
| `awardeeName` | `awardeeName`, or `awardee` when `awardeeName` is absent |
| `startDate` | `startDate` (`mm/dd/yyyy`) |
| `expDate` | `expDate` (`mm/dd/yyyy`) |
| `outcomesReport` | `projectOutComesReport` converted to plain text by `htmlToText` |
| `outcomesReportHtml` | `projectOutComesReport` as filed |

Failures throw `NSF API project outcomes lookup failed (<reason>)` (HTTP status, `timed out` or the network error message) or `NSF API project outcomes lookup was cancelled`. A `serviceNotification` of type ERROR or FATAL throws `<code>: <message>`, and a body that cannot be parsed, or that has no `response` object, also throws, as for [the search endpoint](award-search.md#failures-and-retries). Retries follow the same rules.[^api-client]

### HTML to text

`htmlToText` makes a plain-text copy of the report:[^html-utils]

- It removes `script` and `style` elements.
- It turns `<br>` and the ends of `p`, `div`, `li`, `h1`-`h6` and `tr` elements into line breaks.
- It starts each list item with `- `.
- It strips all other tags, and drops a dangling tag fragment at the end, because some reports are cut off in the middle of a tag.
- It decodes every HTML5 named entity (such as `&rsquo;`, `&mdash;` and `&copy;`) and every numeric entity with `decodeHTML` from the `entities` package, a runtime dependency.[^package-json] Each entity is decoded once (`&amp;rsquo;` becomes `&rsquo;`), a numeric entity outside the Unicode range becomes U+FFFD, and an unknown name such as `&bogus;` is left as written.
- It turns non-breaking spaces into plain spaces and removes soft hyphens (U+00AD, `&shy;`), which would break text matching.
- It removes `\r`, indentation and empty bullets, collapses three or more line breaks to two, and trims the result.

## How the server uses it

| Caller | Behaviour |
|---|---|
| [get_project_outcomes](../tools/get-project-outcomes.md) | On `null`, throws `No Project Outcomes Report for award <id>: the award does not exist, is still active, or predates outcome reports`. Returns the plain text, and adds `outcomesReportHtml` only when `includeHtml` is `true` (default `false`).[^outcomes-tool] |
| [nsf://award/{id}/outcomes](../resources/award-outcomes.md) | On `null`, fails with `No Project Outcomes Report for award <id>`. Returns `outcomesReport` as `text/plain`.[^server] |

## Live verification

The weekly live suite checks three cases:[^live-api-tests]

- Award 1114898 returns a report. The plain text is longer than 200 characters and has no HTML tags, and the HTML copy does have tags.
- Award 9307607, from 1993, returns `null` (no report).
- The unknown id `0000000` returns `null`.

## Examples

```bash
curl -s https://www.research.gov/awardapi-service/v1/awards/1114898/projectoutcomes.json
```

The probe script sends this request as `outcomes_1114898`. It also sends `awards.json?id=1114898&printFields=id,title,projectOutComesReport`.[^probe-script] The live suite confirms that search records carry the report: a search by `id` gives `hasOutcomesReport: true` for 1114898 and `false` for 9307607.[^live-api-tests]

The start of the report field in the fixture `award-1114898.json`:[^fixtures]

```json
{
  "id": "1114898",
  "projectOutComesReport": "<div class=\"porColContainerWBG\">\n<div class=\"porContentCol\"><p>In the past half century many thousands of homes have been built within North American forests dominated by ponderosa pine (Pinus ponderosa) trees. ..."
}
```

The fixture `award-9307607-no-report.json` has the same full record shape but no `projectOutComesReport` key, so `hasOutcomesReport` is `false`.

[^nsf-api-docs]: NSF Award API documentation (research.gov)
[^api-behaviour]: NSF API Integration and Live API behaviour notes in CLAUDE.md
[^api-client]: NSF API client
[^api-types]: NSF API type definitions
[^html-utils]: HTML to text conversion
[^normalize]: Record normalization
[^live-api-tests]: Live tests of the NSF API client
[^client-tests]: Unit tests of the NSF API client
[^fixtures]: Trimmed real API responses used as test fixtures
[^probe-script]: Raw curl probes of API parameters
[^outcomes-tool]: get_project_outcomes handler
[^server]: Server factory, instructions and resource templates
[^package-json]: package.json (runtime dependencies, including entities)
