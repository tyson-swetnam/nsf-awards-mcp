/**
 * Unit tests for the tool input and output schemas.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { z } from 'zod';
import {
  AwardDetailsOutputSchema,
  AwardRecordSchema,
  GetAwardDetailsSchema,
  GetProjectOutcomesSchema,
  ProjectOutcomesOutputSchema,
  SearchByInstitutionSchema,
  SearchByPISchema,
  SearchNSFAwardsSchema,
  SearchOutputSchema
} from '../../src/types/mcp-tools.types.js';
import { toSearchParams } from '../../src/tools/search-awards.js';
import { buildSearchOutput } from '../../src/tools/shared.js';
import { normalizeAward, toSummary } from '../../src/utils/normalize.js';
import { htmlToText } from '../../src/utils/html-utils.js';
import type { NSFAward, RawNSFAward } from '../../src/types/nsf-api.types.js';

const FIXTURE_FILES = [
  'award-1114898.json',
  'award-former-copi.json',
  'award-9307607-no-report.json',
  'search-wildfire-page.json'
];

function rawAwards(file: string): RawNSFAward[] {
  const data = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', file), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return data.response.award;
}

const allAwards = (): NSFAward[] =>
  FIXTURE_FILES.flatMap((file) => rawAwards(file).map((raw) => normalizeAward(raw)));

/** The issues of a failed parse (fails the test if the parse succeeded) */
function issuesOf(schema: z.ZodType, input: unknown): z.core.$ZodIssue[] {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return result.success ? [] : result.error.issues;
}

describe('input schemas', () => {
  describe('defaults', () => {
    it('search_nsf_awards defaults offset, limit and detail', () => {
      expect(SearchNSFAwardsSchema.parse({})).toStrictEqual({
        offset: 0,
        limit: 25,
        detail: 'summary'
      });
    });

    it('search_by_institution defaults offset, limit and detail', () => {
      expect(SearchByInstitutionSchema.parse({ institutionName: 'MIT' })).toStrictEqual({
        institutionName: 'MIT',
        offset: 0,
        limit: 25,
        detail: 'summary'
      });
    });

    it('search_by_pi defaults includeCoPIs to false', () => {
      expect(SearchByPISchema.parse({ lastName: 'Swetnam' })).toStrictEqual({
        lastName: 'Swetnam',
        includeCoPIs: false,
        offset: 0,
        limit: 25,
        detail: 'summary'
      });
    });

    it('get_award_details includes the abstract but not publications by default', () => {
      expect(GetAwardDetailsSchema.parse({ awardId: '1114898' })).toStrictEqual({
        awardId: '1114898',
        includeAbstract: true,
        includePublications: false
      });
    });

    it('get_project_outcomes leaves out the HTML by default', () => {
      expect(GetProjectOutcomesSchema.parse({ awardId: '1114898' })).toStrictEqual({
        awardId: '1114898',
        includeHtml: false
      });
    });

    it('explicit values override the defaults', () => {
      expect(SearchNSFAwardsSchema.parse({ offset: 9999, limit: 1, detail: 'full' })).toStrictEqual(
        { offset: 9999, limit: 1, detail: 'full' }
      );
    });
  });

  describe('paging bounds', () => {
    const schemas = [
      ['search_nsf_awards', SearchNSFAwardsSchema, {}],
      ['search_by_institution', SearchByInstitutionSchema, { institutionName: 'MIT' }],
      ['search_by_pi', SearchByPISchema, { lastName: 'Swetnam' }]
    ] as const;

    it.each(schemas)('%s accepts limit 1..25 and offset 0..9999', (_name, schema, base) => {
      for (const limit of [1, 25]) {
        expect(schema.safeParse({ ...base, limit }).success).toBe(true);
      }
      for (const offset of [0, 9999]) {
        expect(schema.safeParse({ ...base, offset }).success).toBe(true);
      }
    });

    it.each(schemas)('%s rejects out-of-range paging', (_name, schema, base) => {
      for (const bad of [{ limit: 0 }, { limit: 26 }, { limit: 2.5 }]) {
        expect(issuesOf(schema, { ...base, ...bad })[0].path).toEqual(['limit']);
      }
      for (const bad of [{ offset: -1 }, { offset: 10000 }, { offset: 1.5 }]) {
        expect(issuesOf(schema, { ...base, ...bad })[0].path).toEqual(['offset']);
      }
    });
  });

  describe('dates', () => {
    it.each(['2024-01-15', '01/15/2024', ' 2024-02-29 '])('accepts %j', (value) => {
      expect(SearchNSFAwardsSchema.safeParse({ startDateFrom: value }).success).toBe(true);
    });

    it.each(['2024-02-30', '2023-02-29', '13/01/2024', '2024-13-01', 'not a date', 'yesterday'])(
      'rejects %j with a format message',
      (value) => {
        const issues = issuesOf(SearchNSFAwardsSchema, { startDateFrom: value });
        expect(issues).toHaveLength(1);
        expect(issues[0].path).toEqual(['startDateFrom']);
        expect(issues[0].message).toBe('Invalid date: expected mm/dd/yyyy or yyyy-mm-dd');
      }
    );

    it.each(['startDateFrom', 'startDateTo', 'expDateFrom', 'expDateTo', 'dateStart', 'dateEnd'])(
      'validates %s on search_nsf_awards',
      (field) => {
        const issues = issuesOf(SearchNSFAwardsSchema, { [field]: '2024-02-30' });
        expect(issues[0].path).toEqual([field]);
      }
    );

    it('validates dates on search_by_institution and search_by_pi', () => {
      expect(
        issuesOf(SearchByInstitutionSchema, { institutionName: 'MIT', expDateTo: 'soon' })[0]
      ).toMatchObject({
        path: ['expDateTo'],
        message: 'Invalid date: expected mm/dd/yyyy or yyyy-mm-dd'
      });
      expect(
        issuesOf(SearchByPISchema, { lastName: 'Swetnam', startDateTo: '2024-99-99' })[0]
      ).toMatchObject({
        path: ['startDateTo'],
        message: 'Invalid date: expected mm/dd/yyyy or yyyy-mm-dd'
      });
    });

    it('keeps the date as given (normalizing is the client job)', () => {
      expect(SearchNSFAwardsSchema.parse({ startDateFrom: '2024-01-15' }).startDateFrom).toBe(
        '2024-01-15'
      );
    });
  });

  describe('ranges', () => {
    it.each([
      ['startDateFrom', 'startDateTo'],
      ['expDateFrom', 'expDateTo'],
      ['dateStart', 'dateEnd']
    ])('rejects %s after %s, comparing across formats', (fromKey, toKey) => {
      const issues = issuesOf(SearchNSFAwardsSchema, {
        [fromKey]: '2024-06-01',
        [toKey]: '01/01/2024'
      });
      expect(issues).toHaveLength(1);
      expect(issues[0].path).toEqual([toKey]);
      expect(issues[0].message).toBe(`${fromKey} (06/01/2024) is after ${toKey} (01/01/2024)`);
    });

    it('accepts an ordered or single-day range', () => {
      expect(
        SearchNSFAwardsSchema.safeParse({ startDateFrom: '2024-01-01', startDateTo: '06/01/2024' })
          .success
      ).toBe(true);
      expect(
        SearchNSFAwardsSchema.safeParse({ startDateFrom: '2024-01-01', startDateTo: '01/01/2024' })
          .success
      ).toBe(true);
    });

    it.each([
      ['estimatedTotalAmtFrom', 'estimatedTotalAmtTo'],
      ['fundsObligatedAmtFrom', 'fundsObligatedAmtTo']
    ])('rejects %s greater than %s', (fromKey, toKey) => {
      const issues = issuesOf(SearchNSFAwardsSchema, { [fromKey]: 500000, [toKey]: 1000 });
      expect(issues).toHaveLength(1);
      expect(issues[0].path).toEqual([toKey]);
      expect(issues[0].message).toBe(`${fromKey} (500000) is greater than ${toKey} (1000)`);
    });

    it('accepts equal amounts and rejects negative ones', () => {
      expect(
        SearchNSFAwardsSchema.safeParse({ estimatedTotalAmtFrom: 5, estimatedTotalAmtTo: 5 })
          .success
      ).toBe(true);
      expect(issuesOf(SearchNSFAwardsSchema, { estimatedTotalAmtFrom: -1 })[0].path).toEqual([
        'estimatedTotalAmtFrom'
      ]);
    });

    it('checks ranges on search_by_institution and search_by_pi too', () => {
      expect(
        issuesOf(SearchByInstitutionSchema, {
          institutionName: 'MIT',
          estimatedTotalAmtFrom: 10,
          estimatedTotalAmtTo: 1
        })[0].path
      ).toEqual(['estimatedTotalAmtTo']);
      expect(
        issuesOf(SearchByPISchema, {
          lastName: 'Swetnam',
          expDateFrom: '2030-01-01',
          expDateTo: '2020-01-01'
        })[0]
      ).toMatchObject({
        path: ['expDateTo'],
        message: 'expDateFrom (01/01/2030) is after expDateTo (01/01/2020)'
      });
    });
  });

  describe('required names', () => {
    it('trims lastName and firstName', () => {
      expect(
        SearchByPISchema.parse({ lastName: '  Swetnam ', firstName: ' Tyson ' })
      ).toMatchObject({ lastName: 'Swetnam', firstName: 'Tyson' });
    });

    it.each([{}, { lastName: '' }, { lastName: '   ' }])('rejects lastName in %j', (input) => {
      expect(issuesOf(SearchByPISchema, input)[0].path).toEqual(['lastName']);
    });

    it('rejects a blank firstName', () => {
      expect(issuesOf(SearchByPISchema, { lastName: 'Li', firstName: '  ' })[0].path).toEqual([
        'firstName'
      ]);
    });

    it('trims institutionName', () => {
      expect(
        SearchByInstitutionSchema.parse({ institutionName: '  University of Arizona  ' })
          .institutionName
      ).toBe('University of Arizona');
    });

    it.each([{}, { institutionName: '' }, { institutionName: ' \t ' }])(
      'rejects institutionName in %j',
      (input) => {
        expect(issuesOf(SearchByInstitutionSchema, input)[0].path).toEqual(['institutionName']);
      }
    );
  });

  describe('award IDs', () => {
    it.each([GetAwardDetailsSchema, GetProjectOutcomesSchema])('trims numeric IDs', (schema) => {
      expect(schema.parse({ awardId: ' 1114898 ' }).awardId).toBe('1114898');
    });

    it.each(['abc', '1114898a', '11-14898', '', '12345678901', '1114898; DROP'])(
      'rejects %j',
      (awardId) => {
        for (const schema of [GetAwardDetailsSchema, GetProjectOutcomesSchema]) {
          const issues = issuesOf(schema, { awardId });
          expect(issues[0].path).toEqual(['awardId']);
          expect(issues[0].message).toBe('Award IDs are numeric (e.g. 2632685)');
        }
      }
    );
  });

  describe('removed and unknown fields', () => {
    it('strips the removed agency field so it never reaches the API', () => {
      const input = SearchNSFAwardsSchema.parse({ keyword: 'fire', agency: 'NSF' });
      expect(input).not.toHaveProperty('agency');
      expect(toSearchParams(input)).not.toHaveProperty('agency');
    });

    it('strips other unknown keys from every schema', () => {
      expect(
        SearchNSFAwardsSchema.parse({ sortBy: 'date', awardeeOrganization: 'X' })
      ).toStrictEqual({ offset: 0, limit: 25, detail: 'summary' });
      expect(SearchByPISchema.parse({ lastName: 'Li', coPDPI: 'X' })).not.toHaveProperty('coPDPI');
      expect(
        SearchByInstitutionSchema.parse({ institutionName: 'MIT', agency: 'NSF' })
      ).not.toHaveProperty('agency');
    });

    it('does not offer the parameters the API ignores', () => {
      const keys = Object.keys(SearchNSFAwardsSchema.shape);
      for (const removed of ['agency', 'awardAgencyCode', 'primaryProgram', 'sortBy', 'sortDir']) {
        expect(keys).not.toContain(removed);
      }
    });
  });

  describe('keyword syntax the API mishandles', () => {
    it.each([
      ['wildfire'],
      ['"wildfire smoke"'],
      ['"wildfire smoke" AND health'],
      ['CAREER AND "machine learning"'],
      ['(wildfire OR drought) AND smoke']
    ])('accepts %s', (keyword) => {
      expect(SearchNSFAwardsSchema.safeParse({ keyword }).success).toBe(true);
    });

    it.each([
      ['"wildfire smoke', 'unmatched double quote'],
      ['wildfire smoke"', 'unmatched double quote'],
      ['(wildfire', 'unmatched parenthesis'],
      ['wildfire)', 'unmatched parenthesis'],
      [')wildfire(', 'unmatched parenthesis'],
      ['"wildfire smoke" "air quality"', 'only one quoted phrase'],
      ['"wildfire smoke" AND "air quality"', 'only one quoted phrase']
    ])('rejects %s', (keyword, message) => {
      const issues = issuesOf(SearchNSFAwardsSchema, { keyword });
      expect(issues).toHaveLength(1);
      expect(issues[0].path).toEqual(['keyword']);
      expect(issues[0].message).toContain(message);
    });
  });

  it('rejects an unknown status and detail', () => {
    expect(issuesOf(SearchNSFAwardsSchema, { status: 'pending' })[0].path).toEqual(['status']);
    expect(issuesOf(SearchNSFAwardsSchema, { detail: 'brief' })[0].path).toEqual(['detail']);
  });
});

describe('output schemas', () => {
  it('AwardRecordSchema accepts every normalized fixture, keeping extra fields', () => {
    for (const award of allAwards()) {
      const parsed = AwardRecordSchema.parse(award);
      expect(parsed).toEqual(award);
      expect(parsed.ueiNumber).toBe(award.ueiNumber);
    }
  });

  it('AwardRecordSchema accepts summaries (Co-PIs as strings)', () => {
    for (const award of allAwards()) {
      expect(AwardRecordSchema.safeParse(toSummary(award)).success).toBe(true);
    }
  });

  it('AwardRecordSchema rejects raw records with string amounts', () => {
    const issues = issuesOf(AwardRecordSchema, rawAwards('award-1114898.json')[0]);
    expect(issues.map((i) => i.path[0])).toEqual(
      expect.arrayContaining(['estimatedTotalAmt', 'activeAwd'])
    );
  });

  it.each(['summary', 'full'] as const)('SearchOutputSchema accepts %s search output', (detail) => {
    const output = buildSearchOutput({
      awards: allAwards(),
      totalResults: 10000,
      offset: 25,
      limit: 25,
      hasMore: true,
      detail
    });
    expect(SearchOutputSchema.parse(output)).toEqual(output);
  });

  it('SearchOutputSchema accepts printFields output and empty pages', () => {
    const projected = buildSearchOutput({
      awards: allAwards(),
      totalResults: 6,
      offset: 0,
      limit: 25,
      hasMore: false,
      detail: 'summary',
      printFields: 'id,abstractText,fundsObligated'
    });
    expect(SearchOutputSchema.safeParse(projected).success).toBe(true);

    const empty = buildSearchOutput({
      awards: [],
      totalResults: 0,
      offset: 0,
      limit: 25,
      hasMore: false,
      detail: 'summary'
    });
    expect(SearchOutputSchema.safeParse(empty).success).toBe(true);
  });

  it('AwardDetailsOutputSchema accepts a full record', () => {
    const award = allAwards()[0];
    expect(AwardDetailsOutputSchema.parse({ award })).toEqual({ award });
  });

  it('ProjectOutcomesOutputSchema accepts a report with and without HTML', () => {
    const raw = rawAwards('award-1114898.json')[0];
    const html = raw.projectOutComesReport as string;
    const report = {
      awardId: raw.id,
      title: raw.title,
      pdPIName: raw.pdPIName,
      awardeeName: raw.awardeeName,
      startDate: raw.startDate,
      expDate: raw.expDate,
      outcomesReport: htmlToText(html)
    };
    expect(ProjectOutcomesOutputSchema.parse(report)).toEqual(report);
    expect(
      ProjectOutcomesOutputSchema.safeParse({ ...report, outcomesReportHtml: html }).success
    ).toBe(true);
    expect(issuesOf(ProjectOutcomesOutputSchema, { awardId: raw.id })[0].path).toEqual([
      'outcomesReport'
    ]);
  });
});
