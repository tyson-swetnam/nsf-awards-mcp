/**
 * MCP tool: search_nsf_awards. The general search, exposing every filter the
 * live API honours.
 */

import {
  SearchNSFAwardsSchema,
  SearchOutputSchema,
  type SearchNSFAwardsInput
} from '../types/mcp-tools.types.js';
import type { NSFSearchParams } from '../types/nsf-api.types.js';
import { nsfApiClient } from '../client/nsf-api-client.js';
import { buildSearchOutput, statusParams, type ToolDefinition } from './shared.js';

/** Map tool arguments to API parameters (the tool's names differ for dates and paging) */
export function toSearchParams(input: SearchNSFAwardsInput): NSFSearchParams {
  return {
    keyword: input.keyword,
    id: input.id,
    ueiNumber: input.ueiNumber,
    parentUeiNumber: input.parentUeiNumber,
    cfdaNumber: input.cfdaNumber,
    awardeeName: input.awardeeName,
    awardeeCity: input.awardeeCity,
    awardeeStateCode: input.awardeeStateCode,
    awardeeCountryCode: input.awardeeCountryCode,
    awardeeZipCode: input.awardeeZipCode,
    awardeeDistrictCode: input.awardeeDistrictCode,
    piFirstName: input.piFirstName,
    piLastName: input.piLastName,
    pdPIName: input.pdPIName,
    coPDPI: input.coPDPI,
    startDateStart: input.startDateFrom,
    startDateEnd: input.startDateTo,
    expDateStart: input.expDateFrom,
    expDateEnd: input.expDateTo,
    dateStart: input.dateStart,
    dateEnd: input.dateEnd,
    estimatedTotalAmtFrom: input.estimatedTotalAmtFrom,
    estimatedTotalAmtTo: input.estimatedTotalAmtTo,
    fundsObligatedAmtFrom: input.fundsObligatedAmtFrom,
    fundsObligatedAmtTo: input.fundsObligatedAmtTo,
    fundProgramName: input.fundProgramName,
    transType: input.transType,
    perfLocation: input.perfLocation,
    perfStateCode: input.perfStateCode,
    perfCountryCode: input.perfCountryCode,
    ...statusParams(input.status, input.includeExpired),
    offset: input.offset,
    rpp: input.limit
  };
}

export const searchNSFAwardsTool: ToolDefinition<
  typeof SearchNSFAwardsSchema,
  typeof SearchOutputSchema
> = {
  name: 'search_nsf_awards',
  title: 'Search NSF Awards',
  description:
    'Search NSF awards by keyword, institution, PI or Co-PI, location, program, dates, amounts and status. ' +
    'Returns up to 25 compact award summaries per call, newest start date first; page with offset/nextOffset. ' +
    'The API counts and pages at most 10,000 matches. Use detail "full" or printFields for abstracts and other fields.',
  inputSchema: SearchNSFAwardsSchema,
  outputSchema: SearchOutputSchema,
  handler: async (input, ctx) => {
    const result = await nsfApiClient.searchAwards(toSearchParams(input), { signal: ctx?.signal });
    return buildSearchOutput({
      ...result,
      offset: input.offset,
      limit: input.limit,
      detail: input.detail,
      printFields: input.printFields
    });
  }
};
