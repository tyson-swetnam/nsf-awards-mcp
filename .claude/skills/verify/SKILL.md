---
name: verify
description: Verify the NSF Awards MCP server end-to-end by driving the built server (stdio and Streamable HTTP) with the v2 MCP client against the live NSF Award API.
---

# Verifying nsf-awards-mcp

The surface is the built MCP server (`build/index.js`) over stdio and Streamable HTTP. Drive it with a real MCP client, not by importing `src/`.

## Build and baseline

```bash
npm run build
npm run test:live       # builds, then the live Jest tests against the real API (NSF_LIVE=1)
npm run validate:live   # quick smoke: legacy (2025-11-25) + modern (2026-07-28) handshakes, live tool calls
```

## Result shape (v2)

- `res.structuredContent` is the data. Search tools: `{ awards, totalResults, offset, limit, returned, hasMore, nextOffset?, capped, pageSummary, hint }`. `get_award_details`: `{ award }`. `get_project_outcomes`: `{ awardId, title, ..., outcomesReport, outcomesReportHtml? }`.
- `res.content[0].text` is the same object as JSON: an object, not an array of awards.
- `res.content[1].text` (search tools only) repeats `structuredContent.hint`, the paging hint: `Showing X of N matching awards (offset k). More results are available: call again with offset=M.` (`N` reads `10000+` when capped).
- Errors: `res.isError === true`, message in `res.content[0].text`. Invalid arguments come back the same way (`Input validation error: Invalid arguments for tool search_by_pi: lastName: ...`) in both eras; still wrap `callTool` in try/catch for transport failures.

## Ad-hoc stdio driver

Put a client script in the scratchpad and import the client by absolute path (the scratchpad has no node_modules):

```js
import { Client } from '<repo>/node_modules/@modelcontextprotocol/client/dist/index.mjs';
import { StdioClientTransport } from '<repo>/node_modules/@modelcontextprotocol/client/dist/stdio.mjs';
const c = new Client(
  { name: 'verify', version: '1' },
  { versionNegotiation: { mode: { pin: '2026-07-28' } } }
);
await c.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['<repo>/build/index.js'],
    env: { ...process.env, LOG_LEVEL: 'error' },
    stderr: 'inherit'
  })
);
const res = await c.callTool({
  name: 'search_nsf_awards',
  arguments: { keyword: 'wildfire', limit: 5 }
});
const { awards, totalResults, nextOffset, capped } = res.structuredContent;
console.log(totalResults, nextOffset, capped, awards[0]); // summary record
console.log(res.content[1].text); // paging hint
const d = await c.callTool({ name: 'get_award_details', arguments: { awardId: '2632685' } });
console.log(Object.keys(d.structuredContent.award));
console.log(await c.readResource({ uri: 'nsf://award/1114898/outcomes' }));
await c.close();
```

Omit `versionNegotiation` to get a legacy-era (2025-11-25) client; `c.getNegotiatedProtocolVersion()` shows which one you got.

## HTTP

```bash
MCP_TRANSPORT=http PORT=3917 node build/index.js &
SERVER_PID=$!; sleep 1
curl -s http://127.0.0.1:3917/health        # {"status":"ok","version":"2.0.0"}
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3917/nope                               # 404
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Host: evil.example' http://127.0.0.1:3917/mcp  # 403
# ... run the client below ...
kill $SERVER_PID
```

Kill by PID: `pkill -f "node build/index.js"` would also kill a stdio server a client (e.g. this repo's `.mcp.json`) started.

```js
import {
  Client,
  StreamableHTTPClientTransport
} from '<repo>/node_modules/@modelcontextprotocol/client/dist/index.mjs';
const c = new Client({ name: 'verify-http', version: '1' }); // add versionNegotiation pin for 2026-07-28
await c.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:3917/mcp')));
const res = await c.callTool({
  name: 'search_by_institution',
  arguments: { institutionName: 'University of Arizona', limit: 2 }
});
console.log(
  c.getNegotiatedProtocolVersion(),
  res.structuredContent.totalResults,
  res.content[1].text
);
await c.close();
```

Compare against the raw API with `curl -s -G https://www.research.gov/awardapi-service/v1/awards.json --data-urlencode k=v` to tell server bugs from upstream behaviour.

## Gotchas

- `totalCount` is capped at 10000 (`capped: true`), so a broad filter can look like it didn't narrow. Add a `keyword` (e.g. `wildfire`, ~981 awards) before judging a filter.
- Records are normalized: `estimatedTotalAmt`/`fundsObligatedAmt` are numbers and `activeAwd` is a boolean, while the raw API sends strings. Compare accordingly against curl output.
- `coPDPI` is a list of names (with ` (Former)`) in summaries, but a list of `{ name, email?, former }` objects in full records, `printFields` projections and `get_award_details`. `pi` is objects too.
- Summaries carry only the summary fields (no `abstractText`, `perfLocation`, `cfdaNumber`, ...). To check a filter on another field, ask for `detail: 'full'` or `printFields: 'id,perfLocation'`.
- `cfdaNumber`, `primaryProgram`, `coPDPI` and `fundsObligated` hold several values, so check with "contains", not equality.
- Search `detail: 'full'` records leave out `projectOutComesReport` and the publication fields (`printFields` can still name them).
- `search_by_pi` sends `pdPIName` (plus `piLastName` for a surname alone), never `piFirstName`: upstream `piLastName` is a prefix match.
- `get_award_details` never includes `projectOutComesReport`, and drops `jrnl`/`publicationResearch`/`publicationConference` unless `includePublications: true`. `get_project_outcomes` omits `outcomesReportHtml` unless `includeHtml: true`.
- If you print the raw tool text, don't truncate it before `JSON.parse`, because full records with abstracts are large.
- `LOG_LEVEL=error` hides the server's info/warn logs; tool results are the evidence, not stderr.
- `piFirstName` matching is fuzzy upstream (other people's awards come back), so check a server-side fix against the raw API before calling it a server bug.
- Phrase quoting depends on the field. A quoted value fixes `awardeeName`/`perfLocation`/`fundProgramName`, but returns 0 for `pdPIName`/`coPDPI` and broadens `piLastName`.
- Useful fixtures (still valid): award 2632685 (UNM, PI Tyson Swetnam, full field set, no Co-PIs), 1114898 (has a Project Outcomes Report and four Co-PIs), 9307607 (no report).
