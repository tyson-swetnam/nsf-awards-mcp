/**
 * Unit tests for record normalization, run against real NSF API records
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import {
  PUBLICATION_FIELDS,
  SUMMARY_FIELDS,
  normalizeAward,
  parseFieldList,
  parsePerson,
  pickFields,
  toSummary
} from '../../src/utils/normalize';
import type { RawNSFAward } from '../../src/types/nsf-api.types';

const FIXTURES = join(__dirname, '..', 'fixtures');

/** Fresh copy of the first raw award in a fixture */
function raw(name: string): RawNSFAward {
  const body = JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return body.response.award[0];
}

function rawPage(name: string): RawNSFAward[] {
  const body = JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return body.response.award;
}

/** Minimal raw record with overrides */
function minimal(overrides: Partial<RawNSFAward> & Record<string, unknown>): RawNSFAward {
  return { id: '1', ...overrides };
}

describe('parsePerson', () => {
  it('splits name and trailing email', () => {
    expect(parsePerson('Thomas W Swetnam tswetnam@ltrr.arizona.edu')).toEqual({
      name: 'Thomas W Swetnam',
      email: 'tswetnam@ltrr.arizona.edu',
      former: false
    });
  });

  it('handles an entry without an email (no email key)', () => {
    const person = parsePerson('Robert Keane');
    expect(person).toEqual({ name: 'Robert Keane', former: false });
    expect(person).not.toHaveProperty('email');
  });

  it('marks "(Former)" people and removes the marker from the name', () => {
    expect(parsePerson('Nirav C Merchant (Former) nirav@email.arizona.edu')).toEqual({
      name: 'Nirav C Merchant',
      email: 'nirav@email.arizona.edu',
      former: true
    });
    expect(parsePerson('Mingxuan Sun (former)')).toEqual({ name: 'Mingxuan Sun', former: true });
  });

  it('collapses repeated and surrounding whitespace', () => {
    expect(parsePerson('  Jane   Q    Doe   jane@example.org  ')).toEqual({
      name: 'Jane Q Doe',
      email: 'jane@example.org',
      former: false
    });
    expect(parsePerson('Jane  (Former)   Doe')).toEqual({ name: 'Jane Doe', former: true });
  });

  it('keeps a lone word as the name even if it looks like an email', () => {
    expect(parsePerson('someone@example.org')).toEqual({
      name: 'someone@example.org',
      former: false
    });
  });

  it('only treats the last word as an email when it contains @', () => {
    expect(parsePerson('T J Ferguson')).toEqual({ name: 'T J Ferguson', former: false });
  });
});

describe('normalizeAward', () => {
  describe('award 1114898 (report, Co-PIs, publications)', () => {
    const award = normalizeAward(raw('award-1114898.json'));

    it('converts amount strings to numbers', () => {
      expect(award.estimatedTotalAmt).toBe(1498027);
      expect(award.fundsObligatedAmt).toBe(1498027);
      // Amounts are numbers, so summing them adds rather than concatenates
      expect((award.estimatedTotalAmt ?? 0) + (award.fundsObligatedAmt ?? 0)).toBe(2996054);
    });

    it('converts "true"/"false" and "1"/"0" flags to booleans', () => {
      expect(award.activeAwd).toBe(false);
      expect(award.histAwd).toBe(false);
      expect(award.publicAccessMandate).toBe(false);
    });

    it('parses pi and coPDPI entries', () => {
      expect(award.pi).toEqual([
        { name: 'Thomas W Swetnam', email: 'tswetnam@ltrr.arizona.edu', former: false }
      ]);
      expect(award.coPDPI).toEqual([
        { name: 'Robert Keane', email: 'rkeane@fs.fed.us', former: false },
        { name: 'T J Ferguson', email: 'tjf@email.arizona.edu', former: false },
        { name: 'Matthew J Liebmann', email: 'liebmann@fas.harvard.edu', former: false },
        { name: 'Christopher I Roos', email: 'croos@smu.edu', former: false }
      ]);
    });

    it('renames piMiddeInitial to piMiddleInitial', () => {
      expect(award.piMiddleInitial).toBe('W');
      expect(award).not.toHaveProperty('piMiddeInitial');
    });

    it('drops "" fields', () => {
      expect(award).not.toHaveProperty('poEmail');
      expect(award).not.toHaveProperty('poPhone');
      expect(award.poName).toBe('Sarah Ruth');
    });

    it('keeps primaryProgram as an array', () => {
      expect(award.primaryProgram).toEqual(['01001112DB NSF RESEARCH & RELATED ACTIVIT']);
    });

    it('flags and keeps the outcomes report', () => {
      expect(award.hasOutcomesReport).toBe(true);
      expect(award.projectOutComesReport).toMatch(/^<div class="porColContainerWBG">/);
    });

    it('passes other fields through unchanged', () => {
      const source = raw('award-1114898.json');
      expect(award.id).toBe('1114898');
      expect(award.title).toBe(source.title);
      expect(award.fundsObligated).toEqual(['FY 2011 = $1,498,027.00']);
      expect(award.jrnl).toEqual(source.jrnl);
      expect(award.publicationResearch).toEqual(source.publicationResearch);
      expect(award.startDate).toBe('09/01/2011');
      expect(award.cfdaNumber).toBe('47.050');
    });
  });

  describe('award 2535322 (former Co-PI)', () => {
    const award = normalizeAward(raw('award-former-copi.json'));

    it('marks the former Co-PI and strips the marker', () => {
      expect(award.coPDPI).toHaveLength(5);
      expect(award.coPDPI![4]).toEqual({
        name: 'Mingxuan Sun',
        email: 'msun11@lsu.edu',
        former: true
      });
      expect(award.coPDPI!.slice(0, 4).every((p) => !p.former)).toBe(true);
    });

    it('converts flags, including "1" to true', () => {
      expect(award.activeAwd).toBe(true);
      expect(award.histAwd).toBe(false);
      expect(award.publicAccessMandate).toBe(true);
    });

    it('drops the empty parentUeiNumber and has no middle initial', () => {
      expect(award).not.toHaveProperty('parentUeiNumber');
      expect(award).not.toHaveProperty('piMiddleInitial');
      expect(award).not.toHaveProperty('piMiddeInitial');
    });

    it('keeps multiple primary programs', () => {
      expect(award.primaryProgram).toEqual([
        '01002627DB NSF RESEARCH & RELATED ACTIVIT',
        '04002627DB NSF STEM Education'
      ]);
    });

    it('has no outcomes report', () => {
      expect(award.hasOutcomesReport).toBe(false);
      expect(award.estimatedTotalAmt).toBe(1749000);
    });
  });

  describe('award 9307607 (old award, no report)', () => {
    const award = normalizeAward(raw('award-9307607-no-report.json'));

    it('normalizes amounts and flags', () => {
      expect(award.id).toBe('9307607');
      expect(award.estimatedTotalAmt).toBe(15000);
      expect(award.fundsObligatedAmt).toBe(15000);
      expect(award.activeAwd).toBe(false);
      expect(award.publicAccessMandate).toBe(false);
    });

    it('has no report and no coPDPI', () => {
      expect(award.hasOutcomesReport).toBe(false);
      expect(award).not.toHaveProperty('projectOutComesReport');
      expect(award).not.toHaveProperty('coPDPI');
    });
  });

  it('normalizes every record on the search page', () => {
    const awards = rawPage('search-wildfire-page.json').map(normalizeAward);

    expect(
      awards.map((a) => [a.id, a.estimatedTotalAmt, a.fundsObligatedAmt, a.activeAwd])
    ).toEqual([
      ['2535052', 1113000, 1113000, true],
      ['2623880', 206823, 206823, true],
      ['2539349', 888026, 714878, true]
    ]);
    for (const award of awards) {
      expect(Object.values(award)).not.toContain('');
      expect(award).not.toHaveProperty('piMiddeInitial');
      expect(Array.isArray(award.primaryProgram)).toBe(true);
    }
  });

  describe('amounts', () => {
    it.each([
      ['1498027', 1498027],
      ['0', 0],
      ['$1,498,027.00', 1498027],
      [' 2500 ', 2500],
      ['1234.5', 1234.5]
    ])('converts %p to %p', (input, expected) => {
      expect(normalizeAward(minimal({ estimatedTotalAmt: input })).estimatedTotalAmt).toBe(
        expected
      );
    });

    it.each(['', '   ', 'n/a', '12abc'])('drops unparseable amount %p', (input) => {
      const award = normalizeAward(minimal({ estimatedTotalAmt: input, fundsObligatedAmt: input }));
      expect(award).not.toHaveProperty('estimatedTotalAmt');
      expect(award).not.toHaveProperty('fundsObligatedAmt');
    });

    it('keeps numeric amounts and drops non-finite ones', () => {
      expect(
        normalizeAward(minimal({ estimatedTotalAmt: 5 as unknown as string })).estimatedTotalAmt
      ).toBe(5);
      expect(
        normalizeAward(minimal({ estimatedTotalAmt: Infinity as unknown as string }))
      ).not.toHaveProperty('estimatedTotalAmt');
    });
  });

  describe('booleans', () => {
    it.each([
      ['true', true],
      ['false', false],
      ['1', true],
      ['0', false],
      ['TRUE', true],
      [' False ', false]
    ])('converts %p to %p', (input, expected) => {
      const award = normalizeAward(
        minimal({ activeAwd: input, histAwd: input, publicAccessMandate: input })
      );
      expect(award.activeAwd).toBe(expected);
      expect(award.histAwd).toBe(expected);
      expect(award.publicAccessMandate).toBe(expected);
    });

    it('keeps real booleans and drops unrecognized values', () => {
      expect(normalizeAward(minimal({ activeAwd: true as unknown as string })).activeAwd).toBe(
        true
      );
      const award = normalizeAward(minimal({ activeAwd: 'yes', histAwd: '' }));
      expect(award).not.toHaveProperty('activeAwd');
      expect(award).not.toHaveProperty('histAwd');
    });
  });

  describe('primaryProgram', () => {
    it('wraps a single string in an array', () => {
      expect(normalizeAward(minimal({ primaryProgram: 'app-0193' })).primaryProgram).toEqual([
        'app-0193'
      ]);
    });

    it('keeps an array', () => {
      expect(normalizeAward(minimal({ primaryProgram: ['a', 'b'] })).primaryProgram).toEqual([
        'a',
        'b'
      ]);
    });

    it('drops an empty string', () => {
      expect(normalizeAward(minimal({ primaryProgram: '' }))).not.toHaveProperty('primaryProgram');
    });
  });

  describe('people', () => {
    it('accepts a single string instead of an array', () => {
      expect(
        normalizeAward(minimal({ pi: 'Ann Lee ann@x.org' as unknown as string[] })).pi
      ).toEqual([{ name: 'Ann Lee', email: 'ann@x.org', former: false }]);
    });

    it('skips blank entries', () => {
      expect(normalizeAward(minimal({ coPDPI: ['', 'Bo Chen', '   '] })).coPDPI).toEqual([
        { name: 'Bo Chen', former: false }
      ]);
    });
  });

  it('drops an empty piMiddeInitial', () => {
    const award = normalizeAward(minimal({ piMiddeInitial: '' }));
    expect(award).not.toHaveProperty('piMiddleInitial');
    expect(award).not.toHaveProperty('piMiddeInitial');
  });

  it('removes every "" field and passes unknown fields through', () => {
    const award = normalizeAward(
      minimal({
        title: 'T',
        poEmail: '',
        parentUeiNumber: '',
        brandNewField: 'kept',
        nestedThing: { a: 1 },
        emptyNew: ''
      })
    );

    expect(award).toEqual({
      id: '1',
      title: 'T',
      brandNewField: 'kept',
      nestedThing: { a: 1 },
      hasOutcomesReport: false
    });
  });

  it('stringifies a numeric id', () => {
    expect(normalizeAward(minimal({ id: 42 as unknown as string })).id).toBe('42');
  });

  it.each([
    ['<p>Report</p>', true],
    ['   ', false],
    ['', false],
    [undefined, false]
  ])('sets hasOutcomesReport for report %p to %p', (report, expected) => {
    const award = normalizeAward(minimal({ projectOutComesReport: report }));
    expect(award.hasOutcomesReport).toBe(expected);
  });

  it('does not mutate the raw record', () => {
    const source = raw('award-1114898.json');
    const copy = JSON.parse(JSON.stringify(source)) as RawNSFAward;

    normalizeAward(source);

    expect(source).toEqual(copy);
  });
});

describe('toSummary', () => {
  it('keeps exactly the SUMMARY_FIELDS that are present, in SUMMARY_FIELDS order', () => {
    const award = normalizeAward(raw('award-1114898.json'));

    const summary = toSummary(award);

    expect(Object.keys(summary)).toEqual([...SUMMARY_FIELDS]);
    expect(summary).toEqual({
      id: '1114898',
      title: award.title,
      pdPIName: 'Thomas W Swetnam',
      coPDPI: ['Robert Keane', 'T J Ferguson', 'Matthew J Liebmann', 'Christopher I Roos'],
      awardeeName: 'University of Arizona',
      awardeeCity: 'TUCSON',
      awardeeStateCode: 'AZ',
      startDate: '09/01/2011',
      expDate: '02/29/2016',
      estimatedTotalAmt: 1498027,
      fundsObligatedAmt: 1498027,
      fundProgramName: 'DYN COUPLED NATURAL-HUMAN',
      dirAbbr: 'GEO',
      divAbbr: 'GEO',
      transType: 'Standard Grant',
      activeAwd: false,
      hasOutcomesReport: true
    });
  });

  it('pins the SUMMARY_FIELDS list', () => {
    expect([...SUMMARY_FIELDS]).toEqual([
      'id',
      'title',
      'pdPIName',
      'coPDPI',
      'awardeeName',
      'awardeeCity',
      'awardeeStateCode',
      'startDate',
      'expDate',
      'estimatedTotalAmt',
      'fundsObligatedAmt',
      'fundProgramName',
      'dirAbbr',
      'divAbbr',
      'transType',
      'activeAwd',
      'hasOutcomesReport'
    ]);
    expect([...PUBLICATION_FIELDS]).toEqual([
      'jrnl',
      'publicationResearch',
      'publicationConference'
    ]);
  });

  it('formats former Co-PIs as "Name (Former)" without emails', () => {
    const summary = toSummary(normalizeAward(raw('award-former-copi.json')));

    expect(summary.coPDPI).toEqual([
      'John A Pojman',
      'Genevieve Palardy',
      'Jimmy Lawrence',
      'Dong LAO',
      'Mingxuan Sun (Former)'
    ]);
    expect(JSON.stringify(summary)).not.toContain('@');
  });

  it('omits absent fields and excludes long text', () => {
    const summary = toSummary(normalizeAward(raw('award-9307607-no-report.json')));

    expect(summary).not.toHaveProperty('coPDPI');
    expect(summary).not.toHaveProperty('abstractText');
    expect(summary).not.toHaveProperty('pi');
    expect(Object.keys(summary)).toEqual(SUMMARY_FIELDS.filter((f) => f !== 'coPDPI'));
  });

  it('does not modify the award', () => {
    const award = normalizeAward(raw('award-former-copi.json'));
    const before = JSON.parse(JSON.stringify(award)) as unknown;

    toSummary(award);

    expect(award).toEqual(before);
  });
});

describe('pickFields', () => {
  it('keeps only named fields and ignores unknown names', () => {
    const award = normalizeAward(raw('award-1114898.json'));

    expect(pickFields(award, ['id', 'estimatedTotalAmt', 'noSuchField'])).toEqual({
      id: '1114898',
      estimatedTotalAmt: 1498027
    });
  });

  it('returns an empty object for no fields', () => {
    expect(pickFields({ a: 1 }, [])).toEqual({});
  });
});

describe('parseFieldList', () => {
  it('splits, trims and drops blanks', () => {
    expect(parseFieldList(' id, title ,,pdPIName , ')).toEqual(['id', 'title', 'pdPIName']);
  });

  it('returns [] for an empty string', () => {
    expect(parseFieldList('')).toEqual([]);
    expect(parseFieldList(' , ')).toEqual([]);
  });

  it('combines with pickFields', () => {
    expect(pickFields({ id: '1', title: 'T', x: 2 }, parseFieldList('title,id'))).toEqual({
      id: '1',
      title: 'T'
    });
  });
});
