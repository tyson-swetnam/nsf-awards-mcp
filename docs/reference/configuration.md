---
type: Reference
title: Configuration
description: "Every environment variable and command-line flag the server reads, with its default from the code, accepted values and fallback rules."
tags: [configuration, environment, http, logging]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T17:34:02Z" }
sources:
  - id: index-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts
    title: Server entry point and transport selection
  - id: http-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
    title: Streamable HTTP transport and httpOptionsFromEnv
  - id: api-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF Award API client and configFromEnv
  - id: logger-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/utils/logger.ts
    title: Winston logger configuration
  - id: http-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/http.test.ts
    title: Streamable HTTP transport tests
  - id: test-setup
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/setup.ts
    title: Jest setup for the offline suite
  - id: dockerfile
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/Dockerfile
    title: Docker image definition
  - id: docker-compose
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/docker-compose.yml
    title: Docker Compose services
  - id: docker-compose-override
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/docker-compose.override.yml
    title: Docker Compose development override
  - id: mcp-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/.mcp.json
    title: Claude Code project server registration
  - id: install-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/INSTALL.md
    title: Installation guide
  - id: readme
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/README.md
    title: Project README
  - id: axios-retry
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package-lock.json
    title: Locked dependency versions (axios-retry 4.5.0)
---

# Configuration

The server has no configuration file. Everything is set with environment variables, plus one command-line flag,
`--http`.[^install-guide] This page lists every variable that the code in `src/` reads, with its default as written
in the code and what happens to a value that is blank or invalid. Invalid numeric values (`PORT` and the
`NSF_API_*` numbers) fall back to their defaults, and an empty `HOST`, `NSF_API_BASE_URL` or `LOG_LEVEL` gives the
default. Other values are used as given: a `HOST` or `PORT` that cannot be bound (an unresolvable host name, or a
port already in use) stops the server with exit status 1.[^http-source] [^index-source] [^api-client]
[^logger-source]

The variables are read once, when the process starts. The NSF API client and the logger are configured when their
modules load, and the HTTP options when the HTTP server starts, so a change needs a restart.[^api-client]
[^logger-source] [^http-source] With a stdio client, set the variables in the `env` object of the client's server
entry; see [Connecting clients](../guides/connecting-clients.md).

## Summary

| Variable or flag | Default | Read in | Purpose |
|---|---|---|---|
| `--http` | Not set (stdio) | `src/index.ts` | Serve Streamable HTTP instead of stdio. |
| `MCP_TRANSPORT` | Not set (stdio) | `src/index.ts` | `http` serves Streamable HTTP, like `--http`. |
| `HOST` | `127.0.0.1` | `src/http.ts` | HTTP bind address. |
| `PORT` | `3000` | `src/http.ts` | HTTP listen port. |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` on a loopback `HOST`; otherwise none (Host check off) | `src/http.ts` | Allowed `Host` header values on `/mcp`. |
| `MCP_ALLOWED_ORIGINS` | `localhost,127.0.0.1,[::1]` | `src/http.ts` | Allowed `Origin` hostnames on `/mcp`. |
| `NSF_API_BASE_URL` | `https://www.research.gov/awardapi-service/v1` | `src/client/nsf-api-client.ts` | Base URL of the NSF Award API. |
| `NSF_API_TIMEOUT_MS` | `15000` | `src/client/nsf-api-client.ts` | Timeout budget of a request, shared by its retries, in ms. |
| `NSF_API_MAX_RETRIES` | `2` | `src/client/nsf-api-client.ts` | Retries after the first attempt. |
| `NSF_API_CACHE_TTL_MS` | `300000` (5 minutes) | `src/client/nsf-api-client.ts` | Lifetime of cached merged searches; `0` disables the cache. |
| `LOG_LEVEL` | `info` | `src/utils/logger.ts` | Minimum log level. |
| `NODE_ENV` | Not set | `src/utils/logger.ts` | `production` also writes log files. |

Defaults from `src/index.ts`, `httpOptionsFromEnv`, `configFromEnv` with the `NSFApiClient` constructor, and
`src/utils/logger.ts`.[^index-source] [^http-source] [^api-client] [^logger-source]

## Transport

### --http and MCP_TRANSPORT

The server serves Streamable HTTP when the command line contains `--http` or when `MCP_TRANSPORT` is exactly
`http`. The comparison is case-sensitive, so `HTTP` or any other value means stdio.[^index-source] Over stdio, the
server reads MCP messages on stdin and writes them on stdout. See [Transports](../architecture/transports.md) and
[HTTP transport](../guides/http-transport.md).

```bash
node build/index.js                       # stdio
node build/index.js --http                # Streamable HTTP
MCP_TRANSPORT=http node build/index.js    # Streamable HTTP
```

## HTTP settings

These variables apply only in HTTP mode. They are parsed by `httpOptionsFromEnv` in `src/http.ts`.[^http-source]

### HOST

- **Default:** `127.0.0.1`. An empty value also gives the default.
- The address the HTTP server binds to. The loopback default accepts only local clients.[^install-guide]
- `localhost`, `127.0.0.1`, `[::1]` and `::1` count as loopback. The loopback test decides the default of
  `MCP_ALLOWED_HOSTS`.[^http-source]
- Any other non-empty value is used as given. If the server cannot bind to it, for example because the host name
  does not resolve, the error reaches the `uncaughtException` handler, which logs `Uncaught exception` and exits
  with status 1.[^http-source] [^index-source]

### PORT

- **Default:** `3000`.
- Must be a positive integer. Any other value, such as `abc`, `0`, `-1`, `80.5` or an empty string, falls back to
  `3000`.[^http-source] [^http-tests]

### MCP_ALLOWED_HOSTS

- A comma-separated list of `Host` header values accepted on `/mcp`. Each item is trimmed and empty items are
  dropped, so a value such as ` , ` counts as unset.[^http-source] [^http-tests]
- **Default on a loopback `HOST`:** `localhost`, `127.0.0.1` and `[::1]`.
- **Default on any other `HOST`** (for example `0.0.0.0`): an empty list, which turns the Host check **off**. Set
  this variable to the public host name, or run behind a reverse proxy that sets it.[^http-source] [^install-guide]
- A request that fails the check gets HTTP 403. These checks protect against DNS rebinding.[^install-guide]

### MCP_ALLOWED_ORIGINS

- A comma-separated list of `Origin` hostnames accepted on `/mcp`, parsed like `MCP_ALLOWED_HOSTS`.
- **Default:** `localhost`, `127.0.0.1` and `[::1]`, whatever `HOST` is.[^http-source]
- Requests without an `Origin` header, such as non-browser clients, are accepted. A foreign `Origin` gets HTTP
  403.[^install-guide] [^http-tests]

The HTTP server has no CORS handling and no authentication; put a proxy in front of anything public.[^install-guide]
See [Deployment](../guides/deployment.md).

## NSF API client settings

`configFromEnv` in `src/client/nsf-api-client.ts` reads these variables, and the `NSFApiClient` constructor supplies
the defaults.[^api-client]

The three numeric variables share one parsing rule: an unset or blank value, a value that is not a finite number, or
a negative value is ignored and the default applies. `0` is accepted. Fractional values are not rejected.
[^api-client] [^install-guide]

### NSF_API_BASE_URL

- **Default:** `https://www.research.gov/awardapi-service/v1`. An empty value also gives the default.
- Every request path (`/awards.json`, `/awards/{id}.json`, `/awards/{id}/projectoutcomes.json`) is relative to it.
  See [NSF API](../nsf-api/award-search.md).
- The offline test suite points it at a closed local port, so an unmocked request fails instead of reaching the real
  API.[^test-setup]

### NSF_API_TIMEOUT_MS

- **Default:** `15000` (15 seconds).
- The timeout of the first attempt, in milliseconds. A retry does not get a new timeout: it gets what is left
  after the previous attempt and the backoff delay. A request that times out is therefore not retried, and fails
  with `NSF API <operation> failed (timed out)`.[^api-client] [^axios-retry] See [Errors](errors.md#retries).

### NSF_API_MAX_RETRIES

- **Default:** `2`, so at most three attempts.
- Retries after the first attempt, for network errors, HTTP 429 and HTTP 5xx. Timeouts pass the retry condition
  but are not retried in practice, because no time is left in the timeout budget. Cancelled requests are never
  retried. `0` disables retries.[^api-client] [^install-guide] [^axios-retry]
- The backoff starts at 1000 ms and doubles for each retry (1000 ms, 2000 ms, ...). The 1000 ms base is fixed in the
  code; no variable sets it.[^api-client]

### NSF_API_CACHE_TTL_MS

- **Default:** `300000` (5 minutes).
- How long the merged result of a `search_by_pi` call with `includeCoPIs: true` stays cached, in milliseconds, so
  paging through it does not fetch it again. `0` disables the cache. No other call is cached.[^api-client]
  [^install-guide]
- The cache keeps at most about 100 entries; expired entries are removed when a new one is added, and failed fetches
  are never cached.[^api-client] See [search_by_pi](../tools/search-by-pi.md) and
  [NSF API client](../architecture/nsf-api-client.md).

## Logging

All logs go to stderr, never stdout, because stdout carries the MCP protocol in stdio mode.[^logger-source]
[^readme]

### LOG_LEVEL

- **Default:** `info`. An empty value also gives the default.
- The value is not validated and is case-sensitive. An unrecognized value such as `INFO` or `loud` does not fall
  back to `info`: it turns off all log output, errors included.[^logger-source]
- The minimum level of the winston logger. README.md and INSTALL.md list `error`, `warn`, `info` and `debug`; the
  logger also sends `verbose` to stderr.[^logger-source] [^readme] [^install-guide]
- `debug` adds a line for every NSF API request, with its URL and parameters, and for every retry.[^api-client]

### NODE_ENV

- **Default:** not set.
- When it is exactly `production`, the logger also writes two files, relative to the working directory:
  `logs/error.log` (level `error` only) and `logs/combined.log` (every level that passes `LOG_LEVEL`). Each file
  rotates at 5242880 bytes (5 MB) and keeps at most 5 files.[^logger-source]
- No other code in `src/` reads `NODE_ENV`.

## Where the defaults are overridden

| File | Settings |
|---|---|
| `Dockerfile` | `NODE_ENV=production`, `LOG_LEVEL=info`, `HOST=0.0.0.0`, `PORT=3000`; the default command serves stdio[^dockerfile] |
| `docker-compose.yml` | `NODE_ENV=production`, `MCP_TRANSPORT=http`, `HOST=0.0.0.0`, `LOG_LEVEL` from the shell (default `info`)[^docker-compose] |
| `docker-compose.override.yml` | Loaded automatically by `docker compose up`; overrides the `nsf-awards-mcp` service with `NODE_ENV=development`, `MCP_TRANSPORT=http`, `HOST=0.0.0.0`, `LOG_LEVEL=debug`, `DEBUG=*` and runs `npm run dev`[^docker-compose-override] [^install-guide] |
| `.mcp.json` | `NODE_ENV=production`, `LOG_LEVEL=info` for the stdio server that Claude Code starts in this repository[^mcp-json] |
| `tests/setup.ts` | `NODE_ENV=test`, `LOG_LEVEL=error`; without `NSF_LIVE=1`, also `NSF_API_BASE_URL=http://127.0.0.1:9/awardapi-service/v1`, `NSF_API_MAX_RETRIES=0` and `NSF_API_TIMEOUT_MS=2000`[^test-setup] |

Because the Docker image sets `HOST=0.0.0.0`, the Host check is off in a container that runs in HTTP mode unless
`MCP_ALLOWED_HOSTS` is set.[^dockerfile] [^http-source] `NSF_LIVE` is read only by the test suite, not by the
server.[^test-setup]

## Examples

Run over HTTP on all interfaces behind a proxy that forwards the public host name:

```bash
MCP_TRANSPORT=http HOST=0.0.0.0 PORT=8080 \
  MCP_ALLOWED_HOSTS=nsf.example.org \
  node build/index.js
```

A stdio client entry with a longer timeout and debug logging:

```json
{
  "mcpServers": {
    "nsf-awards": {
      "command": "node",
      "args": ["/absolute/path/to/nsf-awards-mcp/build/index.js"],
      "env": { "NSF_API_TIMEOUT_MS": "30000", "LOG_LEVEL": "debug" }
    }
  }
}
```

[^index-source]: Server entry point and transport selection
[^http-source]: Streamable HTTP transport and httpOptionsFromEnv
[^api-client]: NSF Award API client and configFromEnv
[^logger-source]: Winston logger configuration
[^http-tests]: Streamable HTTP transport tests
[^test-setup]: Jest setup for the offline suite
[^dockerfile]: Docker image definition
[^docker-compose]: Docker Compose services
[^docker-compose-override]: Docker Compose development override
[^mcp-json]: Claude Code project server registration
[^install-guide]: Installation guide
[^readme]: Project README
[^axios-retry]: Locked dependency versions (axios-retry 4.5.0)
