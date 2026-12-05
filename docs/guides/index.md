# Getting started

* [Installation](installation.md) - How to install the NSF Awards MCP server from source, check that it runs, update it, and remove it.
* [Connecting clients](connecting-clients.md) - How to register the server with Claude Desktop, Claude Code, Cursor, Cline and other MCP clients, over stdio, through Docker, or by URL over HTTP.
* [Migrating from 1.x](migrating-from-1x.md) - The breaking changes in version 2.0.0 (result envelopes, summary records, normalized values, removed and deprecated parameters, stricter input) and how to update callers.

# Running a server

* [HTTP transport](http-transport.md) - How to run the server over Streamable HTTP, with the /mcp and /health endpoints, the HOST and PORT settings, and the Host and Origin checks that protect against DNS rebinding.
* [Deployment](deployment.md) - How to run the server as a Docker container, with Docker Compose, on Google Cloud Run, behind nginx, as a systemd service, or on AWS Fargate with CloudFormation, and what each shipped template needs changed first.

# Fixing problems

* [Troubleshooting](troubleshooting.md) - Symptoms, causes and fixes for common problems: tools that do not appear, install and build failures, failing tool calls, HTTP 403 and connection errors, Docker and deployment health checks, and where to find logs.
