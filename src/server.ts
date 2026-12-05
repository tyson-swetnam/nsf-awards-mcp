/**
 * MCP server factory for the NSF Awards tools and resources. Free of
 * process/transport concerns so the stdio entry, the HTTP entry and tests can
 * all build identical servers.
 */

import {
  McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
  type CallToolResult,
  type ServerContext,
  type ToolAnnotations
} from '@modelcontextprotocol/server';
import type { z } from 'zod';
import { nsfApiClient, NSF_RESULT_CAP } from './client/nsf-api-client.js';
import {
  getAwardDetailsTool,
  getProjectOutcomesTool,
  searchByInstitutionTool,
  searchByPITool,
  searchNSFAwardsTool
} from './tools/index.js';
import type { ToolDefinition } from './tools/shared.js';
import { PUBLICATION_FIELDS } from './utils/normalize.js';
import { logger } from './utils/logger.js';
import { PACKAGE_NAME, VERSION } from './version.js';

export const SERVER_INFO = {
  name: PACKAGE_NAME,
  title: 'NSF Awards',
  version: VERSION,
  description: 'Search and read U.S. National Science Foundation awards via the NSF Award API',
  websiteUrl: 'https://www.research.gov/common/webapi/awardapisearch-v1.htm'
};

export const SERVER_INSTRUCTIONS = `Tools for the public U.S. National Science Foundation (NSF) Award API.

- Searches return at most 25 awards per call, newest start date first. Page with offset (use nextOffset from the result). The API counts and serves at most 10,000 matches; "capped": true means narrow the search.
- Records are compact summaries by default. Ask for detail "full", use printFields, or call get_award_details for the abstract and other fields. Amounts are numbers in US dollars; dates are mm/dd/yyyy. Inputs accept mm/dd/yyyy or yyyy-mm-dd.
- Name matching: awardeeName/institutionName, perfLocation and fundProgramName match the whole phrase. pdPIName takes an unquoted full name. A first name alone is fuzzy, so always pair it with a last name. coPDPI with a last name alone matches every Co-PI with that surname.
- keyword matches awards containing any of the words; put a phrase in double quotes to match it exactly.
- The order of awards with equal start dates can change between calls, so a page boundary may repeat or skip one.
- Project Outcomes Reports exist only for completed awards (roughly 2010 on). hasOutcomesReport in a record says whether get_project_outcomes will find one.`;

/** Short text line that tells text-only clients how to page */
export function pagingHint(data: {
  returned: number;
  totalResults: number;
  offset: number;
  hasMore: boolean;
  nextOffset?: number;
  capped: boolean;
}): string {
  const total = data.capped ? `${NSF_RESULT_CAP}+` : String(data.totalResults);
  return (
    `Showing ${data.returned} of ${total} matching awards (offset ${data.offset}).` +
    (data.hasMore && data.nextOffset !== undefined
      ? ` More results are available: call again with offset=${data.nextOffset}.`
      : '') +
    (data.capped
      ? ' The NSF API caps counts and paging at 10,000; narrow the search to reach the rest.'
      : '')
  );
}

/** Wrap a tool's data as an MCP result: structured content plus a text copy */
export function toCallToolResult(data: Record<string, unknown>): CallToolResult {
  const content: CallToolResult['content'] = [{ type: 'text', text: JSON.stringify(data) }];
  if (Array.isArray(data.awards) && typeof data.totalResults === 'number') {
    content.push({ type: 'text', text: pagingHint(data as Parameters<typeof pagingHint>[0]) });
  }
  return { content, structuredContent: data };
}

/**
 * registerTool's overloads tie the callback's result type to the specific
 * output schema; this loosened signature lets one helper register every tool.
 */
type LooseRegisterTool = (
  name: string,
  config: {
    title: string;
    description: string;
    inputSchema: z.ZodType;
    outputSchema: z.ZodType;
    annotations: ToolAnnotations;
  },
  cb: (args: unknown, ctx: ServerContext) => Promise<CallToolResult>
) => unknown;

function registerTool<I extends z.ZodType, O extends z.ZodType>(
  server: McpServer,
  tool: ToolDefinition<I, O>
): void {
  const register = server.registerTool.bind(server) as unknown as LooseRegisterTool;
  register(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      outputSchema: tool.outputSchema,
      annotations: {
        title: tool.title,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (args, ctx): Promise<CallToolResult> => {
      const started = Date.now();
      try {
        const data = await tool.handler(args as z.output<I>, { signal: ctx.mcpReq.signal });
        logger.info('Tool call completed', { tool: tool.name, ms: Date.now() - started });
        return toCallToolResult(data as Record<string, unknown>);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn('Tool call failed', { tool: tool.name, message, ms: Date.now() - started });
        return { content: [{ type: 'text', text: message }], isError: true };
      }
    }
  );
}

function variable(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function registerResources(server: McpServer): void {
  server.registerResource(
    'nsf-award',
    new ResourceTemplate('nsf://award/{id}', { list: undefined }),
    {
      title: 'NSF award record',
      description: 'Full record of one NSF award (without publications or outcome report)',
      mimeType: 'application/json'
    },
    async (uri, variables, ctx) => {
      const id = variable(variables.id);
      const award = /^\d+$/.test(id)
        ? await nsfApiClient.getAward(id, { signal: ctx.mcpReq.signal })
        : null;
      if (!award) {
        throw new ResourceNotFoundError(uri.href, `No NSF award with ID ${id}`);
      }
      const record: Record<string, unknown> = { ...award };
      delete record.projectOutComesReport;
      for (const field of PUBLICATION_FIELDS) {
        delete record[field];
      }
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(record) }]
      };
    }
  );

  server.registerResource(
    'nsf-award-outcomes',
    new ResourceTemplate('nsf://award/{id}/outcomes', { list: undefined }),
    {
      title: 'NSF Project Outcomes Report',
      description: 'Project Outcomes Report of one NSF award, as plain text',
      mimeType: 'text/plain'
    },
    async (uri, variables, ctx) => {
      const id = variable(variables.id);
      const outcomes = /^\d+$/.test(id)
        ? await nsfApiClient.getProjectOutcomes(id, { signal: ctx.mcpReq.signal })
        : null;
      if (!outcomes) {
        throw new ResourceNotFoundError(uri.href, `No Project Outcomes Report for award ${id}`);
      }
      return {
        contents: [{ uri: uri.href, mimeType: 'text/plain', text: outcomes.outcomesReport }]
      };
    }
  );
}

/** Create a fully configured MCP server instance */
export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: SERVER_INSTRUCTIONS });

  registerTool(server, searchNSFAwardsTool);
  registerTool(server, getAwardDetailsTool);
  registerTool(server, getProjectOutcomesTool);
  registerTool(server, searchByInstitutionTool);
  registerTool(server, searchByPITool);
  registerResources(server);

  return server;
}
