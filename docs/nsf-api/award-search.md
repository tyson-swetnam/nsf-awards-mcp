---
type: API Endpoint
title: GET /awards.json
description: The NSF Award API search endpoint, which returns one page of award records that match a set of query parameters, with a total match count.
resource: https://www.research.gov/awardapi-service/v1/awards.json
tags: [nsf-api, search, endpoint, upstream]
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
  - id: search-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/search-awards.ts
    title: search_nsf_awards handler
  - id: pi-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/search-by-pi.ts
    title: search_by_pi handler
  - id: dev-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Development guide
  - id: live-workflow
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/.github/workflows/live-api.yml
    title: Weekly live API workflow
---

# GET /awards.json

`/awards.{format}` is the search endpoint of the public NSF Award API. The server always asks for the JSON format, so every search it makes is a `GET` of `https://www.research.gov/awardapi-service/v1/awards.json` with query parameters.[^nsf-api-docs][^api-client] The API needs no authentication and serves public data only.[^api-behaviour]

One request returns one page of full award records plus a total match count. The server never shows these raw records to a model. The client in [src/client/nsf-api-client.ts](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts) does four things before the tools see a page. It prepares the query (dates, page size, phrase quoting). It turns in-band errors into thrown errors. It normalizes each record. It works out whether more pages exist. This page describes the endpoint as the project uses it and has verified it. For the parameters, see [Search parameters](search-parameters.md). For the body, see [Response format](response-format.md). For `offset`, `rpp` and the 10,000 cap, see [Paging and limits](paging-and-limits.md).

Caveat: the API reports a rejected request as HTTP 200 with a `serviceNotification`, not as an error status. A client that only checks the status code reads a typo in a parameter name as "no matching awards".[^api-behaviour]

## Request

| Part | Value |
|---|---|
| Method | `GET` |
| URL | `https://www.research.gov/awardapi-service/v1/awards.json` (base URL configurable with `NSF_API_BASE_URL`) |
| Query | Search filters, `offset` (0-based record offset) and `rpp` (records per page). See [Search parameters](search-parameters.md). |
| Headers sent by the client | `Accept: application/json` and `User-Agent: nsf-awards-mcp/<version>` |
| Authentication | None |

The client builds the query in `prepareParams` before every request:[^api-client]

1. It trims string values and drops `undefined`, `null`, empty and whitespace-only values. It keeps `0` and `false`.[^client-tests]
2. It normalizes the six date parameters (`startDateStart`, `startDateEnd`, `expDateStart`, `expDateEnd`, `dateStart`, `dateEnd`) to `mm/dd/yyyy`. If a date can't be parsed, it throws `Invalid date for <field>: <value> (expected mm/dd/yyyy or yyyy-mm-dd)` and sends nothing.
3. It clamps `rpp` to whole numbers from 1 to the page cap. The cap is 25 for `searchAwards`, which every tool page uses. For the remainder request of `searchAllPages`, the cap is `maxRecords` (default 250). It then shortens `rpp` so that the page ends at record 10,000. See [Paging and limits](paging-and-limits.md).
4. It wraps multi-word values of `awardeeName`, `perfLocation` and `fundProgramName` in double quotes, so that the API matches the phrase. See [Search parameters](search-parameters.md#phrase-quoting).

## Response

The body is a JSON object with one `response` key:[^api-types]

| Path | Type | Meaning |
|---|---|---|
| `response.award` | array of award records | The records of this page, ordered by `startDate`, newest first. Every scalar value is a string. |
| `response.metadata.offset` | number | The offset of this page. |
| `response.metadata.rpp` | number | The page size of this request. |
| `response.metadata.totalCount` | number | Total matches, capped at 10000. |
| `response.serviceNotification` | array | Present when the API rejects the request. Each entry has `notificationCode`, `notificationMessage` and `notificationType`. |

The client's `searchAwards` returns `{ awards, totalResults, hasMore }`:[^api-client]

- `awards` are the records after `normalizeAward`. Amounts become numbers, flags become booleans, and people are parsed. See [Response format](response-format.md#normalization).
- `totalResults` is `metadata.totalCount`, converted to a number because XML bodies carry it as a string. When the count is missing, it is `offset + awards.length`.
- `hasMore` is `offset + awards.length < min(totalCount, 10000)`. When `totalCount` is missing, `hasMore` is true when the page is full.

## How the server uses it

| Caller | Request pattern |
|---|---|
| [search_nsf_awards](../tools/search-nsf-awards.md) | One page per tool call. Tool inputs map to API parameters in `toSearchParams`.[^search-tool] |
| [search_by_institution](../tools/search-by-institution.md) | One page per call, with `institutionName` sent as `awardeeName`. |
| [search_by_pi](../tools/search-by-pi.md) | One page per call with `pdPIName` (`"<first> <last>"`, or the last name alone together with `piLastName`). With `includeCoPIs`, it makes two full searches through `searchAllPages`: one by PI name and one by `coPDPI`. It then merges, filters and pages them locally.[^pi-tool] |

`searchAllPages` fetches a first page of 25 records to learn the total. It refuses searches with more than 250 matches. Otherwise it fetches the remainder in one large page, and caches that full result set for 5 minutes (`search_by_pi` merges two of them, the PI side and the Co-PI side). The API serves pages larger than 25 when asked (`rpp=250` returned 250 records, verified 2026-12-04), so the remainder usually takes one request.[^api-behaviour] See [Paging and limits](paging-and-limits.md#fetching-a-whole-search) and [NSF API client](../architecture/nsf-api-client.md).

## Failures and retries

| Situation | What the client does |
|---|---|
| `serviceNotification` of type `ERROR` (for example `AwardAPI-002` for an unknown parameter) or `FATAL` (for example `AwardAPI-004` past record 10,000) | Throws `<code>: <message>`. Several notices are joined with `; `. See [Response format](response-format.md#service-notifications). |
| Network error, timeout (`ECONNABORTED`), HTTP 429 or any 5xx | Retries with exponential backoff (1 s, then 2 s), up to `NSF_API_MAX_RETRIES` times (default 2). Each attempt has a timeout of `NSF_API_TIMEOUT_MS` (default 15000 ms). |
| Other HTTP error statuses (for example 400 or 404) | No retry. Throws `NSF API search failed (HTTP <status>)`.[^client-tests] |
| Retries exhausted | Throws `NSF API search failed (HTTP <status>)`, `NSF API search failed (timed out)` or `NSF API search failed (<network error message>)`. |
| Client cancels the tool call | Not retried. Throws `NSF API search was cancelled`. |
| Body that is neither JSON nor XML, or empty | Throws `Failed to parse NSF API response`. |
| Body without a `response` object (an HTML error page, `{}`, a proxy's JSON error) | Not retried. Throws `Unexpected NSF API response (no "response" object, content-type <type>)` instead of reporting no results.[^client-tests] |

The retry and timeout settings come from the client constructor. The messages come from `toError`, `assertNoServiceError`, `assertNSFResponse` and `parseResponse`.[^api-client] The tools turn every thrown error into an `isError` tool result. See [Errors](../reference/errors.md) and [Configuration](../reference/configuration.md).

## Live verification

This project checks the endpoint in two ways:

- CLAUDE.md records the behaviour that was verified against the live API between 2026-10-11 and 2026-12-04. That record covers parameter names, quoting, status flags, ordering, the 10,000 cap and AwardAPI-004.[^api-behaviour]
- The live suite `tests/live/api.live.test.ts` runs weekly in the "Live NSF API" workflow, and on demand. It checks most filters against the unfiltered `keyword=wildfire` baseline: the filtered total must be smaller than the baseline, and every returned record must satisfy the filter. A few tests work differently. Every wildfire awardee is in the US, so `awardeeCountryCode=US` is checked only record by record. For both country codes, the suite also searches for `CA` with no keyword and checks that total against the 10,000 cap instead of the baseline. `id` must return exactly the one record. The PI and Co-PI name tests search without a keyword and compare a full name with a last name alone. Apart from the single-record `id` test, it never asserts exact counts.[^live-api-tests][^live-workflow]

[scripts/probe-nsf-api.sh](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/scripts/probe-nsf-api.sh) sends raw `curl` probes of each parameter. For each request it prints the HTTP status, `totalCount`, the number of records and the first award id. An ignored parameter returns the same total as the unfiltered baseline.[^probe-script]

## Examples

A raw request, as the development guide suggests for telling a server bug from an upstream change:[^dev-guide]

```bash
curl -s -G https://www.research.gov/awardapi-service/v1/awards.json \
  --data-urlencode keyword=wildfire --data-urlencode rpp=1
```

A trimmed response for `keyword=wildfire&rpp=3`, from the fixture `search-wildfire-page.json`. One record is shown, with most fields removed:[^fixtures]

```json
{
  "response": {
    "award": [
      {
        "id": "2535052",
        "title": "EPSCoR Graduate Fellowship Program (EGFP): Graduate fellowships to propel wildfire research in Montana",
        "awardeeName": "University of Montana",
        "awardeeStateCode": "MT",
        "estimatedTotalAmt": "1113000",
        "fundsObligatedAmt": "1113000",
        "activeAwd": "true",
        "startDate": "03/15/2027",
        "expDate": "02/28/2030",
        "parentUeiNumber": ""
      }
    ],
    "metadata": {
      "offset": 0,
      "rpp": 3,
      "totalCount": 981
    }
  }
}
```

The same search through the client. The server sends `limit` as `rpp`:

```text
search_nsf_awards { "keyword": "wildfire", "limit": 5 }
  -> GET /awards.json?keyword=wildfire&offset=0&rpp=5
```

[^nsf-api-docs]: NSF Award API documentation (research.gov)
[^api-behaviour]: NSF API Integration and Live API behaviour notes in CLAUDE.md
[^api-client]: NSF API client
[^api-types]: NSF API type definitions
[^live-api-tests]: Live tests of the NSF API client
[^client-tests]: Unit tests of the NSF API client
[^fixtures]: Trimmed real API responses used as test fixtures
[^probe-script]: Raw curl probes of API parameters
[^search-tool]: search_nsf_awards handler
[^pi-tool]: search_by_pi handler
[^dev-guide]: Development guide
[^live-workflow]: Weekly live API workflow
