# Bundle history

## 2026-12-06

* **Update**: [Development setup](development/setup.md) describes the ESLint 10 flat config `eslint.config.js`, which replaces `.eslintrc.json`.

## 2026-12-05

* **Update**: Brought the concepts in line with the `fix/paces-findings` code changes. [search_by_pi](tools/search-by-pi.md) now sends `pdPIName` (plus `piLastName` for a surname alone) because upstream `piLastName` is a prefix match, and its Co-PI name check splits hyphenated names; [search parameters](nsf-api/search-parameters.md) drops the claim that `pdPIName` equals `piFirstName` plus `piLastName` and adds keyword syntax. The client's handling of HTTP 404 and of replies without a `response` object is corrected in [errors](reference/errors.md), the [NSF API](nsf-api/index.md) pages, the lookup tools and the resources. `htmlToText` entity decoding with the `entities` package is described in [normalization](architecture/normalization.md) and the outcomes pages. `detail: "full"` search records without publications or the outcomes report, the new `hint` field in [search results](reference/search-results.md), the keyword validation messages, and the current `SERVER_INSTRUCTIONS` in [MCP protocol](reference/mcp-protocol.md) are documented.
* **Creation**: Created the bundle for nsf-awards-mcp v2.0.0 as an OKF v0.3 bundle, with sections for [guides](guides/index.md), [tools](tools/index.md), [resources](resources/index.md), [reference](reference/index.md), the [NSF Award API](nsf-api/index.md), [architecture](architecture/index.md) and [development](development/index.md). `claude-code/claude-opus-5-5` generated the concepts from the repository's source code and its README, USAGE, INSTALL, DEVELOPMENT and CLAUDE.md files, and each concept lists those files in `sources`. No person has reviewed the concepts yet, so their trust tier is unverified.
