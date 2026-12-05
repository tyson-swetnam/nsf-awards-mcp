/**
 * Live tests of NSFApiClient against the real NSF Award API.
 *
 * Skipped unless NSF_LIVE=1 (run with `npm run test:live`). Counts in the
 * live data change, so nothing asserts an exact count: each filter is checked
 * against the unfiltered 'wildfire' baseline (it must narrow it) and every
 * returned record must satisfy the filter's predicate.
 */

import {
  NSFApiClient,
  NSF_MAX_PAGE_SIZE,
  NSF_RESULT_CAP
} from '../../src/client/nsf-api-client.js';
import type { NSFAward, NSFSearchParams } from '../../src/types/nsf-api.types.js';

const live = process.env.NSF_LIVE === '1' ? describe : describe.skip;

const KEYWORD = 'wildfire';

/** mm/dd/yyyy -> UTC epoch ms (time-zone independent) */
function utc(date: string | undefined): number {
  if (!date) {
    return NaN;
  }
  const [month, day, year] = date.split('/').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Lower-cased words of a person's name */
const words = (name: string | undefined): string[] => (name ?? '').toLowerCase().split(/\s+/);

const between = (date: string | undefined, from: string, to: string): boolean =>
  utc(date) >= utc(from) && utc(date) <= utc(to);

live('NSF Award API (live) via NSFApiClient', () => {
  // The public API can be slow; give each attempt plenty of time
  const client = new NSFApiClient({ timeout: 60000, maxRetries: 2, cacheTtlMs: 0 });
  let baseline: number;

  beforeAll(async () => {
    const result = await client.searchAwards({ keyword: KEYWORD, rpp: 1 });
    baseline = result.totalResults;
  });

  /**
   * Search wildfire + params; the filter must narrow the baseline and every
   * record on the first page must satisfy the predicate.
   */
  async function expectFiltered(
    params: NSFSearchParams,
    predicate: (award: NSFAward) => boolean
  ): Promise<NSFAward[]> {
    const result = await client.searchAwards({ keyword: KEYWORD, rpp: 25, ...params });
    expect(result.totalResults).toBeGreaterThan(0);
    expect(result.totalResults).toBeLessThan(baseline);
    expect(result.awards.length).toBeGreaterThan(0);
    const offenders = result.awards.filter((a) => !predicate(a));
    expect(offenders.map((a) => a.id)).toEqual([]);
    return result.awards;
  }

  describe('baseline and paging', () => {
    it('keyword search returns a sizeable, uncapped result set', () => {
      // ~981 when written; the filters below need room to narrow it
      expect(baseline).toBeGreaterThan(200);
      expect(baseline).toBeLessThan(NSF_RESULT_CAP);
    });

    it('pages at offset 0 and 25 are consecutive and overlap only at tied start dates', async () => {
      const first = await client.searchAwards({ keyword: KEYWORD, offset: 0, rpp: 25 });
      const second = await client.searchAwards({ keyword: KEYWORD, offset: 25, rpp: 25 });
      expect(first.awards).toHaveLength(25);
      expect(second.awards).toHaveLength(25);
      expect(first.hasMore).toBe(true);
      expect(second.hasMore).toBe(true);

      // Newest start date first, across the page boundary
      const boundary = Math.min(...first.awards.map((a) => utc(a.startDate)));
      expect(Math.max(...second.awards.map((a) => utc(a.startDate)))).toBeLessThanOrEqual(boundary);

      // Order among equal start dates is not stable between calls, so a record
      // tied on the boundary date can show up on both pages (3 seen live), but
      // nothing else may repeat and the pages must be mostly distinct
      const firstIds = new Set(first.awards.map((a) => a.id));
      const overlap = second.awards.filter((a) => firstIds.has(a.id));
      expect(overlap.length).toBeLessThan(10);
      expect(overlap.filter((a) => utc(a.startDate) !== boundary).map((a) => a.id)).toEqual([]);
    });

    it('the last page reports hasMore false', async () => {
      const last = await client.searchAwards({ keyword: KEYWORD, offset: baseline - 3, rpp: 25 });
      expect(last.awards.length).toBeGreaterThan(0);
      expect(last.awards.length).toBeLessThanOrEqual(3 + 2);
      expect(last.hasMore).toBe(false);
    });

    it('a broad search reports the 10000 cap and hasMore', async () => {
      const result = await client.searchAwards({ keyword: 'climate', rpp: 5 });
      expect(result.totalResults).toBe(NSF_RESULT_CAP);
      expect(result.hasMore).toBe(true);
      expect(result.awards).toHaveLength(5);
    });

    it('serves the very last record under the cap (offset 9999, rpp 1)', async () => {
      const result = await client.searchAwards({ keyword: 'climate', offset: 9999, rpp: 1 });
      expect(result.awards).toHaveLength(1);
      expect(result.hasMore).toBe(false);
    });

    // The API answers offset + rpp > 10000 with a FATAL AwardAPI-004
    // serviceNotification (HTTP 200, no records). The client shortens rpp to
    // the records left under the cap, and treats FATAL notices as errors.
    it('a page that crosses the 10000 cap returns the remaining records or throws', async () => {
      let result;
      try {
        result = await client.searchAwards({ keyword: 'climate', offset: 9990, rpp: 25 });
      } catch (error) {
        expect((error as Error).message).toMatch(/AwardAPI-004/);
        return;
      }
      expect(result.awards).toHaveLength(10);
    });

    it('clamps rpp above 25 to 25', async () => {
      // The raw API itself would serve 100 here
      const result = await client.searchAwards({ keyword: KEYWORD, rpp: 100 });
      expect(result.awards).toHaveLength(NSF_MAX_PAGE_SIZE);
      expect(result.hasMore).toBe(true);
    });

    it('active + expired partition the result set', async () => {
      const [all, active, expired] = await Promise.all([
        client.searchAwards({ keyword: KEYWORD, rpp: 1 }),
        client.searchAwards({ keyword: KEYWORD, ActiveAwards: true, rpp: 1 }),
        client.searchAwards({ keyword: KEYWORD, ExpiredAwards: true, rpp: 1 })
      ]);
      expect(active.totalResults).toBeGreaterThan(0);
      expect(expired.totalResults).toBeGreaterThan(0);
      expect(active.totalResults + expired.totalResults).toBe(all.totalResults);
    });
  });

  describe('every search parameter filters', () => {
    it('ActiveAwards', async () => {
      await expectFiltered({ ActiveAwards: true }, (a) => a.activeAwd === true);
    });

    it('ExpiredAwards', async () => {
      await expectFiltered({ ExpiredAwards: true }, (a) => a.activeAwd === false);
    });

    it('awardeeStateCode', async () => {
      await expectFiltered({ awardeeStateCode: 'AZ' }, (a) => a.awardeeStateCode === 'AZ');
    });

    it('awardeeCity', async () => {
      await expectFiltered(
        { awardeeCity: 'Tucson' },
        (a) => a.awardeeCity?.toUpperCase() === 'TUCSON'
      );
    });

    it('awardeeZipCode', async () => {
      await expectFiltered({ awardeeZipCode: '85721' }, (a) =>
        String(a.awardeeZipCode).startsWith('85721')
      );
    });

    it('awardeeDistrictCode', async () => {
      await expectFiltered(
        { awardeeDistrictCode: 'AZ07' },
        (a) => a.awardeeDistrictCode === 'AZ07'
      );
    });

    it('awardeeName matches the phrase, not any word', async () => {
      await expectFiltered(
        { awardeeName: 'University of Arizona' },
        (a) => a.awardeeName === 'University of Arizona'
      );
    });

    it('awardeeCountryCode', async () => {
      // Every wildfire awardee is in the US, so US equals the baseline; check
      // the predicate there and the narrowing with CA (no keyword)
      const us = await client.searchAwards({ keyword: KEYWORD, awardeeCountryCode: 'US', rpp: 25 });
      expect(us.awards.length).toBeGreaterThan(0);
      expect(us.awards.every((a) => a.awardeeCountryCode === 'US')).toBe(true);

      const ca = await client.searchAwards({ awardeeCountryCode: 'CA', rpp: 25 });
      expect(ca.totalResults).toBeGreaterThan(0);
      expect(ca.totalResults).toBeLessThan(NSF_RESULT_CAP);
      expect(ca.awards.length).toBeGreaterThan(0);
      expect(ca.awards.filter((a) => a.awardeeCountryCode !== 'CA').map((a) => a.id)).toEqual([]);
    });

    it('perfCountryCode', async () => {
      await expectFiltered({ perfCountryCode: 'US' }, (a) => a.perfCountryCode === 'US');

      const ca = await client.searchAwards({ perfCountryCode: 'CA', rpp: 25 });
      expect(ca.totalResults).toBeGreaterThan(0);
      expect(ca.totalResults).toBeLessThan(NSF_RESULT_CAP);
      expect(ca.awards.filter((a) => a.perfCountryCode !== 'CA').map((a) => a.id)).toEqual([]);
    });

    it('perfStateCode', async () => {
      await expectFiltered({ perfStateCode: 'CA' }, (a) => a.perfStateCode === 'CA');
    });

    it('perfLocation matches the phrase', async () => {
      await expectFiltered(
        { perfLocation: 'University of Arizona' },
        (a) => a.perfLocation === 'University of Arizona'
      );
    });

    it('ueiNumber', async () => {
      await expectFiltered({ ueiNumber: 'ED44Y3W6P7B9' }, (a) => a.ueiNumber === 'ED44Y3W6P7B9');
    });

    it('parentUeiNumber', async () => {
      await expectFiltered(
        { parentUeiNumber: 'NKJGJQYQJKR3' },
        (a) => a.parentUeiNumber === 'NKJGJQYQJKR3'
      );
    });

    it('cfdaNumber', async () => {
      // Records list every number, e.g. "47.050, 47.084"
      await expectFiltered({ cfdaNumber: '47.050' }, (a) =>
        String(a.cfdaNumber).includes('47.050')
      );
    });

    it('transType', async () => {
      await expectFiltered(
        { transType: 'Continuing Grant' },
        (a) => a.transType === 'Continuing Grant'
      );
    });

    it('fundProgramName matches the phrase', async () => {
      // Values are upper case and list every program, comma-separated
      await expectFiltered({ fundProgramName: 'Ecosystem Studies' }, (a) =>
        String(a.fundProgramName).toLowerCase().includes('ecosystem studies')
      );
    });

    it('startDateStart / startDateEnd (yyyy-mm-dd input is normalized)', async () => {
      await expectFiltered({ startDateStart: '2020-01-01', startDateEnd: '12/31/2020' }, (a) =>
        between(a.startDate, '01/01/2020', '12/31/2020')
      );
    });

    it('expDateStart / expDateEnd', async () => {
      await expectFiltered({ expDateStart: '01/01/2020', expDateEnd: '12/31/2020' }, (a) =>
        between(a.expDate, '01/01/2020', '12/31/2020')
      );
    });

    it('dateStart / dateEnd filter on the award action date ("date")', async () => {
      await expectFiltered({ dateStart: '01/01/2020', dateEnd: '12/31/2020' }, (a) =>
        between(a.date, '01/01/2020', '12/31/2020')
      );
    });

    it('estimatedTotalAmtFrom / To compare as numbers', async () => {
      await expectFiltered(
        { estimatedTotalAmtFrom: 1000000, estimatedTotalAmtTo: 5000000 },
        (a) =>
          typeof a.estimatedTotalAmt === 'number' &&
          a.estimatedTotalAmt >= 1000000 &&
          a.estimatedTotalAmt <= 5000000
      );
    });

    it('fundsObligatedAmtFrom / To compare as numbers', async () => {
      await expectFiltered(
        { fundsObligatedAmtFrom: 1000000, fundsObligatedAmtTo: 5000000 },
        (a) =>
          typeof a.fundsObligatedAmt === 'number' &&
          a.fundsObligatedAmt >= 1000000 &&
          a.fundsObligatedAmt <= 5000000
      );
    });

    it('id', async () => {
      const result = await client.searchAwards({ id: '1114898' });
      expect(result.totalResults).toBe(1);
      expect(result.awards.map((a) => a.id)).toEqual(['1114898']);
    });

    it('piFirstName + piLastName narrows piLastName alone', async () => {
      const both = await client.searchAwards({ piFirstName: 'Tyson', piLastName: 'Swetnam' });
      const last = await client.searchAwards({ piLastName: 'Swetnam' });
      expect(both.awards.length).toBeGreaterThanOrEqual(3);
      expect(
        both.awards.every((a) => a.piFirstName === 'Tyson' && a.piLastName === 'Swetnam')
      ).toBe(true);
      // piLastName alone also finds Thomas W Swetnam's awards
      expect(last.totalResults).toBeGreaterThan(both.totalResults);
      expect(last.awards.some((a) => a.piFirstName === 'Thomas')).toBe(true);
    });

    it('pdPIName takes a full name', async () => {
      const result = await client.searchAwards({ pdPIName: 'Tyson Swetnam' });
      expect(result.awards.length).toBeGreaterThanOrEqual(3);
      expect(
        result.awards.every((a) => {
          const w = words(a.pdPIName);
          return w.includes('tyson') && w.includes('swetnam');
        })
      ).toBe(true);
    });

    // search_by_pi relies on this: piLastName also matches longer surnames
    // (Roos -> Roosevelt), pdPIName matches whole words of the name
    it('piLastName is a prefix match; pdPIName matches whole words', async () => {
      const prefix = await client.searchAwards({ piLastName: 'Roos', rpp: 250 });
      expect(prefix.awards.some((a) => !words(a.piLastName).includes('roos'))).toBe(true);

      const full = await client.searchAwards({ pdPIName: 'Christopher Roos' });
      expect(full.awards.length).toBeGreaterThan(0);
      expect(
        full.awards.every((a) => {
          const w = words(a.pdPIName);
          return w.includes('christopher') && w.includes('roos');
        })
      ).toBe(true);
      const loose = await client.searchAwards({ piFirstName: 'Christopher', piLastName: 'Roos' });
      expect(loose.totalResults).toBeGreaterThan(full.totalResults);

      const surname = await client.searchAwards({ pdPIName: 'Roos', piLastName: 'Roos', rpp: 250 });
      expect(surname.totalResults).toBeLessThan(prefix.totalResults);
      expect(surname.awards.some((a) => words(a.pdPIName).includes('roosevelt'))).toBe(false);
    });

    it('a keyword with two quoted phrases matches almost nothing', async () => {
      const one = await client.searchAwards({ keyword: '"wildfire smoke"' });
      const two = await client.searchAwards({ keyword: '"wildfire smoke" "air quality"' });
      expect(one.totalResults).toBeGreaterThan(10);
      expect(two.totalResults).toBeLessThan(one.totalResults / 5);
    });

    it('coPDPI: full name matches the person, a last name every Co-PI with it', async () => {
      const full = await client.searchAwards({ coPDPI: 'Tyson Swetnam' });
      const last = await client.searchAwards({ coPDPI: 'Swetnam' });
      expect(full.awards.length).toBeGreaterThan(0);
      const namesTyson = (a: NSFAward): boolean =>
        (a.coPDPI ?? []).some(
          (p) => words(p.name).includes('tyson') && words(p.name).includes('swetnam')
        );
      expect(full.awards.filter((a) => !namesTyson(a)).map((a) => a.id)).toEqual([]);
      expect(last.totalResults).toBeGreaterThanOrEqual(full.totalResults);
      expect(
        last.awards.every((a) => (a.coPDPI ?? []).some((p) => words(p.name).includes('swetnam')))
      ).toBe(true);
    });
  });

  describe('record shape', () => {
    it('normalizes amounts, flags, people and the misspelled field', async () => {
      const award = await client.getAward('1114898');
      expect(award).not.toBeNull();
      const a = award as NSFAward;
      expect(typeof a.estimatedTotalAmt).toBe('number');
      expect(typeof a.fundsObligatedAmt).toBe('number');
      expect(a.estimatedTotalAmt).toBeGreaterThan(0);
      expect(typeof a.activeAwd).toBe('boolean');
      expect(a).not.toHaveProperty('piMiddeInitial');
      expect(a.piMiddleInitial).toBe('W');
      expect(Array.isArray(a.coPDPI)).toBe(true);
      expect(a.coPDPI!.length).toBeGreaterThan(0);
      for (const person of a.coPDPI!) {
        expect(typeof person.name).toBe('string');
        expect(person.name).not.toMatch(/@/);
        expect(typeof person.former).toBe('boolean');
      }
      expect(a.pi?.[0]).toEqual(
        expect.objectContaining({ name: 'Thomas W Swetnam', former: false })
      );
      // "" values are dropped rather than passed through
      expect(Object.values(a)).not.toContain('');
    });

    it('search records carry hasOutcomesReport', async () => {
      const withReport = await client.searchAwards({ id: '1114898' });
      const without = await client.searchAwards({ id: '9307607' });
      expect(withReport.awards[0].hasOutcomesReport).toBe(true);
      expect(without.awards[0].hasOutcomesReport).toBe(false);
    });
  });

  describe('detail and outcomes endpoints', () => {
    it('getAward returns the full record of 2632685', async () => {
      const award = await client.getAward('2632685');
      expect(award).not.toBeNull();
      expect(award!.id).toBe('2632685');
      expect(words(award!.pdPIName)).toEqual(expect.arrayContaining(['tyson', 'swetnam']));
      expect(award!.awardeeName).toBe('University of New Mexico');
      expect(typeof award!.estimatedTotalAmt).toBe('number');
      expect(award!.abstractText?.length).toBeGreaterThan(200);
    });

    it('getAward returns null for an unknown id', async () => {
      await expect(client.getAward('0000000')).resolves.toBeNull();
    });

    it('getProjectOutcomes returns the report of 1114898 as text and HTML', async () => {
      const outcomes = await client.getProjectOutcomes('1114898');
      expect(outcomes).not.toBeNull();
      expect(outcomes!.awardId).toBe('1114898');
      expect(outcomes!.outcomesReport.length).toBeGreaterThan(200);
      expect(outcomes!.outcomesReport).not.toMatch(/<\/?[a-z][^>]*>/i);
      expect(outcomes!.outcomesReportHtml).toMatch(/<[a-z]/i);
      expect(outcomes!.pdPIName).toBe('Thomas W Swetnam');
    });

    it('getProjectOutcomes returns null for an award without a report (9307607)', async () => {
      await expect(client.getProjectOutcomes('9307607')).resolves.toBeNull();
    });

    it('getProjectOutcomes returns null for an unknown id', async () => {
      await expect(client.getProjectOutcomes('0000000')).resolves.toBeNull();
    });
  });

  describe('errors', () => {
    it('surfaces an API-rejected parameter as an AwardAPI-002 error', async () => {
      const bad = { awardeeOrganization: 'x' } as unknown as NSFSearchParams;
      await expect(client.searchAwards(bad)).rejects.toThrow(/AwardAPI-002/);
    });

    it('rejects an invalid date before calling the API', async () => {
      await expect(
        client.searchAwards({ keyword: KEYWORD, startDateStart: 'yesterday' })
      ).rejects.toThrow(/Invalid date for startDateStart/);
    });
  });
});
