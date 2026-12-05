/**
 * Input and output schemas for the MCP tools. The SDK validates arguments
 * against the input schemas (applying defaults) before a handler runs, and
 * validates structuredContent against the output schemas.
 */

import { z } from 'zod';
import { normalizeToNSFDate, validateDateRange } from '../utils/date-utils.js';

// ---------------------------------------------------------------------------
// Shared input pieces
// ---------------------------------------------------------------------------

/**
 * Date filter. Rejected up front rather than dropped later, so a typo can't
 * silently turn into an unfiltered search.
 */
const nsfDate = (description: string) =>
  z
    .string()
    .refine((value) => normalizeToNSFDate(value) !== undefined, {
      message: 'Invalid date: expected mm/dd/yyyy or yyyy-mm-dd'
    })
    .optional()
    .describe(`${description} (mm/dd/yyyy or yyyy-mm-dd)`);

const amount = (description: string) =>
  z.number().nonnegative().optional().describe(`${description} in US dollars`);

// Tool pages hold at most 25 records (to keep results small); the API serves
// nothing past record 10000
const pagination = {
  offset: z
    .number()
    .int()
    .min(0)
    .max(9999)
    .optional()
    .default(0)
    .describe('0-based record offset for paging (use nextOffset from the previous result)'),
  limit: z.number().int().min(1).max(25).optional().default(25).describe('Results per page (1-25)')
};

const output = {
  detail: z
    .enum(['summary', 'full'])
    .optional()
    .default('summary')
    .describe(
      'summary (default): compact records (id, title, PI, institution, dates, amounts, program, status). full: complete records with the abstract, about 3-5 KB each, so lower limit; publications and the outcomes report are left out (name them in printFields, or use get_award_details / get_project_outcomes)'
    ),
  printFields: z
    .string()
    .optional()
    .describe(
      'Comma-separated fields to return instead of the detail preset, e.g. "id,title,abstractText,estimatedTotalAmt" (any field of the full record, including jrnl and projectOutComesReport)'
    )
};

const status = {
  status: z
    .enum(['active', 'expired', 'all'])
    .optional()
    .describe('Award status filter (default all)')
};

const startDates = {
  startDateFrom: nsfDate('Award start date on or after'),
  startDateTo: nsfDate('Award start date on or before')
};

const expDates = {
  expDateFrom: nsfDate('Award expiration date on or after'),
  expDateTo: nsfDate('Award expiration date on or before')
};

const estimatedAmounts = {
  estimatedTotalAmtFrom: amount('Minimum estimated total award amount'),
  estimatedTotalAmtTo: amount('Maximum estimated total award amount')
};

const DATE_RANGES = [
  ['startDateFrom', 'startDateTo'],
  ['expDateFrom', 'expDateTo'],
  ['dateStart', 'dateEnd']
] as const;

const AMOUNT_RANGES = [
  ['estimatedTotalAmtFrom', 'estimatedTotalAmtTo'],
  ['fundsObligatedAmtFrom', 'fundsObligatedAmtTo']
] as const;

/**
 * Reject ranges whose start is after their end; the API would just return
 * nothing, which reads as "no matching awards".
 */
function checkRanges(input: Record<string, unknown>, ctx: z.RefinementCtx): void {
  for (const [fromKey, toKey] of DATE_RANGES) {
    const from = normalizeToNSFDate(input[fromKey] as string);
    const to = normalizeToNSFDate(input[toKey] as string);
    if (from && to && !validateDateRange(from, to)) {
      ctx.addIssue({
        code: 'custom',
        path: [toKey],
        message: `${fromKey} (${from}) is after ${toKey} (${to})`
      });
    }
  }
  for (const [fromKey, toKey] of AMOUNT_RANGES) {
    const from = input[fromKey];
    const to = input[toKey];
    if (typeof from === 'number' && typeof to === 'number' && from > to) {
      ctx.addIssue({
        code: 'custom',
        path: [toKey],
        message: `${fromKey} (${from}) is greater than ${toKey} (${to})`
      });
    }
  }
}

/**
 * Catch keyword syntax the API mishandles. An unmatched quote or parenthesis
 * fails upstream with a generic AwardAPI-004 notice, and the API reads
 * everything from the first quote to the last as one phrase, so two quoted
 * phrases silently match almost nothing.
 */
function checkKeyword(keyword: string, ctx: z.RefinementCtx): void {
  const quotes = keyword.split('"').length - 1;
  if (quotes % 2 === 1) {
    ctx.addIssue({ code: 'custom', message: 'keyword has an unmatched double quote' });
    return;
  }
  let depth = 0;
  for (const char of keyword) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    if (depth < 0) {
      break;
    }
  }
  if (depth !== 0) {
    ctx.addIssue({ code: 'custom', message: 'keyword has an unmatched parenthesis' });
  }
  if (quotes > 2) {
    ctx.addIssue({
      code: 'custom',
      message:
        'keyword can hold only one quoted phrase (the NSF API reads everything from the first quote to the last as one phrase); quote one phrase and join other words with AND, e.g. "wildfire smoke" AND health'
    });
  }
}

// ---------------------------------------------------------------------------
// Input schemas
// ---------------------------------------------------------------------------

export const SearchNSFAwardsSchema = z
  .object({
    keyword: z
      .string()
      .superRefine(checkKeyword)
      .optional()
      .describe(
        'Free-text search across award fields (title, abstract, ...). Words separated by spaces match awards containing ANY of them; join them with uppercase AND to require all (e.g. CAREER AND "machine learning"). Put one phrase in double quotes to match it exactly; the API cannot take more than one quoted phrase'
      ),

    // Identifiers
    id: z.string().optional().describe('NSF award ID (7 digits)'),
    ueiNumber: z.string().optional().describe('Awardee Unique Entity Identifier (UEI)'),
    parentUeiNumber: z.string().optional().describe('Parent organization UEI'),
    cfdaNumber: z
      .string()
      .optional()
      .describe('Assistance Listing (CFDA) number, e.g. 47.050 (Geosciences)'),

    // Awardee organization
    awardeeName: z
      .string()
      .optional()
      .describe('Awardee organization name, matched as a phrase (e.g. "University of Arizona")'),
    awardeeCity: z
      .string()
      .optional()
      .describe(
        'Awardee city. Multi-word cities match any word, so pair this with awardeeStateCode'
      ),
    awardeeStateCode: z.string().optional().describe('Awardee two-letter state code (e.g. AZ, NM)'),
    awardeeCountryCode: z.string().optional().describe('Awardee two-letter country code (e.g. US)'),
    awardeeZipCode: z.string().optional().describe('Awardee ZIP code'),
    awardeeDistrictCode: z
      .string()
      .optional()
      .describe('Awardee congressional district, state code + number (e.g. AZ07)'),

    // People
    piFirstName: z
      .string()
      .optional()
      .describe('PI first name. Fuzzy on its own; combine with piLastName'),
    piLastName: z.string().optional().describe('PI last name'),
    pdPIName: z.string().optional().describe('PI full name, unquoted (e.g. Tyson Swetnam)'),
    coPDPI: z
      .string()
      .optional()
      .describe(
        'Co-PI name. A full name ("First Last") matches that person; a last name alone matches every Co-PI with that surname'
      ),

    // Dates
    ...startDates,
    ...expDates,
    dateStart: nsfDate('Award action date (the record\'s "date" field) on or after'),
    dateEnd: nsfDate('Award action date (the record\'s "date" field) on or before'),

    // Money
    ...estimatedAmounts,
    fundsObligatedAmtFrom: amount('Minimum funds obligated to date'),
    fundsObligatedAmtTo: amount('Maximum funds obligated to date'),

    // Program and type
    fundProgramName: z
      .string()
      .optional()
      .describe(
        'Funding program name, matched as a phrase (e.g. "Ecosystem Studies"). Award types such as CAREER, REU or SBIR are spread over many programs, so find them with keyword (e.g. CAREER AND "machine learning") instead'
      ),
    transType: z
      .string()
      .optional()
      .describe(
        'Award instrument: "Standard Grant", "Continuing Grant", "Cooperative Agreement", "Fellowship Award", ...'
      ),

    // Place of performance
    perfLocation: z
      .string()
      .optional()
      .describe('Performing organization name, matched as a phrase'),
    perfStateCode: z.string().optional().describe('Performance location two-letter state code'),
    perfCountryCode: z.string().optional().describe('Performance location two-letter country code'),

    ...status,
    includeExpired: z
      .boolean()
      .optional()
      .describe('Deprecated: use status. false is the same as status "active"'),
    ...output,
    ...pagination
  })
  .superRefine(checkRanges);

export const SearchByInstitutionSchema = z
  .object({
    institutionName: z
      .string()
      .trim()
      .min(1)
      .describe('Awardee institution name, matched as a phrase (e.g. "University of New Mexico")'),
    stateCode: z.string().optional().describe('Awardee two-letter state code'),
    city: z
      .string()
      .optional()
      .describe('Awardee city (multi-word cities match any word; pair with stateCode)'),
    ...startDates,
    ...expDates,
    ...estimatedAmounts,
    ...status,
    ...output,
    ...pagination
  })
  .superRefine(checkRanges);

export const SearchByPISchema = z
  .object({
    lastName: z
      .string()
      .trim()
      .min(1)
      .describe(
        'Principal Investigator last name (required). Alone, it matches every PI with that surname'
      ),
    firstName: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe("First name; searched together with lastName as the PI's full name"),
    institution: z.string().optional().describe('Awardee institution name, matched as a phrase'),
    stateCode: z.string().optional().describe('Awardee two-letter state code'),
    ...startDates,
    ...expDates,
    ...status,
    includeCoPIs: z
      .boolean()
      .optional()
      .default(false)
      .describe(
        'Also include awards where the person is a Co-PI. Merges two searches (up to 250 matches each), so give firstName, institution or a date range for common surnames'
      ),
    ...output,
    ...pagination
  })
  .superRefine(checkRanges);

const awardId = z
  .string()
  .trim()
  .regex(/^\d{1,10}$/, 'Award IDs are numeric (e.g. 2632685)')
  .describe('NSF award ID, e.g. 2632685');

export const GetAwardDetailsSchema = z.object({
  awardId,
  includeAbstract: z.boolean().optional().default(true).describe('Include the award abstract'),
  includePublications: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'Include publications (jrnl, publicationResearch, publicationConference); can be large'
    )
});

export const GetProjectOutcomesSchema = z.object({
  awardId,
  includeHtml: z
    .boolean()
    .optional()
    .default(false)
    .describe('Also return the report HTML as filed (the plain-text version is always returned)')
});

export type SearchNSFAwardsInput = z.output<typeof SearchNSFAwardsSchema>;
export type SearchByInstitutionInput = z.output<typeof SearchByInstitutionSchema>;
export type SearchByPIInput = z.output<typeof SearchByPISchema>;
export type GetAwardDetailsInput = z.output<typeof GetAwardDetailsSchema>;
export type GetProjectOutcomesInput = z.output<typeof GetProjectOutcomesSchema>;

// ---------------------------------------------------------------------------
// Output schemas. Loose on purpose: the client validates structuredContent
// against these, so a strict schema would turn upstream drift into errors.
// ---------------------------------------------------------------------------

const person = z.looseObject({
  name: z.string(),
  email: z.string().optional(),
  former: z.boolean()
});

/** An award record: summary, full, or a printFields projection */
export const AwardRecordSchema = z
  .looseObject({
    id: z.string().optional(),
    title: z.string().optional(),
    pdPIName: z.string().optional(),
    coPDPI: z.array(z.union([z.string(), person])).optional(),
    pi: z.array(person).optional(),
    awardeeName: z.string().optional(),
    awardeeCity: z.string().optional(),
    awardeeStateCode: z.string().optional(),
    startDate: z.string().optional().describe('mm/dd/yyyy'),
    expDate: z.string().optional().describe('mm/dd/yyyy'),
    estimatedTotalAmt: z.number().optional().describe('US dollars'),
    fundsObligatedAmt: z.number().optional().describe('US dollars'),
    fundProgramName: z.string().optional(),
    dirAbbr: z.string().optional().describe('NSF directorate abbreviation'),
    divAbbr: z.string().optional().describe('NSF division abbreviation'),
    transType: z.string().optional(),
    activeAwd: z.boolean().optional(),
    hasOutcomesReport: z.boolean().optional(),
    abstractText: z.string().optional()
  })
  .describe('NSF award record');

const PageSummarySchema = z
  .object({
    totalEstimatedAmt: z.number().describe('Sum of estimatedTotalAmt over this page'),
    byInstitution: z.record(z.string(), z.number()).describe('Award count per institution'),
    byProgram: z.record(z.string(), z.number()).describe('Award count per funding program')
  })
  .describe('Aggregates over the awards on this page only, not the whole result set');

export const SearchOutputSchema = z.object({
  awards: z.array(AwardRecordSchema),
  totalResults: z.number().int().describe('Total matching awards (the API caps this at 10000)'),
  offset: z.number().int(),
  limit: z.number().int(),
  returned: z.number().int(),
  hasMore: z.boolean(),
  nextOffset: z.number().int().optional().describe('Pass as offset to get the next page'),
  capped: z
    .boolean()
    .describe(
      'True when the match count hit the API cap of 10000; narrow the search to see the rest'
    ),
  pageSummary: PageSummarySchema,
  hint: z.string().optional().describe('One-line paging guidance for this result')
});

export const AwardDetailsOutputSchema = z.object({
  award: AwardRecordSchema
});

export const ProjectOutcomesOutputSchema = z.object({
  awardId: z.string(),
  title: z.string().optional(),
  pdPIName: z.string().optional(),
  awardeeName: z.string().optional(),
  startDate: z.string().optional(),
  expDate: z.string().optional(),
  outcomesReport: z.string().describe('Project Outcomes Report as plain text'),
  outcomesReportHtml: z.string().optional()
});

export type SearchOutput = z.output<typeof SearchOutputSchema>;
export type AwardDetailsOutput = z.output<typeof AwardDetailsOutputSchema>;
export type ProjectOutcomesOutput = z.output<typeof ProjectOutcomesOutputSchema>;
