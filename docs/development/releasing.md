---
type: Guide
title: Releasing
description: How nsf-awards-mcp is versioned and released, and what the CI pipeline builds and publishes for a version tag.
tags: [development, release, versioning, ci, docker]
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-05T17:34:02Z" }
sources:
  - id: development-guide
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/DEVELOPMENT.md
    title: Developer guide (Releasing; Adding or changing a tool)
  - id: claude-md
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/CLAUDE.md
    title: Project guidance for Claude Code (Version)
  - id: package-json
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/package.json
    title: package.json
  - id: version-ts
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/version.ts
    title: Version module
  - id: server-ts
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/server.ts
    title: Server factory (SERVER_INFO)
  - id: http-ts
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/http.ts
    title: HTTP transport (/health)
  - id: nsf-client
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/src/client/nsf-api-client.ts
    title: NSF API client (User-Agent)
  - id: dockerfile
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/Dockerfile
    title: Dockerfile
  - id: docker-compose
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/docker-compose.yml
    title: Docker Compose file
  - id: cloud-run
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/deployment/gcp/cloud-run.yaml
    title: Cloud Run service definition
  - id: ci-workflow
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/.github/workflows/ci.yml
    title: CI/CD pipeline workflow
  - id: jest-version-stub
    resource: https://github.com/tyson-swetnam/nsf-awards-mcp/blob/main/tests/support/version.ts
    title: Jest stand-in for the version module
---

# Releasing

A release of nsf-awards-mcp is a version bump in `package.json`, a commit, and a `vX.Y.Z` git tag.
Pushing the tag makes CI build and push a multi-architecture Docker image to the GitHub Container
Registry (GHCR) and create a GitHub release.[^development-guide] The release is the container image
and the tagged source. CI does not publish an npm package.[^ci-workflow]

The current version in `package.json` is `2.0.0`.[^package-json] For the breaking changes that
2.0.0 made for callers, see [Migrating from 1.x](../guides/migrating-from-1x.md).

## Where the version comes from

`package.json` is the only version source that the code reads.[^claude-md] `src/version.ts` loads
it with `createRequire` and exports `PACKAGE_NAME` and `VERSION`.[^version-ts] That one value
appears in three places at run time:

| Where | How |
| --- | --- |
| MCP server info | `SERVER_INFO.name` is `PACKAGE_NAME` and `SERVER_INFO.version` is `VERSION`, reported to clients in the handshake.[^server-ts] |
| HTTP health check | `GET /health` answers `{"status":"ok","version":"<VERSION>"}`.[^http-ts] |
| NSF API requests | The client sends `User-Agent: nsf-awards-mcp/<VERSION>`.[^nsf-client] |

The Jest stand-in `tests/support/version.ts` reads the same `package.json`, so the tests that check
server info follow the bump without changes (see [Testing](testing.md)).[^jest-version-stub]

## Static version labels

Some deployment files carry their own version labels. The code does not read them, and they must be
bumped by hand.[^development-guide] At the time of writing they lag `package.json`:

| File | Label | Current value |
| --- | --- | --- |
| `Dockerfile` | `LABEL version` | `1.1.0`[^dockerfile] |
| `docker-compose.yml` | build arg `VERSION` default | `1.0.0`[^docker-compose] |
| `docker-compose.yml` | label `app.version` | `1.0.0`[^docker-compose] |
| `deployment/gcp/cloud-run.yaml` | template label `version` | `1.0.0`[^cloud-run] |

The OCI label `org.opencontainers.image.version` in the `Dockerfile` comes from the `VERSION` build
argument, which CI fills in from the image metadata of the tag. It does not need a manual
bump.[^dockerfile]

## Release steps

1. **Bump** `version` in `package.json`, and the static labels above if you keep them in
   step.[^development-guide]
2. **Check.** Run the CI commands and the live suite:

   ```bash
   npm ci
   npm run type-check
   npm run lint
   npm run format:check
   npm test
   npm run build
   npm run test:live
   ```

   These are the gates of the `quality` job plus the live suite.[^ci-workflow] See
   [Testing](testing.md) for what each one covers.
3. **Document.** Before tagging, if the release changes what callers see (tool names, parameters,
   output fields), make sure `USAGE.md`, `README.md` and, if assistants need to know,
   `SERVER_INSTRUCTIONS` in `src/server.ts` are updated in the same change. The developer guide makes
   this a step of adding or changing a tool; see [Adding a tool](adding-a-tool.md).[^development-guide]
4. **Commit** with the message `chore: release vX.Y.Z`, create the tag `vX.Y.Z`, and push the
   tag.[^development-guide] Follow the commit conventions in
   [Development setup](setup.md#contributing).

## What CI does for a tag

The `CI/CD Pipeline` workflow runs on `v*` tags as well as on branch pushes.[^ci-workflow] For a tag
it runs these jobs:

| Job | Needs | What it does |
| --- | --- | --- |
| `quality` | | Type-check, lint, format check, offline tests and build. |
| `security` | `quality` | `npm audit` (runtime dependencies at moderate, all at high) and a non-blocking Snyk scan. |
| `docker` | `quality`, `security` | Builds the image for `linux/amd64` and `linux/arm64`, pushes it to `ghcr.io/<owner>/<repo>`, then smoke-tests a local copy over stdio and HTTP. |
| `release` | `quality`, `security`, `docker` | Creates a GitHub release named `Release vX.Y.Z` for the tag. |
| `deploy-production` | `quality`, `security`, `docker`, `release` | Skipped for prerelease tags. A placeholder (see below). |

**Image tags.** The `docker` job derives tags with `docker/metadata-action`: the branch name for
branch pushes, the PR reference for pull requests, three semver tags for a version tag (the full
version, major.minor, and major), `latest` on the default branch, and a tag from the commit
SHA.[^ci-workflow] It passes `BUILD_DATE`, `VCS_REF` (the commit SHA) and `VERSION` as build
arguments, uses the GitHub Actions build cache, and pushes on every event except pull requests. So
pushes to `main`, `develop` and `claude/**` also publish images, not only tags.

**The GitHub release.** The `release` job is not a draft. It is marked a prerelease when the tag
name contains `rc`, `beta` or `alpha`. Its body lists the version-tagged and `latest` image names,
shows a `docker run` and a `docker-compose up` example, and links to `INSTALL.md`.[^ci-workflow]

**Deployment jobs are placeholders.** `deploy-staging` (on pushes to `main`) and `deploy-production`
(on non-prerelease tags) only print messages. Their environment URLs are `example.com`
placeholders, and the steps say to add real deployment commands.[^ci-workflow] To deploy a release,
use the options in [Deployment](../guides/deployment.md).

## After a release

- The weekly [live API workflow](testing.md#ci-workflows) keeps checking the server
  against the real NSF API, so upstream changes show up between releases.

[^development-guide]: Developer guide (DEVELOPMENT.md), Releasing; Adding or changing a tool
[^claude-md]: Project guidance for Claude Code (CLAUDE.md), Version
[^package-json]: package.json
[^version-ts]: Version module
[^server-ts]: Server factory (SERVER_INFO)
[^http-ts]: HTTP transport (/health)
[^nsf-client]: NSF API client (User-Agent)
[^dockerfile]: Dockerfile
[^docker-compose]: Docker Compose file
[^cloud-run]: Cloud Run service definition
[^ci-workflow]: CI/CD pipeline workflow
[^jest-version-stub]: Jest stand-in for the version module
