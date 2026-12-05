---
okf_version: "0.3"
title: NSF Awards MCP Server
description: Documentation for the NSF Awards MCP server, which gives AI assistants read-only access to the public U.S. National Science Foundation Award API; use it to install, connect, call and develop the server.
license: MIT
---

# Start here

* [NSF Awards MCP Server overview](overview.md) - What the NSF Awards MCP server does, its five read-only tools and two resource templates, how it talks to clients and to the NSF Award API, and where to start in these docs.

# Sections

* [Guides](guides/index.md) - Install the server, connect MCP clients, run it over HTTP, deploy it, migrate from 1.x and troubleshoot problems.
* [Tools](tools/index.md) - The five read-only MCP tools, their parameters and their results.
* [Resources](resources/index.md) - The `nsf://award/{id}` and `nsf://award/{id}/outcomes` resource templates.
* [Reference](reference/index.md) - Search results, award records, errors, configuration and MCP protocol details.
* [NSF Award API](nsf-api/index.md) - The upstream API's endpoints and parameters, and the behaviour this project has verified against it.
* [Architecture](architecture/index.md) - How the server is built: request flow, transports, the NSF API client and record normalization.
* [Development](development/index.md) - Set up a checkout, run the tests, add a tool and cut a release.

# History

* [Change log](log.md) - Changes to this bundle, newest first.
