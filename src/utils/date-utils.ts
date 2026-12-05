/**
 * Date utilities for NSF API date format handling
 * NSF API requires dates in mm/dd/yyyy format
 */

/**
 * Validates if a string is in mm/dd/yyyy format
 */
export function isValidNSFDateFormat(dateString: string): boolean {
  const regex = /^(0[1-9]|1[0-2])\/(0[1-9]|[12][0-9]|3[01])\/\d{4}$/;
  if (!regex.test(dateString)) {
    return false;
  }

  // Additional validation to check if date is actually valid
  const [month, day, year] = dateString.split('/').map(Number);
  const date = new Date(year, month - 1, day);

  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/**
 * Converts a Date, timestamp or date string to NSF date format (mm/dd/yyyy).
 *
 * Timestamps and ISO strings with an explicit zone (e.g. "2024-01-15T00:00:00Z")
 * name an instant, so their UTC calendar day is used; otherwise the result
 * would depend on the server's time zone. Date objects and zone-less strings
 * use the local calendar day.
 */
export function toNSFDateFormat(date: Date | string | number): string {
  const dateObj = date instanceof Date ? date : new Date(date);

  if (isNaN(dateObj.getTime())) {
    throw new Error(`Invalid date: ${String(date)}`);
  }

  // A string with a time and an explicit zone names an instant: use its UTC
  // day. The time may follow a "T" or a space (yyyy-mm-dd HH:MM...).
  const utc =
    typeof date === 'number' ||
    (typeof date === 'string' && /(T|\d \d{2}:\d{2}).*(Z|[+-]\d{2}:?\d{2})$/i.test(date.trim()));

  const month = String((utc ? dateObj.getUTCMonth() : dateObj.getMonth()) + 1).padStart(2, '0');
  const day = String(utc ? dateObj.getUTCDate() : dateObj.getDate()).padStart(2, '0');
  const year = utc ? dateObj.getUTCFullYear() : dateObj.getFullYear();

  return `${month}/${day}/${year}`;
}

/**
 * Parses NSF date format (mm/dd/yyyy) to Date object
 */
export function parseNSFDate(dateString: string): Date {
  if (!isValidNSFDateFormat(dateString)) {
    throw new Error(`Invalid NSF date format: ${dateString}. Expected mm/dd/yyyy`);
  }

  const [month, day, year] = dateString.split('/').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Normalizes dates to NSF format (mm/dd/yyyy). Accepts mm/dd/yyyy (or m/d/yyyy),
 * yyyy-mm-dd, ISO 8601 date-times, timestamps and Date objects. Returns
 * undefined for anything else, and for impossible dates (2020-02-30,
 * 13/01/2020): never a rolled-over date.
 *
 * Calendar strings are formatted as written, so the result never depends on
 * the server's time zone. A date-time with an explicit zone names an instant
 * and yields its UTC day; a zone-less date-time yields the date as written.
 */
export function normalizeToNSFDate(dateInput: string | number | Date): string | undefined {
  if (dateInput === undefined || dateInput === null || dateInput === '') {
    return undefined;
  }

  try {
    if (typeof dateInput === 'number' || dateInput instanceof Date) {
      return toNSFDateFormat(dateInput);
    }
    if (typeof dateInput !== 'string') {
      return undefined;
    }

    const value = dateInput.trim();

    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    if (us) {
      const candidate = `${us[1].padStart(2, '0')}/${us[2].padStart(2, '0')}/${us[3]}`;
      return isValidNSFDateFormat(candidate) ? candidate : undefined;
    }

    const iso =
      /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(
        value
      );
    if (!iso) {
      return undefined;
    }
    const calendarDay = `${iso[2]}/${iso[3]}/${iso[1]}`;
    if (!isValidNSFDateFormat(calendarDay)) {
      return undefined;
    }
    if (iso[4] && iso[5]) {
      return toNSFDateFormat(value);
    }
    return calendarDay;
  } catch {
    return undefined;
  }
}

/**
 * Validates date range (from date should be before or equal to to date)
 */
export function validateDateRange(fromDate: string, toDate: string): boolean {
  try {
    const from = parseNSFDate(fromDate);
    const to = parseNSFDate(toDate);
    return from <= to;
  } catch {
    return false;
  }
}

/**
 * Gets current date in NSF format
 */
export function getCurrentNSFDate(): string {
  return toNSFDateFormat(new Date());
}

/**
 * Gets date N days ago in NSF format
 */
export function getNSFDateDaysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return toNSFDateFormat(date);
}

/**
 * Gets date N days in the future in NSF format
 */
export function getNSFDateDaysAhead(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toNSFDateFormat(date);
}
