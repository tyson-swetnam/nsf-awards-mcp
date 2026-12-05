# User Guide

How to connect an MCP client to the NSF Awards MCP Server, and what each tool accepts and returns. Install first: see [INSTALL.md](INSTALL.md).

## Contents

- [Connecting a client](#connecting-a-client)
- [Tool reference](#tool-reference)
- [Results](#results)
- [Resources](#resources)
- [Server instructions](#server-instructions)
- [Tips](#tips)
- [Troubleshooting](#troubleshooting)

## Connecting a client

The server speaks MCP over stdio by default, so most clients only need the command that starts it. It supports protocol revisions 2025-11-25 (clients that open with `initialize`) and 2026-07-28 (`server/discover`), so older and newer clients both work.

### Standard stdio entry

Nearly every client (Claude Desktop, Cursor, Cline, Chatbox, ...) accepts this `mcpServers` entry in its MCP config file:

```json
{
  "mcpServers": {
    "nsf-awards": {
      "command": "node",
      "args": ["/absolute/path/to/nsf-awards-mcp/build/index.js"],
      "env": { "LOG_LEVEL": "info" }
    }
  }
}
```

- The path must be absolute and `build/index.js` must exist (`npm run build`).
- On Windows use forward slashes: `"C:/Users/you/nsf-awards-mcp/build/index.js"`.
- If the client can't find `node`, use its full path (`which node` / `where.exe node`).
- `env` is optional; see [configuration](INSTALL.md#configuration) for the variables.

### Claude Desktop

Config file:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

Add the entry above, quit and reopen Claude Desktop, and check that "nsf-awards" lists 5 tools.

### Claude Code

Started inside this repository, Claude Code reads the checked-in [`.mcp.json`](.mcp.json) (stdio, `node build/index.js`) and offers to enable the project server. From anywhere else:

```bash
claude mcp add nsf-awards -- node /absolute/path/to/nsf-awards-mcp/build/index.js
# or, against a server already running over HTTP:
claude mcp add --transport http nsf-awards http://127.0.0.1:3000/mcp
```

### Cursor, Cline and other clients

Put the standard entry in the client's MCP config (for Cursor, `.cursor/mcp.json` in a project or `~/.cursor/mcp.json`; for Cline, its "Configure MCP Servers" settings file). Check the client's documentation for its file location.

### Docker

Clients can start the container instead of Node (build the image first, see [INSTALL.md](INSTALL.md#docker)):

```json
{
  "mcpServers": {
    "nsf-awards": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "nsf-awards-mcp"]
    }
  }
}
```

### HTTP clients

Clients that connect by URL use `http://<host>:<port>/mcp` (default `http://127.0.0.1:3000/mcp`) once the server runs with `MCP_TRANSPORT=http`. See [INSTALL.md](INSTALL.md#http-transport).

## Tool reference

All five tools are read-only (annotations `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true`). Arguments are validated before any API call: dates accept `mm/dd/yyyy` or `yyyy-mm-dd`, a range whose start is after its end is rejected, and amounts are non-negative numbers in US dollars.

### Shared search parameters

`search_nsf_awards`, `search_by_institution` and `search_by_pi` all take:

| Parameter     | Type                                 | Default   | Notes                                                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`      | `"active"` \| `"expired"` \| `"all"` | `all`     | Award status filter                                                                                                                                                                                                                                                                         |
| `detail`      | `"summary"` \| `"full"`              | `summary` | `summary`: the [summary fields](#summary-records). `full`: every field, including the abstract (about 3-5 KB a record), except the publications (`jrnl`, `publicationResearch`, `publicationConference`) and the outcome report HTML (`projectOutComesReport`); name those in `printFields` |
| `printFields` | string                               |           | Comma-separated field names to return instead of the `detail` preset, e.g. `"id,title,abstractText,estimatedTotalAmt"`. Projects the normalized full record, so use normalized names (`piMiddleInitial`, `hasOutcomesReport`); `coPDPI` comes back as objects; unknown names are ignored    |
| `offset`      | integer 0-9999                       | `0`       | 0-based record offset; pass `nextOffset` from the previous result                                                                                                                                                                                                                           |
| `limit`       | integer 1-25                         | `25`      | Results per page                                                                                                                                                                                                                                                                            |

### `search_nsf_awards`

General search over every filter the live API honours. All parameters are optional; with none, it lists the newest awards.

| Parameter                                      | Notes                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keyword`                                      | Free text over title, abstract and other fields. Words separated by spaces match any of them; uppercase `AND` requires all (`CAREER AND "machine learning"`). Quote one phrase to match it exactly; more than one quoted phrase, or an unmatched quote or parenthesis, is rejected |
| `id`                                           | NSF award ID (7 digits)                                                                                                                                                                                                                                                            |
| `ueiNumber`, `parentUeiNumber`                 | Awardee / parent organization Unique Entity Identifier                                                                                                                                                                                                                             |
| `cfdaNumber`                                   | Assistance Listing (CFDA) number, e.g. `47.050` (Geosciences)                                                                                                                                                                                                                      |
| `awardeeName`                                  | Awardee organization, matched as a phrase (`University of Arizona`)                                                                                                                                                                                                                |
| `awardeeCity`                                  | Multi-word cities match any word; pair with `awardeeStateCode`                                                                                                                                                                                                                     |
| `awardeeStateCode`, `awardeeCountryCode`       | Two-letter codes (`AZ`, `US`)                                                                                                                                                                                                                                                      |
| `awardeeZipCode`                               | ZIP code                                                                                                                                                                                                                                                                           |
| `awardeeDistrictCode`                          | Congressional district, state code + number (`AZ07`)                                                                                                                                                                                                                               |
| `piFirstName`                                  | Fuzzy on its own; combine with `piLastName`                                                                                                                                                                                                                                        |
| `piLastName`                                   | PI last name, matched as a prefix (`Roos` also finds `Roosevelt`); `pdPIName` is stricter                                                                                                                                                                                          |
| `pdPIName`                                     | PI full name, unquoted (`Tyson Swetnam`)                                                                                                                                                                                                                                           |
| `coPDPI`                                       | Co-PI name. A full name matches that person; a last name alone matches every Co-PI with that surname                                                                                                                                                                               |
| `startDateFrom`, `startDateTo`                 | Award start date range                                                                                                                                                                                                                                                             |
| `expDateFrom`, `expDateTo`                     | Award expiration date range                                                                                                                                                                                                                                                        |
| `dateStart`, `dateEnd`                         | Award action date (the record's `date` field) range                                                                                                                                                                                                                                |
| `estimatedTotalAmtFrom`, `estimatedTotalAmtTo` | Estimated total award amount range                                                                                                                                                                                                                                                 |
| `fundsObligatedAmtFrom`, `fundsObligatedAmtTo` | Funds obligated to date range                                                                                                                                                                                                                                                      |
| `fundProgramName`                              | Funding program, matched as a phrase (`Ecosystem Studies`). CAREER, REU or SBIR awards span many programs: search those with `keyword` instead                                                                                                                                     |
| `transType`                                    | Award instrument: `Standard Grant`, `Continuing Grant`, `Cooperative Agreement`, `Fellowship Award`, ...                                                                                                                                                                           |
| `perfLocation`                                 | Performing organization, matched as a phrase                                                                                                                                                                                                                                       |
| `perfStateCode`, `perfCountryCode`             | Place of performance, two-letter codes                                                                                                                                                                                                                                             |
| `includeExpired`                               | Deprecated: use `status`. `false` means `status: "active"`; ignored when `status` is given                                                                                                                                                                                         |

Plus the [shared search parameters](#shared-search-parameters).

### `search_by_institution`

| Parameter                                      | Notes                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| `institutionName`                              | Required. Awardee name, matched as a phrase (`University of New Mexico`) |
| `stateCode`                                    | Awardee two-letter state code                                            |
| `city`                                         | Awardee city (multi-word cities match any word; pair with `stateCode`)   |
| `startDateFrom`, `startDateTo`                 | Start date range                                                         |
| `expDateFrom`, `expDateTo`                     | Expiration date range                                                    |
| `estimatedTotalAmtFrom`, `estimatedTotalAmtTo` | Estimated total amount range                                             |

Plus the [shared search parameters](#shared-search-parameters). `pageSummary.byProgram` gives per-program counts for the page.

### `search_by_pi`

| Parameter                      | Notes                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| `lastName`                     | Required. PI last name                                                                |
| `firstName`                    | Searched with `lastName` as the PI's full name; without it, every PI with the surname |
| `institution`                  | Awardee institution, matched as a phrase                                              |
| `stateCode`                    | Awardee two-letter state code                                                         |
| `startDateFrom`, `startDateTo` | Start date range                                                                      |
| `expDateFrom`, `expDateTo`     | Expiration date range                                                                 |
| `includeCoPIs`                 | Default `false`. Also include awards where the person is a Co-PI (current or former)  |

Plus the [shared search parameters](#shared-search-parameters).

With `includeCoPIs`, the server runs a PI search and a Co-PI search in parallel, keeps awards that name the person, sorts them newest first and pages the merged list itself. `totalResults` is then the merged count. Each side may match at most 250 awards; a broader search returns an error asking you to narrow it (add `firstName`, `institution`, `stateCode` or a date range). Both full result sets are cached for `NSF_API_CACHE_TTL_MS` (5 minutes by default), so paging through the merged list doesn't refetch.

### `get_award_details`

| Parameter             | Default | Notes                                                                            |
| --------------------- | ------- | -------------------------------------------------------------------------------- |
| `awardId`             |         | Required. Numeric award ID, e.g. `2632685`                                       |
| `includeAbstract`     | `true`  | Include `abstractText`                                                           |
| `includePublications` | `false` | Include `jrnl`, `publicationResearch` and `publicationConference` (can be large) |

Returns `{ "award": { ... } }`: the full normalized record (PI and Co-PIs, institution, program, dates, amounts, yearly `fundsObligated`, status, place of performance, program officer). The outcome report HTML is never included; use `get_project_outcomes`.

### `get_project_outcomes`

| Parameter     | Default | Notes                                |
| ------------- | ------- | ------------------------------------ |
| `awardId`     |         | Required. Numeric award ID           |
| `includeHtml` | `false` | Also return the report HTML as filed |

Returns `{ awardId, title, pdPIName, awardeeName, startDate, expDate, outcomesReport }`, where `outcomesReport` is plain text, plus `outcomesReportHtml` with `includeHtml`. Only completed awards from roughly 2010 on have a report; `hasOutcomesReport` in any record says whether one exists. Award 1114898 has one; 9307607 (1993) does not.

## Results

Each tool result carries the data twice: as `structuredContent` (validated against the tool's output schema) and as JSON text in `content[0]`. Search results also carry a paging hint, as the `hint` field and again as a second text item, `content[1]`.

### Search envelope

| Field             | Meaning                                                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `awards`          | Records for this page (summary, full or `printFields` projection)                                                                 |
| `totalResults`    | Total matching awards. The API caps this at 10000; for `includeCoPIs` it is the merged count                                      |
| `offset`, `limit` | The page requested                                                                                                                |
| `returned`        | Records on this page                                                                                                              |
| `hasMore`         | More results can be fetched                                                                                                       |
| `nextOffset`      | Present when `hasMore`: pass it as `offset`                                                                                       |
| `capped`          | `true` when the count hit the API's 10,000 cap; narrow the search to reach the rest                                               |
| `pageSummary`     | Aggregates over this page only: `totalEstimatedAmt`, `byInstitution` (count per awardee), `byProgram` (count per funding program) |
| `hint`            | One-line paging guidance (the same text as `content[1]`)                                                                          |

Paging hint (`hint` and `content[1]`):

```text
Showing 25 of 981 matching awards (offset 0). More results are available: call again with offset=25.
```

When the count is capped the total reads `10000+` and the hint adds "The NSF API caps counts and paging at 10,000; narrow the search to reach the rest." A page that would reach past record 10,000 is shortened to end there (e.g. `offset: 9990` returns the last 10 records), because the API answers such requests with an error and no records.

### Summary records

With the default `detail: "summary"`, each award has these fields (in this order; absent values are omitted):

`id`, `title`, `pdPIName`, `coPDPI`, `awardeeName`, `awardeeCity`, `awardeeStateCode`, `startDate`, `expDate`, `estimatedTotalAmt`, `fundsObligatedAmt`, `fundProgramName`, `dirAbbr`, `divAbbr`, `transType`, `activeAwd`, `hasOutcomesReport`

In summaries `coPDPI` is a list of names, with ` (Former)` appended for Co-PIs who left the award.

Example:

```json
{
  "id": "2535052",
  "title": "EPSCoR Graduate Fellowship Program (EGFP): Graduate fellowships to propel wildfire research in Montana",
  "pdPIName": "Paul Lukacs",
  "coPDPI": ["Douglas J Emlen", "Robert O Hall", "Ke Wu", "Cory Palmer"],
  "awardeeName": "University of Montana",
  "awardeeCity": "MISSOULA",
  "awardeeStateCode": "MT",
  "startDate": "03/15/2027",
  "expDate": "02/28/2030",
  "estimatedTotalAmt": 1113000,
  "fundsObligatedAmt": 1113000,
  "fundProgramName": "EGF-EPSCoR Graduate Fellowship",
  "dirAbbr": "EDU",
  "divAbbr": "SFT",
  "transType": "Standard Grant",
  "activeAwd": true,
  "hasOutcomesReport": false
}
```

### Normalized values

Full records, `printFields` projections and `get_award_details` use the normalized record:

- `estimatedTotalAmt`, `fundsObligatedAmt`: numbers in US dollars (the API sends strings)
- `activeAwd`, `histAwd`, `publicAccessMandate`: booleans
- `primaryProgram`: always an array
- `pi`, `coPDPI`: arrays of `{ "name": "Christopher I Roos", "email": "croos@smu.edu", "former": false }`
- `piMiddleInitial`: the API's `piMiddeInitial`, spelled correctly
- `hasOutcomesReport`: added; `true` when the award has a Project Outcomes Report
- Fields the API sends as `""` are dropped
- Dates stay `mm/dd/yyyy`; `fundsObligated` stays a list of strings such as `"FY 2011 = $1,498,027.00"`

### Errors

A failed call returns `isError: true` with a message in `content[0].text`, for example:

- `No NSF award found with ID 0000000`
- `No Project Outcomes Report for award 9307607: the award does not exist, is still active, or predates outcome reports`
- `AwardAPI-002: Invalid parameter(s) ...` (the API rejected a parameter)
- `Search matches 1234 awards, more than the 250 that can be merged; narrow it ...` (`includeCoPIs`)
- `NSF API search failed (HTTP 503)` or `(timed out)` after retries
- `Unexpected NSF API response (no "response" object, content-type text/html)` (the API sent something other than its usual JSON, e.g. an outage page)
- `keyword can hold only one quoted phrase ...` or `keyword has an unmatched double quote` (rejected before the API is called)

Invalid arguments (bad dates, reversed ranges, `limit` outside 1-25, missing required fields) are rejected before the API is called, also as `isError` results:

```text
Input validation error: Invalid arguments for tool search_nsf_awards: startDateTo: startDateFrom (12/31/2024) is after startDateTo (01/01/2020)
```

## Resources

| URI template                | MIME type          | Content                                                                  |
| --------------------------- | ------------------ | ------------------------------------------------------------------------ |
| `nsf://award/{id}`          | `application/json` | Full normalized award record, without publications or the outcome report |
| `nsf://award/{id}/outcomes` | `text/plain`       | Project Outcomes Report as plain text                                    |

The templates appear in `resources/templates/list`; there is no resource listing, so clients build the URI from an award ID (e.g. `nsf://award/1114898/outcomes`). An unknown ID or a missing report returns a resource-not-found error.

## Server instructions

The server sends these instructions to clients at connection time, so assistants know how to use the tools:

- Searches return at most 25 awards per call, newest start date first. Page with `offset` (use `nextOffset`). The API counts and serves at most 10,000 matches; `capped: true` means narrow the search.
- Records are compact summaries by default. Ask for `detail: "full"` (about 3-5 KB per record, so lower `limit`), use `printFields`, or call `get_award_details` for the abstract and other fields. Amounts are numbers in US dollars; dates are `mm/dd/yyyy`. Inputs accept `mm/dd/yyyy` or `yyyy-mm-dd`.
- Name matching: `awardeeName`/`institutionName`, `perfLocation` and `fundProgramName` match the whole phrase; use full official names (not abbreviations such as MIT). `pdPIName` takes an unquoted full name. A first name alone is fuzzy, so always pair it with a last name. `coPDPI` with a last name alone matches every Co-PI with that surname.
- `keyword` matches awards containing any of the words; join words with uppercase `AND` to require all of them. Put one phrase in double quotes to match it exactly (only one quoted phrase per search). CAREER and similar award types are keywords, not program names.
- The order of awards with equal start dates can change between calls, so a page boundary may repeat or skip one.
- Project Outcomes Reports exist only for completed awards (roughly 2010 on). `hasOutcomesReport` says whether `get_project_outcomes` will find one.

## Tips

- Give institutions their full official name ("Massachusetts Institute of Technology", not "MIT"); names are matched as phrases.
- Pair a first name with a last name, and a city with a state code.
- Narrow broad searches (a keyword, state or date range) when `capped` is `true`; the API won't page past record 10,000.
- Ask for `printFields` when you need one or two extra fields across many awards instead of `detail: "full"`, which includes abstracts.
- For common surnames with `includeCoPIs`, add `firstName` plus `institution` or a date range.

Example prompts:

```text
Find active NSF awards about wildfire in Arizona over $500,000
Show NSF awards to the University of New Mexico that expire in 2026
Which awards has Tyson Swetnam led or been a Co-PI on?
Get the abstract and publications for NSF award 2632685
Summarize the outcomes of award 1114898
```

## Troubleshooting

**Tools don't appear**

1. Validate the config file's JSON (no trailing commas, straight quotes).
2. Check the path: `ls /absolute/path/to/nsf-awards-mcp/build/index.js`. Run `npm run build` if it's missing.
3. Check `node --version` is 20 or later and that the client can find `node`.
4. Quit and reopen the client (a reload is often not enough).

**Server starts then exits**

Run it by hand to see its stderr: `LOG_LEVEL=debug node /absolute/path/to/nsf-awards-mcp/build/index.js`. It logs `Starting NSF Awards MCP server {"transport":"stdio","version":"2.0.0"}` and waits for a client on stdin (Ctrl+C to stop). A missing-module error means `npm install` and `npm run build` need to run.

**Tool calls fail**

- Check the API is reachable: `curl "https://www.research.gov/awardapi-service/v1/awards.json?keyword=wildfire&rpp=1"`.
- Timeouts: raise `NSF_API_TIMEOUT_MS` (per attempt, default 15000).
- An empty result for a name search: drop the first name, or check the institution's official name.

**Logs**

Logs go to the client's MCP server log (stderr). `LOG_LEVEL=debug` adds every NSF API request URL and parameters.

## See also

- [README.md](README.md): overview and migration notes
- [INSTALL.md](INSTALL.md): installation, HTTP transport, Docker, configuration
- [DEVELOPMENT.md](DEVELOPMENT.md): contributing and testing
- [NSF Award API](https://www.research.gov/common/webapi/awardapisearch-v1.htm)
