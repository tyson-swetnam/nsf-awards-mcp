/**
 * MCP tool: get_project_outcomes. The public Project Outcomes Report a PI
 * files after an award ends.
 */

import { GetProjectOutcomesSchema, ProjectOutcomesOutputSchema } from '../types/mcp-tools.types.js';
import { nsfApiClient } from '../client/nsf-api-client.js';
import { NotFoundError, type ToolDefinition } from './shared.js';

export const getProjectOutcomesTool: ToolDefinition<
  typeof GetProjectOutcomesSchema,
  typeof ProjectOutcomesOutputSchema
> = {
  name: 'get_project_outcomes',
  title: 'Get NSF Project Outcomes Report',
  description:
    'Get the Project Outcomes Report (the public summary of results a PI files after an award ends) for one NSF award, as plain text. ' +
    'Only completed awards from roughly 2010 on have one; search results show hasOutcomesReport.',
  inputSchema: GetProjectOutcomesSchema,
  outputSchema: ProjectOutcomesOutputSchema,
  handler: async (input, ctx) => {
    const outcomes = await nsfApiClient.getProjectOutcomes(input.awardId, { signal: ctx?.signal });
    if (!outcomes) {
      throw new NotFoundError(
        `No Project Outcomes Report for award ${input.awardId}: the award does not exist, is still active, or predates outcome reports`
      );
    }
    if (!input.includeHtml) {
      const { outcomesReportHtml: _html, ...text } = outcomes;
      return text;
    }
    return outcomes;
  }
};
