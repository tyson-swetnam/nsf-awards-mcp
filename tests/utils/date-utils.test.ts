/**
 * Unit tests for date utilities
 */

import {
  isValidNSFDateFormat,
  toNSFDateFormat,
  parseNSFDate,
  normalizeToNSFDate,
  validateDateRange,
  getCurrentNSFDate,
  getNSFDateDaysAgo,
  getNSFDateDaysAhead
} from '../../src/utils/date-utils';

describe('Date Utilities', () => {
  describe('isValidNSFDateFormat', () => {
    it('should validate correct NSF date format', () => {
      expect(isValidNSFDateFormat('01/15/2024')).toBe(true);
      expect(isValidNSFDateFormat('12/31/2023')).toBe(true);
      expect(isValidNSFDateFormat('06/01/2024')).toBe(true);
    });

    it('should reject invalid date formats', () => {
      expect(isValidNSFDateFormat('2024-01-15')).toBe(false);
      expect(isValidNSFDateFormat('15/01/2024')).toBe(false);
      expect(isValidNSFDateFormat('1/15/2024')).toBe(false);
      expect(isValidNSFDateFormat('01-15-2024')).toBe(false);
    });

    it('should reject invalid dates', () => {
      expect(isValidNSFDateFormat('13/01/2024')).toBe(false); // Invalid month
      expect(isValidNSFDateFormat('02/30/2024')).toBe(false); // Invalid day for February
      expect(isValidNSFDateFormat('00/15/2024')).toBe(false); // Invalid month
    });
  });

  describe('toNSFDateFormat', () => {
    it('should convert Date object to NSF format', () => {
      const date = new Date(2024, 0, 15); // January 15, 2024
      expect(toNSFDateFormat(date)).toBe('01/15/2024');
    });

    it('should convert ISO string to NSF format', () => {
      expect(toNSFDateFormat('2024-01-15T00:00:00Z')).toBe('01/15/2024');
    });

    it('should handle single-digit months and days', () => {
      const date = new Date(2024, 4, 5); // May 5, 2024
      expect(toNSFDateFormat(date)).toBe('05/05/2024');
    });

    it('should throw error for invalid dates', () => {
      expect(() => toNSFDateFormat('invalid')).toThrow('Invalid date');
    });
  });

  describe('parseNSFDate', () => {
    it('should parse NSF date format to Date object', () => {
      const date = parseNSFDate('01/15/2024');
      expect(date.getFullYear()).toBe(2024);
      expect(date.getMonth()).toBe(0); // January
      expect(date.getDate()).toBe(15);
    });

    it('should throw error for invalid format', () => {
      expect(() => parseNSFDate('2024-01-15')).toThrow('Invalid NSF date format');
    });
  });

  describe('normalizeToNSFDate', () => {
    it('should handle various date formats', () => {
      expect(normalizeToNSFDate('2024-01-15')).toBe('01/15/2024');
      expect(normalizeToNSFDate('01/15/2024')).toBe('01/15/2024');
      expect(normalizeToNSFDate(new Date(2024, 0, 15))).toBe('01/15/2024');
      expect(normalizeToNSFDate(1705276800000)).toBe('01/15/2024'); // Unix timestamp
    });

    it('should return undefined for invalid inputs', () => {
      expect(normalizeToNSFDate('')).toBeUndefined();
      expect(normalizeToNSFDate('invalid')).toBeUndefined();
      expect(normalizeToNSFDate(null as unknown as string)).toBeUndefined();
    });
  });

  describe('accepted formats', () => {
    it('rejects partial and free-form dates whose meaning depends on the time zone', () => {
      for (const value of ['2024', '2024-01', 'January 15, 2024', '15 Jan 2024', '2024/01/15']) {
        expect(normalizeToNSFDate(value)).toBeUndefined();
      }
    });

    it('pads single-digit month and day', () => {
      expect(normalizeToNSFDate('1/5/2024')).toBe('01/05/2024');
    });

    it('accepts a space between date and time', () => {
      expect(normalizeToNSFDate('2024-01-15 12:00')).toBe('01/15/2024');
    });
  });

  describe('time-zone independence', () => {
    // process.env.TZ can't be changed reliably mid-process, so these pin the
    // semantics that make results zone independent. The whole suite is also
    // run under several TZ values (e.g. TZ=Asia/Tokyo npx jest tests/utils).

    it('uses the UTC day for timestamps, whatever the local zone', () => {
      expect(normalizeToNSFDate(Date.UTC(2024, 0, 15, 0, 0, 0))).toBe('01/15/2024');
      expect(normalizeToNSFDate(Date.UTC(2024, 0, 15, 23, 59, 59))).toBe('01/15/2024');
      expect(normalizeToNSFDate(Date.UTC(2023, 11, 31, 23, 30))).toBe('12/31/2023');
      expect(toNSFDateFormat(Date.UTC(2024, 1, 29, 12))).toBe('02/29/2024');
    });

    it('uses the UTC day for ISO strings with Z', () => {
      expect(normalizeToNSFDate('2024-01-15T00:00:00Z')).toBe('01/15/2024');
      expect(normalizeToNSFDate('2024-01-15T23:59:59.999Z')).toBe('01/15/2024');
      expect(normalizeToNSFDate('2023-12-31T23:30:00z')).toBe('12/31/2023');
    });

    it('converts ISO strings with an explicit offset to their UTC day', () => {
      // 08:00 in Tokyo on Jan 15 is 23:00 UTC on Jan 14
      expect(normalizeToNSFDate('2024-01-15T08:00:00+09:00')).toBe('01/14/2024');
      // 20:00 in Denver on Jan 15 is 03:00 UTC on Jan 16
      expect(normalizeToNSFDate('2024-01-15T20:00:00-07:00')).toBe('01/16/2024');
      // The same instant with a space instead of "T"
      expect(normalizeToNSFDate('2024-01-15 20:00:00-07:00')).toBe('01/16/2024');
      expect(normalizeToNSFDate('2024-01-15 23:30Z')).toBe('01/15/2024');
      expect(normalizeToNSFDate('2024-01-15T12:00:00+0530')).toBe('01/15/2024');
    });

    it('never shifts yyyy-mm-dd', () => {
      expect(normalizeToNSFDate('2024-01-01')).toBe('01/01/2024');
      expect(normalizeToNSFDate('2023-12-31')).toBe('12/31/2023');
      expect(normalizeToNSFDate('2024-03-10')).toBe('03/10/2024'); // US DST start
      expect(normalizeToNSFDate('2024-11-03')).toBe('11/03/2024'); // US DST end
      expect(normalizeToNSFDate(' 2024-02-29 ')).toBe('02/29/2024');
    });

    it('never shifts mm/dd/yyyy', () => {
      expect(normalizeToNSFDate('01/01/2024')).toBe('01/01/2024');
      expect(normalizeToNSFDate(' 12/31/2023 ')).toBe('12/31/2023');
    });

    it('uses the local day for zone-less date-times and Date objects', () => {
      expect(normalizeToNSFDate('2024-01-15T12:00:00')).toBe('01/15/2024');
      expect(normalizeToNSFDate('2024-01-15T00:00:00')).toBe('01/15/2024');
      expect(normalizeToNSFDate(new Date(2024, 0, 1, 0, 0, 0))).toBe('01/01/2024');
      expect(normalizeToNSFDate(new Date(2023, 11, 31, 23, 59, 59))).toBe('12/31/2023');
    });

    it.each(['2020-02-30', '2020-13-01', '2021-02-29', '2024-00-10', '2024-04-31', '2024-01-32'])(
      'returns undefined for the impossible calendar date %p',
      (value) => {
        expect(normalizeToNSFDate(value)).toBeUndefined();
      }
    );

    it('accepts leap days only in leap years', () => {
      expect(normalizeToNSFDate('2000-02-29')).toBe('02/29/2000');
      expect(normalizeToNSFDate('1900-02-29')).toBeUndefined();
      expect(isValidNSFDateFormat('02/29/2024')).toBe(true);
      expect(isValidNSFDateFormat('02/29/2023')).toBe(false);
    });

    it('returns undefined for invalid Date objects and NaN timestamps', () => {
      expect(normalizeToNSFDate(new Date('nope'))).toBeUndefined();
      expect(normalizeToNSFDate(NaN)).toBeUndefined();
    });

    // Regression: impossible mm/dd/yyyy dates once fell through to new Date(),
    // which V8 rolls over ("02/30/2020" became "03/01/2020"), so a typo
    // silently shifted a search filter.
    it('returns undefined for impossible mm/dd/yyyy dates instead of rolling over', () => {
      expect(normalizeToNSFDate('02/30/2020')).toBeUndefined();
    });

    it('returns undefined for unpadded impossible m/d/yyyy dates', () => {
      expect(normalizeToNSFDate('2/30/2020')).toBeUndefined();
    });

    it('returns undefined for impossible ISO date-times instead of rolling over', () => {
      expect(normalizeToNSFDate('2020-02-30T00:00:00Z')).toBeUndefined();
    });
  });

  describe('validateDateRange', () => {
    it('should validate correct date ranges', () => {
      expect(validateDateRange('01/01/2024', '12/31/2024')).toBe(true);
      expect(validateDateRange('01/15/2024', '01/15/2024')).toBe(true);
    });

    it('should reject invalid date ranges', () => {
      expect(validateDateRange('12/31/2024', '01/01/2024')).toBe(false);
    });

    it('should return false for invalid dates', () => {
      expect(validateDateRange('invalid', '01/01/2024')).toBe(false);
      expect(validateDateRange('01/01/2024', 'invalid')).toBe(false);
    });
  });

  describe('getCurrentNSFDate', () => {
    it('should return current date in NSF format', () => {
      const result = getCurrentNSFDate();
      expect(result).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);

      // Verify it's today's date
      const today = new Date();
      const expected = toNSFDateFormat(today);
      expect(result).toBe(expected);
    });
  });

  describe('getNSFDateDaysAgo', () => {
    it('should return date N days ago', () => {
      const daysAgo = 7;
      const result = getNSFDateDaysAgo(daysAgo);

      const expectedDate = new Date();
      expectedDate.setDate(expectedDate.getDate() - daysAgo);
      const expected = toNSFDateFormat(expectedDate);

      expect(result).toBe(expected);
    });
  });

  describe('getNSFDateDaysAhead', () => {
    it('should return date N days in the future', () => {
      const daysAhead = 30;
      const result = getNSFDateDaysAhead(daysAhead);

      const expectedDate = new Date();
      expectedDate.setDate(expectedDate.getDate() + daysAhead);
      const expected = toNSFDateFormat(expectedDate);

      expect(result).toBe(expected);
    });
  });
});
