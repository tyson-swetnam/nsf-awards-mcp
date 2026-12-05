---
type: Architecture
title: Normalization
description: "How raw NSF API records become normalized NSFAward objects, and how the server shapes them into summaries, full records and printFields projections, normalizes dates, and converts outcome report HTML to text."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
tags: [architecture, normalization, records, dates, html]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: normalize-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts
    title: src/utils/normalize.ts
  - id: api-types
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/nsf-api.types.ts
    title: NSF API types (RawNSFAward, NSFAward, NSFPerson)
  - id: tools-shared
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts
    title: src/tools/shared.ts (shapeAward, buildSearchOutput)
  - id: award-details-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: src/tools/get-award-details.ts
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: src/server.ts (resource templates)
  - id: date-utils
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/date-utils.ts
    title: src/utils/date-utils.ts
  - id: tool-schemas
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input and output schemas
  - id: html-utils
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/html-utils.ts
    title: src/utils/html-utils.ts
  - id: client-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: src/client/nsf-api-client.ts
  - id: claude-md
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: CLAUDE.md, Architecture, Testing and Live API behaviour sections
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json (runtime dependencies, including entities)
  - id: html-utils-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/utils/html-utils.test.ts
    title: htmlToText tests
---

# Normalization

The NSF Award API sends every value as a string: amounts like `"1498027"`, flags like `"true"` and `"1"`, and `""` for many absent values. It also misspells `piMiddeInitial` and packs each PI and Co-PI into one `"Name email"` string.[^claude-md] The server never exposes these raw records. The [NSF API client](nsf-api-client.md) passes every record it receives through `normalizeAward()` in [`src/utils/normalize.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/normalize.ts) before anything else sees it.[^client-source][^api-types]

The tools then shape normalized records for output: compact summaries by default, full records on request, or a `printFields` projection. This page also covers the two other conversions on the data path: date normalization for search inputs, and HTML-to-text conversion for Project Outcomes Reports. The fields themselves are listed in [Award record](../reference/award-record.md).

## normalizeAward

`normalizeAward(raw: RawNSFAward): NSFAward` converts one record. `RawNSFAward` is the record exactly as the live API sends it; `NSFAward` is the normalized shape.[^api-types][^normalize-source]

| Raw field | Raw value | Normalized |
|---|---|---|
| `id` | string | `String(raw.id)` |
| `estimatedTotalAmt`, `fundsObligatedAmt` | `"1498027"` | Number; `$`, commas and whitespace are removed first. Blank or unparseable values are dropped |
| `activeAwd`, `histAwd` | `"true"` / `"false"` | Boolean |
| `publicAccessMandate` | `"1"` / `"0"` | Boolean |
| `primaryProgram` | string or array | Array of strings |
| `pi`, `coPDPI` | array of `"Name email"` strings | Array of `{ name, email?, former }` objects; blank entries are dropped |
| `piMiddeInitial` (sic) | string | Renamed to `piMiddleInitial`; dropped when empty |
| (none) | | `hasOutcomesReport`: `true` when `projectOutComesReport` is a non-blank string |

Booleans accept `true`, `1`, `false` and `0` (trimmed, case-insensitive) or a real boolean; any other value leaves the field out. Numbers accept a finite number or a numeric string.[^normalize-source]

After these conversions, every field whose value is `""` is deleted, because the API sends `""` for absent values such as `parentUeiNumber` and `poEmail`. All other fields, including fields the API adds later, pass through unchanged.[^normalize-source][^api-types]

### People

`parsePerson(entry)` parses one `pi` or `coPDPI` string of the form `"First M Last (Former) email"`:[^normalize-source][^api-types]

1. The entry is trimmed and split on whitespace.
2. If there is more than one word and the last word contains `@`, it becomes `email`.
3. If the remaining name contains `(Former)` (any case), `former` is `true` and the marker is removed with the extra spaces it leaves.
4. The result is `{ name, email, former }`, or `{ name, former }` when there is no email.

```json
{ "name": "Jane Q Doe", "email": "jane@example.edu", "former": true }
```

`search_by_pi` with `includeCoPIs` relies on these parsed names to check that each merged award really names the person (see [search_by_pi](../tools/search-by-pi.md)).

## Record shapes

`shapeAward(award, detail, printFields?)` in [`src/tools/shared.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/shared.ts) chooses the shape of each record in a search result:[^tools-shared]

| Condition | Shape |
|---|---|
| `printFields` is a non-empty string | `pickFields(award, parseFieldList(printFields))` |
| otherwise, `detail` is `full` | A shallow copy of the whole normalized record |
| otherwise (`detail` defaults to `summary`) | `toSummary(award)` |

`printFields` takes precedence over `detail`.[^tools-shared] The search tools' `detail` and `printFields` inputs are described in [Shared search parameters](../tools/shared-search-parameters.md).

### Summaries

`toSummary(award)` copies the `SUMMARY_FIELDS` that are present, always in this order, so summaries read the same for every award:[^normalize-source]

```text
id, title, pdPIName, coPDPI, awardeeName, awardeeCity, awardeeStateCode,
startDate, expDate, estimatedTotalAmt, fundsObligatedAmt, fundProgramName,
dirAbbr, divAbbr, transType, activeAwd, hasOutcomesReport
```

In a summary, `coPDPI` is a list of names only; a former Co-PI is written as `"<name> (Former)"`. Emails stay in the full record.[^normalize-source] This is why the output schema allows each `coPDPI` entry to be either a string or a person object.[^tool-schemas]

### printFields projections

`parseFieldList(fields)` splits the comma-separated string, trims each name and drops blanks. `pickFields(record, fields)` keeps the record's own entries whose key is in that list. Unknown names are ignored, and the fields come out in the record's order, not the requested order.[^normalize-source] A projection is taken from the full normalized record, so it can include any field (including `jrnl` and `projectOutComesReport`, which `detail: "full"` leaves out), and `coPDPI` and `pi` keep their person objects. The NSF API itself ignores its `printFields` parameter, so the projection is done here, after the full record arrives.[^claude-md]

A `printFields` value with no names in it after splitting, such as `","`, still takes precedence over `detail` and yields empty records.[^tools-shared][^normalize-source]

### Full records and lookups

`detail: "full"` returns every field of the normalized record, including `abstractText`, except `projectOutComesReport` and the `PUBLICATION_FIELDS` (`jrnl`, `publicationResearch`, `publicationConference`). `shapeAward` copies the record and deletes them, because with them one record can reach about 75 KB; without them a record is about 3-5 KB. `printFields`, `get_award_details` (with `includePublications`) and `get_project_outcomes` still reach those fields.[^tools-shared][^tool-schemas]

The single-award paths trim records differently:

- `get_award_details` always removes `projectOutComesReport`. It removes `abstractText` when `includeAbstract` is `false` (default `true`), and removes the `PUBLICATION_FIELDS` (`jrnl`, `publicationResearch`, `publicationConference`) unless `includePublications` is `true` (default `false`).[^award-details-tool][^tool-schemas]
- The `nsf://award/{id}` resource always removes `projectOutComesReport` and the `PUBLICATION_FIELDS`, and keeps the abstract.[^server-source]

See [get_award_details](../tools/get-award-details.md) and [nsf://award/{id}](../resources/award.md).

### Page summary

`buildSearchOutput()` computes `pageSummary` from the normalized awards of the current page, before they are shaped: `totalEstimatedAmt` sums `estimatedTotalAmt` (missing counts as 0), `byInstitution` counts awards per `awardeeName` (falling back to `awardee`, then `Unknown`), and `byProgram` counts awards per `fundProgramName` (or `Unknown`). It covers this page only, not the whole result set.[^tools-shared][^tool-schemas] The rest of the envelope is described in [Search results](../reference/search-results.md).

## Dates

The API takes and returns dates as `mm/dd/yyyy`.[^claude-md] Record dates (`startDate`, `expDate`, `date` and others) pass through normalization unchanged. Search inputs go through `normalizeToNSFDate()` in [`src/utils/date-utils.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/date-utils.ts) twice: the tool input schemas reject a date for which it returns `undefined`, and the client converts the accepted value before sending it.[^date-utils][^tool-schemas][^client-source]

`normalizeToNSFDate(input)` accepts:[^date-utils]

| Input | Result |
|---|---|
| `mm/dd/yyyy` or `m/d/yyyy` | Zero-padded `mm/dd/yyyy` |
| `yyyy-mm-dd` | The same calendar day as `mm/dd/yyyy` |
| `yyyy-mm-ddThh:mm[:ss[.fff]]` with no zone (`T`, `t` or a space before the time) | The calendar day as written |
| `yyyy-mm-ddThh:mm...` (or a space before the time) with `Z` or an offset such as `-07:00` | The UTC calendar day of that instant |
| A number (a timestamp) | Its UTC calendar day |
| A `Date` object | Its local calendar day |
| Anything else, or an impossible date such as `2020-02-30` or `13/01/2020` | `undefined` (never a rolled-over date) |

Calendar strings are formatted as written, so the result does not depend on the server's time zone. A date-time with a zone gives the UTC day whether a `T` or a space separates the date and time, so `2024-01-15 23:00:00-07:00` and `2024-01-15T23:00:00-07:00` both give `01/16/2024`.[^date-utils]

The other helpers in the file:[^date-utils][^tool-schemas]

| Function | Use |
|---|---|
| `isValidNSFDateFormat(s)` | `true` for a real calendar date in strict `mm/dd/yyyy` |
| `toNSFDateFormat(date)` | Formats a `Date`, timestamp or string; throws `Invalid date: <value>` when it cannot parse it |
| `parseNSFDate(s)` | Parses strict `mm/dd/yyyy` into a local `Date`; throws `Invalid NSF date format: <s>. Expected mm/dd/yyyy` |
| `validateDateRange(from, to)` | `true` when `from <= to`; used by the schemas' `checkRanges` to reject reversed ranges |
| `getCurrentNSFDate()`, `getNSFDateDaysAgo(n)`, `getNSFDateDaysAhead(n)` | Today, n days ago and n days ahead as `mm/dd/yyyy` (not used in `src/` outside this file) |

## HTML to text

Project Outcomes Reports arrive as HTML in the `projectOutComesReport` field. `getProjectOutcomes` converts them with `htmlToText()` from [`src/utils/html-utils.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/html-utils.ts), and keeps the original HTML as `outcomesReportHtml`.[^client-source] The conversion is deliberately small; entity decoding uses `decodeHTML` from the `entities` package, a runtime dependency.[^package-json] In order, it:[^html-utils]

1. Removes `<script>` and `<style>` elements with their content.
2. Turns `<br>` into a line break, and the closing tags `</p>`, `</div>`, `</li>`, `</h1>` to `</h6>` and `</tr>` into line breaks.
3. Turns each opening `<li>` into `- `.
4. Strips every remaining tag, then drops a dangling tag fragment at the end (some reports are cut off mid-tag).
5. Decodes every HTML5 named entity (such as `&rsquo;`, `&mdash;`, `&shy;` and the case-sensitive `&Delta;`/`&delta;`) and every numeric entity, decimal or hex. Each entity is decoded once, so `&amp;rsquo;` becomes the text `&rsquo;`. A numeric entity outside the Unicode range (above `0x10FFFF`) becomes U+FFFD, the replacement character, as in browsers. Unknown names such as `&bogus;` stay as written. Entities are decoded after the tags are stripped, so an encoded `&lt;b&gt;` survives as text.[^html-utils][^html-utils-tests]
6. Turns non-breaking spaces (U+00A0, from `&nbsp;` or literal) into plain spaces, and removes soft hyphens (U+00AD, from `&shy;` or literal), which only break text matching.[^html-utils][^html-utils-tests]
7. Removes carriage returns, spaces and tabs at line ends, and indentation at line starts.
8. Empties lines that hold only an empty bullet (`-`). The line break stays, so each such line becomes a blank line.
9. Collapses three or more line breaks into two, and trims the result.

The plain text is what `get_project_outcomes` and the `nsf://award/{id}/outcomes` resource return; see [get_project_outcomes](../tools/get-project-outcomes.md) and [nsf://award/{id}/outcomes](../resources/award-outcomes.md).[^server-source]

## Testing normalization

Unit tests build their data from real, trimmed API responses in [`tests/fixtures/`](https://github.com/tyson-swetnam/nsf-awards-mcp/tree/main/tests/fixtures) run through `normalizeAward`. Do not hand-write numeric amounts: the live API sends strings.[^claude-md] The output schemas expect numbers, so a record that skipped normalization fails output validation (see [Request flow](request-flow.md#output-schemas-are-loose)). See [Testing](../development/testing.md).

[^normalize-source]: src/utils/normalize.ts
[^api-types]: NSF API types (RawNSFAward, NSFAward, NSFPerson)
[^tools-shared]: src/tools/shared.ts (shapeAward, buildSearchOutput)
[^award-details-tool]: src/tools/get-award-details.ts
[^server-source]: src/server.ts (resource templates)
[^date-utils]: src/utils/date-utils.ts
[^tool-schemas]: Tool input and output schemas
[^html-utils]: src/utils/html-utils.ts
[^client-source]: src/client/nsf-api-client.ts
[^claude-md]: CLAUDE.md, Architecture, Testing and Live API behaviour sections
[^package-json]: package.json (runtime dependencies, including entities)
[^html-utils-tests]: htmlToText tests
