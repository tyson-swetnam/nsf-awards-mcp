/**
 * Unit tests for the get_project_outcomes tool.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { getProjectOutcomesTool } from '../../src/tools/get-project-outcomes.js';
import { NotFoundError } from '../../src/tools/shared.js';
import { nsfApiClient } from '../../src/client/nsf-api-client.js';
import {
  GetProjectOutcomesSchema,
  ProjectOutcomesOutputSchema
} from '../../src/types/mcp-tools.types.js';
import { htmlToText } from '../../src/utils/html-utils.js';
import type { NSFProjectOutcome, RawNSFAward } from '../../src/types/nsf-api.types.js';

/** The report the client builds for award 1114898 */
function outcome(): NSFProjectOutcome {
  const data = JSON.parse(
    readFileSync(path.join(__dirname, '..', 'fixtures', 'award-1114898.json'), 'utf8')
  ) as { response: { award: RawNSFAward[] } };
  const raw = data.response.award[0];
  const html = raw.projectOutComesReport as string;
  return {
    awardId: raw.id,
    title: raw.title,
    pdPIName: raw.pdPIName,
    awardeeName: raw.awardeeName,
    startDate: raw.startDate,
    expDate: raw.expDate,
    outcomesReport: htmlToText(html),
    outcomesReportHtml: html
  };
}

describe('get_project_outcomes', () => {
  let spy: jest.SpiedFunction<typeof nsfApiClient.getProjectOutcomes>;

  beforeEach(() => {
    spy = jest.spyOn(nsfApiClient, 'getProjectOutcomes').mockResolvedValue(outcome());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is described as a project outcomes lookup', () => {
    expect(getProjectOutcomesTool.name).toBe('get_project_outcomes');
    expect(getProjectOutcomesTool.inputSchema).toBe(GetProjectOutcomesSchema);
    expect(getProjectOutcomesTool.outputSchema).toBe(ProjectOutcomesOutputSchema);
  });

  it('looks up the trimmed award id and passes the cancel signal', async () => {
    const controller = new AbortController();
    await getProjectOutcomesTool.handler(GetProjectOutcomesSchema.parse({ awardId: ' 1114898' }), {
      signal: controller.signal
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('1114898');
    expect(spy.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('returns the plain-text report without the HTML by default', async () => {
    const result = await getProjectOutcomesTool.handler(
      GetProjectOutcomesSchema.parse({ awardId: '1114898' })
    );
    const { outcomesReportHtml: _html, ...expected } = outcome();

    expect(result).toStrictEqual(expected);
    expect(result).not.toHaveProperty('outcomesReportHtml');
    expect(result).toMatchObject({
      awardId: '1114898',
      pdPIName: 'Thomas W Swetnam',
      awardeeName: 'University of Arizona',
      startDate: '09/01/2011',
      expDate: '02/29/2016'
    });
    expect(result.outcomesReport).toMatch(/In the past half/);
    expect(result.outcomesReport).not.toMatch(/<\/?(div|p)\b/);
    expect(ProjectOutcomesOutputSchema.safeParse(result).success).toBe(true);
  });

  it('also returns the HTML with includeHtml', async () => {
    const result = await getProjectOutcomesTool.handler(
      GetProjectOutcomesSchema.parse({ awardId: '1114898', includeHtml: true })
    );
    expect(result).toStrictEqual(outcome());
    expect(result.outcomesReportHtml).toMatch(/^<div class="porColContainerWBG">/);
    expect(ProjectOutcomesOutputSchema.safeParse(result).success).toBe(true);
  });

  it('throws NotFoundError explaining why there may be no report', async () => {
    spy.mockResolvedValue(null);
    const call = getProjectOutcomesTool.handler(
      GetProjectOutcomesSchema.parse({ awardId: '9307607' })
    );
    await expect(call).rejects.toBeInstanceOf(NotFoundError);
    await expect(call).rejects.toMatchObject({
      name: 'NotFoundError',
      message:
        'No Project Outcomes Report for award 9307607: the award does not exist, is still active, or predates outcome reports'
    });
  });

  it('propagates client errors unchanged', async () => {
    spy.mockRejectedValue(new Error('NSF API project outcomes lookup failed: HTTP 500'));
    await expect(
      getProjectOutcomesTool.handler(GetProjectOutcomesSchema.parse({ awardId: '1114898' }))
    ).rejects.toThrow('NSF API project outcomes lookup failed: HTTP 500');
  });
});
