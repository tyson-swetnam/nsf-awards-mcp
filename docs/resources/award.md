---
type: MCP Resource Template
title: "nsf://award/{id}"
description: "Resource template that returns the full normalized record of one NSF award as JSON, without publications or the Project Outcomes Report."
resource: "nsf://award/{id}"
tags: [resources, awards, json]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory, tool registration and resource templates
  - id: normalize-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
    title: Award normalization and summary projection
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF Award API client
  - id: award-details-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: get_award_details tool handler
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process MCP protocol tests
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: fixture-1114898
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/fixtures/award-1114898.json
    title: Trimmed live API record of award 1114898
---

# nsf://award/{id}

`nsf://award/{id}` is an MCP resource template. Reading a URI built from it, such as `nsf://award/1114898`,
returns the full normalized record of that award as one JSON document. The record is the same one that
[get_award_details](../tools/get-award-details.md) returns with its defaults, except that the resource has no
options: the abstract is always included, and the publications and the Project Outcomes Report HTML are always
removed.[^server-source]

Use the resource when a client works with resources rather than tool calls, for example to attach an award to a
conversation as context. Use [get_award_details](../tools/get-award-details.md) when you need to drop the abstract
or add the publications. For the outcomes report itself, read
[nsf://award/{id}/outcomes](award-outcomes.md) or call [get_project_outcomes](../tools/get-project-outcomes.md).

The template is not listable. The server registers it with no list callback, so it appears in
`resources/templates/list` but contributes nothing to `resources/list`. Clients build the URI from an award ID
that they already have, for example from a search result.[^server-source] [^usage-guide]

## Template

| Property | Value |
|---|---|
| Registered name | `nsf-award` |
| URI template | `nsf://award/{id}` |
| Title | `NSF award record` |
| Description | `Full record of one NSF award (without publications or outcome report)` |
| MIME type | `application/json` |
| Listing | None (`list: undefined`); the template is discoverable through `resources/templates/list` only |

Values from `registerResources` in `src/server.ts`.[^server-source]

## Reading

When a client reads `nsf://award/<id>`, the server:

1. Takes the `id` variable from the URI. If the SDK supplies an array, the first value is used.
2. Checks that `id` is all digits (`/^\d+$/`). An id that is not all digits is treated as not found and the NSF
   API is not called. Unlike the `awardId` argument of the tools, there is no 1 to 10 digit length limit and no
   trimming.[^server-source] [^server-tests]
3. Fetches the award with the client's `getAward`, which calls `GET /awards/{id}.json` and passes the request's
   cancellation signal. A missing award (HTTP 200 with an empty `award` list) becomes "not found". An HTTP 404 or a
   body without a `response` object is not a missing award: it fails as an upstream error (see
   [Errors](#errors)).[^api-client]
4. Copies the normalized record and deletes `projectOutComesReport` and the publication fields `jrnl`,
   `publicationResearch` and `publicationConference`.[^server-source] [^normalize-source]
5. Returns one content item with the same URI, MIME type `application/json` and the record as compact JSON text
   (`JSON.stringify`).[^server-source]

See [GET /awards/{id}.json](../nsf-api/award-by-id.md) for the upstream endpoint.

## Content

The JSON is a normalized award record, as described in [Award record](../reference/award-record.md):

- Amounts (`estimatedTotalAmt`, `fundsObligatedAmt`) are numbers in US dollars.
- `activeAwd`, `histAwd` and `publicAccessMandate` are booleans.
- `primaryProgram` is an array; `pi` and `coPDPI` are arrays of `{ name, email?, former }` objects.
- `piMiddleInitial` replaces the API's misspelled `piMiddeInitial`.
- Fields the API sends as `""` are dropped.
- `hasOutcomesReport` is always present. It is computed before `projectOutComesReport` is removed, so it still tells
  whether [nsf://award/{id}/outcomes](award-outcomes.md) will succeed.[^normalize-source]

The record includes `abstractText` when the API sends one, and every other field the API returns, such as the
place of performance, the program officer and the per-year `fundsObligated` strings.[^server-source]
[^normalize-source] [^fixture-1114898]

### Compared with get_award_details

| Field group | `nsf://award/{id}` | `get_award_details` |
|---|---|---|
| `abstractText` | Always included | Included unless `includeAbstract: false` |
| `jrnl`, `publicationResearch`, `publicationConference` | Always removed | Removed unless `includePublications: true` |
| `projectOutComesReport` | Always removed | Always removed |
| Wrapping | The bare record | `{ "award": { ... } }` as `structuredContent` plus a JSON text copy |

Behaviour from `src/server.ts` and `src/tools/get-award-details.ts`.[^server-source] [^award-details-tool]

## Errors

A read that finds nothing fails with a protocol-level `ResourceNotFoundError`, not an empty result. The message is
`No NSF award with ID <id>`, and the JSON-RPC error code observed in the tests is `-32602`.[^server-source]
[^server-tests] This message differs from the tool's (`No NSF award found with ID <id>`). The same error is used for
an id that is not all digits.

Upstream failures (HTTP errors, including a 404, which is not retried; timeouts and 5xx after retries; cancellation;
`serviceNotification` errors; a body without a `response` object) are thrown by the client with the messages listed
in [Errors](../reference/errors.md), for example `NSF API award lookup failed (HTTP 503)` or
`Unexpected NSF API response (no "response" object, content-type text/html)`.[^api-client]

## Examples

Read the record of the fixture award 1114898:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "resources/read",
  "params": { "uri": "nsf://award/1114898" }
}
```

Shape of the result (values abbreviated; people replaced by placeholders):[^fixture-1114898]

```json
{
  "contents": [
    {
      "uri": "nsf://award/1114898",
      "mimeType": "application/json",
      "text": "{\"id\":\"1114898\",\"title\":\"CNH: Long-Term Vulnerability and Resilience of ...\",\"awardeeName\":\"University of Arizona\",\"startDate\":\"09/01/2011\",\"expDate\":\"02/29/2016\",\"estimatedTotalAmt\":1498027,\"activeAwd\":false,\"pi\":[{\"name\":\"First M Last\",\"email\":\"name@example.edu\",\"former\":false}],\"abstractText\":\"...\",\"hasOutcomesReport\":true}"
    }
  ]
}
```

A read of an unknown award, such as `nsf://award/9999999`, fails with a JSON-RPC error whose message contains
`No NSF award with ID 9999999`.[^server-tests]

[^server-source]: MCP server factory, tool registration and resource templates
[^normalize-source]: Award normalization and summary projection
[^api-client]: NSF Award API client
[^award-details-tool]: get_award_details tool handler
[^server-tests]: In-process MCP protocol tests
[^usage-guide]: User guide
[^fixture-1114898]: Trimmed live API record of award 1114898
