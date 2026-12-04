# Installation Guide

How to install, run and configure the NSF Awards MCP Server (v2.0.0). To connect a client afterwards, see [USAGE.md](USAGE.md).

## Contents

- [Prerequisites](#prerequisites)
- [Install from source](#install-from-source)
- [Verify](#verify)
- [Transports](#transports)
- [HTTP transport](#http-transport)
- [Docker](#docker)
- [Configuration](#configuration)
- [Updating and uninstalling](#updating-and-uninstalling)
- [Troubleshooting](#troubleshooting)

## Prerequisites

- **Node.js 20 or later** (`node --version`). The Docker image and CI use Node 22.
- **npm** (bundled with Node.js) and **git**.
- Network access to `https://www.research.gov` (the NSF API is public; no key needed).
- Optional: **Docker** for the container image.

Install Node.js from [nodejs.org](https://nodejs.org/), a package manager (`brew install node`, `winget install OpenJS.NodeJS.LTS`, your Linux distribution's NodeSource packages) or a version manager such as nvm.

The package is not published to npm; install from source or build the Docker image.

## Install from source

```bash
git clone https://github.com/tyson-swetnam/nsf-awards-mcp.git
cd nsf-awards-mcp
npm install
npm run build        # compiles src/ to build/
```

Note the absolute path to `build/index.js` (`realpath build/index.js` on macOS/Linux, `Resolve-Path build\index.js` in PowerShell); MCP clients need it.

## Verify

```bash
node build/index.js
```

The server logs one line to stderr and then waits for an MCP client on stdin:

```text
info: Starting NSF Awards MCP server {"timestamp":"...","transport":"stdio","version":"2.0.0"}
```

Press Ctrl+C to stop. To check the HTTP side and the version in one go:

```bash
MCP_TRANSPORT=http PORT=3917 node build/index.js &
sleep 1
curl http://127.0.0.1:3917/health     # {"status":"ok","version":"2.0.0"}
kill %1
```

`npm test` runs the offline test suite; `npm run validate:live` (after a build) drives the built server against the live NSF API. See [DEVELOPMENT.md](DEVELOPMENT.md#testing).

## Transports

| Transport       | How to start                                                             | Use for                                                   |
| --------------- | ------------------------------------------------------------------------ | --------------------------------------------------------- |
| stdio (default) | `node build/index.js`                                                    | Desktop and CLI clients that launch the server themselves |
| Streamable HTTP | `node build/index.js --http` or `MCP_TRANSPORT=http node build/index.js` | Clients that connect by URL, shared or remote deployments |

Both transports serve MCP protocol revisions 2025-11-25 and 2026-07-28 from the same tool definitions (MCP TypeScript SDK 2.4). In either mode, logs go to stderr.

## HTTP transport

```bash
MCP_TRANSPORT=http node build/index.js
```

| Path          | Behaviour                                                       |
| ------------- | --------------------------------------------------------------- |
| `/mcp`        | MCP Streamable HTTP endpoint                                    |
| `GET /health` | `200 {"status":"ok","version":"2.0.0"}` (other methods get 405) |
| anything else | `404`                                                           |

Settings:

| Variable              | Default                     | Notes                                                                                                                                  |
| --------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                | `127.0.0.1`                 | Bind address. Loopback by default, so only local clients can connect                                                                   |
| `PORT`                | `3000`                      | Listen port                                                                                                                            |
| `MCP_ALLOWED_HOSTS`   | see below                   | Comma-separated `Host` header values accepted on `/mcp`                                                                                |
| `MCP_ALLOWED_ORIGINS` | `localhost,127.0.0.1,[::1]` | Comma-separated `Origin` hostnames accepted on `/mcp` (requests without an `Origin` header, such as non-browser clients, are accepted) |

Requests that fail the Host or Origin check get `403`. These checks protect against DNS rebinding:

- Bound to loopback (the default) without `MCP_ALLOWED_HOSTS`: only `localhost`, `127.0.0.1` and `[::1]` are accepted as `Host`.
- Bound elsewhere (e.g. `HOST=0.0.0.0`) without `MCP_ALLOWED_HOSTS`: the Host check is **off**. Set `MCP_ALLOWED_HOSTS` to the public hostname, or run behind a reverse proxy that sets it.
- There is no CORS handling and no authentication; put a proxy in front for anything public. `deployment/nginx/nsf-awards-mcp.conf` is a starting point that proxies `/mcp` and `/health`.

The server stops cleanly on SIGINT/SIGTERM.

## Docker

The `Dockerfile` builds a multi-stage image on `node:22-alpine` that runs as a non-root user under `dumb-init`.

```bash
docker build -t nsf-awards-mcp .
```

Image defaults:

| Setting      | Value                                                                            |
| ------------ | -------------------------------------------------------------------------------- |
| `CMD`        | `node build/index.js` (stdio)                                                    |
| `HOST`       | `0.0.0.0` (only used in HTTP mode)                                               |
| `PORT`       | `3000` (`EXPOSE 3000`)                                                           |
| `NODE_ENV`   | `production` (adds log files under `/app/logs`)                                  |
| `LOG_LEVEL`  | `info`                                                                           |
| Health check | none in the image (stdio has nothing to probe); HTTP deployments probe `/health` |

### stdio in a container

The container speaks MCP on stdin/stdout, so run it with `-i`:

```bash
docker run -i --rm nsf-awards-mcp
```

MCP client entry:

```json
{
  "mcpServers": {
    "nsf-awards": { "command": "docker", "args": ["run", "-i", "--rm", "nsf-awards-mcp"] }
  }
}
```

### HTTP in a container

```bash
docker run -d --name nsf-awards-mcp -p 3000:3000 -e MCP_TRANSPORT=http nsf-awards-mcp
curl http://localhost:3000/health
```

Because the image binds `0.0.0.0`, the Host check is off unless you pass `-e MCP_ALLOWED_HOSTS=your.host.name`.

### Docker Compose

`docker-compose.yml` runs the `runtime` image with `MCP_TRANSPORT=http` on port 3000 and a `/health` healthcheck. `docker-compose.override.yml` is loaded automatically by `docker compose up` and turns that service into a development container (the `ts-builder` stage running `npm run dev` with debug logging and the source mounted). So:

```bash
docker compose -f docker-compose.yml up -d     # production-style service only
docker compose up                              # development (with the override)
docker compose --profile dev up nsf-awards-mcp-dev   # separate dev service on port 3001
```

### Cloud Run and other deployments

`deployment/gcp/cloud-run.yaml` runs the image with `MCP_TRANSPORT=http`, `HOST=0.0.0.0` and `PORT=3000`, probing `/health`; set the image name and, ideally, `MCP_ALLOWED_HOSTS` to the service hostname. `deployment/` also holds AWS CloudFormation, systemd and nginx examples.

## Configuration

All configuration is through environment variables.

| Variable                                                   | Default                                        | Purpose                                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `MCP_TRANSPORT`                                            | (stdio)                                        | `http` for Streamable HTTP (same as the `--http` flag)                                                                            |
| `HOST`, `PORT`, `MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS` |                                                | HTTP settings, see [HTTP transport](#http-transport)                                                                              |
| `NSF_API_BASE_URL`                                         | `https://www.research.gov/awardapi-service/v1` | NSF API base URL                                                                                                                  |
| `NSF_API_TIMEOUT_MS`                                       | `15000`                                        | Timeout per request attempt, in ms                                                                                                |
| `NSF_API_MAX_RETRIES`                                      | `2`                                            | Retries after the first attempt, with exponential backoff, for network errors, timeouts, 5xx and 429 (not for cancelled requests) |
| `NSF_API_CACHE_TTL_MS`                                     | `300000`                                       | How long merged `search_by_pi` + `includeCoPIs` results are cached, in ms; `0` disables. Other calls are not cached               |
| `LOG_LEVEL`                                                | `info`                                         | `error`, `warn`, `info` or `debug` (`debug` logs every API request)                                                               |
| `NODE_ENV`                                                 |                                                | `production` also writes `logs/error.log` and `logs/combined.log` (5 MB x 5 files each)                                           |

Logs always go to stderr, never stdout, so they can't corrupt the stdio protocol stream. Invalid numeric values (negative or non-numeric) fall back to the defaults.

## Updating and uninstalling

```bash
cd /path/to/nsf-awards-mcp
git pull
npm install
npm run build
```

Then restart your MCP client. For Docker, rebuild the image (`docker build -t nsf-awards-mcp .`).

To uninstall, remove the `nsf-awards` entry from your client config, delete the directory, and `docker rmi nsf-awards-mcp` if you built the image. Upgrading from 1.x changes tool output; see [Migrating from 1.x](README.md#migrating-from-1x).

## Troubleshooting

**`npm install` fails**

- Check `node --version`: `package.json` requires Node 20 or later.
- Permission errors (`EACCES`): don't use `sudo`; fix npm's prefix or use a version manager.
- Corrupt install: `rm -rf node_modules && npm install`.

**`npm run build` fails**

Run `npm run type-check` to see the TypeScript errors. After pulling a new version, reinstall dependencies first.

**`Cannot find module` at startup**

Run `npm run build` (the client runs `build/index.js`, not `src/`), and check the path in the client config is absolute.

**`node: command not found` from the client**

Use the full path to Node (`which node` / `where.exe node`) as `command`.

**HTTP: `403` on `/mcp`**

The `Host` or `Origin` header isn't allowed. Connect via `localhost`/`127.0.0.1`, or set `MCP_ALLOWED_HOSTS` / `MCP_ALLOWED_ORIGINS`.

**HTTP: connection refused from another machine or container**

The default `HOST` is `127.0.0.1`. Set `HOST=0.0.0.0` (the Docker image already does) and `MCP_ALLOWED_HOSTS`.

**`EADDRINUSE`**

Another process uses the port; set `PORT`.

**NSF API errors or timeouts**

Check `curl "https://www.research.gov/awardapi-service/v1/awards.json?keyword=wildfire&rpp=1"`. Raise `NSF_API_TIMEOUT_MS` on slow networks. `LOG_LEVEL=debug` shows each request.

Still stuck? Open an issue at https://github.com/tyson-swetnam/nsf-awards-mcp/issues with your OS, `node --version`, the command or client config, and the error.
