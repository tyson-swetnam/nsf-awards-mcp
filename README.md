# NSF Awards MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)
[![MCP](https://img.shields.io/badge/MCP-2025--11--25%20%7C%202026--07--28-purple)](https://modelcontextprotocol.io/)

A [Model Context Protocol](https://modelcontextprotocol.io/) server for the U.S. National Science Foundation's public [Award API](https://www.research.gov/common/webapi/awardapisearch-v1.htm). It lets AI assistants search NSF awards, read full award records and fetch Project Outcomes Reports.

Version 2.0.0. Upgrading from 1.x? See [Migrating from 1.x](#migrating-from-1x).

## Documentation

The full documentation is published at **https://tyson-swetnam.github.io/nsf-awards-mcp/**. Its source is [`docs/`](docs/), an [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/main/SPEC.md) (OKF) v0.3 bundle: Markdown pages with YAML frontmatter that record each page's type, sources and trust signals, so people and agents can read the same files.

- [INSTALL.md](INSTALL.md): install from source or Docker, run over stdio or HTTP, configuration
- [USAGE.md](USAGE.md): client setup and the full tool reference (parameters, result shapes, resources)
- [DEVELOPMENT.md](DEVELOPMENT.md): project layout, tests (offline and live), code quality, adding tools

## Features

- 5 read-only tools with input and output schemas (`structuredContent` plus a JSON text copy)
- 2 resource templates for award records and outcome reports
- Compact award summaries by default, full records or a field projection on request
- Normalized records: amounts are numbers, flags are booleans, PIs and Co-PIs are parsed objects
- Handles the API's quirks: phrase quoting for multi-word names, `mm/dd/yyyy` dates (inputs also accept `yyyy-mm-dd`), HTTP-200 error notifications, the 25-per-page and 10,000-result limits
- Retries network errors, 5xx and 429 with exponential backoff
- MCP protocol revisions 2025-11-25 and 2026-07-28 (MCP TypeScript SDK 2.4), over stdio (default) or Streamable HTTP

## Tools

| Tool                    | What it does                                                                                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_nsf_awards`     | General search: keyword, award ID, UEI, CFDA number, awardee (name, city, state, country, ZIP, district), PI / Co-PI names, start / expiration / action date ranges, estimated and obligated amount ranges, program, award type, place of performance, status |
| `search_by_institution` | Awards to one institution (name matched as a phrase), narrowed by state, city, start and expiration dates, estimated amount, status                                                                                                                           |
| `search_by_pi`          | Awards led by a PI (last name required; first name, institution, state, start and expiration dates, status). `includeCoPIs` also finds awards where the person is a Co-PI                                                                                     |
| `get_award_details`     | One award's full record by ID. Abstract included by default, publications with `includePublications`                                                                                                                                                          |
| `get_project_outcomes`  | An award's Project Outcomes Report as plain text (HTML too with `includeHtml`)                                                                                                                                                                                |

All search tools take `status` (`active` / `expired` / `all`), `detail` (`summary` / `full`), `printFields`, `offset` and `limit` (1-25). Every parameter is documented in [USAGE.md](USAGE.md#tool-reference).

### Result shape

Search tools return this envelope as `structuredContent`. `content[0]` holds the same object as JSON text, and `content[1]` repeats the paging `hint` for text-only clients:

```json
{
  "awards": [
    {
      "id": "2535052",
      "title": "...",
      "estimatedTotalAmt": 1113000,
      "activeAwd": true,
      "...": "..."
    }
  ],
  "totalResults": 981,
  "offset": 0,
  "limit": 25,
  "returned": 25,
  "hasMore": true,
  "nextOffset": 25,
  "capped": false,
  "pageSummary": {
    "totalEstimatedAmt": 12345678,
    "byInstitution": { "...": 3 },
    "byProgram": { "...": 2 }
  },
  "hint": "Showing 25 of 981 matching awards (offset 0). More results are available: call again with offset=25."
}
```

```text
Showing 25 of 981 matching awards (offset 0). More results are available: call again with offset=25.
```

`get_award_details` returns `{ "award": { ... } }`. `get_project_outcomes` returns `{ awardId, title, pdPIName, awardeeName, startDate, expDate, outcomesReport }`, plus `outcomesReportHtml` when asked. Errors come back as `isError: true` with a message.

### Resources

| URI template                | Content                                                                |
| --------------------------- | ---------------------------------------------------------------------- |
| `nsf://award/{id}`          | Full award record as JSON (without publications or the outcome report) |
| `nsf://award/{id}/outcomes` | Project Outcomes Report as plain text                                  |

## Quick start

Requires Node.js 20 or later.

```bash
git clone https://github.com/tyson-swetnam/nsf-awards-mcp.git
cd nsf-awards-mcp
npm install
npm run build
```

### Claude Desktop (and most stdio clients)

```json
{
  "mcpServers": {
    "nsf-awards": {
      "command": "node",
      "args": ["/absolute/path/to/nsf-awards-mcp/build/index.js"]
    }
  }
}
```

Config file: `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows). Restart Claude Desktop afterwards.

### Claude Code

The repository ships a project-scoped [`.mcp.json`](.mcp.json) that runs `node build/index.js`, so Claude Code picks the server up when started in this directory (after `npm run build`). To add it elsewhere:

```bash
claude mcp add nsf-awards -- node /absolute/path/to/nsf-awards-mcp/build/index.js
```

### Over HTTP

```bash
MCP_TRANSPORT=http node build/index.js      # or: node build/index.js --http
# in another terminal:
curl http://127.0.0.1:3000/health           # {"status":"ok","version":"2.0.0"}
```

The MCP endpoint is `http://127.0.0.1:3000/mcp`. See [INSTALL.md](INSTALL.md#http-transport) for `HOST`, `PORT`, allowed hosts and origins, and Docker.

### Example prompts

- "Find recent NSF awards about wildfire in Arizona"
- "List active NSF awards to the University of New Mexico over $1 million"
- "Which awards has Tyson Swetnam led or been a Co-PI on?"
- "Summarize the Project Outcomes Report for award 1114898"

## Configuration

| Variable               | Default                                                      | Purpose                                                                           |
| ---------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `MCP_TRANSPORT`        | (stdio)                                                      | `http` serves Streamable HTTP instead of stdio (same as `--http`)                 |
| `HOST`                 | `127.0.0.1`                                                  | HTTP bind address                                                                 |
| `PORT`                 | `3000`                                                       | HTTP port                                                                         |
| `MCP_ALLOWED_HOSTS`    | localhost names on loopback; otherwise the Host check is off | Comma-separated allowed `Host` headers                                            |
| `MCP_ALLOWED_ORIGINS`  | `localhost,127.0.0.1,[::1]`                                  | Comma-separated allowed `Origin` hostnames                                        |
| `NSF_API_BASE_URL`     | `https://www.research.gov/awardapi-service/v1`               | NSF API base URL                                                                  |
| `NSF_API_TIMEOUT_MS`   | `15000`                                                      | Per-attempt request timeout                                                       |
| `NSF_API_MAX_RETRIES`  | `2`                                                          | Retries after the first attempt (network errors, 5xx, 429)                        |
| `NSF_API_CACHE_TTL_MS` | `300000`                                                     | Cache lifetime for merged `search_by_pi` + `includeCoPIs` searches (`0` disables) |
| `LOG_LEVEL`            | `info`                                                       | `error`, `warn`, `info` or `debug`                                                |

Logs always go to stderr (stdout carries the MCP protocol in stdio mode). With `NODE_ENV=production`, which the Docker image sets, they are also written to `logs/error.log` and `logs/combined.log`.

## Migrating from 1.x

- **Search results are summaries by default.** Each record carries the summary fields only (see [USAGE.md](USAGE.md#summary-records)). Use `detail: "full"` for complete records, `printFields` for specific fields, or `get_award_details` for one award.
- **Search output is an object, not a bare array.** Read `structuredContent.awards` (or parse `content[0].text`, now the whole envelope). Paging fields are `totalResults`, `hasMore`, `nextOffset` and `capped`.
- **`get_award_details` returns `{ "award": { ... } }`.** Publications (`jrnl`, `publicationResearch`, `publicationConference`) are omitted unless `includePublications: true`, and the outcome report HTML is always omitted; use `get_project_outcomes` (check `hasOutcomesReport`).
- **`get_project_outcomes` returns plain text only** unless `includeHtml: true` adds `outcomesReportHtml`.
- **Values are normalized.** `estimatedTotalAmt` and `fundsObligatedAmt` are numbers (they were strings); `activeAwd`, `histAwd` and `publicAccessMandate` are booleans; `primaryProgram` is always an array; `pi` and `coPDPI` are arrays of `{ name, email?, former }` in full records (summaries list Co-PI names, with " (Former)" where applicable); the API's misspelled `piMiddeInitial` is now `piMiddleInitial`; empty-string fields are dropped; `hasOutcomesReport` is added.
- **`agency` is removed** from `search_nsf_awards` (the API accepts it but it has no effect).
- **`includeExpired` is deprecated.** Use `status`: `"active"`, `"expired"` or `"all"` (default). `includeExpired: false` still means `"active"`. `status` is also on `search_by_institution` and `search_by_pi`.
- **Stricter input.** Invalid dates and reversed date or amount ranges are rejected instead of being dropped, `awardId` must be numeric, and `offset` stops at 9999 (the API serves nothing past record 10,000).
- **New:** `expDateFrom`/`expDateTo` on `search_by_institution` and `search_by_pi`; `city` and `estimatedTotalAmtFrom`/`To` on `search_by_institution`; resource templates; the HTTP transport.

## NSF API notes

- Public data, no authentication. Base URL `https://www.research.gov/awardapi-service/v1/`.
- At most 25 records per page; counts and paging stop at 10,000 matches (`capped: true`).
- Results come newest start date first, but the order of awards with the same start date can change between calls, so a page boundary may repeat or skip one.
- Multi-word `awardeeName`, `perfLocation` and `fundProgramName` (and `institutionName` / `institution`) are matched as phrases. `awardeeCity` matches any word, so pair it with a state code. A first name on its own is fuzzy.
- Project Outcomes Reports exist only for completed awards from roughly 2010 on.

## Development

```bash
npm test              # offline unit tests (mocked API)
npm run test:live     # builds, then runs tests against the real NSF API
npm run lint && npm run type-check
```

See [DEVELOPMENT.md](DEVELOPMENT.md).

## Troubleshooting

- **Tools don't appear:** run `npm run build`, use an absolute path to `build/index.js`, and fully restart the client.
- **Server exits at once:** check `node --version` (20+) and the client's MCP log; run `LOG_LEVEL=debug node build/index.js` to see stderr.
- **API errors:** check `curl "https://www.research.gov/awardapi-service/v1/awards.json?keyword=wildfire&rpp=1"`. Rejected parameters show up as `AwardAPI-002` messages.

More in [INSTALL.md](INSTALL.md#troubleshooting) and [USAGE.md](USAGE.md#troubleshooting).

## License

MIT. Award data is public and comes from the NSF Award API; see [nsf.gov](https://www.nsf.gov).
