/**
 * Unit tests for the NSF API client, run against real (trimmed) NSF API
 * responses served through axios-mock-adapter.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { AxiosError } from 'axios';
import type { AxiosInstance, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import {
  NSFApiClient,
  NSF_MAX_PAGE_SIZE,
  NSF_RESULT_CAP,
  assertNoServiceError,
  configFromEnv,
  parseResponse
} from '../../src/client/nsf-api-client';
import type { NSFApiClientConfig } from '../../src/client/nsf-api-client';
import type { NSFSearchResponse, RawNSFAward } from '../../src/types/nsf-api.types';

const FIXTURES = join(__dirname, '..', 'fixtures');

/** Fresh copy of a JSON fixture, so tests can't leak mutations into each other */
function fixture(name: string): NSFSearchResponse & { response: Record<string, unknown> } {
  return JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as NSFSearchResponse & {
    response: Record<string, unknown>;
  };
}

function rawAward(name: string): RawNSFAward {
  const award = fixture(name).response.award as RawNSFAward[];
  return award[0];
}

/** A search page body in the API's shape */
function page(awards: RawNSFAward[], totalCount?: number, offset = 0): object {
  const response: Record<string, unknown> = { award: awards };
  if (totalCount !== undefined) {
    response.metadata = { offset, rpp: NSF_MAX_PAGE_SIZE, totalCount };
  }
  return { response };
}

/** n distinct raw awards built from a real record */
function rawAwards(n: number, firstId = 1000000): RawNSFAward[] {
  const base = rawAward('award-9307607-no-report.json');
  return Array.from({ length: n }, (_, i) => ({ ...base, id: String(firstId + i) }));
}

function setup(config: NSFApiClientConfig = {}): { client: NSFApiClient; mock: MockAdapter } {
  const client = new NSFApiClient({
    baseURL: 'https://nsf.test/v1',
    maxRetries: 2,
    retryDelay: 1,
    ...config
  });
  const mock = new MockAdapter((client as unknown as { client: AxiosInstance }).client);
  return { client, mock };
}

/** The error axios raises when the server resets the connection */
function connectionReset(config: AxiosRequestConfig): AxiosError {
  return new AxiosError('socket hang up', 'ECONNRESET', config as InternalAxiosRequestConfig);
}

/** Params of the nth GET the mock received */
function sentParams(mock: MockAdapter, n = 0): Record<string, unknown> {
  return mock.history.get[n].params as Record<string, unknown>;
}

describe('NSFApiClient', () => {
  describe('searchAwards', () => {
    it('throws on a body without a response object instead of reporting no results', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards.json').reply(200, {});

      await expect(client.searchAwards({ keyword: 'wildfire' })).rejects.toThrow(
        'Unexpected NSF API response (no "response" object'
      );
    });

    it('returns normalized records from a real search page', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards.json').reply(200, fixture('search-wildfire-page.json'));

      const result = await client.searchAwards({ keyword: 'wildfire', rpp: 3 });

      expect(result.totalResults).toBe(981);
      expect(result.hasMore).toBe(true);
      expect(result.awards.map((a) => a.id)).toEqual(['2535052', '2623880', '2539349']);

      const [first, second, third] = result.awards;
      expect(first.estimatedTotalAmt).toBe(1113000);
      expect(first.fundsObligatedAmt).toBe(1113000);
      expect(third.estimatedTotalAmt).toBe(888026);
      expect(third.fundsObligatedAmt).toBe(714878);
      expect(first.activeAwd).toBe(true);
      expect(first.histAwd).toBe(false);
      expect(first.publicAccessMandate).toBe(true);
      expect(first.coPDPI).toEqual([
        { name: 'Douglas J Emlen', email: 'doug.emlen@mso.umt.edu', former: false },
        { name: 'Robert O Hall', email: 'bob.hall@umontana.edu', former: false },
        { name: 'Ke Wu', email: 'ke.wu@mso.umt.edu', former: false },
        { name: 'Cory Palmer', email: 'cory.palmer@umontana.edu', former: false }
      ]);
      expect(first.pi).toEqual([
        { name: 'Paul Lukacs', email: 'paul.lukacs@umontana.edu', former: false }
      ]);
      // The API sends "" for absent values; normalized records drop them
      expect(first).not.toHaveProperty('parentUeiNumber');
      // The misspelled field is renamed
      expect(second.piMiddleInitial).toBe('R');
      expect(second).not.toHaveProperty('piMiddeInitial');
      expect(first.hasOutcomesReport).toBe(false);
    });

    it('sends the request to /awards.json with JSON headers', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards.json').reply(200, page([]));

      await client.searchAwards({ keyword: 'fire' });

      expect(mock.history.get).toHaveLength(1);
      const request = mock.history.get[0];
      expect(request.baseURL).toBe('https://nsf.test/v1');
      expect(request.url).toBe('/awards.json');
      expect(request.headers?.Accept).toBe('application/json');
      expect(String(request.headers?.['User-Agent'])).toMatch(/^nsf-awards-mcp\/\d+\.\d+\.\d+/);
    });

    it('treats a single award object as a one-element list', async () => {
      const { client, mock } = setup();
      const body = fixture('award-1114898.json');
      body.response.award = rawAward('award-1114898.json');
      mock.onGet('/awards.json').reply(200, body);

      const result = await client.searchAwards({ id: '1114898' });

      expect(result.awards).toHaveLength(1);
      expect(result.awards[0].id).toBe('1114898');
      expect(result.awards[0].estimatedTotalAmt).toBe(1498027);
      expect(result.awards[0].hasOutcomesReport).toBe(true);
      expect(result.totalResults).toBe(1);
      expect(result.hasMore).toBe(false);
    });

    it('returns an empty result for an empty award list', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards.json').reply(200, fixture('award-missing.json'));

      const result = await client.searchAwards({ keyword: 'zzzz-nothing' });

      expect(result).toEqual({ awards: [], totalResults: 0, hasMore: false });
    });

    it('returns an empty result when the response has no award key', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards.json').reply(200, { response: {} });

      const result = await client.searchAwards({ keyword: 'x' });

      expect(result).toEqual({ awards: [], totalResults: 0, hasMore: false });
    });

    describe('totalResults and hasMore', () => {
      it('reports more results while offset + returned < totalCount', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(25), 60, 25));

        const result = await client.searchAwards({ keyword: 'x', offset: 25, rpp: 25 });

        expect(result.totalResults).toBe(60);
        expect(result.hasMore).toBe(true);
      });

      it('reports no more results on the last page', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(10), 60, 50));

        const result = await client.searchAwards({ keyword: 'x', offset: 50, rpp: 25 });

        expect(result.totalResults).toBe(60);
        expect(result.hasMore).toBe(false);
      });

      it('stops at the 10000-record cap even when more matches exist', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(25), NSF_RESULT_CAP, 9975));

        const atCap = await client.searchAwards({ keyword: 'x', offset: 9975, rpp: 25 });

        expect(NSF_RESULT_CAP).toBe(10000);
        expect(atCap.totalResults).toBe(10000);
        expect(atCap.hasMore).toBe(false);
      });

      it('caps hasMore at 10000 even if totalCount were larger', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(25), 12000, 9975));

        const result = await client.searchAwards({ keyword: 'x', offset: 9975, rpp: 25 });

        expect(result.totalResults).toBe(12000);
        expect(result.hasMore).toBe(false);
      });

      it('reports more results below the cap', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(25), NSF_RESULT_CAP, 9950));

        const result = await client.searchAwards({ keyword: 'x', offset: 9950, rpp: 25 });

        expect(result.hasMore).toBe(true);
      });

      it('without totalCount, assumes more when the page is full', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(25)));

        const full = await client.searchAwards({ keyword: 'x', offset: 50 });

        expect(full.hasMore).toBe(true);
        expect(full.totalResults).toBe(75);
      });

      it('without totalCount, assumes no more when the page is short', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(4)));

        const short = await client.searchAwards({ keyword: 'x', rpp: 5 });

        expect(short.hasMore).toBe(false);
        expect(short.totalResults).toBe(4);
      });
    });

    describe('parameter preparation', () => {
      it('shortens a page that would reach past record 10000 (upstream AwardAPI-004)', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(10), NSF_RESULT_CAP, 9990));

        const result = await client.searchAwards({ keyword: 'climate', offset: 9990, rpp: 25 });

        expect(sentParams(mock)).toMatchObject({ offset: 9990, rpp: 10 });
        expect(result.awards).toHaveLength(10);
        expect(result.hasMore).toBe(false);
      });

      it('leaves rpp alone when the page ends at or before the cap', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page(rawAwards(25), NSF_RESULT_CAP, 9975));

        await client.searchAwards({ keyword: 'climate', offset: 9975, rpp: 25 });

        expect(sentParams(mock)).toMatchObject({ offset: 9975, rpp: 25 });
      });

      it.each([
        [0, 1],
        [-5, 1],
        [30, 25],
        [25, 25],
        [10, 10],
        [7.9, 7]
      ])('clamps rpp %p to %p', async (rpp, expected) => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({ keyword: 'x', rpp });

        expect(sentParams(mock).rpp).toBe(expected);
      });

      it('quotes multi-word phrase fields, stripping embedded quotes and trimming', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({
          awardeeName: '  University of "Arizona"  ',
          perfLocation: 'Louisiana State University',
          fundProgramName: 'Fire Science Innovations'
        });

        expect(sentParams(mock)).toEqual({
          awardeeName: '"University of Arizona"',
          perfLocation: '"Louisiana State University"',
          fundProgramName: '"Fire Science Innovations"'
        });
      });

      it('leaves single-word phrase fields unquoted', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({
          awardeeName: ' Arizona ',
          perfLocation: 'Tucson',
          fundProgramName: 'EGF-EPSCoR'
        });

        expect(sentParams(mock)).toEqual({
          awardeeName: 'Arizona',
          perfLocation: 'Tucson',
          fundProgramName: 'EGF-EPSCoR'
        });
      });

      it('never quotes pdPIName, coPDPI, piLastName or awardeeCity', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({
          pdPIName: 'Thomas W Swetnam',
          coPDPI: ' Christopher Roos ',
          piLastName: 'Van Dyke',
          awardeeCity: 'Baton Rouge',
          keyword: 'wildland fire'
        });

        expect(sentParams(mock)).toEqual({
          pdPIName: 'Thomas W Swetnam',
          coPDPI: 'Christopher Roos',
          piLastName: 'Van Dyke',
          awardeeCity: 'Baton Rouge',
          keyword: 'wildland fire'
        });
      });

      it('drops undefined, null and empty-string params but keeps 0 and false', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({
          keyword: 'fire',
          awardeeName: '',
          piLastName: undefined,
          coPDPI: null as unknown as string,
          estimatedTotalAmtFrom: 0,
          offset: 0,
          ExpiredAwards: false
        });

        expect(sentParams(mock)).toEqual({
          keyword: 'fire',
          estimatedTotalAmtFrom: 0,
          offset: 0,
          ExpiredAwards: false
        });
      });

      // Regression: prepareParams once checked for '' before trimming, so a
      // whitespace-only value was sent as `awardeeName=`.
      it('drops whitespace-only params', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({ keyword: 'fire', awardeeName: '   ' });

        expect(sentParams(mock)).toEqual({ keyword: 'fire' });
      });

      it('does not mutate the caller params', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));
        const params = {
          awardeeName: 'University of Arizona',
          startDateStart: '2024-01-15',
          rpp: 50
        };

        await client.searchAwards(params);

        expect(params).toEqual({
          awardeeName: 'University of Arizona',
          startDateStart: '2024-01-15',
          rpp: 50
        });
      });

      it('normalizes every date field to mm/dd/yyyy', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await client.searchAwards({
          startDateStart: '2024-01-15',
          startDateEnd: '2024-12-31',
          expDateStart: ' 2025-02-01 ',
          expDateEnd: '06/30/2026',
          dateStart: '2020-02-29',
          dateEnd: '2026-10-11'
        });

        expect(sentParams(mock)).toEqual({
          startDateStart: '01/15/2024',
          startDateEnd: '12/31/2024',
          expDateStart: '02/01/2025',
          expDateEnd: '06/30/2026',
          dateStart: '02/29/2020',
          dateEnd: '10/11/2026'
        });
      });

      it.each([
        ['startDateStart', '2020-02-30'],
        ['startDateEnd', '2020-13-01'],
        ['expDateStart', 'not a date'],
        ['expDateEnd', '2021-02-29'],
        ['dateStart', '13/01/2024'],
        ['dateEnd', '2024-00-10']
      ])('throws on invalid %s %p before any request', async (field, value) => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await expect(client.searchAwards({ keyword: 'x', [field]: value })).rejects.toThrow(
          `Invalid date for ${field}: ${value} (expected mm/dd/yyyy or yyyy-mm-dd)`
        );
        expect(mock.history.get).toHaveLength(0);
      });

      // Regression: "02/30/2024" was once rolled over to "03/01/2024" (via
      // new Date()), silently shifting the filter.
      it('throws on an impossible mm/dd/yyyy date instead of rolling it over', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));

        await expect(client.searchAwards({ startDateStart: '02/30/2024' })).rejects.toThrow(
          'Invalid date for startDateStart'
        );
        expect(mock.history.get).toHaveLength(0);
      });
    });

    describe('service notifications', () => {
      it('turns AwardAPI-002 into an error with code and message', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, fixture('invalid-parameter.json'));

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          'AwardAPI-002: Invalid parameter(s) sent in the request. Invalid Parameter(s) {awardeeOrganization}'
        );
        // A 200 with a notification is not retried
        expect(mock.history.get).toHaveLength(1);
      });

      it('joins several error notifications with "; "', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, {
          response: {
            serviceNotification: [
              {
                notificationCode: 'AwardAPI-002',
                notificationMessage: 'Bad a',
                notificationType: 'ERROR'
              },
              {
                notificationCode: 'AwardAPI-003',
                notificationMessage: 'Bad b',
                notificationType: 'error'
              }
            ]
          }
        });

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          /^AwardAPI-002: Bad a; AwardAPI-003: Bad b$/
        );
      });

      it('ignores non-ERROR notifications', async () => {
        const { client, mock } = setup();
        const body = fixture('search-wildfire-page.json');
        body.response.serviceNotification = [
          {
            notificationCode: 'AwardAPI-100',
            notificationMessage: 'FYI',
            notificationType: 'INFO'
          },
          {
            notificationCode: 'AwardAPI-101',
            notificationMessage: 'Heads up',
            notificationType: 'WARNING'
          }
        ];
        mock.onGet('/awards.json').reply(200, body);

        const result = await client.searchAwards({ keyword: 'wildfire' });

        expect(result.awards).toHaveLength(3);
        expect(result.totalResults).toBe(981);
      });
    });

    describe('transport failures', () => {
      it('retries 503 and 429 and then succeeds', async () => {
        const { client, mock } = setup({ maxRetries: 2, retryDelay: 1 });
        mock
          .onGet('/awards.json')
          .replyOnce(503)
          .onGet('/awards.json')
          .replyOnce(429)
          .onGet('/awards.json')
          .replyOnce(200, fixture('search-wildfire-page.json'));

        const result = await client.searchAwards({ keyword: 'wildfire' });

        expect(mock.history.get).toHaveLength(3);
        expect(result.awards).toHaveLength(3);
      });

      it('gives up after maxRetries and reports the HTTP status', async () => {
        const { client, mock } = setup({ maxRetries: 2, retryDelay: 1 });
        mock.onGet('/awards.json').reply(503);

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          /^NSF API search failed \(HTTP 503\)$/
        );
        expect(mock.history.get).toHaveLength(3);
      });

      it('does not retry a 400', async () => {
        const { client, mock } = setup({ maxRetries: 2, retryDelay: 1 });
        mock.onGet('/awards.json').reply(400);

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          'NSF API search failed (HTTP 400)'
        );
        expect(mock.history.get).toHaveLength(1);
      });

      it('reports a timeout as "timed out" after retrying it', async () => {
        const { client, mock } = setup({ maxRetries: 1, retryDelay: 1 });
        mock.onGet('/awards.json').timeout();

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          'NSF API search failed (timed out)'
        );
        expect(mock.history.get).toHaveLength(2);
      });

      it('gives each retry the full timeout', async () => {
        // The first attempt fails only after using up more than the timeout.
        // With a shared budget (axios-retry's default) it would not be retried.
        const { client, mock } = setup({ maxRetries: 1, retryDelay: 1, timeout: 100 });
        mock
          .onGet('/awards.json')
          .replyOnce(() => new Promise((resolve) => setTimeout(() => resolve([503]), 150)))
          .onGet('/awards.json')
          .replyOnce(200, fixture('search-wildfire-page.json'));

        const result = await client.searchAwards({ keyword: 'x' });

        expect(result.totalResults).toBe(981);
        expect(mock.history.get).toHaveLength(2);
        expect(mock.history.get[1].timeout).toBe(100);
      });

      it('retries a connection reset and reports its message', async () => {
        const { client, mock } = setup({ maxRetries: 1, retryDelay: 1 });
        mock.onGet('/awards.json').reply((config) => {
          throw connectionReset(config);
        });

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          /^NSF API search failed \(socket hang up\)$/
        );
        expect(mock.history.get).toHaveLength(2);
      });

      it('recovers when a retried connection reset succeeds', async () => {
        const { client, mock } = setup({ maxRetries: 1, retryDelay: 1 });
        mock
          .onGet('/awards.json')
          .replyOnce((config) => {
            throw connectionReset(config);
          })
          .onGet('/awards.json')
          .replyOnce(200, fixture('search-wildfire-page.json'));

        const result = await client.searchAwards({ keyword: 'x' });

        expect(result.totalResults).toBe(981);
        expect(mock.history.get).toHaveLength(2);
      });

      it('reports a code-less network error as "Network Error"', async () => {
        const { client, mock } = setup({ maxRetries: 0 });
        mock.onGet('/awards.json').networkError();

        await expect(client.searchAwards({ keyword: 'x' })).rejects.toThrow(
          'NSF API search failed (Network Error)'
        );
      });

      it('reports cancellation via an already-aborted signal without sending', async () => {
        const { client, mock } = setup();
        mock.onGet('/awards.json').reply(200, page([]));
        const controller = new AbortController();
        controller.abort();

        await expect(
          client.searchAwards({ keyword: 'x' }, { signal: controller.signal })
        ).rejects.toThrow('NSF API search was cancelled');
        expect(mock.history.get).toHaveLength(0);
      });

      it('does not retry a request cancelled in flight', async () => {
        const { client, mock } = setup({ maxRetries: 2, retryDelay: 1 });
        const controller = new AbortController();
        // Abort while the request is in flight; it would otherwise be a retryable 503
        mock.onGet('/awards.json').reply(() => {
          controller.abort();
          return [503];
        });

        const error = await client
          .searchAwards({ keyword: 'x' }, { signal: controller.signal })
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('cancelled');
        expect(mock.history.get).toHaveLength(1);
      });
    });
  });

  describe('getAward', () => {
    it('returns the normalized award', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/1114898.json').reply(200, fixture('award-1114898.json'));

      const award = await client.getAward('1114898');

      expect(award).not.toBeNull();
      expect(award!.id).toBe('1114898');
      expect(award!.title).toMatch(/^CNH: Long-Term Vulnerability/);
      expect(award!.estimatedTotalAmt).toBe(1498027);
      expect(award!.activeAwd).toBe(false);
      expect(award!.hasOutcomesReport).toBe(true);
      expect(award!.piMiddleInitial).toBe('W');
      expect(award!.primaryProgram).toEqual(['01001112DB NSF RESEARCH & RELATED ACTIVIT']);
      expect(award!.coPDPI).toHaveLength(4);
    });

    it('URL-encodes the award id', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/12%2F34.json').reply(200, fixture('award-missing.json'));

      await client.getAward('12/34');

      expect(mock.history.get[0].url).toBe('/awards/12%2F34.json');
    });

    it('returns null when the API reports an empty award list', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/99999999.json').reply(200, fixture('award-missing.json'));

      await expect(client.getAward('99999999')).resolves.toBeNull();
    });

    // The live API answers a missing award with HTTP 200 and an empty list,
    // so a 404 means a moved or broken API, not "no such award"
    it('throws on a 404 without retrying', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/123.json').reply(404);

      await expect(client.getAward('123')).rejects.toThrow(
        'NSF API award lookup failed (HTTP 404)'
      );
      expect(mock.history.get).toHaveLength(1);
    });

    it.each([
      ['an HTML page', '<html><body><p>Service unavailable</p></body></html>', 'text/html'],
      ['an empty object', {}, 'application/json'],
      ['a JSON error object', { error: 'gateway' }, 'application/json'],
      ['a response that is not an object', { response: 'down' }, 'application/json']
    ])('throws instead of returning null for %s', async (_label, body, type) => {
      const { client, mock } = setup();
      mock.onGet('/awards/123.json').reply(200, body, { 'content-type': type });

      await expect(client.getAward('123')).rejects.toThrow(
        `Unexpected NSF API response (no "response" object, content-type ${type})`
      );
    });

    it('throws a descriptive error for other HTTP failures', async () => {
      const { client, mock } = setup({ maxRetries: 0 });
      mock.onGet('/awards/123.json').reply(500);

      await expect(client.getAward('123')).rejects.toThrow(
        'NSF API award lookup failed (HTTP 500)'
      );
    });

    it('throws service notification errors', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/123.json').reply(200, fixture('invalid-parameter.json'));

      await expect(client.getAward('123')).rejects.toThrow(/^AwardAPI-002: Invalid parameter/);
    });

    it('reports cancellation', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/123.json').reply(200, fixture('award-1114898.json'));
      const controller = new AbortController();
      controller.abort();

      await expect(client.getAward('123', { signal: controller.signal })).rejects.toThrow(
        'NSF API award lookup was cancelled'
      );
    });
  });

  describe('getProjectOutcomes', () => {
    it('returns the report as text and HTML', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/1114898/projectoutcomes.json').reply(200, fixture('award-1114898.json'));
      const html = rawAward('award-1114898.json').projectOutComesReport as string;

      const outcome = await client.getProjectOutcomes('1114898');

      expect(outcome).not.toBeNull();
      expect(outcome!.awardId).toBe('1114898');
      expect(outcome!.title).toMatch(/^CNH: Long-Term Vulnerability/);
      expect(outcome!.pdPIName).toBe('Thomas W Swetnam');
      expect(outcome!.awardeeName).toBe('University of Arizona');
      expect(outcome!.startDate).toBe('09/01/2011');
      expect(outcome!.expDate).toBe('02/29/2016');
      expect(outcome!.outcomesReportHtml).toBe(html);
      expect(outcome!.outcomesReport).toMatch(/^In the past half century many thousands of homes/);
      expect(outcome!.outcomesReport).not.toMatch(/<[a-z/]/i);
      expect(outcome!.outcomesReport.endsWith('how humans r')).toBe(true);
    });

    it('falls back to the awardee field when awardeeName is absent', async () => {
      const { client, mock } = setup();
      const body = fixture('award-1114898.json');
      delete (body.response.award as RawNSFAward[])[0].awardeeName;
      mock.onGet('/awards/1114898/projectoutcomes.json').reply(200, body);

      const outcome = await client.getProjectOutcomes('1114898');

      expect(outcome!.awardeeName).toBe('UNIVERSITY OF ARIZONA');
    });

    it('returns null for an award without a report', async () => {
      const { client, mock } = setup();
      mock
        .onGet('/awards/9307607/projectoutcomes.json')
        .reply(200, fixture('award-9307607-no-report.json'));

      await expect(client.getProjectOutcomes('9307607')).resolves.toBeNull();
    });

    it('returns null for a missing award and throws on a 404', async () => {
      const { client, mock } = setup();
      mock.onGet('/awards/1/projectoutcomes.json').reply(200, fixture('award-missing.json'));
      mock.onGet('/awards/2/projectoutcomes.json').reply(404);

      await expect(client.getProjectOutcomes('1')).resolves.toBeNull();
      await expect(client.getProjectOutcomes('2')).rejects.toThrow(
        'NSF API project outcomes lookup failed (HTTP 404)'
      );
    });

    it('labels failures as a project outcomes lookup', async () => {
      const { client, mock } = setup({ maxRetries: 0 });
      mock.onGet('/awards/1/projectoutcomes.json').reply(502);

      await expect(client.getProjectOutcomes('1')).rejects.toThrow(
        'NSF API project outcomes lookup failed (HTTP 502)'
      );
    });
  });

  describe('searchAllPages', () => {
    /** Serve `total` records 25 at a time, honouring offset and rpp */
    function servePages(mock: MockAdapter, total: number): void {
      const all = rawAwards(total);
      mock.onGet('/awards.json').reply((config) => {
        const params = config.params as { offset?: number; rpp?: number };
        const offset = params.offset ?? 0;
        const rpp = params.rpp ?? NSF_MAX_PAGE_SIZE;
        return [200, page(all.slice(offset, offset + rpp), total, offset)];
      });
    }

    it('fetches a first page of 25, then the remainder in one larger request', async () => {
      const { client, mock } = setup();
      servePages(mock, 60);

      const awards = await client.searchAllPages({ piLastName: 'Swetnam' });

      expect(awards).toHaveLength(60);
      expect(new Set(awards.map((a) => a.id)).size).toBe(60);
      expect(awards[0].id).toBe('1000000');
      expect(awards[59].id).toBe('1000059');
      const sent = mock.history.get.map((r) => r.params as { offset: number; rpp: number });
      expect(sent.map((p) => [p.offset, p.rpp])).toEqual([
        [0, 25],
        [25, 35]
      ]);
      expect(sentParams(mock).piLastName).toBe('Swetnam');
    });

    it('keeps following offsets when the API serves smaller pages than asked', async () => {
      const { client, mock } = setup();
      const all = rawAwards(60);
      mock.onGet('/awards.json').reply((config) => {
        const params = config.params as { offset?: number };
        const offset = params.offset ?? 0;
        // Ignore rpp, as an API enforcing a 25-record page would
        return [200, page(all.slice(offset, offset + 25), 60, offset)];
      });

      const awards = await client.searchAllPages({ piLastName: 'Swetnam' });

      expect(awards.map((a) => a.id)).toEqual(all.map((a) => a.id));
      expect(mock.history.get.map((r) => (r.params as { offset: number }).offset)).toEqual([
        0, 25, 50
      ]);
    });

    it('ignores the caller offset and rpp', async () => {
      const { client, mock } = setup();
      servePages(mock, 3);

      const awards = await client.searchAllPages({ keyword: 'x', offset: 40, rpp: 5 });

      expect(awards).toHaveLength(3);
      expect(sentParams(mock)).toEqual({ keyword: 'x', offset: 0, rpp: 25 });
    });

    it('stops on an empty page even if totalCount promises more', async () => {
      const { client, mock } = setup();
      mock
        .onGet('/awards.json')
        .replyOnce(200, page(rawAwards(25), 60, 0))
        .onGet('/awards.json')
        .replyOnce(200, page([], 60, 25))
        .onGet('/awards.json')
        .reply(500);

      const awards = await client.searchAllPages({ keyword: 'x' });

      expect(awards).toHaveLength(25);
      expect(mock.history.get).toHaveLength(2);
    });

    it('refuses searches matching more than maxRecords', async () => {
      const { client, mock } = setup();
      servePages(mock, 300);

      await expect(client.searchAllPages({ piLastName: 'Smith' })).rejects.toThrow(
        'Search matches 300 awards, more than the 250 that can be merged'
      );
      expect(mock.history.get).toHaveLength(1);
    });

    it('honours a custom maxRecords', async () => {
      const { client, mock } = setup();
      servePages(mock, 30);

      await expect(client.searchAllPages({ keyword: 'x' }, { maxRecords: 20 })).rejects.toThrow(
        'Search matches 30 awards, more than the 20 that can be merged'
      );
      await expect(
        client.searchAllPages({ keyword: 'x' }, { maxRecords: 30 })
      ).resolves.toHaveLength(30);
    });

    describe('cache', () => {
      it('shares one fetch between concurrent callers, and one cancelling does not fail the other', async () => {
        const { client, mock } = setup();
        const all = rawAwards(30);
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        mock.onGet('/awards.json').reply(async (config) => {
          await gate;
          const params = config.params as { offset?: number; rpp?: number };
          const offset = params.offset ?? 0;
          return [200, page(all.slice(offset, offset + (params.rpp ?? 25)), 30, offset)];
        });

        const controller = new AbortController();
        const cancelled = client.searchAllPages(
          { piLastName: 'Swetnam' },
          { signal: controller.signal }
        );
        const kept = client.searchAllPages({ piLastName: 'Swetnam' });
        controller.abort();
        release();

        await expect(cancelled).rejects.toThrow('cancelled');
        await expect(kept).resolves.toHaveLength(30);
        // One shared fetch: a first page and the remainder
        expect(mock.history.get).toHaveLength(2);
      });

      it('rejects at once for a caller whose signal is already aborted, without a request', async () => {
        const { client, mock } = setup();
        servePages(mock, 5);
        const controller = new AbortController();
        controller.abort();

        await expect(
          client.searchAllPages({ piLastName: 'Swetnam' }, { signal: controller.signal })
        ).rejects.toThrow('cancelled');
        await expect(client.searchAllPages({ piLastName: 'Swetnam' })).resolves.toHaveLength(5);
        expect(mock.history.get).toHaveLength(1);
      });

      it('serves a repeat search from the cache', async () => {
        const { client, mock } = setup();
        servePages(mock, 30);

        const first = await client.searchAllPages({ piLastName: 'Swetnam' });
        const requests = mock.history.get.length;
        const second = await client.searchAllPages({ piLastName: 'Swetnam' });

        expect(requests).toBe(2);
        expect(mock.history.get).toHaveLength(2);
        expect(second).toEqual(first);
      });

      it('ignores offset and rpp in the cache key', async () => {
        const { client, mock } = setup();
        servePages(mock, 10);

        await client.searchAllPages({ piLastName: 'Swetnam' });
        await client.searchAllPages({ piLastName: 'Swetnam', offset: 25, rpp: 10 });

        expect(mock.history.get).toHaveLength(1);
      });

      it('fetches again for different filters or maxRecords', async () => {
        const { client, mock } = setup();
        servePages(mock, 10);

        await client.searchAllPages({ piLastName: 'Swetnam' });
        await client.searchAllPages({ piLastName: 'Swetnam', piFirstName: 'Thomas' });
        await client.searchAllPages({ piLastName: 'Swetnam' }, { maxRecords: 100 });

        expect(mock.history.get).toHaveLength(3);
        expect(sentParams(mock, 1).piFirstName).toBe('Thomas');
      });

      it('does not cache failures', async () => {
        const { client, mock } = setup();
        mock
          .onGet('/awards.json')
          .replyOnce(400)
          .onGet('/awards.json')
          .reply(200, page(rawAwards(2), 2));

        await expect(client.searchAllPages({ keyword: 'x' })).rejects.toThrow('HTTP 400');
        const awards = await client.searchAllPages({ keyword: 'x' });

        expect(awards).toHaveLength(2);
        expect(mock.history.get).toHaveLength(2);
      });

      it('expires entries after cacheTtlMs', async () => {
        const { client, mock } = setup({ cacheTtlMs: 1000 });
        servePages(mock, 2);
        const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
        try {
          await client.searchAllPages({ keyword: 'x' });
          now.mockReturnValue(1_000_999);
          await client.searchAllPages({ keyword: 'x' });
          expect(mock.history.get).toHaveLength(1);

          now.mockReturnValue(1_001_000);
          await client.searchAllPages({ keyword: 'x' });
          expect(mock.history.get).toHaveLength(2);
        } finally {
          now.mockRestore();
        }
      });

      it('is disabled by cacheTtlMs 0', async () => {
        const { client, mock } = setup({ cacheTtlMs: 0 });
        servePages(mock, 2);

        await client.searchAllPages({ keyword: 'x' });
        await client.searchAllPages({ keyword: 'x' });

        expect(mock.history.get).toHaveLength(2);
      });
    });
  });
});

describe('assertNoServiceError', () => {
  it('passes responses without error notifications', () => {
    expect(() => assertNoServiceError({})).not.toThrow();
    expect(() => assertNoServiceError(fixture('search-wildfire-page.json'))).not.toThrow();
    expect(() =>
      assertNoServiceError({
        response: {
          serviceNotification: [
            { notificationCode: 'X', notificationMessage: 'info', notificationType: 'INFO' }
          ]
        }
      })
    ).not.toThrow();
  });

  it('throws for FATAL notifications (e.g. AwardAPI-004 past record 10000)', () => {
    expect(() =>
      assertNoServiceError({
        response: {
          serviceNotification: [
            {
              notificationCode: 'AwardAPI-004',
              notificationMessage: 'There was an error processing your request.',
              notificationType: 'FATAL'
            }
          ]
        }
      })
    ).toThrow('AwardAPI-004: There was an error processing your request.');
  });

  it('throws code: message for error notifications', () => {
    expect(() => assertNoServiceError(fixture('invalid-parameter.json'))).toThrow(
      'AwardAPI-002: Invalid parameter(s) sent in the request. Invalid Parameter(s) {awardeeOrganization}'
    );
  });
});

describe('parseResponse', () => {
  it('returns already-parsed objects unchanged', async () => {
    const body = fixture('search-wildfire-page.json');
    await expect(parseResponse(body)).resolves.toBe(body);
  });

  it('parses a JSON string', async () => {
    const text = readFileSync(join(FIXTURES, 'award-1114898.json'), 'utf8');

    const parsed = await parseResponse(text);

    const awards = parsed.response?.award as RawNSFAward[];
    expect(awards[0].id).toBe('1114898');
    expect(parsed.response?.metadata?.totalCount).toBe(1);
  });

  it('parses XML into the same envelope shape', async () => {
    const xml = readFileSync(join(FIXTURES, 'search-page.xml'), 'utf8');

    const parsed = await parseResponse(xml);

    const award = parsed.response?.award as RawNSFAward;
    expect(Array.isArray(award)).toBe(false);
    expect(award.id).toBe('1114898');
    expect(award.awardeeName).toBe('University of Arizona');
    expect(award.estimatedTotalAmt).toBe('1498027');
    expect(award.activeAwd).toBe('false');
  });

  it('rejects text that is neither JSON nor XML', async () => {
    await expect(parseResponse('Service temporarily unavailable')).rejects.toThrow(
      'Failed to parse NSF API response'
    );
  });

  // Regression: xml2js resolves '' to null, which once reached callers and
  // crashed them with "Cannot read properties of null (reading 'response')".
  it('rejects an empty body', async () => {
    await expect(parseResponse('')).rejects.toThrow('Failed to parse NSF API response');
  });

  it('rejects non-string, non-object bodies', async () => {
    await expect(parseResponse(42)).rejects.toThrow('Unexpected NSF API response format');
    await expect(parseResponse(undefined)).rejects.toThrow('Unexpected NSF API response format');
  });

  it('lets searchAwards read an XML body', async () => {
    const { client, mock } = setup();
    mock.onGet('/awards.json').reply(200, readFileSync(join(FIXTURES, 'search-page.xml'), 'utf8'), {
      'content-type': 'application/xml'
    });

    const result = await client.searchAwards({ keyword: 'x' });

    expect(result.awards).toHaveLength(1);
    expect(result.awards[0].id).toBe('1114898');
    expect(result.awards[0].estimatedTotalAmt).toBe(1498027);
    expect(result.awards[0].activeAwd).toBe(false);
    expect(result.hasMore).toBe(false);
  });

  // Regression: xml2js yields strings, so metadata.totalCount "1" was once
  // returned as totalResults without conversion to a number.
  it('returns a numeric totalResults for an XML body', async () => {
    const { client, mock } = setup();
    mock.onGet('/awards.json').reply(200, readFileSync(join(FIXTURES, 'search-page.xml'), 'utf8'));

    const result = await client.searchAwards({ keyword: 'x' });

    expect(result.totalResults).toBe(1);
  });
});

describe('configFromEnv', () => {
  const NAMES = [
    'NSF_API_BASE_URL',
    'NSF_API_TIMEOUT_MS',
    'NSF_API_MAX_RETRIES',
    'NSF_API_CACHE_TTL_MS'
  ] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const name of NAMES) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
  });

  afterEach(() => {
    for (const name of NAMES) {
      if (saved[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = saved[name];
      }
    }
  });

  it('returns all-undefined config when nothing is set', () => {
    expect(configFromEnv()).toEqual({
      baseURL: undefined,
      timeout: undefined,
      maxRetries: undefined,
      cacheTtlMs: undefined
    });
  });

  it('reads NSF_API_* variables', () => {
    process.env.NSF_API_BASE_URL = 'https://example.test/v1';
    process.env.NSF_API_TIMEOUT_MS = '5000';
    process.env.NSF_API_MAX_RETRIES = '0';
    process.env.NSF_API_CACHE_TTL_MS = ' 60000 ';

    expect(configFromEnv()).toEqual({
      baseURL: 'https://example.test/v1',
      timeout: 5000,
      maxRetries: 0,
      cacheTtlMs: 60000
    });
  });

  it('ignores blank, negative and non-numeric values', () => {
    process.env.NSF_API_BASE_URL = '';
    process.env.NSF_API_TIMEOUT_MS = 'soon';
    process.env.NSF_API_MAX_RETRIES = '-1';
    process.env.NSF_API_CACHE_TTL_MS = '   ';

    expect(configFromEnv()).toEqual({
      baseURL: undefined,
      timeout: undefined,
      maxRetries: undefined,
      cacheTtlMs: undefined
    });
  });

  it('feeds a client that uses the configured base URL', async () => {
    process.env.NSF_API_BASE_URL = 'https://env.test/api';
    const client = new NSFApiClient(configFromEnv());
    const mock = new MockAdapter((client as unknown as { client: AxiosInstance }).client);
    mock.onGet('/awards.json').reply(200, page([]));

    await client.searchAwards({ keyword: 'x' });

    expect(mock.history.get[0].baseURL).toBe('https://env.test/api');
  });
});
