---
type: Architecture
title: Transports
description: "How the server is served over stdio or Streamable HTTP from one server factory, how each transport picks the MCP protocol era, and how the HTTP app routes, checks Host and Origin, and shuts down."
resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
tags: [architecture, transports, stdio, http, protocol]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T17:34:02Z" }
sources:
  - id: index-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts
    title: src/index.ts (entry point and stdio transport)
  - id: http-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
    title: src/http.ts (Streamable HTTP app)
  - id: server-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: src/server.ts (createServer factory)
  - id: version-source
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/version.ts
    title: src/version.ts
  - id: http-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/http.test.ts
    title: HTTP transport tests
  - id: server-tests
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts
    title: In-process server tests on both protocol eras
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json
  - id: claude-md
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: CLAUDE.md, Architecture section
  - id: dev-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Developer guide, Architecture section
---

# Transports

The server speaks MCP over stdio (the default) or over Streamable HTTP (`--http` or `MCP_TRANSPORT=http`). Both transports build their servers from the same factory, `createServer()` in [`src/server.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts), so every client sees identical tools, resources and instructions whatever the transport or protocol version.[^claude-md][^server-source]

The server supports two MCP protocol eras: 2025-11-25 and 2026-07-28. The SDK picks the era per stdio connection or per HTTP request: a 2026-07-28 client negotiates with `server/discover`, and a 2025-era client opens with `initialize`.[^claude-md][^dev-guide] The tests run real MCP clients on both eras, in process and over HTTP.[^server-tests][^http-tests]

This page is for contributors. To run the HTTP transport, see [HTTP transport](../guides/http-transport.md); for every environment variable, see [Configuration](../reference/configuration.md).

## Packages

| Package | Version range | Used for |
|---|---|---|
| `@modelcontextprotocol/server` | `^2.4.0` | `McpServer`, `serveStdio` (from `@modelcontextprotocol/server/stdio`), `createMcpHandler` |
| `@modelcontextprotocol/node` | `^2.1.2` | `toNodeHandler`, `hostHeaderValidation`, `originValidation` |
| `@modelcontextprotocol/client` (dev) | `^2.4.0` | Clients in the tests |

Versions are from `package.json`.[^package-json][^index-source][^http-source]

## Entry point

[`src/index.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/index.ts) defines `main()`. It chooses HTTP when `process.argv` includes `--http` or `MCP_TRANSPORT` is exactly `http`, and stdio otherwise. It logs `Starting NSF Awards MCP server` with the version and the chosen transport.[^index-source]

`main()` runs only when the module is executed directly. The entry resolves `process.argv[1]` with `realpathSync` and compares it to `import.meta.url`, so the check also passes when the server is started through an npm bin symlink, and importing the module does not start a server.[^index-source]

Process handling differs by transport:[^index-source]

| Event | stdio | HTTP |
|---|---|---|
| `SIGINT`, `SIGTERM` | `process.exit(0)` | Logs `Shutting down`, calls `server.close()` and exits 0 when it finishes; a 5000 ms timer (`unref`) forces exit 0 if connections stay open |
| `uncaughtException` | Logs `Uncaught exception`, exits 1 | Same |
| `unhandledRejection` | Logs `Unhandled rejection`, exits 1 | Same |

## stdio

In stdio mode `main()` calls `serveStdio(() => createServer(), { onerror })`. The `onerror` callback logs `Server error` with the message.[^index-source]

`serveStdio` owns era selection for the connection. A 2026-07-28 client negotiates through `server/discover`. A 2025-era client that opens with `initialize` is pinned to an instance from the same factory. Both are served by identical tool definitions.[^index-source]

stdout carries the protocol, so nothing in `src/` may write to it. The logger sends every level to stderr; see [Request flow](request-flow.md#logging).[^claude-md]

## Streamable HTTP

[`src/http.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts) exports three functions:[^http-source]

| Function | What it does |
|---|---|
| `httpOptionsFromEnv(env = process.env)` | Builds `HttpOptions` from `HOST`, `PORT`, `MCP_ALLOWED_HOSTS` and `MCP_ALLOWED_ORIGINS` |
| `createHttpApp(options)` | Builds a `node:http` server that is not yet listening (the tests listen on an ephemeral port) |
| `startHttpServer(options = httpOptionsFromEnv())` | Calls `createHttpApp`, listens on `options.port` and `options.host`, and logs `NSF Awards MCP server listening` with the URL and the Host allow list (or `disabled`) |

`createHttpApp` wraps the server factory with `createMcpHandler(() => createServer(), { onerror })` from `@modelcontextprotocol/server`, and adapts that handler to Node with `toNodeHandler` from `@modelcontextprotocol/node`. Errors from each layer are logged as `MCP HTTP error` and `MCP HTTP adapter error`.[^http-source] The handler serves both protocol eras.[^http-source][^http-tests]

### Options

`HttpOptions` has four fields. `httpOptionsFromEnv` fills them as follows:[^http-source][^http-tests]

| Field | Source | Default and rules |
|---|---|---|
| `host` | `HOST` | `127.0.0.1` when unset or empty |
| `port` | `PORT` | `3000`; any value that is not a positive integer (`abc`, `0`, `-1`, `80.5`, empty) also gives `3000` |
| `allowedHosts` | `MCP_ALLOWED_HOSTS`, comma-separated | When the list is empty: `localhost`, `127.0.0.1`, `[::1]` if `host` is loopback, otherwise `[]`, which disables the Host check |
| `allowedOrigins` | `MCP_ALLOWED_ORIGINS`, comma-separated | When the list is empty: `localhost`, `127.0.0.1`, `[::1]` |

List values are split on commas, trimmed, and blank entries dropped, so a variable that holds only commas and spaces counts as empty. `host` counts as loopback when it is `localhost`, `127.0.0.1`, `[::1]` or `::1`.[^http-source][^http-tests]

Binding to loopback (the default) therefore enables DNS-rebinding protection for localhost. Binding elsewhere, for example `HOST=0.0.0.0` in a container, without `MCP_ALLOWED_HOSTS` disables the Host check; the comment in `http.ts` expects the server to sit behind a proxy that sets the public host. Browser Origins stay limited to localhost unless `MCP_ALLOWED_ORIGINS` is set.[^http-source][^http-tests]

### Routing

The request handler routes on the URL pathname only, so a query string is ignored:[^http-source][^http-tests]

| Path | Method | Response |
|---|---|---|
| `/health` | `GET` | `200`, `Content-Type: application/json`, body `{"status":"ok","version":"<package version>"}` |
| `/health` | any other | `405` with the same JSON body |
| `/mcp` | any | Host check, then Origin check, then the MCP handler |
| anything else, including `/mcpx` | any | `404`, body `{"error":"Not found; the MCP endpoint is /mcp"}` |

The version in `/health` is `VERSION` from [`src/version.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/version.ts), read from `package.json`.[^version-source] `/health` is not subject to the Host or Origin checks.[^http-source]

### Host and Origin checks

For `/mcp`, the Host header is checked first with `hostHeaderValidation(allowedHosts)` (skipped when `allowedHosts` is empty), then the Origin header with `originValidation(allowedOrigins)`. Either check writes the rejection itself; the handler then returns without calling MCP.[^http-source] The tests show the shape of a rejection: HTTP `403` with a JSON-RPC error body whose `error.code` is `-32000`. A request with an allowed Host and no `Origin` header is accepted.[^http-tests]

## One factory, many servers

`serveStdio` and `createMcpHandler` each receive the factory `() => createServer()`, not a server instance, and build servers from it.[^index-source][^http-source][^claude-md] `createServer()` itself keeps nothing between calls, so the instances share only module-level singletons: the `nsfApiClient` (and its search cache, see [NSF API client](nsf-api-client.md#searchallpages-and-its-cache)) and the logger.[^server-source]

## Testing the transports

[`tests/server/server.test.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/server.test.ts) drives `createServer()` in process on both eras: the legacy era through `InMemoryTransport` and `server.connect`, the modern era through `serveStdio(factory, { transport })` with a client pinned to `2026-07-28`.[^claude-md] [`tests/server/http.test.ts`](https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/server/http.test.ts) starts `createHttpApp()` on an ephemeral port and connects `StreamableHTTPClientTransport` clients on both eras; it uses raw `node:http` requests for the Host check, because `fetch` will not send a custom Host header.[^http-tests] See [Testing](../development/testing.md).

[^index-source]: src/index.ts (entry point and stdio transport)
[^http-source]: src/http.ts (Streamable HTTP app)
[^server-source]: src/server.ts (createServer factory)
[^version-source]: src/version.ts
[^http-tests]: HTTP transport tests
[^server-tests]: In-process server tests on both protocol eras
[^package-json]: package.json
[^claude-md]: CLAUDE.md, Architecture section
[^dev-guide]: Developer guide, Architecture section
