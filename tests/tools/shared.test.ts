/**
 * Unit tests for the shared tool helpers: statusParams, shapeAward and the
 * search result envelope built by buildSearchOutput.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  NotFoundError,
  buildSearchOutput,
  shapeAward,
  statusParams
} from '../../src/tools/shared.js';
import { PUBLICATION_FIELDS, SUMMARY_FIELDS, normalizeAward } from '../../src/utils/normalize.js';
import type { NSFAward, RawNSFAward } from '../../src/types/nsf-api.types.js';

function rawAwards(file: string): RawNSFAward[] {
  const data = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', file), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return data.response.award;
}

/** A fresh normalized award from a fixture (re-parsed every call, so tests can't leak) */
function award(file: string, index = 0, overrides: Partial<RawNSFAward> = {}): NSFAward {
  return normalizeAward({ ...rawAwards(file)[index], ...overrides });
}

const wildfirePage = (): NSFAward[] =>
  rawAwards('search-wildfire-page.json').map((raw) => normalizeAward(raw));

/** 25 distinct awards (a full page) */
const fullPage = (): NSFAward[] =>
  Array.from({ length: 25 }, (_, i) =>
    award('search-wildfire-page.json', i % 3, { id: String(3000000 + i) })
  );

const baseEnvelope = {
  offset: 0,
  limit: 25,
  hasMore: false,
  detail: 'summary' as const
};

describe('NotFoundError', () => {
  it('is an Error with its own name and the given message', () => {
    const error = new NotFoundError('No NSF award found with ID 1');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('NotFoundError');
    expect(error.message).toBe('No NSF award found with ID 1');
  });
});

describe('statusParams', () => {
  it.each([
    ['active', undefined, { ActiveAwards: true }],
    ['expired', undefined, { ExpiredAwards: true }],
    ['all', undefined, {}],
    [undefined, undefined, {}],
    [undefined, false, { ActiveAwards: true }],
    [undefined, true, {}],
    // An explicit status beats the deprecated flag
    ['expired', false, { ExpiredAwards: true }],
    ['all', false, {}],
    ['active', true, { ActiveAwards: true }]
  ] as const)('status=%s includeExpired=%s -> %j', (status, includeExpired, expected) => {
    expect(statusParams(status, includeExpired)).toStrictEqual(expected);
  });
});

describe('shapeAward', () => {
  it('summary keeps only SUMMARY_FIELDS, in order, with Co-PI names as strings', () => {
    const a = award('award-1114898.json');
    const summary = shapeAward(a, 'summary');

    expect(Object.keys(summary)).toEqual(SUMMARY_FIELDS.filter((f) => a[f] !== undefined));
    expect(summary).not.toHaveProperty('abstractText');
    expect(summary).not.toHaveProperty('projectOutComesReport');
    expect(summary).not.toHaveProperty('jrnl');
    expect(summary).toMatchObject({
      id: '1114898',
      pdPIName: 'Thomas W Swetnam',
      awardeeName: 'University of Arizona',
      estimatedTotalAmt: 1498027,
      fundsObligatedAmt: 1498027,
      activeAwd: false,
      hasOutcomesReport: true,
      coPDPI: ['Robert Keane', 'T J Ferguson', 'Matthew J Liebmann', 'Christopher I Roos']
    });
  });

  it('summary marks former Co-PIs with " (Former)"', () => {
    const summary = shapeAward(award('award-former-copi.json'), 'summary');
    expect(summary.coPDPI).toEqual([
      'John A Pojman',
      'Genevieve Palardy',
      'Jimmy Lawrence',
      'Dong LAO',
      'Mingxuan Sun (Former)'
    ]);
  });

  it('full returns every field except the outcomes report and publications', () => {
    const a = award('award-1114898.json');
    const full = shapeAward(a, 'full');

    const { projectOutComesReport, jrnl, publicationResearch, publicationConference, ...rest } = a;
    expect(typeof projectOutComesReport).toBe('string');
    expect(jrnl).toBeDefined();
    expect(publicationResearch).toBeDefined();
    expect(publicationConference).toBeUndefined();
    expect(full).toEqual(rest);
    for (const field of ['projectOutComesReport', ...PUBLICATION_FIELDS]) {
      expect(full).not.toHaveProperty(field);
    }
    expect(typeof full.abstractText).toBe('string');
    expect(full.coPDPI).toContainEqual({
      name: 'Robert Keane',
      email: 'rkeane@fs.fed.us',
      former: false
    });
  });

  it('printFields wins over detail and ignores unknown names and whitespace', () => {
    const a = award('award-1114898.json');
    expect(shapeAward(a, 'full', 'id,jrnl,projectOutComesReport')).toStrictEqual({
      id: '1114898',
      jrnl: a.jrnl,
      projectOutComesReport: a.projectOutComesReport
    });
    expect(shapeAward(a, 'full', 'id, title ,bogusField,,estimatedTotalAmt')).toStrictEqual({
      id: '1114898',
      title: a.title,
      estimatedTotalAmt: 1498027
    });
    expect(shapeAward(a, 'summary', 'abstractText')).toStrictEqual({
      abstractText: a.abstractText
    });
  });
});

describe('buildSearchOutput', () => {
  it('builds the envelope for a page with more results', () => {
    const output = buildSearchOutput({
      ...baseEnvelope,
      awards: wildfirePage(),
      totalResults: 981,
      limit: 3,
      hasMore: true
    });

    expect(output).toMatchObject({
      totalResults: 981,
      offset: 0,
      limit: 3,
      returned: 3,
      hasMore: true,
      nextOffset: 3,
      capped: false
    });
    expect(output.awards.map((a) => a.id)).toEqual(['2535052', '2623880', '2539349']);
  });

  it('omits nextOffset when there are no more results', () => {
    const output = buildSearchOutput({
      ...baseEnvelope,
      awards: wildfirePage(),
      totalResults: 3
    });
    expect(output.hasMore).toBe(false);
    expect(output).not.toHaveProperty('nextOffset');
    expect(output.returned).toBe(3);
  });

  it('nextOffset counts from the offset by the awards actually returned', () => {
    const output = buildSearchOutput({
      ...baseEnvelope,
      awards: wildfirePage(),
      totalResults: 981,
      offset: 50,
      hasMore: true
    });
    expect(output.nextOffset).toBe(53);
    expect(output.offset).toBe(50);
    expect(output.limit).toBe(25);
  });

  it('reports no more results for an empty page even if told hasMore', () => {
    const output = buildSearchOutput({
      ...baseEnvelope,
      awards: [],
      totalResults: 981,
      offset: 975,
      hasMore: true
    });
    expect(output.hasMore).toBe(false);
    expect(output).not.toHaveProperty('nextOffset');
    expect(output.returned).toBe(0);
    expect(output.pageSummary).toEqual({ totalEstimatedAmt: 0, byInstitution: {}, byProgram: {} });
  });

  describe('the 10,000 record cap', () => {
    it('offers a nextOffset below the cap', () => {
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: fullPage(),
        totalResults: 10000,
        offset: 9950,
        hasMore: true
      });
      expect(output.hasMore).toBe(true);
      expect(output.nextOffset).toBe(9975);
      expect(output.capped).toBe(true);
    });

    it('never offers a nextOffset at the cap', () => {
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: fullPage(),
        totalResults: 10000,
        offset: 9975,
        hasMore: true
      });
      expect(output.hasMore).toBe(false);
      expect(output).not.toHaveProperty('nextOffset');
    });

    it('never offers a nextOffset past the cap', () => {
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: fullPage(),
        totalResults: 10000,
        offset: 9990,
        hasMore: true
      });
      expect(output.hasMore).toBe(false);
      expect(output).not.toHaveProperty('nextOffset');
    });

    it.each([
      [9999, false],
      [10000, true],
      [10001, true],
      [0, false]
    ])('totalResults %i -> capped %s', (totalResults, capped) => {
      const output = buildSearchOutput({ ...baseEnvelope, awards: [], totalResults });
      expect(output.capped).toBe(capped);
    });
  });

  describe('pageSummary', () => {
    it('sums amounts as numbers (regression: string amounts once concatenated)', () => {
      // Raw amounts are the strings "1113000", "206823", "888026"
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: wildfirePage(),
        totalResults: 981
      });
      expect(output.pageSummary.totalEstimatedAmt).toBe(1113000 + 206823 + 888026);
      expect(typeof output.pageSummary.totalEstimatedAmt).toBe('number');
    });

    it('counts awards per institution and per program', () => {
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: [...wildfirePage(), award('award-former-copi.json')],
        totalResults: 4
      });
      expect(output.pageSummary).toEqual({
        totalEstimatedAmt: 2207849 + 1749000,
        byInstitution: {
          'University of Montana': 1,
          'University of Wyoming': 1,
          'Boise State University': 1,
          'Louisiana State University': 1
        },
        byProgram: {
          'EGF-EPSCoR Graduate Fellowship': 2,
          'Fire Science Innovations': 1,
          'WaLCZ-Water, Land, & Crit Zone': 1
        }
      });
    });

    it('falls back to awardee, then "Unknown", and treats missing amounts as 0', () => {
      const awardeeOnly = award('award-1114898.json', 0, {
        awardeeName: undefined,
        fundProgramName: undefined,
        estimatedTotalAmt: undefined
      });
      const nameless = award('award-1114898.json', 0, {
        id: '1',
        awardeeName: undefined,
        awardee: undefined
      });
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: [awardeeOnly, nameless],
        totalResults: 2
      });
      expect(output.pageSummary).toEqual({
        totalEstimatedAmt: 1498027,
        byInstitution: { 'UNIVERSITY OF ARIZONA': 1, Unknown: 1 },
        byProgram: { Unknown: 1, 'DYN COUPLED NATURAL-HUMAN': 1 }
      });
    });

    it('summarizes the page even when printFields leaves the amount out', () => {
      const output = buildSearchOutput({
        ...baseEnvelope,
        awards: wildfirePage(),
        totalResults: 3,
        printFields: 'id'
      });
      expect(output.awards).toEqual([{ id: '2535052' }, { id: '2623880' }, { id: '2539349' }]);
      expect(output.pageSummary.totalEstimatedAmt).toBe(2207849);
    });
  });

  it('shapes awards by detail', () => {
    const summary = buildSearchOutput({
      ...baseEnvelope,
      awards: wildfirePage(),
      totalResults: 3
    });
    const full = buildSearchOutput({
      ...baseEnvelope,
      awards: wildfirePage(),
      totalResults: 3,
      detail: 'full'
    });
    expect(summary.awards[0]).not.toHaveProperty('abstractText');
    expect(summary.awards[0].coPDPI).toEqual([
      'Douglas J Emlen',
      'Robert O Hall',
      'Ke Wu',
      'Cory Palmer'
    ]);
    expect(full.awards[0]).toHaveProperty('abstractText');
    expect(full.awards[0].pi).toEqual([
      { name: 'Paul Lukacs', email: 'paul.lukacs@umontana.edu', former: false }
    ]);
  });
});
