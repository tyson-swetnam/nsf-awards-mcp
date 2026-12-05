/**
 * Unit tests for the search_by_institution tool.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { searchByInstitutionTool } from '../../src/tools/search-by-institution.js';
import { nsfApiClient } from '../../src/client/nsf-api-client.js';
import { SearchByInstitutionSchema, SearchOutputSchema } from '../../src/types/mcp-tools.types.js';
import { normalizeAward } from '../../src/utils/normalize.js';
import type { NSFAward, NSFSearchParams, RawNSFAward } from '../../src/types/nsf-api.types.js';

function rawAwards(file: string): RawNSFAward[] {
  const data = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', file), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return data.response.award;
}

const arizonaAwards = (): NSFAward[] =>
  ['award-1114898.json', 'award-9307607-no-report.json'].map((file) =>
    normalizeAward(rawAwards(file)[0])
  );

const defined = (params: NSFSearchParams): Record<string, unknown> =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));

describe('search_by_institution', () => {
  let spy: jest.SpiedFunction<typeof nsfApiClient.searchAwards>;

  beforeEach(() => {
    spy = jest
      .spyOn(nsfApiClient, 'searchAwards')
      .mockResolvedValue({ awards: arizonaAwards(), totalResults: 2, hasMore: false });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is described as an institution search', () => {
    expect(searchByInstitutionTool.name).toBe('search_by_institution');
    expect(searchByInstitutionTool.inputSchema).toBe(SearchByInstitutionSchema);
    expect(searchByInstitutionTool.outputSchema).toBe(SearchOutputSchema);
  });

  it('maps every input field to its API parameter', async () => {
    await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({
        institutionName: '  University of Arizona ',
        stateCode: 'AZ',
        city: 'Tucson',
        startDateFrom: '2010-01-01',
        startDateTo: '12/31/2012',
        expDateFrom: '01/01/2014',
        expDateTo: '2017-06-30',
        estimatedTotalAmtFrom: 100000,
        estimatedTotalAmtTo: 2000000,
        status: 'expired',
        detail: 'full',
        printFields: 'id',
        offset: 25,
        limit: 5
      })
    );

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toStrictEqual({
      awardeeName: 'University of Arizona',
      awardeeStateCode: 'AZ',
      awardeeCity: 'Tucson',
      startDateStart: '2010-01-01',
      startDateEnd: '12/31/2012',
      expDateStart: '01/01/2014',
      expDateEnd: '2017-06-30',
      estimatedTotalAmtFrom: 100000,
      estimatedTotalAmtTo: 2000000,
      ExpiredAwards: true,
      offset: 25,
      rpp: 5
    });
  });

  it('sends only the institution and paging when nothing else is given', async () => {
    await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({ institutionName: 'Boise State University' })
    );
    expect(defined(spy.mock.calls[0][0])).toStrictEqual({
      awardeeName: 'Boise State University',
      offset: 0,
      rpp: 25
    });
  });

  it.each([
    ['active', { ActiveAwards: true }],
    ['expired', { ExpiredAwards: true }],
    ['all', {}]
  ] as const)('status %s sends %j', async (status, flags) => {
    await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({ institutionName: 'MIT', status })
    );
    expect(defined(spy.mock.calls[0][0])).toStrictEqual({
      awardeeName: 'MIT',
      ...flags,
      offset: 0,
      rpp: 25
    });
  });

  it('passes the cancel signal to the client', async () => {
    const controller = new AbortController();
    await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({ institutionName: 'MIT' }),
      { signal: controller.signal }
    );
    expect(spy.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('returns summaries with per-program counts', async () => {
    const result = await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({ institutionName: 'University of Arizona' })
    );

    expect(result).toMatchObject({
      totalResults: 2,
      offset: 0,
      limit: 25,
      returned: 2,
      hasMore: false,
      capped: false,
      pageSummary: {
        totalEstimatedAmt: 1498027 + 15000,
        byInstitution: { 'University of Arizona': 2 },
        byProgram: {
          'DYN COUPLED NATURAL-HUMAN': 1,
          [arizonaAwards()[1].fundProgramName as string]: 1
        }
      }
    });
    expect(result).not.toHaveProperty('nextOffset');
    expect(result.awards.map((a) => [a.id, a.hasOutcomesReport])).toEqual([
      ['1114898', true],
      ['9307607', false]
    ]);
    expect(result.awards[0]).not.toHaveProperty('abstractText');
    expect(SearchOutputSchema.safeParse(result).success).toBe(true);
  });

  it('pages with nextOffset from the requested offset', async () => {
    spy.mockResolvedValue({ awards: arizonaAwards(), totalResults: 40, hasMore: true });
    const result = await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({ institutionName: 'University of Arizona', offset: 20 })
    );
    expect(result).toMatchObject({ offset: 20, returned: 2, hasMore: true, nextOffset: 22 });
  });

  it('honours detail and printFields', async () => {
    const full = await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({ institutionName: 'University of Arizona', detail: 'full' })
    );
    // Full records leave out the outcomes report and publications
    const { projectOutComesReport, jrnl, publicationResearch, publicationConference, ...rest } =
      arizonaAwards()[0];
    expect(projectOutComesReport).toBeDefined();
    expect(jrnl).toBeDefined();
    expect(publicationResearch).toBeDefined();
    expect(publicationConference).toBeUndefined();
    expect(full.awards[0]).toEqual(rest);

    const projected = await searchByInstitutionTool.handler(
      SearchByInstitutionSchema.parse({
        institutionName: 'University of Arizona',
        detail: 'full',
        printFields: 'id,awardeeCity'
      })
    );
    expect(projected.awards).toStrictEqual([
      { id: '1114898', awardeeCity: 'TUCSON' },
      { id: '9307607', awardeeCity: 'TUCSON' }
    ]);
  });

  it('propagates client errors', async () => {
    spy.mockRejectedValue(new Error('NSF API search failed: timeout'));
    await expect(
      searchByInstitutionTool.handler(SearchByInstitutionSchema.parse({ institutionName: 'MIT' }))
    ).rejects.toThrow('NSF API search failed: timeout');
  });
});
