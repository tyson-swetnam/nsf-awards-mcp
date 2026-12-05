/**
 * Streamable HTTP transport tests: health check, routing, Host/Origin
 * validation, and real MCP clients on both protocol eras over HTTP.
 */

import { readFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createHttpApp, httpOptionsFromEnv } from '../../src/http.js';
import { nsfApiClient } from '../../src/client/nsf-api-client.js';
import { normalizeAward } from '../../src/utils/normalize.js';
import type { RawNSFAward } from '../../src/types/nsf-api.types.js';

const ROOT = path.resolve(__dirname, '../..');
const PACKAGE = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
};
const wildfire = JSON.parse(
  readFileSync(path.join(ROOT, 'tests/fixtures/search-wildfire-page.json'), 'utf8')
) as { response: { award: RawNSFAward[]; metadata: { totalCount: number } } };
const wildfireAwards = wildfire.response.award.map((a) => normalizeAward(a));

const LOCALHOST = ['localhost', '127.0.0.1', '[::1]'];

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/**
 * Plain node:http request. fetch (undici) won't send a custom Host header,
 * so the Host check has to be exercised this way.
 */
function rawRequest(
  port: number,
  options: { method: string; path: string; headers?: Record<string, string>; body?: string }
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: { Connection: 'close', ...options.headers },
        agent: false
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

const INITIALIZE = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'raw-http-test', version: '1.0.0' }
  }
});

function mcpPost(port: number, headers: Record<string, string>): Promise<RawResponse> {
  return rawRequest(port, {
    method: 'POST',
    path: '/mcp',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers
    },
    body: INITIALIZE
  });
}

describe('HTTP transport', () => {
  let server: Server;
  let port: number;
  const clients: Client[] = [];

  beforeAll(async () => {
    server = createHttpApp({
      host: '127.0.0.1',
      port: 0,
      allowedHosts: LOCALHOST,
      allowedOrigins: LOCALHOST
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  describe('routes', () => {
    it('GET /health returns ok and the package version', async () => {
      const res = await rawRequest(port, { method: 'GET', path: '/health' });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/json');
      expect(JSON.parse(res.body)).toEqual({ status: 'ok', version: PACKAGE.version });
    });

    it('GET /health ignores the query string', async () => {
      const res = await rawRequest(port, { method: 'GET', path: '/health?probe=1' });
      expect(res.status).toBe(200);
      expect((JSON.parse(res.body) as { status: string }).status).toBe('ok');
    });

    it('rejects non-GET methods on /health with 405', async () => {
      const res = await rawRequest(port, { method: 'POST', path: '/health' });
      expect(res.status).toBe(405);
    });

    it('returns 404 with a pointer to /mcp for unknown paths', async () => {
      const res = await rawRequest(port, { method: 'GET', path: '/nope' });
      expect(res.status).toBe(404);
      expect((JSON.parse(res.body) as { error: string }).error).toContain('/mcp');
    });

    it('does not serve MCP on a path that merely starts with /mcp', async () => {
      const res = await rawRequest(port, { method: 'POST', path: '/mcpx' });
      expect(res.status).toBe(404);
    });
  });

  describe('Host and Origin validation', () => {
    it('accepts an initialize POST from an allowed host with no Origin', async () => {
      const res = await mcpPost(port, { Host: `127.0.0.1:${port}` });
      expect(res.status).toBe(200);
      expect(res.body).toContain('"serverInfo"');
      expect(res.body).toContain(PACKAGE.name);
    });

    it('accepts an allowed localhost Origin', async () => {
      const res = await mcpPost(port, {
        Host: `localhost:${port}`,
        Origin: `http://localhost:5173`
      });
      expect(res.status).toBe(200);
    });

    it('rejects a foreign Host header with 403', async () => {
      const res = await mcpPost(port, { Host: 'evil.example' });
      expect(res.status).toBe(403);
      const body = JSON.parse(res.body) as { error: { code: number; message: string } };
      expect(body.error.code).toBe(-32000);
      expect(body.error.message.length).toBeGreaterThan(0);
    });

    it('rejects a foreign Origin with 403', async () => {
      const res = await mcpPost(port, {
        Host: `127.0.0.1:${port}`,
        Origin: 'https://evil.example'
      });
      expect(res.status).toBe(403);
      expect((JSON.parse(res.body) as { error: { code: number } }).error.code).toBe(-32000);
    });
  });

  describe.each<[string, string, ConstructorParameters<typeof Client>[1]]>([
    ['legacy', '2025-11-25', undefined],
    ['modern', '2026-07-28', { versionNegotiation: { mode: { pin: '2026-07-28' } } }]
  ])('MCP client over HTTP (%s era)', (_era, protocolVersion, clientOptions) => {
    let client: Client;

    beforeAll(async () => {
      client = new Client({ name: 'nsf-awards-http-test', version: '1.0.0' }, clientOptions);
      clients.push(client);
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`))
      );
    });

    it(`negotiates ${protocolVersion} and reports the server version`, () => {
      expect(client.getNegotiatedProtocolVersion()).toBe(protocolVersion);
      expect(client.getServerVersion()).toMatchObject({
        name: PACKAGE.name,
        version: PACKAGE.version
      });
    });

    it('lists the five tools', async () => {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'get_award_details',
        'get_project_outcomes',
        'search_by_institution',
        'search_by_pi',
        'search_nsf_awards'
      ]);
    });

    it('calls search_nsf_awards and gets structuredContent', async () => {
      const spy = jest.spyOn(nsfApiClient, 'searchAwards').mockResolvedValue({
        awards: wildfireAwards,
        totalResults: wildfire.response.metadata.totalCount,
        hasMore: true
      });

      const result = await client.callTool({
        name: 'search_nsf_awards',
        arguments: { keyword: 'wildfire', limit: 3 }
      });

      expect(result.isError).toBeFalsy();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toMatchObject({ keyword: 'wildfire', rpp: 3, offset: 0 });
      const data = result.structuredContent as Record<string, unknown>;
      expect(data).toMatchObject({
        totalResults: 981,
        returned: 3,
        hasMore: true,
        nextOffset: 3,
        capped: false
      });
      expect((data.awards as { id: string }[]).map((a) => a.id)).toEqual([
        '2535052',
        '2623880',
        '2539349'
      ]);
      const content = result.content as { type: string; text: string }[];
      expect(JSON.parse(content[0].text)).toEqual(data);
      expect(content[1].text).toContain('call again with offset=3');
    });

    it('returns a tool error for invalid input over HTTP', async () => {
      const spy = jest.spyOn(nsfApiClient, 'getAward');
      const result = await client.callTool({
        name: 'get_award_details',
        arguments: { awardId: 'not-a-number' }
      });
      expect(result.isError).toBe(true);
      expect((result.content as { text: string }[])[0].text).toContain('Award IDs are numeric');
      expect(spy).not.toHaveBeenCalled();
    });
  });
});

describe('httpOptionsFromEnv', () => {
  it('defaults to loopback on port 3000 with the localhost allow lists', () => {
    expect(httpOptionsFromEnv({})).toEqual({
      host: '127.0.0.1',
      port: 3000,
      allowedHosts: LOCALHOST,
      allowedOrigins: LOCALHOST
    });
  });

  it('reads HOST and PORT', () => {
    const options = httpOptionsFromEnv({ HOST: 'localhost', PORT: '8080' });
    expect(options.host).toBe('localhost');
    expect(options.port).toBe(8080);
    expect(options.allowedHosts).toEqual(LOCALHOST);
  });

  it('treats ::1 as loopback', () => {
    expect(httpOptionsFromEnv({ HOST: '::1' }).allowedHosts).toEqual(LOCALHOST);
  });

  it('disables the Host check when bound to 0.0.0.0 without MCP_ALLOWED_HOSTS', () => {
    const options = httpOptionsFromEnv({ HOST: '0.0.0.0' });
    expect(options.host).toBe('0.0.0.0');
    expect(options.allowedHosts).toEqual([]);
    // Browser origins stay restricted to localhost
    expect(options.allowedOrigins).toEqual(LOCALHOST);
  });

  it('parses explicit comma-separated allow lists, trimming blanks', () => {
    const options = httpOptionsFromEnv({
      HOST: '0.0.0.0',
      MCP_ALLOWED_HOSTS: ' nsf.example.org , api.example.org ,',
      MCP_ALLOWED_ORIGINS: 'app.example.org,,  claude.ai '
    });
    expect(options.allowedHosts).toEqual(['nsf.example.org', 'api.example.org']);
    expect(options.allowedOrigins).toEqual(['app.example.org', 'claude.ai']);
  });

  it('uses explicit MCP_ALLOWED_HOSTS on loopback instead of the defaults', () => {
    expect(httpOptionsFromEnv({ MCP_ALLOWED_HOSTS: 'proxy.local' }).allowedHosts).toEqual([
      'proxy.local'
    ]);
  });

  it('falls back to the localhost lists when the allow-list variables are blank', () => {
    const options = httpOptionsFromEnv({ MCP_ALLOWED_HOSTS: ' , ', MCP_ALLOWED_ORIGINS: '' });
    expect(options.allowedHosts).toEqual(LOCALHOST);
    expect(options.allowedOrigins).toEqual(LOCALHOST);
  });

  it.each(['abc', '0', '-1', '80.5', ''])('falls back to port 3000 for PORT=%p', (value) => {
    expect(httpOptionsFromEnv({ PORT: value }).port).toBe(3000);
  });
});
