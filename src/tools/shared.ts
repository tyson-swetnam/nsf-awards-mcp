/**
 * Shared pieces for tool implementations: the tool definition shape, record
 * shaping (summary / full / printFields) and the search result envelope.
 */

import type { z } from 'zod';
import type { NSFAward, NSFSearchParams } from '../types/nsf-api.types.js';
import type { SearchOutput } from '../types/mcp-tools.types.js';
import { NSF_RESULT_CAP } from '../client/nsf-api-client.js';
import { PUBLICATION_FIELDS, parseFieldList, pickFields, toSummary } from '../utils/normalize.js';

/** Per-call context handed to tool handlers */
export interface ToolContext {
  /** Aborted when the client cancels the request */
  signal?: AbortSignal;
}

/**
 * An MCP tool. Handlers receive arguments already validated (with defaults
 * applied) by the SDK, return data matching outputSchema, and throw to report
 * a tool error.
 */
export interface ToolDefinition<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  inputSchema: I;
  outputSchema: O;
  handler: (args: z.output<I>, ctx?: ToolContext) => Promise<z.output<O>>;
}

/** Thrown when the requested award or report does not exist */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export type Detail = 'summary' | 'full';

/** Shape one award for output */
export function shapeAward(
  award: NSFAward,
  detail: Detail,
  printFields?: string
): Record<string, unknown> {
  if (printFields) {
    return pickFields(award, parseFieldList(printFields));
  }
  if (detail === 'summary') {
    return toSummary(award);
  }
  // A full search page would otherwise carry each award's outcomes report
  // HTML and publication list (up to 75 KB a record); printFields,
  // get_award_details and get_project_outcomes still reach them
  const record: Record<string, unknown> = { ...award };
  delete record.projectOutComesReport;
  for (const field of PUBLICATION_FIELDS) {
    delete record[field];
  }
  return record;
}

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

/** Map the status filter (and the deprecated includeExpired) to API flags */
export function statusParams(
  status: 'active' | 'expired' | 'all' | undefined,
  includeExpired?: boolean
): Pick<NSFSearchParams, 'ActiveAwards' | 'ExpiredAwards'> {
  const resolved = status ?? (includeExpired === false ? 'active' : 'all');
  if (resolved === 'active') {
    return { ActiveAwards: true };
  }
  if (resolved === 'expired') {
    return { ExpiredAwards: true };
  }
  return {};
}

/** Build the search result envelope shared by every search tool */
export function buildSearchOutput(params: {
  awards: NSFAward[];
  totalResults: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  detail: Detail;
  printFields?: string;
}): SearchOutput {
  const { awards, totalResults, offset, limit, detail, printFields } = params;
  const next = offset + awards.length;
  const hasMore = params.hasMore && awards.length > 0 && next < NSF_RESULT_CAP;

  const byInstitution: Record<string, number> = {};
  const byProgram: Record<string, number> = {};
  let totalEstimatedAmt = 0;
  for (const award of awards) {
    const institution = award.awardeeName ?? award.awardee ?? 'Unknown';
    const program = award.fundProgramName ?? 'Unknown';
    byInstitution[institution] = (byInstitution[institution] ?? 0) + 1;
    byProgram[program] = (byProgram[program] ?? 0) + 1;
    totalEstimatedAmt += award.estimatedTotalAmt ?? 0;
  }

  const paging = {
    totalResults,
    offset,
    returned: awards.length,
    hasMore,
    ...(hasMore ? { nextOffset: next } : {}),
    capped: totalResults >= NSF_RESULT_CAP
  };
  return {
    awards: awards.map((a) => shapeAward(a, detail, printFields)),
    ...paging,
    limit,
    pageSummary: { totalEstimatedAmt, byInstitution, byProgram },
    hint: pagingHint(paging)
  };
}
