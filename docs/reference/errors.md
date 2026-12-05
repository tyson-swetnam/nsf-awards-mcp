---
type: Reference
title: Errors
description: "How tool calls, resource reads and HTTP requests fail, with the exact error messages the server and its NSF API client produce and which failures are retried."
tags: [errors, troubleshooting, retries, validation]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory, tool registration and resource templates
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF Award API client
  - id: tool-schema
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: shared-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: Shared tool helpers (NotFoundError)
  - id: award-details-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: get_award_details tool handler
  - id: outcomes-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-project-outcomes.ts
    title: get_project_outcomes tool handler
  - id: http-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
    title: Streamable HTTP transport
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process MCP protocol tests
  - id: http-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/http.test.ts
    title: Streamable HTTP transport tests
  - id: invalid-parameter-fixture
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/fixtures/invalid-parameter.json
    title: Live AwardAPI-002 response fixture
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: install-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/INSTALL.md
    title: Installation guide
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Live API behaviour notes in CLAUDE.md
  - id: axios-retry
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package-lock.json
    title: Locked dependency versions (axios-retry 4.5.0, is-retry-allowed 2.2.0)
---

# Errors

The server reports failures on three channels. A failed **tool call** comes back as a normal result with
`isError: true` and the message as text, so the model can read it and try again. A failed **resource read** is a
JSON-RPC error. A request that the **HTTP transport** refuses gets an HTTP error status before it reaches MCP.
[^server-source] [^http-source]

This page lists each kind of failure and its exact message. Messages written as `<name>` contain a value from the
request or the response. For problems with installing or connecting the server, see
[Troubleshooting](../guides/troubleshooting.md).

## Tool error results

A tool call can fail in three places, and all three give the same result shape:

1. The SDK validates the arguments against the tool's input schema before the handler runs
   ([input validation](#input-validation-errors)).
2. The handler throws: a missing award or report, or an error from the NSF API client
   ([not found](#not-found-errors), [NSF API errors](#nsf-api-client-errors)).
3. The SDK validates the handler's data against the tool's output schema
   ([output validation](#output-validation-errors)).

For a thrown error, the registered callback in `src/server.ts` catches it and returns:[^server-source]

```json
{
  "content": [{ "type": "text", "text": "<error message>" }],
  "isError": true
}
```

The result has exactly one text item and no `structuredContent`, and search errors get no paging
hint.[^server-tests] The server also logs `Tool call failed` at `warn` level to stderr, with the tool name, the
message and the elapsed milliseconds.[^server-source]

### Input validation errors

Arguments are checked before any API call, so these errors cost no request.[^usage-guide] [^server-tests] The SDK
formats the message; USAGE.md shows this example:[^usage-guide]

```text
Input validation error: Invalid arguments for tool search_nsf_awards: startDateTo: startDateFrom (12/31/2024) is after startDateTo (01/01/2020)
```

The server's own validation messages are:[^tool-schema]

| Check | Applies to | Message |
|---|---|---|
| Date does not parse | Every date argument (`startDateFrom`, `startDateTo`, `expDateFrom`, `expDateTo`, `dateStart`, `dateEnd`) | `Invalid date: expected mm/dd/yyyy or yyyy-mm-dd` |
| Date range reversed | The pairs `startDateFrom`/`startDateTo`, `expDateFrom`/`expDateTo`, `dateStart`/`dateEnd` | `<fromKey> (<from>) is after <toKey> (<to>)`, with both dates shown as `mm/dd/yyyy`; reported on the `<toKey>` path |
| Amount range reversed | The pairs `estimatedTotalAmtFrom`/`estimatedTotalAmtTo`, `fundsObligatedAmtFrom`/`fundsObligatedAmtTo` | `<fromKey> (<from>) is greater than <toKey> (<to>)`; reported on the `<toKey>` path |
| Award ID not numeric | `awardId` of `get_award_details` and `get_project_outcomes` (1 to 10 digits after trimming) | `Award IDs are numeric (e.g. 2632685)` |
| Odd number of double quotes | `keyword` of `search_nsf_awards` | `keyword has an unmatched double quote` |
| Unbalanced parentheses | `keyword` of `search_nsf_awards` | `keyword has an unmatched parenthesis` |
| More than one quoted phrase | `keyword` of `search_nsf_awards` | `keyword can hold only one quoted phrase (the NSF API reads everything from the first quote to the last as one phrase); quote one phrase and join other words with AND, e.g. "wildfire smoke" AND health` |

The keyword checks catch syntax the API mishandles: an unmatched quote or parenthesis fails upstream with a generic
`AwardAPI-004` notice, and two quoted phrases are read as one phrase from the first quote to the last, so they
silently match almost nothing.[^tool-schema]

Other checks use the schema library's standard messages, which name the argument: `limit` outside 1 to 25, `offset`
outside 0 to 9999 or not an integer, a negative amount, a `status` or `detail` value outside its enum, a missing
required argument (`institutionName`, `lastName`, `awardId`), and an `institutionName`, `lastName` or `firstName`
that is empty after trimming.[^tool-schema] [^server-tests] The parameters themselves are described in
[Shared search parameters](../tools/shared-search-parameters.md) and on each tool's page.

### Not-found errors

The lookup tools throw `NotFoundError` (defined in `src/tools/shared.ts`) when the API has no data:[^shared-source]

| Tool | Message |
|---|---|
| [get_award_details](../tools/get-award-details.md) | `No NSF award found with ID <awardId>` |
| [get_project_outcomes](../tools/get-project-outcomes.md) | `No Project Outcomes Report for award <awardId>: the award does not exist, is still active, or predates outcome reports` |

Sources: the two tool handlers.[^award-details-tool] [^outcomes-tool] The API reports a missing award as HTTP 200
with an empty `award` list, not a 404, and only that empty list counts as "not found".[^api-behaviour] An HTTP 404
means the API has moved or broken, so the client reports it as an
[NSF API client error](#nsf-api-client-errors) (`NSF API award lookup failed (HTTP 404)`), without a retry.[^api-client]

### NSF API client errors

`src/client/nsf-api-client.ts` turns every upstream failure into an `Error` with one of these messages, which the
tool result then carries unchanged.[^api-client] The `<operation>` is `search` for searches (including both
`search_by_pi` merges), `award lookup` for `get_award_details` and the award resource, and
`project outcomes lookup` for `get_project_outcomes` and the outcomes resource.

| Cause | Message |
|---|---|
| The API rejected the request with an HTTP 200 `serviceNotification` of type `ERROR` or `FATAL` | `<notificationCode>: <notificationMessage>`; several notices are joined with `; ` |
| HTTP error status, after retries (only 429 and 5xx are retried; a 404 is an error too, never "not found") | `NSF API <operation> failed (HTTP <status>)` |
| Timeout, after retries (each attempt gets the full `NSF_API_TIMEOUT_MS`; see [Retries](#retries)) | `NSF API <operation> failed (timed out)` |
| Network failure without a response, after any retries (some are not retried; see [Retries](#retries)) | `NSF API <operation> failed (<axios error message>)`, or `(network error)` when the error has no message |
| The request was cancelled | `NSF API <operation> was cancelled` |
| The caller's cancellation while waiting for a shared `includeCoPIs` fetch | `NSF API search was cancelled` |
| The response body is neither an object nor a string | `Unexpected NSF API response format` |
| The parsed body has no `response` object (an HTML error page, `{}`, a proxy's JSON error) | `Unexpected NSF API response (no "response" object, content-type <type>)`; the content-type part is left out when the reply has none |
| The body is not JSON or XML, or parses to `null` | `Failed to parse NSF API response` |
| `search_by_pi` with `includeCoPIs` matches more than 250 awards on one side | `Search matches <total> awards, more than the 250 that can be merged; narrow it (e.g. add firstName, institution, stateCode or a date range)` |
| A date filter that does not parse reaches the client | `Invalid date for <field>: <value> (expected mm/dd/yyyy or yyyy-mm-dd)`, where `<field>` is the API name, such as `startDateStart` |

Notes:

- **Service notifications.** The API reports rejected parameters as HTTP 200 with
  `response.serviceNotification`, for example `AwardAPI-002 Invalid parameter(s)`. The client throws for notices
  whose `notificationType` is `ERROR` or `FATAL` (any case) and ignores other types.[^api-client] [^api-behaviour]
  The live fixture produces this message:[^invalid-parameter-fixture]

  ```text
  AwardAPI-002: Invalid parameter(s) sent in the request. Invalid Parameter(s) {awardeeOrganization}
  ```

  The tools send only parameter names that were verified against the live API, so from a tool call this error
  most likely means the API changed.[^api-behaviour] See [Search parameters](../nsf-api/search-parameters.md).
- **AwardAPI-004.** A page that reaches past record 10,000 returns no records and a `FATAL` notice. The client
  shortens such pages to end at record 10,000, so the tools should not trigger it.[^api-client] [^api-behaviour] See
  [Paging and limits](../nsf-api/paging-and-limits.md).
- **Invalid dates.** The input schemas run the same date check first, so tool callers get the
  [input validation](#input-validation-errors) message instead; the client check guards other callers.[^tool-schema]
  [^api-client]
- **Merge limit.** The check runs on the first page of each of the two searches, before the rest is downloaded. A
  failure of either search fails the call.[^api-client] [^server-tests] See [search_by_pi](../tools/search-by-pi.md).
- The client logs `NSF API request failed` at `error` level, with the operation, the status and the URL, for HTTP,
  timeout and network failures.[^api-client]

### Output validation errors

The SDK checks `structuredContent` against the tool's output schema. The schemas are loose, but a field they name
must have the declared type. Data that fails, such as an amount that arrives as the string `"1498027"`, turns the
call into an `isError` result whose text contains `Output validation error` and the failing path, for example
`award.estimatedTotalAmt`.[^server-tests] [^tool-schema] Because the client normalizes every record, this error
means that the upstream data changed. See [Award record](award-record.md#output-schema).

## Retries

The client retries a failed request with exponential backoff before it reports one of the errors
above:[^api-client] [^install-guide]

| Retried | Not retried |
|---|---|
| Network errors without a response (except those listed as not retried), timeouts (`ECONNABORTED`), HTTP 429, HTTP 5xx | Cancelled requests, other HTTP 4xx (including 404), `serviceNotification` errors and bodies without a `response` object (they arrive as HTTP 200), network errors that axios-retry treats as permanent: DNS lookup failures (`ENOTFOUND`), an unreachable network (`ENETUNREACH`), TLS certificate errors (such as `CERT_HAS_EXPIRED`), and errors without an error code |

- The number of retries after the first attempt is `NSF_API_MAX_RETRIES` (default `2`), so a request makes at most
  three attempts by default.
- The delay before retry *n* is 1000 ms × 2^(n-1): 1000 ms, then 2000 ms. The 1000 ms base has no environment
  variable.
- Each attempt gets the full `NSF_API_TIMEOUT_MS` (default `15000`): the client sets axios-retry's
  `shouldResetTimeout`, so a slow attempt does not use up the time of the next one.[^api-client] [^axios-retry]
- Network errors are tested with axios-retry's `isNetworkError`, which uses the `is-retry-allowed` deny list, so
  the permanent failures in the table fail on the first attempt.[^api-client] [^axios-retry]
- Timeouts (`ECONNABORTED`) are retried like network errors. With the defaults, a request that keeps timing out
  fails after three attempts of 15 s plus 1 s and 2 s of backoff, about 48 s, with
  `NSF API <operation> failed (timed out)`.[^api-client]

See [Configuration](configuration.md) and [NSF API client](../architecture/nsf-api-client.md).

## Resource read errors

Reads of [nsf://award/{id}](../resources/award.md) and [nsf://award/{id}/outcomes](../resources/award-outcomes.md)
fail with a JSON-RPC error, not an `isError` result.[^server-source]

| Case | Message |
|---|---|
| Award not found, or an id that is not all digits | `No NSF award with ID <id>` |
| No outcomes report, or an id that is not all digits | `No Project Outcomes Report for award <id>` |

Both are `ResourceNotFoundError`s; the tests observe JSON-RPC code `-32602` for the missing award.[^server-tests]
Note that these messages differ from the tools' not-found messages. Upstream failures during a read throw the
[NSF API client errors](#nsf-api-client-errors) above.

## HTTP transport errors

With the [Streamable HTTP transport](../guides/http-transport.md), `src/http.ts` answers some requests itself:
[^http-source] [^http-tests] [^install-guide]

| Request | Status | Body |
|---|---|---|
| `/mcp` with a `Host` header not in the allow-list | 403 | A JSON-RPC error object; the tests observe `error.code` `-32000` |
| `/mcp` with an `Origin` header not in the allow-list | 403 | Same as above |
| Any path other than `/mcp` and `/health` | 404 | `{"error":"Not found; the MCP endpoint is /mcp"}` |
| `/health` with a method other than `GET` | 405 | `{"status":"ok","version":"<version>"}` (the same body as a `GET`) |

The query string is ignored when the path is matched. `/health` is answered before the Host and Origin checks. The
allow-lists come from `HOST`, `MCP_ALLOWED_HOSTS` and `MCP_ALLOWED_ORIGINS`; see [Configuration](configuration.md).
Requests without an `Origin` header, such as non-browser clients, are accepted.[^install-guide]

The Host check runs only when the host allow-list is non-empty. That list is `MCP_ALLOWED_HOSTS`, or the localhost
names when `HOST` is a loopback address (`localhost`, `127.0.0.1`, `::1` or `[::1]`). Binding to any other address without
`MCP_ALLOWED_HOSTS` turns the check off, so no request gets the Host 403. The Origin allow-list always has a value:
`MCP_ALLOWED_ORIGINS`, or by default `localhost`, `127.0.0.1` and `[::1]`.[^http-source]

## Examples

A missing award through the tool:[^server-tests]

```json
{
  "content": [{ "type": "text", "text": "No NSF award found with ID 9999999" }],
  "isError": true
}
```

An upstream outage after retries:[^server-tests]

```text
NSF API award lookup failed (HTTP 503)
```

A timeout in one of the two `includeCoPIs` searches:[^server-tests]

```text
NSF API search failed (timed out)
```

[^server-source]: MCP server factory, tool registration and resource templates
[^api-client]: NSF Award API client
[^tool-schema]: Tool input and output schemas
[^shared-source]: Shared tool helpers (NotFoundError)
[^award-details-tool]: get_award_details tool handler
[^outcomes-tool]: get_project_outcomes tool handler
[^http-source]: Streamable HTTP transport
[^server-tests]: In-process MCP protocol tests
[^http-tests]: Streamable HTTP transport tests
[^invalid-parameter-fixture]: Live AwardAPI-002 response fixture
[^usage-guide]: User guide
[^install-guide]: Installation guide
[^api-behaviour]: Live API behaviour notes in CLAUDE.md
[^axios-retry]: Locked dependency versions (axios-retry 4.5.0, is-retry-allowed 2.2.0)
