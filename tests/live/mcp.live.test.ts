/**
 * Live end-to-end tests: the BUILT server (build/index.js) driven by the MCP
 * client SDK against the real NSF Award API, over stdio on both protocol eras
 * (2025-era initialize and the pinned 2026-07-28 revision) and over
 * Streamable HTTP.
 *
 * Skipped unless NSF_LIVE=1. `npm run test:live` builds first.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { SUMMARY_FIELDS } from '../../src/utils/normalize.js';

const live = process.env.NSF_LIVE === '1' ? describe : describe.skip;

const SERVER_ENTRY = path.resolve(process.cwd(), 'build', 'index.js');
const MODERN = '2026-07-28';
const TOOL_NAMES = [
  'get_award_details',
  'get_project_outcomes',
  'search_by_institution',
  'search_by_pi',
  'search_nsf_awards'
];

type Era = 'legacy' | 'modern';
type CallResult = Awaited<ReturnType<Client['callTool']>>;
type Award = Record<string, unknown>;
interface SearchData {
  awards: Award[];
  totalResults: number;
  offset: number;
  limit: number;
  returned: number;
  hasMore: boolean;
  nextOffset?: number;
  capped: boolean;
  pageSummary: {
    totalEstimatedAmt: number;
    byInstitution: Record<string, number>;
    byProgram: Record<string, number>;
  };
  hint?: string;
}

function childEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  return { ...env, LOG_LEVEL: 'error', ...extra };
}

function newClient(era: Era): Client {
  const info = { name: `nsf-live-${era}`, version: '1.0.0' };
  return era === 'modern'
    ? new Client(info, { versionNegotiation: { mode: { pin: MODERN } } })
    : new Client(info);
}

async function connectStdio(era: Era): Promise<Client> {
  const client = newClient(era);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [SERVER_ENTRY],
      env: childEnv(),
      stderr: 'ignore'
    })
  );
  return client;
}

/** Text of the nth content item */
function textAt(result: CallResult, index: number): string {
  const item = (result.content as Array<{ type: string; text?: string }>)[index];
  expect(item?.type).toBe('text');
  return item.text ?? '';
}

/** Call a tool that must succeed; returns its structuredContent */
async function callOk<T = Record<string, unknown>>(
  client: Client,
  name: string,
  args: Record<string, unknown>
): Promise<{ data: T; result: CallResult }> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new Error(`${name} failed: ${textAt(result, 0)}`);
  }
  expect(result.structuredContent).toBeDefined();
  // Text-only clients get the same data as JSON
  expect(JSON.parse(textAt(result, 0))).toEqual(result.structuredContent);
  return { data: result.structuredContent as T, result };
}

/**
 * Call a tool that must fail. Invalid arguments may be rejected by the
 * protocol layer (a thrown InvalidParams error) or returned as isError.
 */
async function expectToolError(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  pattern: RegExp
): Promise<string> {
  let message: string;
  try {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    message = textAt(result, 0);
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toMatch(pattern);
  return message;
}

const nameWords = (name: unknown): string[] =>
  String(name)
    .toLowerCase()
    .replace(/\(former\)/g, '')
    .split(/\s+/)
    .filter(Boolean);

const isTyson = (name: unknown): boolean => {
  const words = nameWords(name);
  return words.includes('tyson') && words.includes('swetnam');
};

/** Summary coPDPI entries are strings; full records carry person objects */
const coPINames = (award: Award): unknown[] =>
  ((award.coPDPI as unknown[] | undefined) ?? []).map((p) =>
    typeof p === 'string' ? p : (p as { name: string }).name
  );

const utc = (date: unknown): number => {
  const [month, day, year] = String(date).split('/').map(Number);
  return Date.UTC(year, month - 1, day);
};

const summaryFields = new Set<string>(SUMMARY_FIELDS);

/** The full tool contract, run once per stdio era */
function describeTools(era: Era): void {
  describe(`stdio, ${era} era`, () => {
    let client: Client;

    beforeAll(async () => {
      client = await connectStdio(era);
    });

    afterAll(async () => {
      await client?.close();
    });

    it('negotiates the expected protocol era', () => {
      expect(client.getProtocolEra()).toBe(era);
      if (era === 'modern') {
        expect(client.getNegotiatedProtocolVersion()).toBe(MODERN);
      } else {
        expect(client.getNegotiatedProtocolVersion()).not.toBe(MODERN);
      }
    });

    it('lists the 5 read-only tools, each with an output schema', async () => {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
      for (const tool of tools) {
        expect(tool.outputSchema).toEqual(expect.objectContaining({ type: 'object' }));
        expect(tool.inputSchema).toEqual(expect.objectContaining({ type: 'object' }));
        expect(tool.annotations?.readOnlyHint).toBe(true);
        expect(tool.annotations?.destructiveHint).toBe(false);
      }
    });

    describe('search_nsf_awards', () => {
      it('returns compact summaries with paging metadata and a paging hint', async () => {
        const { data, result } = await callOk<SearchData>(client, 'search_nsf_awards', {
          keyword: 'wildfire',
          limit: 5
        });
        expect(data.awards).toHaveLength(5);
        expect(data).toEqual(
          expect.objectContaining({
            offset: 0,
            limit: 5,
            returned: 5,
            hasMore: true,
            nextOffset: 5,
            capped: false
          })
        );
        expect(data.totalResults).toBeGreaterThan(200);
        expect(data.totalResults).toBeLessThan(10000);
        for (const award of data.awards) {
          expect(Object.keys(award).filter((k) => !summaryFields.has(k))).toEqual([]);
          expect(award).not.toHaveProperty('abstractText');
          expect(typeof award.id).toBe('string');
          expect(typeof award.estimatedTotalAmt).toBe('number');
        }
        const sum = data.awards.reduce((s, a) => s + ((a.estimatedTotalAmt as number) ?? 0), 0);
        expect(data.pageSummary.totalEstimatedAmt).toBe(sum);
        expect(Object.values(data.pageSummary.byInstitution).reduce((s, n) => s + n, 0)).toBe(5);
        expect(textAt(result, 1)).toBe(
          `Showing 5 of ${data.totalResults} matching awards (offset 0). More results are available: call again with offset=5.`
        );
        // Also in the data, for clients that forward only the first block
        expect(data.hint).toBe(textAt(result, 1));
      });

      it('detail "full" returns complete records with abstracts', async () => {
        const { data } = await callOk<SearchData>(client, 'search_nsf_awards', {
          keyword: 'wildfire',
          limit: 2,
          detail: 'full'
        });
        expect(data.awards).toHaveLength(2);
        for (const award of data.awards) {
          expect(String(award.abstractText).length).toBeGreaterThan(100);
          expect(award).toHaveProperty('awardeeAddress');
          for (const field of ['projectOutComesReport', 'jrnl', 'publicationResearch']) {
            expect(award).not.toHaveProperty(field);
          }
        }
      });

      it('rejects a keyword with two quoted phrases before calling the API', async () => {
        await expectToolError(
          client,
          'search_nsf_awards',
          { keyword: '"wildfire smoke" "air quality"' },
          /only one quoted phrase/
        );
      });

      it('printFields projects records onto the requested fields', async () => {
        const { data } = await callOk<SearchData>(client, 'search_nsf_awards', {
          keyword: 'wildfire',
          limit: 3,
          printFields: 'id, title,estimatedTotalAmt,abstractText'
        });
        expect(data.awards).toHaveLength(3);
        for (const award of data.awards) {
          expect(Object.keys(award).sort()).toEqual(
            ['abstractText', 'estimatedTotalAmt', 'id', 'title'].filter((k) => k in award)
          );
          expect(award).toHaveProperty('id');
          expect(award).toHaveProperty('abstractText');
          expect(award).not.toHaveProperty('pdPIName');
        }
      });

      it('maps tool date names and status to API filters', async () => {
        const { data } = await callOk<SearchData>(client, 'search_nsf_awards', {
          keyword: 'wildfire',
          startDateFrom: '2020-01-01',
          startDateTo: '12/31/2020',
          status: 'expired',
          limit: 25
        });
        expect(data.returned).toBeGreaterThan(0);
        for (const award of data.awards) {
          expect(utc(award.startDate)).toBeGreaterThanOrEqual(Date.UTC(2020, 0, 1));
          expect(utc(award.startDate)).toBeLessThanOrEqual(Date.UTC(2020, 11, 31));
          expect(award.activeAwd).toBe(false);
        }
      });

      it('matches awardeeName as a phrase', async () => {
        const { data } = await callOk<SearchData>(client, 'search_nsf_awards', {
          awardeeName: 'University of Arizona',
          estimatedTotalAmtFrom: 1000000,
          limit: 10
        });
        expect(data.returned).toBe(10);
        for (const award of data.awards) {
          expect(award.awardeeName).toBe('University of Arizona');
          expect(award.estimatedTotalAmt as number).toBeGreaterThanOrEqual(1000000);
        }
      });

      it('marks a count at the 10000 cap in the result and the paging hint', async () => {
        const { data, result } = await callOk<SearchData>(client, 'search_nsf_awards', {
          keyword: 'climate',
          limit: 1
        });
        expect(data.totalResults).toBe(10000);
        expect(data.capped).toBe(true);
        expect(data.hasMore).toBe(true);
        const hint = textAt(result, 1);
        expect(hint).toMatch(/^Showing 1 of 10000\+ matching awards \(offset 0\)\./);
        expect(hint).toMatch(/call again with offset=1\./);
        expect(hint).toMatch(/caps counts and paging at 10,000/);
      });

      // offset 9990 is valid input (offset max 9999), but the API answers
      // offset + rpp > 10000 with a FATAL AwardAPI-004 notice and no records.
      // The client shortens the page to end at record 10000.
      it('a page crossing the 10000 cap returns the last records or an error', async () => {
        const result = await client.callTool({
          name: 'search_nsf_awards',
          arguments: { keyword: 'climate', offset: 9990, limit: 25 }
        });
        if (result.isError) {
          expect(textAt(result, 0)).toMatch(/AwardAPI-004|10,?000/);
          return;
        }
        const data = result.structuredContent as SearchData;
        expect(data.returned).toBe(10);
        expect(data.capped).toBe(true);
      });
    });

    describe('search_by_institution', () => {
      it('lists awards made to exactly that institution', async () => {
        const { data } = await callOk<SearchData>(client, 'search_by_institution', {
          institutionName: 'University of New Mexico',
          stateCode: 'NM',
          limit: 5
        });
        expect(data.returned).toBe(5);
        for (const award of data.awards) {
          expect(award.awardeeName).toBe('University of New Mexico');
          expect(award.awardeeStateCode).toBe('NM');
        }
        expect(data.pageSummary.byInstitution).toEqual({ 'University of New Mexico': 5 });
      });
    });

    describe('search_by_pi', () => {
      it('lists awards led by the PI', async () => {
        const { data } = await callOk<SearchData>(client, 'search_by_pi', {
          firstName: 'Tyson',
          lastName: 'Swetnam',
          limit: 10
        });
        expect(data.returned).toBeGreaterThanOrEqual(3);
        for (const award of data.awards) {
          expect(isTyson(award.pdPIName)).toBe(true);
        }
      });

      it('does not return PIs whose surname only starts with the last name', async () => {
        const { data } = await callOk<SearchData>(client, 'search_by_pi', {
          firstName: 'Christopher',
          lastName: 'Roos'
        });
        expect(data.returned).toBeGreaterThan(0);
        for (const award of data.awards) {
          const w = String(award.pdPIName).toLowerCase().split(/\s+/);
          expect(w).toContain('roos');
          expect(w).toContain('christopher');
        }
      });

      it('includeCoPIs adds Co-PI awards, all naming the person, and pages locally', async () => {
        const args = { firstName: 'Tyson', lastName: 'Swetnam', includeCoPIs: true };
        const piOnly = await callOk<SearchData>(client, 'search_by_pi', {
          ...args,
          includeCoPIs: false
        });
        const { data: all } = await callOk<SearchData>(client, 'search_by_pi', {
          ...args,
          limit: 10
        });

        expect(all.returned).toBeGreaterThanOrEqual(4);
        expect(all.totalResults).toBeGreaterThan(piOnly.data.totalResults);
        for (const award of all.awards) {
          expect(isTyson(award.pdPIName) || coPINames(award).some(isTyson)).toBe(true);
        }
        // Newest first
        const starts = all.awards.map((a) => utc(a.startDate));
        expect([...starts].sort((a, b) => b - a)).toEqual(starts);

        const { data: page1 } = await callOk<SearchData>(client, 'search_by_pi', {
          ...args,
          offset: 0,
          limit: 5
        });
        const { data: page2 } = await callOk<SearchData>(client, 'search_by_pi', {
          ...args,
          offset: 5,
          limit: 5
        });
        expect(page1.hasMore).toBe(all.totalResults > 5);
        expect(page2.awards.length).toBeGreaterThan(0);
        expect([...page1.awards, ...page2.awards].map((a) => a.id)).toEqual(
          all.awards.map((a) => a.id)
        );
      });
    });

    describe('get_award_details', () => {
      it('returns the full record with the abstract and without the report or publications', async () => {
        const { data } = await callOk<{ award: Award }>(client, 'get_award_details', {
          awardId: '2632685'
        });
        expect(data.award.id).toBe('2632685');
        expect(isTyson(data.award.pdPIName)).toBe(true);
        expect(data.award.awardeeName).toBe('University of New Mexico');
        expect(String(data.award.abstractText).length).toBeGreaterThan(200);
        expect(typeof data.award.estimatedTotalAmt).toBe('number');
        expect(data.award).not.toHaveProperty('projectOutComesReport');
        expect(data.award).not.toHaveProperty('jrnl');
      });

      it('includeAbstract false drops the abstract', async () => {
        const { data } = await callOk<{ award: Award }>(client, 'get_award_details', {
          awardId: '2632685',
          includeAbstract: false
        });
        expect(data.award.id).toBe('2632685');
        expect(data.award).not.toHaveProperty('abstractText');
      });

      it('includePublications adds the publication lists', async () => {
        const without = await callOk<{ award: Award }>(client, 'get_award_details', {
          awardId: '1114898'
        });
        const withPubs = await callOk<{ award: Award }>(client, 'get_award_details', {
          awardId: '1114898',
          includePublications: true
        });
        expect(without.data.award).not.toHaveProperty('jrnl');
        expect(without.data.award).not.toHaveProperty('publicationResearch');
        expect(without.data.award.hasOutcomesReport).toBe(true);
        expect(without.data.award).not.toHaveProperty('projectOutComesReport');
        expect(Array.isArray(withPubs.data.award.jrnl)).toBe(true);
        expect((withPubs.data.award.jrnl as unknown[]).length).toBeGreaterThan(0);
        expect(withPubs.data.award).not.toHaveProperty('projectOutComesReport');
      });
    });

    describe('get_project_outcomes', () => {
      it('returns the report as plain text', async () => {
        const { data } = await callOk<Record<string, string>>(client, 'get_project_outcomes', {
          awardId: '1114898'
        });
        expect(data.awardId).toBe('1114898');
        expect(data.outcomesReport.length).toBeGreaterThan(200);
        expect(data.outcomesReport).not.toMatch(/<\/?(p|br|div|span)\b/i);
        expect(data).not.toHaveProperty('outcomesReportHtml');
      });

      it('includeHtml adds the report HTML', async () => {
        const { data } = await callOk<Record<string, string>>(client, 'get_project_outcomes', {
          awardId: '1114898',
          includeHtml: true
        });
        expect(data.outcomesReportHtml).toMatch(/<[a-z]/i);
      });
    });

    describe('errors', () => {
      it('reports an award without an outcomes report', async () => {
        await expectToolError(
          client,
          'get_project_outcomes',
          { awardId: '9307607' },
          /No Project Outcomes Report for award 9307607/
        );
      });

      it('reports an unknown award', async () => {
        await expectToolError(
          client,
          'get_award_details',
          { awardId: '0000000' },
          /No NSF award found with ID 0000000/
        );
      });

      it('rejects a non-numeric award id', async () => {
        await expectToolError(
          client,
          'get_award_details',
          { awardId: 'abc' },
          /awardId: Award IDs are numeric/
        );
      });

      it('rejects an invalid date', async () => {
        await expectToolError(
          client,
          'search_nsf_awards',
          { keyword: 'wildfire', startDateFrom: 'yesterday' },
          /startDateFrom: Invalid date/
        );
      });

      it('rejects a reversed date range', async () => {
        await expectToolError(
          client,
          'search_nsf_awards',
          { keyword: 'wildfire', startDateFrom: '12/31/2024', startDateTo: '01/01/2020' },
          /startDateFrom \(12\/31\/2024\) is after startDateTo \(01\/01\/2020\)/
        );
      });

      it('rejects limit 0', async () => {
        await expectToolError(
          client,
          'search_nsf_awards',
          { keyword: 'wildfire', limit: 0 },
          /limit: Too small/
        );
      });

      it('rejects search_by_pi without lastName', async () => {
        await expectToolError(client, 'search_by_pi', {}, /lastName: Invalid input/);
      });

      it('refuses a Co-PI merge that is too broad', async () => {
        await expectToolError(
          client,
          'search_by_pi',
          { lastName: 'Smith', includeCoPIs: true },
          /more than the 250 that can be merged/
        );
      });
    });

    describe('resources', () => {
      it('reads nsf://award/{id} as JSON', async () => {
        const { contents } = await client.readResource({ uri: 'nsf://award/2632685' });
        expect(contents).toHaveLength(1);
        expect(contents[0].mimeType).toBe('application/json');
        const record = JSON.parse((contents[0] as { text: string }).text) as Award;
        expect(record.id).toBe('2632685');
        expect(String(record.abstractText).length).toBeGreaterThan(200);
        expect(record).not.toHaveProperty('projectOutComesReport');
      });

      it('reads nsf://award/{id}/outcomes as text', async () => {
        const { contents } = await client.readResource({ uri: 'nsf://award/1114898/outcomes' });
        expect(contents[0].mimeType).toBe('text/plain');
        expect((contents[0] as { text: string }).text.length).toBeGreaterThan(200);
      });

      it('rejects an unknown award', async () => {
        await expect(client.readResource({ uri: 'nsf://award/0000000' })).rejects.toThrow(
          /No NSF award with ID 0000000/
        );
      });
    });
  });
}

live('NSF Awards MCP server (live, built)', () => {
  beforeAll(() => {
    if (!existsSync(SERVER_ENTRY)) {
      throw new Error(`${SERVER_ENTRY} not found: run npm run build first`);
    }
  });

  describeTools('legacy');
  describeTools('modern');

  describe('Streamable HTTP', () => {
    let child: ChildProcess;
    let baseUrl: string;
    let stderr = '';
    const clients: Client[] = [];

    async function freePort(): Promise<number> {
      const server = createNetServer();
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;
      server.close();
      await once(server, 'close');
      return port;
    }

    async function connectHttp(era: Era): Promise<Client> {
      const client = newClient(era);
      await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`)));
      clients.push(client);
      return client;
    }

    beforeAll(async () => {
      const port = await freePort();
      baseUrl = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, [SERVER_ENTRY], {
        env: childEnv({ MCP_TRANSPORT: 'http', HOST: '127.0.0.1', PORT: String(port) }),
        stdio: ['ignore', 'ignore', 'pipe']
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      const deadline = Date.now() + 20000;
      for (;;) {
        try {
          const res = await fetch(`${baseUrl}/health`);
          if (res.ok) {
            break;
          }
        } catch {
          // not listening yet
        }
        if (Date.now() > deadline || child.exitCode !== null) {
          throw new Error(`HTTP server did not become healthy: ${stderr}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    });

    afterAll(async () => {
      await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
      if (child && child.exitCode === null) {
        const exited = once(child, 'exit');
        child.kill('SIGTERM');
        await exited;
      }
    });

    it('serves /health with the version and 404s other paths', async () => {
      const health = await fetch(`${baseUrl}/health`);
      expect(health.status).toBe(200);
      const { version } = JSON.parse(
        readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
      ) as { version: string };
      expect(await health.json()).toEqual({ status: 'ok', version });
      const missing = await fetch(`${baseUrl}/nope`);
      expect(missing.status).toBe(404);
    });

    it.each(['legacy', 'modern'] as const)('serves tools and resources (%s era)', async (era) => {
      const client = await connectHttp(era);
      expect(client.getProtocolEra()).toBe(era);

      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);

      const { data, result } = await callOk<SearchData>(client, 'search_nsf_awards', {
        keyword: 'wildfire',
        limit: 3
      });
      expect(data.returned).toBe(3);
      expect(data.awards.every((a) => !('abstractText' in a))).toBe(true);
      expect(textAt(result, 1)).toMatch(/^Showing 3 of \d+ matching awards \(offset 0\)/);

      const detail = await callOk<{ award: Award }>(client, 'get_award_details', {
        awardId: '2632685'
      });
      expect(detail.data.award.id).toBe('2632685');

      await expectToolError(
        client,
        'get_award_details',
        { awardId: '0000000' },
        /No NSF award found/
      );

      const { contents } = await client.readResource({ uri: 'nsf://award/1114898/outcomes' });
      expect((contents[0] as { text: string }).text.length).toBeGreaterThan(200);
    });
  });
});
