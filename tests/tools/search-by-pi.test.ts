/**
 * Unit tests for the search_by_pi tool: the PI-only search and the merged
 * PI + Co-PI search that is paged locally.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  byStartDateDesc,
  namesPerson,
  piNameParams,
  searchByPITool
} from '../../src/tools/search-by-pi.js';
import { nsfApiClient } from '../../src/client/nsf-api-client.js';
import { SearchByPISchema, SearchOutputSchema } from '../../src/types/mcp-tools.types.js';
import { normalizeAward } from '../../src/utils/normalize.js';
import type { NSFAward, NSFSearchParams, RawNSFAward } from '../../src/types/nsf-api.types.js';

function rawAwards(file: string): RawNSFAward[] {
  const data = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', file), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return data.response.award;
}

const fixture = (file: string, index = 0): NSFAward => normalizeAward(rawAwards(file)[index]);

/**
 * A real record with its people replaced, so only the people given here can
 * match (the base fixture's own PI must not match by accident).
 */
function crafted(
  id: string,
  startDate: string | undefined,
  pi: string,
  coPIs: string[] = []
): NSFAward {
  const [first, ...rest] = pi.split(' ');
  return normalizeAward({
    ...rawAwards('award-9307607-no-report.json')[0],
    id,
    startDate,
    pdPIName: pi,
    pi: [`${pi} ${first.toLowerCase()}@example.edu`],
    piFirstName: first,
    piLastName: rest[rest.length - 1],
    piMiddeInitial: undefined,
    coPDPI: coPIs
  });
}

const defined = (params: NSFSearchParams): Record<string, unknown> =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));

// PI search results for Thomas Swetnam
const piLed = (): NSFAward[] => [
  fixture('award-1114898.json'), // 09/01/2011
  fixture('award-9307607-no-report.json') // 07/15/1993
];

// Co-PI search results for "Swetnam": includes a duplicate of a PI award, a
// different Swetnam, and a former Co-PI entry
const coPIOn = (): NSFAward[] => [
  crafted('2000001', '06/01/2015', 'Jane Doe', ['Thomas W Swetnam tswetnam@ltrr.arizona.edu']),
  fixture('award-1114898.json'),
  crafted('2000002', '01/01/2020', 'Other Person', ['Tyson L Swetnam tyson@arizona.edu']),
  crafted('2000003', '03/01/2018', 'Someone Else', ['Thomas Swetnam (Former) tom@example.edu'])
];

describe('search_by_pi', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is described as a PI search', () => {
    expect(searchByPITool.name).toBe('search_by_pi');
    expect(searchByPITool.inputSchema).toBe(SearchByPISchema);
    expect(searchByPITool.outputSchema).toBe(SearchOutputSchema);
  });

  describe('PI only (default)', () => {
    it('searches the full name as pdPIName with the API paging', async () => {
      const search = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: piLed(), totalResults: 40, hasMore: true });
      const all = jest.spyOn(nsfApiClient, 'searchAllPages');
      const controller = new AbortController();

      const result = await searchByPITool.handler(
        SearchByPISchema.parse({
          lastName: ' Swetnam ',
          firstName: 'Thomas',
          institution: 'University of Arizona',
          stateCode: 'AZ',
          startDateFrom: '1990-01-01',
          startDateTo: '12/31/2015',
          expDateFrom: '01/01/1994',
          expDateTo: '2020-01-01',
          status: 'expired',
          offset: 25,
          limit: 2
        }),
        { signal: controller.signal }
      );

      expect(all).not.toHaveBeenCalled();
      expect(search).toHaveBeenCalledTimes(1);
      expect(search.mock.calls[0][0]).toStrictEqual({
        awardeeName: 'University of Arizona',
        awardeeStateCode: 'AZ',
        startDateStart: '1990-01-01',
        startDateEnd: '12/31/2015',
        expDateStart: '01/01/1994',
        expDateEnd: '2020-01-01',
        ExpiredAwards: true,
        pdPIName: 'Thomas Swetnam',
        offset: 25,
        rpp: 2
      });
      expect(search.mock.calls[0][1]?.signal).toBe(controller.signal);

      expect(result).toMatchObject({
        totalResults: 40,
        offset: 25,
        limit: 2,
        returned: 2,
        hasMore: true,
        nextOffset: 27,
        capped: false,
        pageSummary: { totalEstimatedAmt: 1498027 + 15000 }
      });
      expect(result.awards.map((a) => a.id)).toEqual(['1114898', '9307607']);
    });

    it('sends only the last name and paging when nothing else is given', async () => {
      const search = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: [], totalResults: 0, hasMore: false });

      const result = await searchByPITool.handler(SearchByPISchema.parse({ lastName: 'Swetnam' }));

      expect(defined(search.mock.calls[0][0])).toStrictEqual({
        pdPIName: 'Swetnam',
        piLastName: 'Swetnam',
        offset: 0,
        rpp: 25
      });
      expect(result).toMatchObject({ totalResults: 0, returned: 0, hasMore: false });
      expect(result.awards).toEqual([]);
    });

    it.each([
      ['active', { ActiveAwards: true }],
      ['expired', { ExpiredAwards: true }],
      ['all', {}]
    ] as const)('status %s sends %j', async (status, flags) => {
      const search = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: [], totalResults: 0, hasMore: false });
      await searchByPITool.handler(SearchByPISchema.parse({ lastName: 'Li', status }));
      expect(defined(search.mock.calls[0][0])).toStrictEqual({
        pdPIName: 'Li',
        piLastName: 'Li',
        ...flags,
        offset: 0,
        rpp: 25
      });
    });

    it('honours detail and printFields', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: piLed(), totalResults: 2, hasMore: false });

      const summary = await searchByPITool.handler(SearchByPISchema.parse({ lastName: 'Swetnam' }));
      expect(summary.awards[0]).not.toHaveProperty('abstractText');
      expect(summary.awards[0].coPDPI).toContain('Christopher I Roos');

      const projected = await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Swetnam', detail: 'full', printFields: 'id,title' })
      );
      expect(projected.awards.map((a) => Object.keys(a))).toEqual([
        ['id', 'title'],
        ['id', 'title']
      ]);
    });
  });

  describe('with includeCoPIs', () => {
    /** Mock searchAllPages, answering by which search it is (not call order) */
    function mockMerge(pi: NSFAward[], coPI: NSFAward[]) {
      return jest
        .spyOn(nsfApiClient, 'searchAllPages')
        .mockImplementation(async (params) => (params.coPDPI ? coPI : pi));
    }

    it('runs a PI search and a Co-PI search on the full name, without paging params', async () => {
      const all = mockMerge(piLed(), coPIOn());
      const search = jest.spyOn(nsfApiClient, 'searchAwards');
      const controller = new AbortController();

      await searchByPITool.handler(
        SearchByPISchema.parse({
          lastName: 'Swetnam',
          firstName: 'Thomas',
          institution: 'University of Arizona',
          stateCode: 'AZ',
          startDateFrom: '1990-01-01',
          status: 'active',
          includeCoPIs: true,
          offset: 2,
          limit: 1
        }),
        { signal: controller.signal }
      );

      expect(search).not.toHaveBeenCalled();
      expect(all).toHaveBeenCalledTimes(2);
      const calls = all.mock.calls.map(([params, options]) => ({
        params: defined(params),
        signal: options?.signal
      }));
      const filters = {
        awardeeName: 'University of Arizona',
        awardeeStateCode: 'AZ',
        startDateStart: '1990-01-01',
        ActiveAwards: true
      };
      expect(calls).toEqual(
        expect.arrayContaining([
          {
            params: { ...filters, pdPIName: 'Thomas Swetnam' },
            signal: controller.signal
          },
          { params: { ...filters, coPDPI: 'Thomas Swetnam' }, signal: controller.signal }
        ])
      );
      for (const { params } of calls) {
        expect(params).not.toHaveProperty('offset');
        expect(params).not.toHaveProperty('rpp');
      }
    });

    it('searches Co-PIs by last name alone when no first name is given', async () => {
      const all = mockMerge([], []);
      await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Swetnam', includeCoPIs: true })
      );
      const params = all.mock.calls.map(([p]) => defined(p));
      expect(params).toEqual(
        expect.arrayContaining([
          { pdPIName: 'Swetnam', piLastName: 'Swetnam' },
          { coPDPI: 'Swetnam' }
        ])
      );
      expect(params).toHaveLength(2);
    });

    it('merges, dedupes, drops other people with the surname and sorts newest first', async () => {
      mockMerge(piLed(), coPIOn());

      const result = await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Swetnam', firstName: 'Thomas', includeCoPIs: true })
      );

      // 2000002 is Tyson Swetnam's; 1114898 appears in both searches
      expect(result.awards.map((a) => a.id)).toEqual(['2000003', '2000001', '1114898', '9307607']);
      expect(result).toMatchObject({
        totalResults: 4,
        offset: 0,
        limit: 25,
        returned: 4,
        hasMore: false,
        capped: false
      });
      expect(result).not.toHaveProperty('nextOffset');
      expect(result.pageSummary.totalEstimatedAmt).toBe(15000 * 3 + 1498027);
      expect(SearchOutputSchema.safeParse(result).success).toBe(true);
    });

    it('keeps every Co-PI with the surname when no first name is given', async () => {
      mockMerge(piLed(), coPIOn());
      const result = await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Swetnam', includeCoPIs: true })
      );
      expect(result.awards.map((a) => a.id)).toEqual([
        '2000002',
        '2000003',
        '2000001',
        '1114898',
        '9307607'
      ]);
      expect(result.totalResults).toBe(5);
    });

    it('drops results that do not name the person at all', async () => {
      mockMerge(
        [crafted('2100000', '01/01/2021', 'Thomas Swetnamson')],
        [crafted('2100001', '01/01/2022', 'Jane Doe', ['Tom Swetnam tom@example.edu'])]
      );
      const result = await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Swetnam', firstName: 'Thomas', includeCoPIs: true })
      );
      expect(result.awards).toEqual([]);
      expect(result.totalResults).toBe(0);
    });

    it('keeps awards where the person is a former Co-PI', async () => {
      mockMerge([], [fixture('award-former-copi.json')]);

      const result = await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Sun', firstName: 'Mingxuan', includeCoPIs: true })
      );

      expect(result.awards.map((a) => a.id)).toEqual(['2535322']);
      expect(result.awards[0].coPDPI).toContain('Mingxuan Sun (Former)');
    });

    it('breaks start-date ties by id (higher first) and puts undated awards last', async () => {
      mockMerge(
        [
          crafted('3000001', '01/01/2020', 'Ann Smith'),
          crafted('3000009', undefined, 'Ann Smith'),
          crafted('3000002', '01/01/2020', 'Ann Smith')
        ],
        [crafted('3000003', '12/31/2019', 'Bob Jones', ['Ann Smith ann@example.edu'])]
      );

      const result = await searchByPITool.handler(
        SearchByPISchema.parse({ lastName: 'Smith', firstName: 'Ann', includeCoPIs: true })
      );

      expect(result.awards.map((a) => a.id)).toEqual(['3000002', '3000001', '3000003', '3000009']);
    });

    describe('local paging over the merged list', () => {
      const run = (offset: number, limit: number) => {
        mockMerge(piLed(), coPIOn());
        return searchByPITool.handler(
          SearchByPISchema.parse({ lastName: 'Swetnam', includeCoPIs: true, offset, limit })
        );
      };

      it('returns the requested slice with a nextOffset', async () => {
        const result = await run(2, 2);
        expect(result.awards.map((a) => a.id)).toEqual(['2000001', '1114898']);
        expect(result).toMatchObject({
          totalResults: 5,
          offset: 2,
          limit: 2,
          returned: 2,
          hasMore: true,
          nextOffset: 4
        });
        expect(result.pageSummary.totalEstimatedAmt).toBe(15000 + 1498027);
      });

      it('ends on the last slice', async () => {
        const result = await run(4, 2);
        expect(result.awards.map((a) => a.id)).toEqual(['9307607']);
        expect(result).toMatchObject({ totalResults: 5, returned: 1, hasMore: false });
        expect(result).not.toHaveProperty('nextOffset');
      });

      it('ends exactly at the end of the list', async () => {
        const result = await run(3, 2);
        expect(result.awards.map((a) => a.id)).toEqual(['1114898', '9307607']);
        expect(result.hasMore).toBe(false);
        expect(result).not.toHaveProperty('nextOffset');
      });

      it('returns an empty page past the end', async () => {
        const result = await run(10, 25);
        expect(result.awards).toEqual([]);
        expect(result).toMatchObject({ totalResults: 5, offset: 10, returned: 0, hasMore: false });
      });
    });

    it('reports a search that matches more than 250 awards', async () => {
      // Real searchAllPages over a mocked page: the API says 300 matches
      jest.spyOn(nsfApiClient, 'searchAwards').mockResolvedValue({
        awards: piLed(),
        totalResults: 300,
        hasMore: true
      });

      await expect(
        searchByPITool.handler(SearchByPISchema.parse({ lastName: 'Smith', includeCoPIs: true }))
      ).rejects.toThrow(
        'Search matches 300 awards, more than the 250 that can be merged; narrow it'
      );
    });

    it('propagates a failure of either search', async () => {
      jest.spyOn(nsfApiClient, 'searchAllPages').mockImplementation(async (params) => {
        if (params.coPDPI) {
          throw new Error('NSF API search failed: socket hang up');
        }
        return piLed();
      });
      await expect(
        searchByPITool.handler(SearchByPISchema.parse({ lastName: 'Swetnam', includeCoPIs: true }))
      ).rejects.toThrow('NSF API search failed: socket hang up');
    });
  });
});

describe('namesPerson', () => {
  const award = crafted('1', '01/01/2020', 'Thomas W Swetnam', [
    'Christopher I Roos croos@smu.edu',
    "Mary-Ann O'Neil (Former) mo@example.edu"
  ]);

  it.each([
    ['Thomas', 'Swetnam', true],
    [undefined, 'Swetnam', true],
    ['thomas', 'SWETNAM', true],
    ['Thomas W.', 'Swetnam', true],
    ['Christopher', 'Roos', true],
    ['Mary-Ann', "O'Neil", true],
    ['Tyson', 'Swetnam', false],
    ['Thomas', 'Swet', false],
    [undefined, 'Doe', false]
  ])('%s %s -> %s', (first, last, expected) => {
    expect(namesPerson(award, first, last)).toBe(expected);
  });

  // Regression: names were split only on spaces and punctuation, so a
  // hyphenated surname never matched and the person's own awards vanished
  // from a merged includeCoPIs search
  describe('hyphenated and typographic names', () => {
    const hyphenated = crafted('2', '01/01/2020', 'Saul JIMENEZ-SANDOVAL', [
      'Ana O\u2019Brien ana@example.edu'
    ]);

    it.each([
      ['Saul', 'Jimenez-Sandoval', true],
      [undefined, 'Jimenez-Sandoval', true],
      ['Saul', 'Jimenez', true],
      ['Saul', 'Sandoval', true],
      ['Ana', "O'Brien", true],
      ['Ana', 'O\u2019Brien', true],
      ['Saul', 'Jimenez-Lopez', false]
    ])('%s %s -> %s', (first, last, expected) => {
      expect(namesPerson(hyphenated, first, last)).toBe(expected);
    });
  });

  it('matches on pdPIName even without a pi list', () => {
    const bare = { ...award, pi: undefined, coPDPI: undefined, pdPIName: 'Ann Smith' };
    expect(namesPerson(bare, 'Ann', 'Smith')).toBe(true);
    expect(namesPerson(bare, undefined, 'Roos')).toBe(false);
  });
});

// Regression: piLastName is a prefix match upstream ("Roos" also returns
// Roosevelts), so a first-and-last-name search returned other people's awards
describe('piNameParams', () => {
  it('searches a full name as whole words with pdPIName', () => {
    expect(piNameParams('Christopher', 'Roos')).toStrictEqual({ pdPIName: 'Christopher Roos' });
  });

  it('pairs pdPIName with piLastName for a surname alone', () => {
    expect(piNameParams(undefined, 'Roos')).toStrictEqual({
      pdPIName: 'Roos',
      piLastName: 'Roos'
    });
  });
});

describe('byStartDateDesc', () => {
  it('orders by start date, newest first, then by id descending', () => {
    const awards = [
      crafted('1000001', '02/01/2019', 'A B'),
      crafted('1000005', undefined, 'A B'),
      crafted('1000002', '12/01/2020', 'A B'),
      crafted('1000003', '02/01/2019', 'A B'),
      crafted('1000004', '01/15/2020', 'A B')
    ];
    expect(awards.sort(byStartDateDesc).map((a) => a.id)).toEqual([
      '1000002',
      '1000004',
      '1000003',
      '1000001',
      '1000005'
    ]);
  });
});
