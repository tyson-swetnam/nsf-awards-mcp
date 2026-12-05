/**
 * Conversion of raw NSF API records into the normalized NSFAward shape, and
 * the compact summary projection used by search results.
 */

import type { NSFAward, NSFPerson, RawNSFAward } from '../types/nsf-api.types.js';

/** "1498027" → 1498027; blanks and junk → undefined */
function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  const n = Number(value.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

/** "true"/"1" → true, "false"/"0" → false */
function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const v = value.trim().toLowerCase();
  if (v === 'true' || v === '1') {
    return true;
  }
  if (v === 'false' || v === '0') {
    return false;
  }
  return undefined;
}

function toStringArray(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return (Array.isArray(value) ? value : [value]).map(String);
}

/**
 * Parse "Nirav C Merchant (Former) nirav@email.arizona.edu" into
 * { name: "Nirav C Merchant", email: "nirav@...", former: true }
 */
export function parsePerson(entry: string): NSFPerson {
  const words = entry.trim().split(/\s+/);
  let email: string | undefined;
  if (words.length > 1 && words[words.length - 1].includes('@')) {
    email = words.pop();
  }
  let name = words.join(' ');
  const former = /\(former\)/i.test(name);
  if (former) {
    name = name
      .replace(/\(former\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return email ? { name, email, former } : { name, former };
}

function toPeople(value: unknown): NSFPerson[] | undefined {
  const entries = toStringArray(value);
  return entries?.filter((e) => e.trim() !== '').map(parsePerson);
}

/** Convert a raw API record into an NSFAward */
export function normalizeAward(raw: RawNSFAward): NSFAward {
  const {
    estimatedTotalAmt,
    fundsObligatedAmt,
    activeAwd,
    histAwd,
    publicAccessMandate,
    primaryProgram,
    pi,
    coPDPI,
    piMiddeInitial,
    ...rest
  } = raw;

  const award: NSFAward = {
    ...rest,
    id: String(raw.id),
    hasOutcomesReport:
      typeof raw.projectOutComesReport === 'string' && raw.projectOutComesReport.trim() !== ''
  };

  const assign = <K extends keyof NSFAward>(key: K, value: NSFAward[K] | undefined): void => {
    if (value !== undefined) {
      award[key] = value;
    }
  };

  assign('estimatedTotalAmt', toNumber(estimatedTotalAmt));
  assign('fundsObligatedAmt', toNumber(fundsObligatedAmt));
  assign('activeAwd', toBoolean(activeAwd));
  assign('histAwd', toBoolean(histAwd));
  assign('publicAccessMandate', toBoolean(publicAccessMandate));
  assign('primaryProgram', toStringArray(primaryProgram));
  assign('pi', toPeople(pi));
  assign('coPDPI', toPeople(coPDPI));
  assign('piMiddleInitial', piMiddeInitial || undefined);

  // The API sends "" for absent values (parentUeiNumber, poEmail, ...)
  for (const [key, value] of Object.entries(award)) {
    if (value === '') {
      delete (award as Record<string, unknown>)[key];
    }
  }

  return award;
}

/**
 * Fields kept in a summary record: enough to identify, compare and follow up
 * on an award without the abstract, publications or outcome report.
 */
export const SUMMARY_FIELDS = [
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
] as const satisfies readonly (keyof NSFAward)[];

/** Long-text fields dropped from detail records unless asked for */
export const PUBLICATION_FIELDS = ['jrnl', 'publicationResearch', 'publicationConference'] as const;

/** Keep only the named fields (unknown names are ignored) */
export function pickFields(record: object, fields: readonly string[]): Record<string, unknown> {
  const wanted = new Set(fields);
  return Object.fromEntries(Object.entries(record).filter(([key]) => wanted.has(key)));
}

/** Split a comma-separated printFields string into field names */
export function parseFieldList(fields: string): string[] {
  return fields
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
}

/** Compact summary of an award for search results */
export function toSummary(award: NSFAward): Record<string, unknown> {
  // Fixed field order, so summaries read the same for every award
  const summary: Record<string, unknown> = {};
  for (const field of SUMMARY_FIELDS) {
    if (award[field] !== undefined) {
      summary[field] = award[field];
    }
  }
  // Co-PI names only; emails are in the full record
  if (award.coPDPI) {
    summary.coPDPI = award.coPDPI.map((p) => (p.former ? `${p.name} (Former)` : p.name));
  }
  return summary;
}
