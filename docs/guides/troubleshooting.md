---
type: Guide
title: Troubleshooting
description: "Symptoms, causes and fixes for common problems: tools that do not appear, install and build failures, failing tool calls, HTTP 403 and connection errors, Docker and deployment health checks, and where to find logs."
tags: [troubleshooting, errors, logs, http, docker]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T23:19:26Z" }
sources:
  - id: usage-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/USAGE.md
    title: User guide (USAGE.md)
  - id: install-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/INSTALL.md
    title: Installation guide (INSTALL.md)
  - id: readme
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/README.md
    title: Project README
  - id: development-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Developer guide (DEVELOPMENT.md)
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF API client (src/client/nsf-api-client.ts)
  - id: award-details-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-award-details.ts
    title: get_award_details handler
  - id: outcomes-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/get-project-outcomes.ts
    title: get_project_outcomes handler
  - id: server-factory
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: MCP server factory (src/server.ts)
  - id: http-transport
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
    title: Streamable HTTP transport (src/http.ts)
  - id: http-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/http.test.ts
    title: HTTP transport tests
  - id: entry-point
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts
    title: Server entry point (src/index.ts)
  - id: logger
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/logger.ts
    title: Logger configuration (src/utils/logger.ts)
  - id: dockerfile
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/Dockerfile
    title: Dockerfile
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json
  - id: mcp-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/.mcp.json
    title: Project-scoped Claude Code server config (.mcp.json)
  - id: nginx-conf
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/deployment/nginx/nsf-awards-mcp.conf
    title: nginx reverse proxy example
  - id: gcp-deploy
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/deployment/gcp/deploy.sh
    title: Cloud Run deployment script
  - id: docker-compose
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/docker-compose.yml
    title: Docker Compose file
  - id: cloud-run
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/deployment/gcp/cloud-run.yaml
    title: Cloud Run service manifest
  - id: cloudformation
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/deployment/aws/cloudformation.yaml
    title: AWS CloudFormation template
  - id: systemd-unit
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/deployment/systemd/nsf-awards-mcp.service
    title: systemd unit file
  - id: tool-schemas
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/types/mcp-tools.types.ts
    title: Tool input schemas (keyword checks)
  - id: pi-tool
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/tools/search-by-pi.ts
    title: search_by_pi handler (name parameters)
---

# Troubleshooting

This page lists common problems with the NSF Awards MCP server, grouped by where they show up: in the MCP client, during install and build, in tool results, in HTTP mode, and in containers and deployments. Each entry gives the symptom, the cause and the fix.

Most problems become clear once you see the server's stderr. Run the server by hand with debug logging (see [Logs](#logs)) before you change anything else.

## Tools do not appear

The client does not list the "nsf-awards" server or its five tools.[^usage-guide]

1. Validate the config file's JSON: no trailing commas, straight quotes.
2. Check the path: `ls /absolute/path/to/nsf-awards-mcp/build/index.js`. If it is missing, run `npm run build`. The path must be absolute.
3. Check that `node --version` is 20 or later and that the client can find `node`. If it cannot, put the full path of Node in `command` (`which node` or `where.exe node`).
4. Quit and reopen the client. A reload is often not enough.

[Connecting clients](connecting-clients.md) has the config entry for each client.

## The server starts and then exits

Run it by hand to see its stderr:[^usage-guide]

```bash
LOG_LEVEL=debug node /absolute/path/to/nsf-awards-mcp/build/index.js
```

A healthy server logs `Starting NSF Awards MCP server` with `"transport":"stdio"` and the version, then waits for a client on stdin (Ctrl+C stops it).[^usage-guide] If you see a missing-module error, run `npm install` and `npm run build`. If Node is older than 20, upgrade it.[^readme]

An uncaught exception or unhandled promise rejection is logged (`Uncaught exception` or `Unhandled rejection`) and the process exits with code 1.[^entry-point]

## Install and build problems

| Symptom | Fix |
|---|---|
| `npm install` fails | Check `node --version`: `package.json` requires Node 20 or later.[^package-json] |
| `EACCES` permission errors from npm | Do not use `sudo`. Fix npm's prefix, or use a version manager.[^install-guide] |
| Corrupt install | `rm -rf node_modules && npm install`.[^install-guide] |
| `npm run build` fails | Run `npm run type-check` to see the TypeScript errors. After you pull a new version, install dependencies again first.[^install-guide] |
| `Cannot find module` at startup, or `MODULE_NOT_FOUND` for `build/index.js` | Run `npm run build`: the client runs `build/index.js`, not `src/`. Check that the path in the client config is absolute.[^install-guide] [^development-guide] |
| `Cannot find module '@modelcontextprotocol/server'` | `rm -rf node_modules && npm install`.[^development-guide] |
| `node: command not found` from the client | Use the full path to Node as `command` (`which node` or `where.exe node`).[^install-guide] |

## Tool calls fail

A failed tool call returns `isError: true` with a message in `content[0].text`.[^usage-guide] First check that the NSF API is reachable from the machine that runs the server:[^usage-guide]

```bash
curl "https://www.research.gov/awardapi-service/v1/awards.json?keyword=wildfire&rpp=1"
```

The client retries network errors, timeouts, HTTP 429 and HTTP 5xx responses with exponential backoff (1 s, then 2 s), up to `NSF_API_MAX_RETRIES` times (default 2). It does not retry a request that the MCP client cancelled. Each attempt times out after `NSF_API_TIMEOUT_MS` (default 15000 ms).[^api-client] The messages you can see:

| Message | Cause and fix |
|---|---|
| `No NSF award found with ID <id>` | The award does not exist. Check the number.[^award-details-tool] |
| `No Project Outcomes Report for award <id>: the award does not exist, is still active, or predates outcome reports` | Only completed awards from roughly 2010 on have a report. Check `hasOutcomesReport` in the award record first.[^outcomes-tool] [^usage-guide] |
| `AwardAPI-002: Invalid parameter(s) ...` | The NSF API rejected a parameter. The API reports this as HTTP 200 with a notice, and the server turns it into an error.[^api-client] [^readme] |
| `Search matches <n> awards, more than the 250 that can be merged; narrow it (e.g. add firstName, institution, stateCode or a date range)` | `search_by_pi` with `includeCoPIs` matched too many awards. Add the suggested filters.[^api-client] |
| `NSF API search failed (HTTP 503)`, `NSF API award lookup failed (timed out)`, `NSF API project outcomes lookup failed (...)` | The request failed after all retries. The text in parentheses is the HTTP status, `timed out`, or the network error. On slow networks, raise `NSF_API_TIMEOUT_MS`.[^api-client] [^usage-guide] |
| `NSF API award lookup failed (HTTP 404)` | Not a missing award (the API answers those with HTTP 200 and an empty list). The API URL is wrong or the API has moved: check `NSF_API_BASE_URL`. A 404 is not retried.[^api-client] |
| `NSF API search was cancelled` | The client cancelled the call.[^api-client] |
| `Unexpected NSF API response format`, `Failed to parse NSF API response`, `Unexpected NSF API response (no "response" object, content-type <type>)` | The API sent a body the client cannot read, or one that is not an NSF reply (an HTML error page, `{}`, a proxy's JSON error). Check the API with the `curl` command above, and `NSF_API_BASE_URL`.[^api-client] |
| `Input validation error: Invalid arguments for tool <tool>: ...` | The arguments failed the input schema before any API call: a bad date, a reversed range, `limit` outside 1 to 25, a non-numeric `awardId`, or a missing required field.[^usage-guide] [^readme] |
| `keyword has an unmatched double quote`, `keyword has an unmatched parenthesis`, `keyword can hold only one quoted phrase ...` | The API fails on an unmatched quote or parenthesis, and reads everything from the first quote to the last as one phrase. Quote one phrase and join other words with uppercase `AND`, for example `"wildfire smoke" AND health`.[^tool-schemas] |

For resources, an unknown award or a missing report returns a resource-not-found error (`No NSF award with ID <id>`, `No Project Outcomes Report for award <id>`).[^server-factory] [Errors](../reference/errors.md) describes every error in detail.

## Results are empty or too broad

| Symptom | Fix |
|---|---|
| A name search returns nothing | Drop the first name, or check the institution's official name.[^usage-guide] Institutions are matched as phrases, so use the full name ("Massachusetts Institute of Technology", not "MIT"). |
| A first-name search returns other people's awards | A first name on its own is fuzzy. Pair it with a last name.[^usage-guide] |
| A `piLastName` search also returns longer surnames (`Roos` finds Roosevelt) | `piLastName` is a prefix match. Use `pdPIName` with the full name, or `search_by_pi`, which sends `pdPIName` (plus `piLastName` for a surname alone).[^pi-tool] |
| A keyword search returns too much | Words separated by spaces match any of them. Join them with uppercase `AND` to require all (`CAREER AND "machine learning"`).[^tool-schemas] |
| A city search matches other cities | `awardeeCity` matches any word. Pair it with a state code.[^readme] |
| `capped: true`, or a total of `10000+` | The API counts and serves at most 10,000 matches. Narrow the search with a keyword, state or date range.[^usage-guide] |
| A page repeats or skips one award | Awards with the same start date can change order between calls. This is API behavior.[^readme] |

The [NSF API search parameters](../nsf-api/search-parameters.md) page explains name and phrase matching in full.

## HTTP mode

| Symptom | Cause and fix |
|---|---|
| `403` on `/mcp` | The `Host` or `Origin` header is not allowed. Connect with `localhost` or `127.0.0.1`, or set `MCP_ALLOWED_HOSTS` or `MCP_ALLOWED_ORIGINS`.[^install-guide] The body is a JSON-RPC error with code `-32000`.[^http-tests] |
| `403` on every request through nginx or another proxy | The proxy passes the public `Host` header, and a loopback-bound backend accepts only localhost names. Set `MCP_ALLOWED_HOSTS` to the public host name.[^nginx-conf] |
| `404` with `{"error":"Not found; the MCP endpoint is /mcp"}` | Wrong path. The MCP endpoint is exactly `/mcp`.[^http-transport] |
| `405` on `/health` | Only `GET` is allowed there.[^http-transport] |
| Connection refused from another machine or container | The default `HOST` is `127.0.0.1`. Set `HOST=0.0.0.0` (the Docker image already does) and `MCP_ALLOWED_HOSTS`.[^install-guide] |
| `EADDRINUSE` | Another process uses the port. Set `PORT`.[^install-guide] |
| The startup log shows `"hostCheck":"disabled"` | The server is not bound to loopback and `MCP_ALLOWED_HOSTS` is unset, so any `Host` is accepted. Set `MCP_ALLOWED_HOSTS` for a public server.[^http-transport] |
| The server answers on stdio instead of HTTP | HTTP mode needs `--http` or `MCP_TRANSPORT=http` exactly.[^entry-point] |

See [HTTP transport](http-transport.md) for how the checks work.

## Docker and deployments

| Symptom | Cause and fix |
|---|---|
| A stdio client gets no answer from the container | The image speaks MCP on stdin and stdout by default. Run it with `docker run -i`.[^install-guide] |
| The client cannot start the container | Build the image first: `docker build -t nsf-awards-mcp .`[^usage-guide] |
| Health checks on `/health` fail, or nothing listens on port 3000 | The container runs in stdio mode. Set `MCP_TRANSPORT=http`. The image's default command is `node build/index.js`; the shipped templates (Compose, Cloud Run, `deployment/gcp/deploy.sh`, the CloudFormation task and the systemd unit) set the variable, so check a configuration of your own.[^dockerfile] [^docker-compose] [^cloud-run] [^gcp-deploy] [^cloudformation] [^systemd-unit] See [Deployment](deployment.md). |

## Logs

All logs go to stderr, never stdout, so they cannot corrupt the stdio protocol stream.[^logger] In stdio mode they appear in the client's MCP server log.[^usage-guide]

- `LOG_LEVEL` sets the level: `error`, `warn`, `info` (default) or `debug`.[^install-guide] [^logger] `debug` adds every NSF API request URL and its parameters.[^usage-guide]
- With `NODE_ENV=production`, the server also writes `logs/error.log` and `logs/combined.log` (5 MB per file, 5 files each). The path is relative to the server's working directory.[^logger] The Docker image sets `NODE_ENV=production` and has `/app/logs` for this.[^dockerfile] The repository's `.mcp.json` sets it too, so a server that Claude Code starts in the repository writes to `logs/` there.[^mcp-json]
- To debug from a source checkout, run `LOG_LEVEL=debug npm run dev`.[^development-guide]

## Still stuck

Open an issue at https://github.com/tyson-swetnam/nsf-awards-mcp/issues with your OS, `node --version`, the command or client config, and the error.[^install-guide]

[^usage-guide]: User guide (USAGE.md)
[^install-guide]: Installation guide (INSTALL.md)
[^readme]: Project README
[^development-guide]: Developer guide (DEVELOPMENT.md)
[^api-client]: NSF API client (src/client/nsf-api-client.ts)
[^award-details-tool]: get_award_details handler
[^outcomes-tool]: get_project_outcomes handler
[^server-factory]: MCP server factory (src/server.ts)
[^http-transport]: Streamable HTTP transport (src/http.ts)
[^http-tests]: HTTP transport tests
[^entry-point]: Server entry point (src/index.ts)
[^logger]: Logger configuration (src/utils/logger.ts)
[^dockerfile]: Dockerfile
[^package-json]: package.json
[^mcp-json]: Project-scoped Claude Code server config (.mcp.json)
[^nginx-conf]: nginx reverse proxy example
[^docker-compose]: Docker Compose file
[^cloud-run]: Cloud Run service manifest
[^gcp-deploy]: Cloud Run deployment script
[^cloudformation]: AWS CloudFormation template
[^systemd-unit]: systemd unit file
[^tool-schemas]: Tool input schemas (keyword checks)
[^pi-tool]: search_by_pi handler (name parameters)
