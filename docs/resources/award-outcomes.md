---
type: MCP Resource Template
title: "nsf://award/{id}/outcomes"
description: "Resource template that returns the Project Outcomes Report of one NSF award as plain text."
resource: "nsf://award/{id}/outcomes"
tags: [resources, outcomes, text]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory, tool registration and resource templates
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF Award API client
  - id: html-utils
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/html-utils.ts
    title: HTML-to-text conversion for outcomes reports
  - id: outcomes-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-project-outcomes.ts
    title: get_project_outcomes tool handler
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process MCP protocol tests
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide
  - id: api-behaviour
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Live API behaviour notes in CLAUDE.md
  - id: fixture-1114898
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/fixtures/award-1114898.json
    title: Trimmed live API record of award 1114898
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json (runtime dependencies, including entities)
---

# nsf://award/{id}/outcomes

`nsf://award/{id}/outcomes` is an MCP resource template. Reading a URI built from it, such as
`nsf://award/1114898/outcomes`, returns the award's Project Outcomes Report (the public summary of results that a
PI files after an award ends) as plain text. The text is the same `outcomesReport` string that
[get_project_outcomes](../tools/get-project-outcomes.md) returns.[^server-source] [^outcomes-tool]

Only some awards have a report. Reports exist only for completed awards, from roughly 2010 on; older awards and
active awards lack one.[^server-source] [^api-behaviour] Check `hasOutcomesReport` in any award record (a search
summary, [get_award_details](../tools/get-award-details.md) or [nsf://award/{id}](award.md)) before reading this
resource. Award 1114898 has a report; award 9307607 (1993) does not.[^usage-guide]

The resource has no options. It returns plain text only; for the report HTML as filed, call
[get_project_outcomes](../tools/get-project-outcomes.md) with `includeHtml: true`. For the award's other fields
(title, PI, dates) use [nsf://award/{id}](award.md) or the tool.

## Template

| Property | Value |
|---|---|
| Registered name | `nsf-award-outcomes` |
| URI template | `nsf://award/{id}/outcomes` |
| Title | `NSF Project Outcomes Report` |
| Description | `Project Outcomes Report of one NSF award, as plain text` |
| MIME type | `text/plain` |
| Listing | None (`list: undefined`); the template is discoverable through `resources/templates/list` only |

Values from `registerResources` in `src/server.ts`.[^server-source]

## Reading

When a client reads `nsf://award/<id>/outcomes`, the server:

1. Takes the `id` variable from the URI (the first value if the SDK supplies an array).
2. Checks that `id` is all digits (`/^\d+$/`). Any other id is treated as not found without an API call.
   There is no length limit and no trimming, unlike the tools' `awardId` argument.[^server-source]
3. Calls the client's `getProjectOutcomes`, which requests `GET /awards/{id}/projectoutcomes.json` with the
   request's cancellation signal.[^api-client]
4. The client returns nothing (so the read fails as not found) when the award does not exist (HTTP 200 with an
   empty `award` list) or when the record has no `projectOutComesReport` (an absent or empty string). An HTTP 404 or
   a body without a `response` object is an upstream error, not "not found".[^api-client]
5. Otherwise the report HTML is converted to plain text and returned as one content item with the same URI and MIME
   type `text/plain`.[^server-source]

See [GET /awards/{id}/projectoutcomes.json](../nsf-api/project-outcomes.md) for the upstream endpoint. The API names
the report field `projectOutComesReport`, with a capital C.[^api-behaviour]

## Content

The text comes from `htmlToText` in `src/utils/html-utils.ts`, a small converter that uses the `entities` package
for entity decoding:[^html-utils] [^package-json]

- `script` and `style` elements are removed with their content.
- `<br>` and the closing tags of `p`, `div`, `li`, `h1` to `h6` and `tr` become line breaks.
- Each `<li>` opening tag becomes `- `, so list items read as bullets.
- All other tags are removed. A tag cut off at the end of the report (some reports are truncated mid-tag) is dropped.
- Every HTML5 named entity (for example `&rsquo;`, `&mdash;`, `&copy;`) and every numeric entity (`&#...;`,
  `&#x...;`) is decoded with `decodeHTML`. Each entity is decoded once, so `&amp;rsquo;` becomes `&rsquo;`. A numeric
  entity out of the Unicode range becomes U+FFFD, the replacement character. Unknown names such as `&bogus;` are left
  as written.
- Non-breaking spaces become plain spaces, and soft hyphens (U+00AD, `&shy;`) are removed.
- Carriage returns, indentation at line starts and ends, empty bullets and runs of three or more line breaks are
  collapsed, and the result is trimmed.

See [Normalization](../architecture/normalization.md) for the rest of the record processing.

## Errors

A read that finds no report fails with a protocol-level `ResourceNotFoundError` whose message is
`No Project Outcomes Report for award <id>`.[^server-source] [^server-tests] The resource message has no
explanation after the id. The tool's message adds one:
`No Project Outcomes Report for award <id>: the award does not exist, is still active, or predates outcome reports`.[^outcomes-tool]

Upstream failures are thrown with the client messages listed in [Errors](../reference/errors.md), for example
`NSF API project outcomes lookup failed (timed out)` or, for an HTTP 404, which is not retried,
`NSF API project outcomes lookup failed (HTTP 404)`.[^api-client]

## Examples

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "resources/read",
  "params": { "uri": "nsf://award/1114898/outcomes" }
}
```

Shape of the result (report text abbreviated):[^fixture-1114898]

```json
{
  "contents": [
    {
      "uri": "nsf://award/1114898/outcomes",
      "mimeType": "text/plain",
      "text": "In the past half century many thousands o..."
    }
  ]
}
```

Reading `nsf://award/9307607/outcomes` fails, because that award predates outcome reports. The error message
contains `No Project Outcomes Report for award 9307607`.[^server-tests]

[^server-source]: MCP server factory, tool registration and resource templates
[^api-client]: NSF Award API client
[^html-utils]: HTML-to-text conversion for outcomes reports
[^outcomes-tool]: get_project_outcomes tool handler
[^server-tests]: In-process MCP protocol tests
[^usage-guide]: User guide
[^api-behaviour]: Live API behaviour notes in CLAUDE.md
[^fixture-1114898]: Trimmed live API record of award 1114898
[^package-json]: package.json (runtime dependencies, including entities)
