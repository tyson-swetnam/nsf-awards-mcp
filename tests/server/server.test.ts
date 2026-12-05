/**
 * In-process MCP protocol tests: a real Client talks to createServer() over an
 * in-memory transport, on both protocol eras. The NSF API client is stubbed
 * with jest.spyOn using normalized real fixtures.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import {
  createServer,
  pagingHint,
  SERVER_INSTRUCTIONS,
  toCallToolResult
} from '../../src/server.js';
import { assertNoServiceError, nsfApiClient } from '../../src/client/nsf-api-client.js';
import { normalizeAward } from '../../src/utils/normalize.js';
import { htmlToText } from '../../src/utils/html-utils.js';
import type {
  NSFAward,
  NSFProjectOutcome,
  NSFSearchResponse,
  RawNSFAward
} from '../../src/types/nsf-api.types.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function readJson<T>(relative: string): T {
  return JSON.parse(readFileSync(path.resolve(__dirname, relative), 'utf8')) as T;
}

interface Fixture {
  response: { award: RawNSFAward[]; metadata?: { totalCount: number } };
}

const PACKAGE = readJson<{ name: string; version: string }>('../../package.json');

const award1114898Raw = readJson<Fixture>('../fixtures/award-1114898.json').response.award[0];
const award1114898 = normalizeAward(award1114898Raw);
const formerCoPIAward = normalizeAward(
  readJson<Fixture>('../fixtures/award-former-copi.json').response.award[0]
);
const wildfireFixture = readJson<Fixture>('../fixtures/search-wildfire-page.json');
const wildfireAwards = wildfireFixture.response.award.map((a) => normalizeAward(a));
const wildfireTotal = wildfireFixture.response.metadata?.totalCount ?? 0;

const outcomesHtml = award1114898Raw.projectOutComesReport as string;
const outcomes1114898: NSFProjectOutcome = {
  awardId: award1114898.id,
  title: award1114898.title,
  pdPIName: award1114898.pdPIName,
  awardeeName: award1114898.awardeeName,
  startDate: award1114898.startDate,
  expDate: award1114898.expDate,
  outcomesReport: htmlToText(outcomesHtml),
  outcomesReportHtml: outcomesHtml
};

/** The real error the client raises for the API's AwardAPI-002 notification */
function invalidParameterError(): Error {
  try {
    assertNoServiceError(readJson<NSFSearchResponse>('../fixtures/invalid-parameter.json'));
  } catch (error) {
    return error as Error;
  }
  throw new Error('invalid-parameter fixture did not produce an error');
}

const TOOL_NAMES = [
  'get_award_details',
  'get_project_outcomes',
  'search_by_institution',
  'search_by_pi',
  'search_nsf_awards'
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Era = 'legacy' | 'modern';

interface Connection {
  client: Client;
  close: () => Promise<void>;
}

const CLIENT_INFO = { name: 'nsf-awards-test', version: '1.0.0' };

async function connect(era: Era): Promise<Connection> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  if (era === 'legacy') {
    const server = createServer();
    await server.connect(serverSide);
    const client = new Client(CLIENT_INFO);
    await client.connect(clientSide);
    return {
      client,
      close: async () => {
        await client.close();
        await server.close();
      }
    };
  }
  const handle = serveStdio(() => createServer(), { transport: serverSide });
  const client = new Client(CLIENT_INFO, {
    versionNegotiation: { mode: { pin: '2026-07-28' } }
  });
  await client.connect(clientSide);
  return {
    client,
    close: async () => {
      await client.close();
      await handle.close();
    }
  };
}

interface TextBlock {
  type: string;
  text: string;
}

function textBlocks(result: { content?: unknown }): TextBlock[] {
  return (result.content ?? []) as TextBlock[];
}

/** Result of a tool call that must have succeeded */
function expectSuccess(result: {
  content?: unknown;
  structuredContent?: unknown;
  isError?: boolean;
}): Record<string, unknown> {
  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toBeDefined();
  const blocks = textBlocks(result);
  expect(blocks[0].type).toBe('text');
  expect(JSON.parse(blocks[0].text)).toEqual(result.structuredContent);
  return result.structuredContent as Record<string, unknown>;
}

/** Text of a tool call that must have failed with a tool-level error */
function expectToolError(result: { content?: unknown; isError?: boolean }): string {
  expect(result.isError).toBe(true);
  const blocks = textBlocks(result);
  expect(blocks).toHaveLength(1);
  return blocks[0].text;
}

/** Copies of the wildfire page with distinct ids, to fill a page */
function manyAwards(count: number): NSFAward[] {
  return Array.from({ length: count }, (_, i) => ({
    ...wildfireAwards[i % wildfireAwards.length],
    id: String(3000000 + i)
  }));
}

afterEach(() => {
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('pagingHint', () => {
  it('reports the count and the next offset when more results exist', () => {
    expect(
      pagingHint({
        returned: 3,
        totalResults: 981,
        offset: 0,
        hasMore: true,
        nextOffset: 3,
        capped: false
      })
    ).toBe(
      'Showing 3 of 981 matching awards (offset 0). More results are available: call again with offset=3.'
    );
  });

  it('omits the paging sentence on the last page', () => {
    expect(
      pagingHint({ returned: 6, totalResults: 31, offset: 25, hasMore: false, capped: false })
    ).toBe('Showing 6 of 31 matching awards (offset 25).');
  });

  it('omits the paging sentence when hasMore is true but nextOffset is missing', () => {
    expect(
      pagingHint({ returned: 2, totalResults: 40, offset: 0, hasMore: true, capped: false })
    ).toBe('Showing 2 of 40 matching awards (offset 0).');
  });

  it('shows 10000+ and the cap sentence when the count is capped', () => {
    expect(
      pagingHint({
        returned: 25,
        totalResults: 10000,
        offset: 50,
        hasMore: true,
        nextOffset: 75,
        capped: true
      })
    ).toBe(
      'Showing 25 of 10000+ matching awards (offset 50). More results are available: call again with offset=75.' +
        ' The NSF API caps counts and paging at 10,000; narrow the search to reach the rest.'
    );
  });
});

describe('toCallToolResult', () => {
  it('returns structured content plus a JSON text copy for non-search data', () => {
    const data = { award: { id: '1114898', title: 'T' } };
    const result = toCallToolResult(data);
    expect(result.structuredContent).toBe(data);
    expect(result.isError).toBeUndefined();
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(data) }]);
  });

  it('appends the paging hint for search results', () => {
    const data = {
      awards: [{ id: '1' }],
      totalResults: 10,
      offset: 0,
      limit: 1,
      returned: 1,
      hasMore: true,
      nextOffset: 1,
      capped: false
    };
    const result = toCallToolResult(data);
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify(data) },
      {
        type: 'text',
        text: 'Showing 1 of 10 matching awards (offset 0). More results are available: call again with offset=1.'
      }
    ]);
  });

  it('does not add a hint when awards is present but totalResults is not a number', () => {
    const result = toCallToolResult({ awards: [], totalResults: '3' });
    expect(result.content).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Protocol, on both eras
// ---------------------------------------------------------------------------

describe.each<[Era, string]>([
  ['legacy', '2025-11-25'],
  ['modern', '2026-07-28']
])('MCP protocol (%s era)', (era, protocolVersion) => {
  let conn: Connection;
  let client: Client;

  beforeEach(async () => {
    conn = await connect(era);
    client = conn.client;
  });

  afterEach(async () => {
    await conn.close();
  });

  describe('handshake', () => {
    it(`negotiates protocol ${protocolVersion}`, () => {
      expect(client.getNegotiatedProtocolVersion()).toBe(protocolVersion);
    });

    it('reports server info from package.json and the instructions', () => {
      const info = client.getServerVersion();
      expect(info?.name).toBe(PACKAGE.name);
      expect(info?.version).toBe(PACKAGE.version);
      expect(info?.title).toBe('NSF Awards');
      const instructions = client.getInstructions();
      expect(instructions).toBe(SERVER_INSTRUCTIONS);
      expect(instructions).toContain('10,000');
    });
  });

  describe('tools/list', () => {
    it('lists exactly the five tools with schemas and read-only annotations', async () => {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
      for (const tool of tools) {
        expect(typeof tool.title).toBe('string');
        expect(tool.title?.length).toBeGreaterThan(0);
        expect(tool.description?.length).toBeGreaterThan(20);
        expect(tool.inputSchema.type).toBe('object');
        expect(tool.outputSchema?.type).toBe('object');
        expect(tool.annotations).toMatchObject({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true
        });
      }
    });

    it('describes search_nsf_awards inputs without the removed agency filter', async () => {
      const { tools } = await client.listTools();
      const search = tools.find((t) => t.name === 'search_nsf_awards');
      const properties = search?.inputSchema.properties ?? {};
      expect(Object.keys(properties)).toEqual(
        expect.arrayContaining(['keyword', 'startDateFrom', 'offset', 'limit', 'status'])
      );
      expect(properties).not.toHaveProperty('agency');
      expect(search?.outputSchema?.properties).toHaveProperty('awards');
    });

    it('requires lastName for search_by_pi and awardId for the lookups', async () => {
      const { tools } = await client.listTools();
      const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
      expect(byName.search_by_pi.inputSchema.required).toContain('lastName');
      expect(byName.search_by_institution.inputSchema.required).toContain('institutionName');
      expect(byName.get_award_details.inputSchema.required).toContain('awardId');
      expect(byName.get_project_outcomes.inputSchema.required).toContain('awardId');
    });
  });

  describe('tools/call success', () => {
    it('search_nsf_awards returns summaries, structuredContent and a paging hint', async () => {
      const spy = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: wildfireAwards, totalResults: wildfireTotal, hasMore: true });

      const result = await client.callTool({
        name: 'search_nsf_awards',
        arguments: { keyword: 'wildfire', startDateFrom: '2026-01-01', limit: 3 }
      });

      const data = expectSuccess(result);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toMatchObject({
        keyword: 'wildfire',
        startDateStart: '2026-01-01',
        offset: 0,
        rpp: 3
      });
      expect(data).toMatchObject({
        totalResults: 981,
        offset: 0,
        limit: 3,
        returned: 3,
        hasMore: true,
        nextOffset: 3,
        capped: false
      });
      const awards = data.awards as Record<string, unknown>[];
      expect(awards.map((a) => a.id)).toEqual(['2535052', '2623880', '2539349']);
      // Summary records: numbers for amounts, no abstract
      expect(awards[0].estimatedTotalAmt).toBe(1113000);
      expect(awards[0]).not.toHaveProperty('abstractText');
      expect(data.pageSummary).toMatchObject({
        totalEstimatedAmt: 1113000 + 206823 + 888026,
        byInstitution: {
          'University of Montana': 1,
          'University of Wyoming': 1,
          'Boise State University': 1
        }
      });

      const blocks = textBlocks(result);
      expect(blocks).toHaveLength(2);
      expect(blocks[1].text).toBe(
        'Showing 3 of 981 matching awards (offset 0). More results are available: call again with offset=3.'
      );
    });

    it('search_nsf_awards reports 10000+ and the cap when the count is capped', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: wildfireAwards, totalResults: 10000, hasMore: true });

      const result = await client.callTool({
        name: 'search_nsf_awards',
        arguments: { keyword: 'science', limit: 3 }
      });

      const data = expectSuccess(result);
      expect(data.capped).toBe(true);
      expect(data.nextOffset).toBe(3);
      const hint = textBlocks(result)[1].text;
      expect(hint).toContain('Showing 3 of 10000+ matching awards (offset 0).');
      expect(hint).toContain('call again with offset=3');
      expect(hint).toContain(
        'The NSF API caps counts and paging at 10,000; narrow the search to reach the rest.'
      );
    });

    it('search_nsf_awards stops paging at the 10,000-record cap', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: manyAwards(25), totalResults: 10000, hasMore: true });

      const result = await client.callTool({
        name: 'search_nsf_awards',
        arguments: { keyword: 'science', offset: 9975 }
      });

      const data = expectSuccess(result);
      expect(data.hasMore).toBe(false);
      expect(data).not.toHaveProperty('nextOffset');
      const hint = textBlocks(result)[1].text;
      expect(hint).toContain('Showing 25 of 10000+ matching awards (offset 9975).');
      expect(hint).not.toContain('call again');
    });

    it('search_nsf_awards honours detail "full" and printFields', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: [award1114898], totalResults: 1, hasMore: false });

      const full = expectSuccess(
        await client.callTool({
          name: 'search_nsf_awards',
          arguments: { id: '1114898', detail: 'full' }
        })
      );
      const fullAward = (full.awards as Record<string, unknown>[])[0];
      expect(fullAward.abstractText).toBe(award1114898.abstractText);
      expect(fullAward.piMiddleInitial).toBe('W');

      const picked = expectSuccess(
        await client.callTool({
          name: 'search_nsf_awards',
          arguments: { id: '1114898', printFields: 'id, estimatedTotalAmt' }
        })
      );
      expect(picked.awards).toEqual([{ id: '1114898', estimatedTotalAmt: 1498027 }]);
    });

    it('search_by_institution maps the institution to awardeeName', async () => {
      const spy = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: [award1114898], totalResults: 1, hasMore: false });

      const result = await client.callTool({
        name: 'search_by_institution',
        arguments: { institutionName: 'University of Arizona', stateCode: 'AZ', status: 'expired' }
      });

      const data = expectSuccess(result);
      expect(spy.mock.calls[0][0]).toMatchObject({
        awardeeName: 'University of Arizona',
        awardeeStateCode: 'AZ',
        ExpiredAwards: true,
        offset: 0,
        rpp: 25
      });
      expect(data).toMatchObject({ totalResults: 1, returned: 1, hasMore: false });
      expect((data.awards as Record<string, unknown>[])[0]).toMatchObject({
        id: '1114898',
        awardeeName: 'University of Arizona',
        hasOutcomesReport: true
      });
      expect(textBlocks(result)[1].text).toBe('Showing 1 of 1 matching awards (offset 0).');
    });

    it('search_by_pi searches the PI name with one API call by default', async () => {
      const spy = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: [award1114898], totalResults: 1, hasMore: false });
      const allPages = jest.spyOn(nsfApiClient, 'searchAllPages');

      const data = expectSuccess(
        await client.callTool({
          name: 'search_by_pi',
          arguments: { lastName: 'Swetnam', firstName: 'Thomas' }
        })
      );

      expect(allPages).not.toHaveBeenCalled();
      expect(spy.mock.calls[0][0]).toMatchObject({
        piLastName: 'Swetnam',
        piFirstName: 'Thomas',
        offset: 0,
        rpp: 25
      });
      expect((data.awards as Record<string, unknown>[])[0].pdPIName).toBe('Thomas W Swetnam');
    });

    it('search_by_pi with includeCoPIs merges both searches and keeps only the person', async () => {
      const allPages = jest
        .spyOn(nsfApiClient, 'searchAllPages')
        .mockImplementation(async (params) =>
          params.coPDPI ? [formerCoPIAward, award1114898] : [...wildfireAwards]
        );
      const search = jest.spyOn(nsfApiClient, 'searchAwards');

      const result = await client.callTool({
        name: 'search_by_pi',
        arguments: { lastName: 'Sun', firstName: 'Mingxuan', includeCoPIs: true }
      });

      const data = expectSuccess(result);
      expect(search).not.toHaveBeenCalled();
      expect(allPages).toHaveBeenCalledTimes(2);
      const params = allPages.mock.calls.map((c) => c[0]);
      expect(params).toContainEqual(
        expect.objectContaining({ piFirstName: 'Mingxuan', piLastName: 'Sun' })
      );
      expect(params).toContainEqual(expect.objectContaining({ coPDPI: 'Mingxuan Sun' }));
      expect(data).toMatchObject({ totalResults: 1, returned: 1, hasMore: false });
      const awards = data.awards as Record<string, unknown>[];
      expect(awards.map((a) => a.id)).toEqual(['2535322']);
      expect(awards[0].coPDPI).toContain('Mingxuan Sun (Former)');
    });

    it('get_award_details returns the record without the report or publications', async () => {
      const spy = jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue(award1114898);

      const result = await client.callTool({
        name: 'get_award_details',
        arguments: { awardId: '1114898' }
      });

      const data = expectSuccess(result);
      expect(spy).toHaveBeenCalledWith('1114898', expect.anything());
      const award = data.award as Record<string, unknown>;
      expect(award.id).toBe('1114898');
      expect(award.estimatedTotalAmt).toBe(1498027);
      expect(award.abstractText).toBe(award1114898.abstractText);
      expect(award.hasOutcomesReport).toBe(true);
      expect(award).not.toHaveProperty('projectOutComesReport');
      expect(award).not.toHaveProperty('jrnl');
      expect(award.coPDPI).toContainEqual({
        name: 'Robert Keane',
        email: 'rkeane@fs.fed.us',
        former: false
      });
      // Not a search result, so no paging hint
      expect(textBlocks(result)).toHaveLength(1);
    });

    it('get_award_details includes publications and drops the abstract on request', async () => {
      jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue(award1114898);

      const data = expectSuccess(
        await client.callTool({
          name: 'get_award_details',
          arguments: { awardId: '1114898', includeAbstract: false, includePublications: true }
        })
      );

      const award = data.award as Record<string, unknown>;
      expect(award).not.toHaveProperty('abstractText');
      expect(award.jrnl).toEqual(award1114898.jrnl);
      expect(award).not.toHaveProperty('projectOutComesReport');
    });

    it('get_project_outcomes returns the plain-text report', async () => {
      const spy = jest.spyOn(nsfApiClient, 'getProjectOutcomes').mockResolvedValue(outcomes1114898);

      const result = await client.callTool({
        name: 'get_project_outcomes',
        arguments: { awardId: '1114898' }
      });

      const data = expectSuccess(result);
      expect(spy).toHaveBeenCalledWith('1114898', expect.anything());
      expect(data).toMatchObject({
        awardId: '1114898',
        pdPIName: 'Thomas W Swetnam',
        outcomesReport: outcomes1114898.outcomesReport
      });
      expect(data.outcomesReport).toContain('In the past half');
      expect(data.outcomesReport).not.toMatch(/<div|<p>/);
      expect(data).not.toHaveProperty('outcomesReportHtml');
      expect(textBlocks(result)).toHaveLength(1);
    });

    it('get_project_outcomes includes the HTML when asked', async () => {
      jest.spyOn(nsfApiClient, 'getProjectOutcomes').mockResolvedValue(outcomes1114898);

      const data = expectSuccess(
        await client.callTool({
          name: 'get_project_outcomes',
          arguments: { awardId: '1114898', includeHtml: true }
        })
      );

      expect(data.outcomesReportHtml).toBe(outcomesHtml);
    });
  });

  describe('output schema enforcement', () => {
    // Proves the success tests above run through outputSchema validation:
    // an un-normalized record (string amount, as the raw API sends) is refused.
    it('turns structuredContent that violates outputSchema into a tool error', async () => {
      jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue({
        ...award1114898,
        estimatedTotalAmt: '1498027'
      } as unknown as NSFAward);

      const text = expectToolError(
        await client.callTool({ name: 'get_award_details', arguments: { awardId: '1114898' } })
      );
      expect(text).toContain('Output validation error');
      expect(text).toContain('award.estimatedTotalAmt');
    });

    it('refuses a coPDPI entry that is neither a name nor a person object', async () => {
      jest.spyOn(nsfApiClient, 'searchAwards').mockResolvedValue({
        awards: [{ ...award1114898, coPDPI: [{ email: 'x@example.org' }] } as unknown as NSFAward],
        totalResults: 1,
        hasMore: false
      });

      const text = expectToolError(
        await client.callTool({
          name: 'search_nsf_awards',
          arguments: { id: '1114898', detail: 'full' }
        })
      );
      expect(text).toContain('Output validation error');
    });
  });

  describe('tools/call invalid input', () => {
    let search: jest.SpyInstance;
    let getAward: jest.SpyInstance;

    beforeEach(() => {
      search = jest.spyOn(nsfApiClient, 'searchAwards');
      getAward = jest.spyOn(nsfApiClient, 'getAward');
    });

    afterEach(() => {
      expect(search).not.toHaveBeenCalled();
      expect(getAward).not.toHaveBeenCalled();
    });

    it('rejects an unparseable date', async () => {
      const text = expectToolError(
        await client.callTool({
          name: 'search_nsf_awards',
          arguments: { keyword: 'fire', startDateFrom: '2024-13-45' }
        })
      );
      expect(text).toContain('startDateFrom');
      expect(text).toContain('Invalid date: expected mm/dd/yyyy or yyyy-mm-dd');
    });

    it('rejects a date range that ends before it starts', async () => {
      const text = expectToolError(
        await client.callTool({
          name: 'search_nsf_awards',
          arguments: { startDateFrom: '2024-06-01', startDateTo: '2024-01-01' }
        })
      );
      expect(text).toContain('startDateFrom (06/01/2024) is after startDateTo (01/01/2024)');
    });

    it('rejects limit 0', async () => {
      const text = expectToolError(
        await client.callTool({ name: 'search_nsf_awards', arguments: { limit: 0 } })
      );
      expect(text).toMatch(/limit/);
      expect(text).toMatch(/>=\s*1/);
    });

    it('rejects search_by_pi without lastName', async () => {
      const allPages = jest.spyOn(nsfApiClient, 'searchAllPages');
      const text = expectToolError(
        await client.callTool({ name: 'search_by_pi', arguments: { firstName: 'Tyson' } })
      );
      expect(text).toContain('lastName');
      expect(allPages).not.toHaveBeenCalled();
    });

    it('rejects a non-numeric award id', async () => {
      const text = expectToolError(
        await client.callTool({ name: 'get_award_details', arguments: { awardId: 'abc123' } })
      );
      expect(text).toContain('Award IDs are numeric');
    });

    it('rejects a non-numeric award id for project outcomes', async () => {
      const outcomes = jest.spyOn(nsfApiClient, 'getProjectOutcomes');
      const text = expectToolError(
        await client.callTool({ name: 'get_project_outcomes', arguments: { awardId: '12-34' } })
      );
      expect(text).toContain('Award IDs are numeric');
      expect(outcomes).not.toHaveBeenCalled();
    });
  });

  describe('tools/call errors from the NSF client', () => {
    it('surfaces an AwardAPI-002 service notification as a tool error', async () => {
      const apiError = invalidParameterError();
      expect(apiError.message).toContain('AwardAPI-002');
      jest.spyOn(nsfApiClient, 'searchAwards').mockRejectedValue(apiError);

      const text = expectToolError(
        await client.callTool({ name: 'search_nsf_awards', arguments: { keyword: 'fire' } })
      );
      expect(text).toBe(apiError.message);
      expect(text).toContain('Invalid Parameter(s) {awardeeOrganization}');
    });

    it('surfaces an HTTP failure from the award lookup', async () => {
      jest
        .spyOn(nsfApiClient, 'getAward')
        .mockRejectedValue(new Error('NSF API award lookup failed (HTTP 503)'));

      const text = expectToolError(
        await client.callTool({ name: 'get_award_details', arguments: { awardId: '1114898' } })
      );
      expect(text).toBe('NSF API award lookup failed (HTTP 503)');
    });

    it('surfaces a failure of one merged Co-PI search', async () => {
      jest.spyOn(nsfApiClient, 'searchAllPages').mockImplementation(async (params) => {
        if (params.coPDPI) {
          throw new Error('NSF API search failed (timed out)');
        }
        return [];
      });

      const text = expectToolError(
        await client.callTool({
          name: 'search_by_pi',
          arguments: { lastName: 'Swetnam', includeCoPIs: true }
        })
      );
      expect(text).toBe('NSF API search failed (timed out)');
    });

    it('reports a missing award as a tool error', async () => {
      jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue(null);

      const text = expectToolError(
        await client.callTool({ name: 'get_award_details', arguments: { awardId: '9999999' } })
      );
      expect(text).toBe('No NSF award found with ID 9999999');
    });

    it('reports a missing outcomes report as a tool error', async () => {
      jest.spyOn(nsfApiClient, 'getProjectOutcomes').mockResolvedValue(null);

      const text = expectToolError(
        await client.callTool({ name: 'get_project_outcomes', arguments: { awardId: '9307607' } })
      );
      expect(text).toContain('No Project Outcomes Report for award 9307607');
    });
  });

  describe('resources', () => {
    it('lists both resource templates', async () => {
      const { resourceTemplates } = await client.listResourceTemplates();
      const byUri = Object.fromEntries(resourceTemplates.map((t) => [t.uriTemplate, t]));
      expect(Object.keys(byUri).sort()).toEqual(['nsf://award/{id}', 'nsf://award/{id}/outcomes']);
      expect(byUri['nsf://award/{id}'].mimeType).toBe('application/json');
      expect(byUri['nsf://award/{id}/outcomes'].mimeType).toBe('text/plain');
    });

    it('reads an award as JSON without the report or publications', async () => {
      const spy = jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue(award1114898);

      const { contents } = await client.readResource({ uri: 'nsf://award/1114898' });

      expect(spy).toHaveBeenCalledWith('1114898', expect.anything());
      expect(contents).toHaveLength(1);
      const [content] = contents as { uri: string; mimeType?: string; text: string }[];
      expect(content.uri).toBe('nsf://award/1114898');
      expect(content.mimeType).toBe('application/json');
      const record = JSON.parse(content.text) as Record<string, unknown>;
      expect(record.id).toBe('1114898');
      expect(record.abstractText).toBe(award1114898.abstractText);
      expect(record).not.toHaveProperty('projectOutComesReport');
      expect(record).not.toHaveProperty('jrnl');
      expect(record).not.toHaveProperty('publicationResearch');
    });

    it('reads the outcomes report as plain text', async () => {
      const spy = jest.spyOn(nsfApiClient, 'getProjectOutcomes').mockResolvedValue(outcomes1114898);

      const { contents } = await client.readResource({ uri: 'nsf://award/1114898/outcomes' });

      expect(spy).toHaveBeenCalledWith('1114898', expect.anything());
      const [content] = contents as { uri: string; mimeType?: string; text: string }[];
      expect(content.uri).toBe('nsf://award/1114898/outcomes');
      expect(content.mimeType).toBe('text/plain');
      expect(content.text).toBe(outcomes1114898.outcomesReport);
    });

    it('rejects a read of a missing award', async () => {
      jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue(null);

      // A protocol-level error (ResourceNotFoundError), not a successful empty read
      await expect(client.readResource({ uri: 'nsf://award/9999999' })).rejects.toMatchObject({
        code: -32602,
        message: expect.stringContaining('No NSF award with ID 9999999') as string
      });
    });

    it('rejects a read of a missing outcomes report', async () => {
      jest.spyOn(nsfApiClient, 'getProjectOutcomes').mockResolvedValue(null);

      await expect(client.readResource({ uri: 'nsf://award/9307607/outcomes' })).rejects.toThrow(
        'No Project Outcomes Report for award 9307607'
      );
    });

    it('rejects a non-numeric id without calling the API', async () => {
      const spy = jest.spyOn(nsfApiClient, 'getAward');

      await expect(client.readResource({ uri: 'nsf://award/abc' })).rejects.toThrow(
        'No NSF award with ID abc'
      );
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
