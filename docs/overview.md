---
type: Overview
title: NSF Awards MCP Server overview
description: "What the NSF Awards MCP server does, its five read-only tools and two resource templates, how it talks to clients and to the NSF Award API, and where to start in these docs."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp
tags: [overview, mcp, nsf, awards]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T17:34:02Z" }
sources:
  - id: readme
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/README.md
    title: Project README
  - id: server-factory
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory (src/server.ts)
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json
  - id: claude-md
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Project notes and live API behavior (CLAUDE.md)
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide (USAGE.md)
  - id: entry-point
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts
    title: Server entry point (src/index.ts)
  - id: nsf-api-docs
    resource: https://www.research.gov/common/webapi/awardapisearch-v1.htm
    title: NSF Award API documentation
---

# NSF Awards MCP Server overview

The NSF Awards MCP server is a [Model Context Protocol](https://modelcontextprotocol.io/) server for the public U.S. National Science Foundation [Award API](https://www.research.gov/common/webapi/awardapisearch-v1.htm). It lets AI assistants search NSF awards, read full award records, and fetch Project Outcomes Reports.[^readme] It is written in TypeScript on the MCP TypeScript SDK 2.4,[^readme] is MIT-licensed, and is at version 2.0.0.[^package-json] Award data is public and comes from the NSF Award API; see [nsf.gov](https://www.nsf.gov).[^readme]

The server is read-only and needs no credentials: the NSF Award API is public and has no authentication.[^readme] Every upstream quirk of that API (string-typed values, HTTP-200 error notices, phrase matching, page and result limits) is handled inside the server, so the tools present clean, typed data.[^claude-md]

Start with [Installation](guides/installation.md) and [Connecting clients](guides/connecting-clients.md). If you used version 1.x, read [Migrating from 1.x](guides/migrating-from-1x.md) first.

## Tools

All five tools are read-only. Each declares an input schema and an output schema, and returns `structuredContent` plus a JSON text copy. The table follows the README's tool list.[^readme]

| Tool | What it does |
|---|---|
| [search_nsf_awards](tools/search-nsf-awards.md) | General search: keyword, award ID, UEI, CFDA number, awardee (name, city, state, country, ZIP, district), PI and Co-PI names, start, expiration and action date ranges, estimated and obligated amount ranges, program, award type, place of performance, status. |
| [search_by_institution](tools/search-by-institution.md) | Awards to one institution (name matched as a phrase), narrowed by state, city, start and expiration dates, estimated amount and status. |
| [search_by_pi](tools/search-by-pi.md) | Awards led by a PI (last name required; first name, institution, state, dates and status optional). `includeCoPIs` also finds awards where the person is a Co-PI. |
| [get_award_details](tools/get-award-details.md) | One award's full record by ID. The abstract is included by default; publications with `includePublications`. |
| [get_project_outcomes](tools/get-project-outcomes.md) | An award's Project Outcomes Report as plain text (HTML too with `includeHtml`). |

The three search tools share `status` (`active`, `expired` or `all`), `detail` (`summary` or `full`), `printFields`, `offset` and `limit` (1 to 25); see [Shared search parameters](tools/shared-search-parameters.md). They return one envelope, `{ awards, totalResults, offset, limit, returned, hasMore, nextOffset, capped, pageSummary }`, described in [Search results](reference/search-results.md).[^readme] Records are compact summaries by default; [Award record](reference/award-record.md) lists the summary and full fields and how values are normalized.

## Resources

| URI template | Content |
|---|---|
| [`nsf://award/{id}`](resources/award.md) | Full award record as JSON, without publications or the outcome report. |
| [`nsf://award/{id}/outcomes`](resources/award-outcomes.md) | Project Outcomes Report as plain text. |

There is no resource listing; clients build the URI from an award ID, for example `nsf://award/1114898/outcomes`.[^usage-guide]

## Transports and protocol versions

The server serves MCP protocol revisions 2025-11-25 and 2026-07-28 from the same tool definitions, over stdio or Streamable HTTP.[^readme] It uses HTTP when started with `--http` or with `MCP_TRANSPORT=http`, and stdio otherwise.[^entry-point]

| Transport | How to start | Use for |
|---|---|---|
| stdio (default) | `node build/index.js` | Desktop and CLI clients that start the server themselves |
| Streamable HTTP | `node build/index.js --http` or `MCP_TRANSPORT=http node build/index.js` | Clients that connect by URL, and shared or remote deployments |

In HTTP mode the server answers on `/mcp` and has a health check on `/health`; see [HTTP transport](guides/http-transport.md). [Transports](architecture/transports.md) explains how each transport picks the protocol era.

When a client connects, the server sends instructions that tell the model how to use the tools: the 25-per-page limit, the 10,000-match cap, summary records, name matching rules and when outcome reports exist.[^server-factory] See [MCP protocol details](reference/mcp-protocol.md).

## The NSF Award API in brief

- Base URL `https://www.research.gov/awardapi-service/v1/`. Public data, no authentication.[^readme]
- Tools return at most 25 records per page. Counts and paging stop at 10,000 matches (`capped: true`).[^readme]
- Results come newest start date first, but awards with the same start date can change order between calls.[^readme]
- Multi-word institution, performing-organization and program names are matched as phrases.[^readme]
- Project Outcomes Reports exist only for completed awards from roughly 2010 on.[^readme]

The [NSF API section](nsf-api/index.md) documents the endpoints and the live-verified behavior in detail, and the official documentation is at the NSF site.[^nsf-api-docs]

## Where to go next

| Section | Read it to |
|---|---|
| [Guides](guides/index.md) | [Install](guides/installation.md), [connect a client](guides/connecting-clients.md), [run over HTTP](guides/http-transport.md), [deploy](guides/deployment.md), [migrate from 1.x](guides/migrating-from-1x.md), [fix problems](guides/troubleshooting.md). |
| [Tools](tools/index.md) | Look up every tool parameter, default and limit, starting with the [shared search parameters](tools/shared-search-parameters.md). |
| [Resources](resources/index.md) | Read award records and reports by URI: [award](resources/award.md), [award outcomes](resources/award-outcomes.md). |
| [Reference](reference/index.md) | Check [search results](reference/search-results.md), [award record fields](reference/award-record.md), [errors](reference/errors.md), [configuration](reference/configuration.md) and [protocol details](reference/mcp-protocol.md). |
| [NSF API](nsf-api/index.md) | Understand the upstream API: [award search](nsf-api/award-search.md), [award by ID](nsf-api/award-by-id.md), [project outcomes](nsf-api/project-outcomes.md), [search parameters](nsf-api/search-parameters.md), [response format](nsf-api/response-format.md), [paging and limits](nsf-api/paging-and-limits.md). |
| [Architecture](architecture/index.md) | See how a request flows through the code: [request flow](architecture/request-flow.md), [transports](architecture/transports.md), [NSF API client](architecture/nsf-api-client.md), [normalization](architecture/normalization.md). |
| [Development](development/index.md) | Work on the code: [setup](development/setup.md), [testing](development/testing.md), [adding a tool](development/adding-a-tool.md), [releasing](development/releasing.md). |

[^readme]: Project README
[^server-factory]: MCP server factory (src/server.ts)
[^package-json]: package.json
[^claude-md]: Project notes and live API behavior (CLAUDE.md)
[^usage-guide]: User guide (USAGE.md)
[^entry-point]: Server entry point (src/index.ts)
[^nsf-api-docs]: NSF Award API documentation
