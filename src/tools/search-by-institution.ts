/**
 * MCP tool: search_by_institution. Awards made to one institution.
 */

import { SearchByInstitutionSchema, SearchOutputSchema } from '../types/mcp-tools.types.js';
import { nsfApiClient } from '../client/nsf-api-client.js';
import { buildSearchOutput, statusParams, type ToolDefinition } from './shared.js';

export const searchByInstitutionTool: ToolDefinition<
  typeof SearchByInstitutionSchema,
  typeof SearchOutputSchema
> = {
  name: 'search_by_institution',
  title: 'Search NSF Awards by Institution',
  description:
    'List NSF awards made to an institution (awardee name matched as a phrase), optionally narrowed by state, city, dates, amount and status. ' +
    'Returns up to 25 compact summaries per call plus per-page counts by program; page with offset/nextOffset.',
  inputSchema: SearchByInstitutionSchema,
  outputSchema: SearchOutputSchema,
  handler: async (input, ctx) => {
    const result = await nsfApiClient.searchAwards(
      {
        awardeeName: input.institutionName,
        awardeeStateCode: input.stateCode,
        awardeeCity: input.city,
        startDateStart: input.startDateFrom,
        startDateEnd: input.startDateTo,
        expDateStart: input.expDateFrom,
        expDateEnd: input.expDateTo,
        estimatedTotalAmtFrom: input.estimatedTotalAmtFrom,
        estimatedTotalAmtTo: input.estimatedTotalAmtTo,
        ...statusParams(input.status),
        offset: input.offset,
        rpp: input.limit
      },
      { signal: ctx?.signal }
    );
    return buildSearchOutput({
      ...result,
      offset: input.offset,
      limit: input.limit,
      detail: input.detail,
      printFields: input.printFields
    });
  }
};
