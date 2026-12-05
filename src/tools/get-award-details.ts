/**
 * MCP tool: get_award_details. One award's full record.
 */

import { AwardDetailsOutputSchema, GetAwardDetailsSchema } from '../types/mcp-tools.types.js';
import { nsfApiClient } from '../client/nsf-api-client.js';
import { PUBLICATION_FIELDS } from '../utils/normalize.js';
import { NotFoundError, type ToolDefinition } from './shared.js';

export const getAwardDetailsTool: ToolDefinition<
  typeof GetAwardDetailsSchema,
  typeof AwardDetailsOutputSchema
> = {
  name: 'get_award_details',
  title: 'Get NSF Award Details',
  description:
    'Get the full record of one NSF award by ID: abstract, PI and Co-PIs, institution, program, dates, amounts, yearly obligations and status. ' +
    'Publications are omitted unless includePublications is true; use get_project_outcomes for the outcomes report (hasOutcomesReport says whether one exists).',
  inputSchema: GetAwardDetailsSchema,
  outputSchema: AwardDetailsOutputSchema,
  handler: async (input, ctx) => {
    const award = await nsfApiClient.getAward(input.awardId, { signal: ctx?.signal });
    if (!award) {
      throw new NotFoundError(`No NSF award found with ID ${input.awardId}`);
    }

    const record: Record<string, unknown> = { ...award };
    delete record.projectOutComesReport;
    if (!input.includeAbstract) {
      delete record.abstractText;
    }
    if (!input.includePublications) {
      for (const field of PUBLICATION_FIELDS) {
        delete record[field];
      }
    }
    return { award: record };
  }
};
