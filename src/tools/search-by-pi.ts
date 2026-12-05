/**
 * MCP tool: search_by_pi. Awards led by a person, optionally including those
 * where they are a Co-PI.
 */

import { SearchByPISchema, SearchOutputSchema } from '../types/mcp-tools.types.js';
import type { NSFAward, NSFSearchParams } from '../types/nsf-api.types.js';
import { nsfApiClient } from '../client/nsf-api-client.js';
import { buildSearchOutput, statusParams, type ToolDefinition } from './shared.js';

/** Lower-cased words of a name, ignoring punctuation */
const nameWords = (name: string): string[] =>
  name
    .toLowerCase()
    .split(/[\s,.()]+/)
    .filter(Boolean);

/**
 * True when the award names the person as PI or Co-PI (current or former).
 * The API's name matching is loose (a coPDPI last-name search finds every
 * Co-PI sharing the surname), so merged results are checked against both names.
 */
export function namesPerson(
  award: NSFAward,
  firstName: string | undefined,
  lastName: string
): boolean {
  const wanted = nameWords(`${firstName ?? ''} ${lastName}`);
  const people = [
    award.pdPIName ?? '',
    ...(award.pi ?? []).map((p) => p.name),
    ...(award.coPDPI ?? []).map((p) => p.name)
  ];
  return people.some((person) => {
    const words = nameWords(person);
    return wanted.every((word) => words.includes(word));
  });
}

/** Parse the API's mm/dd/yyyy into a sortable number (0 when absent) */
function startDateValue(award: NSFAward): number {
  if (!award.startDate) {
    return 0;
  }
  const [month, day, year] = award.startDate.split('/').map(Number);
  return Date.UTC(year, month - 1, day) || 0;
}

/**
 * Most recent first, like the API's own order; ties broken by id so a merged
 * result pages the same way every time.
 */
export const byStartDateDesc = (a: NSFAward, b: NSFAward): number =>
  startDateValue(b) - startDateValue(a) || b.id.localeCompare(a.id);

export const searchByPITool: ToolDefinition<typeof SearchByPISchema, typeof SearchOutputSchema> = {
  name: 'search_by_pi',
  title: 'Search NSF Awards by PI',
  description:
    'List NSF awards led by a Principal Investigator (last name required; first name, institution and state narrow it). ' +
    'With includeCoPIs, also lists awards where the person is a Co-PI. Returns up to 25 compact summaries per call, newest first; page with offset/nextOffset.',
  inputSchema: SearchByPISchema,
  outputSchema: SearchOutputSchema,
  handler: async (input, ctx) => {
    const { firstName, lastName, offset, limit } = input;
    const signal = ctx?.signal;

    const filters: NSFSearchParams = {
      awardeeName: input.institution,
      awardeeStateCode: input.stateCode,
      startDateStart: input.startDateFrom,
      startDateEnd: input.startDateTo,
      expDateStart: input.expDateFrom,
      expDateEnd: input.expDateTo,
      ...statusParams(input.status)
    };

    if (!input.includeCoPIs) {
      const result = await nsfApiClient.searchAwards(
        { ...filters, piFirstName: firstName, piLastName: lastName, offset, rpp: limit },
        { signal }
      );
      return buildSearchOutput({
        ...result,
        offset,
        limit,
        detail: input.detail,
        printFields: input.printFields
      });
    }

    // PI and Co-PI results come from two searches, so the API's offset can't
    // page the union: fetch both in full (cached briefly), merge, page here.
    const [piAwards, coPIAwards] = await Promise.all([
      nsfApiClient.searchAllPages(
        { ...filters, piFirstName: firstName, piLastName: lastName },
        { signal }
      ),
      nsfApiClient.searchAllPages(
        { ...filters, coPDPI: firstName ? `${firstName} ${lastName}` : lastName },
        { signal }
      )
    ]);

    const merged = new Map<string, NSFAward>();
    for (const award of [...piAwards, ...coPIAwards]) {
      if (!merged.has(award.id) && namesPerson(award, firstName, lastName)) {
        merged.set(award.id, award);
      }
    }

    const all = [...merged.values()].sort(byStartDateDesc);
    const page = all.slice(offset, offset + limit);
    return buildSearchOutput({
      awards: page,
      totalResults: all.length,
      offset,
      limit,
      hasMore: offset + page.length < all.length,
      detail: input.detail,
      printFields: input.printFields
    });
  }
};
