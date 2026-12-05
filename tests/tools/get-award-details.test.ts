/**
 * Unit tests for the get_award_details tool.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { getAwardDetailsTool } from '../../src/tools/get-award-details.js';
import { NotFoundError } from '../../src/tools/shared.js';
import { nsfApiClient } from '../../src/client/nsf-api-client.js';
import {
  AwardDetailsOutputSchema,
  GetAwardDetailsSchema
} from '../../src/types/mcp-tools.types.js';
import { normalizeAward } from '../../src/utils/normalize.js';
import type { NSFAward, RawNSFAward } from '../../src/types/nsf-api.types.js';

function fixture(file: string): NSFAward {
  const data = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', file), 'utf8')) as {
    response: { award: RawNSFAward[] };
  };
  return normalizeAward(data.response.award[0]);
}

const withReport = (): NSFAward => fixture('award-1114898.json');
const withoutReport = (): NSFAward => fixture('award-9307607-no-report.json');

describe('get_award_details', () => {
  let spy: jest.SpiedFunction<typeof nsfApiClient.getAward>;

  beforeEach(() => {
    spy = jest.spyOn(nsfApiClient, 'getAward').mockResolvedValue(withReport());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is described as an award lookup', () => {
    expect(getAwardDetailsTool.name).toBe('get_award_details');
    expect(getAwardDetailsTool.inputSchema).toBe(GetAwardDetailsSchema);
    expect(getAwardDetailsTool.outputSchema).toBe(AwardDetailsOutputSchema);
  });

  it('looks up the trimmed award id and passes the cancel signal', async () => {
    const controller = new AbortController();
    await getAwardDetailsTool.handler(GetAwardDetailsSchema.parse({ awardId: ' 1114898 ' }), {
      signal: controller.signal
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('1114898');
    expect(spy.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('returns the normalized record with the abstract, without publications or report', async () => {
    const { award } = await getAwardDetailsTool.handler(
      GetAwardDetailsSchema.parse({ awardId: '1114898' })
    );
    const expected: Record<string, unknown> = { ...withReport() };
    for (const field of ['projectOutComesReport', 'jrnl', 'publicationResearch']) {
      delete expected[field];
    }

    expect(award).toStrictEqual(expected);
    expect(award.abstractText).toMatch(/^As global climates change/);
    expect(award).not.toHaveProperty('projectOutComesReport');
    expect(award).not.toHaveProperty('jrnl');
    expect(award).not.toHaveProperty('publicationResearch');
    expect(award).not.toHaveProperty('publicationConference');
    expect(award.hasOutcomesReport).toBe(true);
    expect(award.estimatedTotalAmt).toBe(1498027);
    expect(award.piMiddleInitial).toBe('W');
    expect(award.pi).toEqual([
      { name: 'Thomas W Swetnam', email: 'tswetnam@ltrr.arizona.edu', former: false }
    ]);
    expect(AwardDetailsOutputSchema.safeParse({ award }).success).toBe(true);
  });

  it('leaves out the abstract when includeAbstract is false', async () => {
    const { award } = await getAwardDetailsTool.handler(
      GetAwardDetailsSchema.parse({ awardId: '1114898', includeAbstract: false })
    );
    expect(award).not.toHaveProperty('abstractText');
    expect(award.title).toBe(withReport().title);
    expect(award.coPDPI).toHaveLength(4);
  });

  it('keeps publications when includePublications is true, but never the report', async () => {
    const { award } = await getAwardDetailsTool.handler(
      GetAwardDetailsSchema.parse({ awardId: '1114898', includePublications: true })
    );
    const source = withReport();
    expect(award.jrnl).toEqual(source.jrnl);
    expect(award.publicationResearch).toEqual(source.publicationResearch);
    expect((award.jrnl as unknown[]).length).toBeGreaterThan(0);
    expect(award).not.toHaveProperty('projectOutComesReport');
    expect(award.hasOutcomesReport).toBe(true);
  });

  it('reports hasOutcomesReport false for an award without a report', async () => {
    spy.mockResolvedValue(withoutReport());
    const { award } = await getAwardDetailsTool.handler(
      GetAwardDetailsSchema.parse({ awardId: '9307607' })
    );
    expect(award.id).toBe('9307607');
    expect(award.hasOutcomesReport).toBe(false);
  });

  it('does not modify the record the client returned', async () => {
    const source = withReport();
    spy.mockResolvedValue(source);
    await getAwardDetailsTool.handler(
      GetAwardDetailsSchema.parse({ awardId: '1114898', includeAbstract: false })
    );
    expect(typeof source.projectOutComesReport).toBe('string');
    expect(typeof source.abstractText).toBe('string');
    expect(source.jrnl).toBeDefined();
  });

  it('throws NotFoundError when the award does not exist', async () => {
    spy.mockResolvedValue(null);
    const call = getAwardDetailsTool.handler(GetAwardDetailsSchema.parse({ awardId: '1234567' }));
    await expect(call).rejects.toBeInstanceOf(NotFoundError);
    await expect(call).rejects.toMatchObject({
      name: 'NotFoundError',
      message: 'No NSF award found with ID 1234567'
    });
  });

  it('propagates client errors unchanged', async () => {
    spy.mockRejectedValue(new Error('NSF API award lookup failed: HTTP 503'));
    await expect(
      getAwardDetailsTool.handler(GetAwardDetailsSchema.parse({ awardId: '1114898' }))
    ).rejects.toThrow('NSF API award lookup failed: HTTP 503');
  });
});
