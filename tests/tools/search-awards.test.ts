/**
 * Unit tests for the search_nsf_awards tool: argument-to-API mapping and the
 * search result envelope.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { searchNSFAwardsTool, toSearchParams } from '../../src/tools/search-awards.js';
import { nsfApiClient } from '../../src/client/nsf-api-client.js';
import { SearchNSFAwardsSchema, SearchOutputSchema } from '../../src/types/mcp-tools.types.js';
import { normalizeAward } from '../../src/utils/normalize.js';
import type { NSFAward, NSFSearchParams, RawNSFAward } from '../../src/types/nsf-api.types.js';

function rawAwards(file: string): RawNSFAward[] {
  const data = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', file), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return data.response.award;
}

const wildfirePage = (): NSFAward[] =>
  rawAwards('search-wildfire-page.json').map((raw) => normalizeAward(raw));

/** Parameter names the live API accepts (see NSFSearchParams and CLAUDE.md) */
const API_PARAMS = new Set([
  'keyword',
  'id',
  'ueiNumber',
  'parentUeiNumber',
  'cfdaNumber',
  'awardeeName',
  'awardeeCity',
  'awardeeStateCode',
  'awardeeCountryCode',
  'awardeeZipCode',
  'awardeeDistrictCode',
  'piFirstName',
  'piLastName',
  'pdPIName',
  'coPDPI',
  'startDateStart',
  'startDateEnd',
  'expDateStart',
  'expDateEnd',
  'dateStart',
  'dateEnd',
  'estimatedTotalAmtFrom',
  'estimatedTotalAmtTo',
  'fundsObligatedAmtFrom',
  'fundsObligatedAmtTo',
  'fundProgramName',
  'transType',
  'perfLocation',
  'perfStateCode',
  'perfCountryCode',
  'ActiveAwards',
  'ExpiredAwards',
  'offset',
  'rpp'
]);

/** Only the parameters with a value (the client drops undefined ones) */
const defined = (params: NSFSearchParams): Record<string, unknown> =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));

/** Every input field set to a distinct value */
const EVERY_FIELD = {
  keyword: 'wildfire',
  id: '1114898',
  ueiNumber: 'ED44Y3W6P7B9',
  parentUeiNumber: 'NKJGJQYQJKR3',
  cfdaNumber: '47.050',
  awardeeName: 'University of Arizona',
  awardeeCity: 'Tucson',
  awardeeStateCode: 'AZ',
  awardeeCountryCode: 'US',
  awardeeZipCode: '85721',
  awardeeDistrictCode: 'AZ07',
  piFirstName: 'Thomas',
  piLastName: 'Swetnam',
  pdPIName: 'Thomas Swetnam',
  coPDPI: 'Christopher Roos',
  startDateFrom: '2011-01-01',
  startDateTo: '12/31/2011',
  expDateFrom: '01/01/2015',
  expDateTo: '2016-12-31',
  dateStart: '2011-08-01',
  dateEnd: '08/31/2011',
  estimatedTotalAmtFrom: 1000,
  estimatedTotalAmtTo: 2000000,
  fundsObligatedAmtFrom: 500,
  fundsObligatedAmtTo: 1500000,
  fundProgramName: 'DYN COUPLED NATURAL-HUMAN',
  transType: 'Standard Grant',
  perfLocation: 'Laboratory of Tree-Ring Research',
  perfStateCode: 'NM',
  perfCountryCode: 'MX',
  status: 'expired',
  includeExpired: true,
  detail: 'full',
  printFields: 'id,title',
  offset: 50,
  limit: 10
};

describe('search_nsf_awards', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is described as an NSF award search', () => {
    expect(searchNSFAwardsTool.name).toBe('search_nsf_awards');
    expect(searchNSFAwardsTool.title).toBe('Search NSF Awards');
    expect(searchNSFAwardsTool.inputSchema).toBe(SearchNSFAwardsSchema);
    expect(searchNSFAwardsTool.outputSchema).toBe(SearchOutputSchema);
  });

  describe('toSearchParams', () => {
    it('maps every input field to its API parameter', () => {
      const params = toSearchParams(SearchNSFAwardsSchema.parse(EVERY_FIELD));
      expect(params).toStrictEqual({
        keyword: 'wildfire',
        id: '1114898',
        ueiNumber: 'ED44Y3W6P7B9',
        parentUeiNumber: 'NKJGJQYQJKR3',
        cfdaNumber: '47.050',
        awardeeName: 'University of Arizona',
        awardeeCity: 'Tucson',
        awardeeStateCode: 'AZ',
        awardeeCountryCode: 'US',
        awardeeZipCode: '85721',
        awardeeDistrictCode: 'AZ07',
        piFirstName: 'Thomas',
        piLastName: 'Swetnam',
        pdPIName: 'Thomas Swetnam',
        coPDPI: 'Christopher Roos',
        // Dates pass through as given; the client normalizes them
        startDateStart: '2011-01-01',
        startDateEnd: '12/31/2011',
        expDateStart: '01/01/2015',
        expDateEnd: '2016-12-31',
        dateStart: '2011-08-01',
        dateEnd: '08/31/2011',
        estimatedTotalAmtFrom: 1000,
        estimatedTotalAmtTo: 2000000,
        fundsObligatedAmtFrom: 500,
        fundsObligatedAmtTo: 1500000,
        fundProgramName: 'DYN COUPLED NATURAL-HUMAN',
        transType: 'Standard Grant',
        perfLocation: 'Laboratory of Tree-Ring Research',
        perfStateCode: 'NM',
        perfCountryCode: 'MX',
        ExpiredAwards: true,
        offset: 50,
        rpp: 10
      });
    });

    it('sends only API parameter names, never tool-only fields', () => {
      const params = toSearchParams(
        SearchNSFAwardsSchema.parse({ ...EVERY_FIELD, status: 'active', agency: 'NSF' })
      );
      for (const key of Object.keys(params)) {
        expect(API_PARAMS).toContain(key);
      }
      for (const toolOnly of [
        'limit',
        'detail',
        'printFields',
        'status',
        'includeExpired',
        'startDateFrom',
        'startDateTo',
        'expDateFrom',
        'expDateTo',
        'agency'
      ]) {
        expect(params).not.toHaveProperty(toolOnly);
      }
    });

    it('leaves unset filters undefined', () => {
      expect(defined(toSearchParams(SearchNSFAwardsSchema.parse({ keyword: 'fire' })))).toEqual({
        keyword: 'fire',
        offset: 0,
        rpp: 25
      });
    });

    it.each([
      [{ status: 'active' }, { ActiveAwards: true }],
      [{ status: 'expired' }, { ExpiredAwards: true }],
      [{ status: 'all' }, {}],
      [{}, {}],
      [{ includeExpired: false }, { ActiveAwards: true }],
      [{ includeExpired: true }, {}],
      [{ status: 'expired', includeExpired: false }, { ExpiredAwards: true }],
      [{ status: 'all', includeExpired: false }, {}]
    ])('status flags for %j are %j', (input, expected) => {
      const params = defined(toSearchParams(SearchNSFAwardsSchema.parse(input)));
      const { ActiveAwards, ExpiredAwards } = params;
      expect(defined({ ActiveAwards, ExpiredAwards } as NSFSearchParams)).toStrictEqual(expected);
    });
  });

  describe('handler', () => {
    it('passes the mapped parameters and the cancel signal to the client', async () => {
      const spy = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: wildfirePage(), totalResults: 981, hasMore: true });
      const controller = new AbortController();
      const input = SearchNSFAwardsSchema.parse({
        keyword: 'wildfire',
        startDateFrom: '2026-01-01',
        includeExpired: false,
        limit: 3
      });

      await searchNSFAwardsTool.handler(input, { signal: controller.signal });

      expect(spy).toHaveBeenCalledTimes(1);
      const [params, options] = spy.mock.calls[0];
      expect(defined(params)).toStrictEqual({
        keyword: 'wildfire',
        startDateStart: '2026-01-01',
        ActiveAwards: true,
        offset: 0,
        rpp: 3
      });
      expect(options?.signal).toBe(controller.signal);
    });

    it('passes an undefined signal when called without a context', async () => {
      const spy = jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: [], totalResults: 0, hasMore: false });
      await searchNSFAwardsTool.handler(SearchNSFAwardsSchema.parse({ keyword: 'x' }));
      expect(spy.mock.calls[0][1]).toEqual({ signal: undefined });
    });

    it('returns the envelope with summaries and numeric page totals', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: wildfirePage(), totalResults: 981, hasMore: true });

      const result = await searchNSFAwardsTool.handler(
        SearchNSFAwardsSchema.parse({ keyword: 'wildfire', limit: 3 })
      );

      expect(result).toMatchObject({
        totalResults: 981,
        offset: 0,
        limit: 3,
        returned: 3,
        hasMore: true,
        nextOffset: 3,
        capped: false
      });
      // Raw amounts are strings; a string sum would be "01113000206823888026"
      expect(result.pageSummary.totalEstimatedAmt).toBe(2207849);
      expect(result.pageSummary.byInstitution).toEqual({
        'University of Montana': 1,
        'University of Wyoming': 1,
        'Boise State University': 1
      });
      expect(result.pageSummary.byProgram).toEqual({
        'EGF-EPSCoR Graduate Fellowship': 1,
        'Fire Science Innovations': 1,
        'WaLCZ-Water, Land, & Crit Zone': 1
      });

      const first = result.awards[0];
      expect(first).toMatchObject({
        id: '2535052',
        pdPIName: 'Paul Lukacs',
        estimatedTotalAmt: 1113000,
        activeAwd: true,
        hasOutcomesReport: false,
        coPDPI: ['Douglas J Emlen', 'Robert O Hall', 'Ke Wu', 'Cory Palmer']
      });
      expect(first).not.toHaveProperty('abstractText');
      expect(first).not.toHaveProperty('pi');
      expect(SearchOutputSchema.safeParse(result).success).toBe(true);
    });

    it('returns complete records with detail "full"', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: wildfirePage(), totalResults: 3, hasMore: false });

      const result = await searchNSFAwardsTool.handler(
        SearchNSFAwardsSchema.parse({ keyword: 'wildfire', detail: 'full' })
      );

      expect(result.awards[1]).toEqual(wildfirePage()[1]);
      expect(result.awards[1].abstractText).toMatch(/^Fast-moving, wind-driven wildfires/);
      expect(result.hasMore).toBe(false);
      expect(result).not.toHaveProperty('nextOffset');
    });

    it('returns only the printFields, which win over detail', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: wildfirePage(), totalResults: 3, hasMore: false });

      const result = await searchNSFAwardsTool.handler(
        SearchNSFAwardsSchema.parse({
          keyword: 'wildfire',
          detail: 'full',
          printFields: 'id, estimatedTotalAmt,noSuchField'
        })
      );

      expect(result.awards).toStrictEqual([
        { id: '2535052', estimatedTotalAmt: 1113000 },
        { id: '2623880', estimatedTotalAmt: 206823 },
        { id: '2539349', estimatedTotalAmt: 888026 }
      ]);
    });

    it('marks capped results and stops offering pages at the 10,000 cap', async () => {
      const page = Array.from({ length: 25 }, (_, i) =>
        normalizeAward({
          ...rawAwards('search-wildfire-page.json')[i % 3],
          id: String(4000000 + i)
        })
      );
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockResolvedValue({ awards: page, totalResults: 10000, hasMore: true });

      const below = await searchNSFAwardsTool.handler(
        SearchNSFAwardsSchema.parse({ keyword: 'science', offset: 9950 })
      );
      expect(below).toMatchObject({ capped: true, hasMore: true, nextOffset: 9975 });

      const last = await searchNSFAwardsTool.handler(
        SearchNSFAwardsSchema.parse({ keyword: 'science', offset: 9975 })
      );
      expect(last.capped).toBe(true);
      expect(last.hasMore).toBe(false);
      expect(last).not.toHaveProperty('nextOffset');
    });

    it('propagates client errors', async () => {
      jest
        .spyOn(nsfApiClient, 'searchAwards')
        .mockRejectedValue(new Error('NSF API rejected the search: Invalid Parameter(s) {x}'));

      await expect(
        searchNSFAwardsTool.handler(SearchNSFAwardsSchema.parse({ keyword: 'x' }))
      ).rejects.toThrow('NSF API rejected the search: Invalid Parameter(s) {x}');
    });
  });
});
