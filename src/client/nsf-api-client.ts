/**
 * HTTP client for the NSF Award API. Owns every quirk of the upstream service
 * so tools can work with clean, normalized records:
 *
 * - dates are normalized to mm/dd/yyyy (invalid dates throw rather than
 *   silently dropping the filter)
 * - rpp is clamped to 1..25 for tool pages (larger for searchAllPages) and
 *   never reaches past record 10000
 * - multi-word values in phrase fields are quoted
 * - HTTP-200 `serviceNotification` errors become thrown errors
 * - a single `award` object is treated as a one-element list
 * - records are normalized (numbers, booleans, parsed people)
 * - network errors, timeouts, 5xx and 429 are retried with exponential
 *   backoff; each attempt gets the full timeout
 */

import axios, { AxiosError, AxiosInstance } from 'axios';
import axiosRetry from 'axios-retry';
import { parseStringPromise } from 'xml2js';
import type {
  NSFAward,
  NSFProjectOutcome,
  NSFSearchParams,
  NSFSearchResponse,
  RawNSFAward
} from '../types/nsf-api.types.js';
import { logger } from '../utils/logger.js';
import { normalizeToNSFDate } from '../utils/date-utils.js';
import { htmlToText } from '../utils/html-utils.js';
import { normalizeAward } from '../utils/normalize.js';
import { VERSION } from '../version.js';

export const NSF_API_BASE_URL = 'https://www.research.gov/awardapi-service/v1';

/**
 * Page size for tool searches, kept small so results fit in a model's context.
 * The API itself serves larger pages (rpp=250 verified); searchAllPages uses them.
 */
export const NSF_MAX_PAGE_SIZE = 25;

/** The API reports at most this many matches and serves no record past it */
export const NSF_RESULT_CAP = 10000;

/**
 * Search fields the API matches word-by-word unless the value is quoted.
 * Not every field works this way: quoted pdPIName/coPDPI return nothing,
 * quoted piLastName matches more, and awardeeCity ignores quotes.
 */
const PHRASE_FIELDS = ['awardeeName', 'perfLocation', 'fundProgramName'] as const;

const DATE_FIELDS = [
  'startDateStart',
  'startDateEnd',
  'expDateStart',
  'expDateEnd',
  'dateStart',
  'dateEnd'
] as const;

export interface NSFApiClientConfig {
  baseURL?: string;
  /** Per-attempt timeout in ms */
  timeout?: number;
  /** Retries after the first attempt (network errors, 5xx, 429) */
  maxRetries?: number;
  /** Base delay for exponential backoff in ms */
  retryDelay?: number;
  /** How long merged multi-page searches are cached, in ms (0 disables) */
  cacheTtlMs?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface SearchResult {
  awards: NSFAward[];
  /** The API's total match count (capped at 10000) */
  totalResults: number;
  hasMore: boolean;
}

function envNumber(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Client configuration from NSF_API_* environment variables */
export function configFromEnv(): NSFApiClientConfig {
  return {
    baseURL: process.env.NSF_API_BASE_URL || undefined,
    timeout: envNumber('NSF_API_TIMEOUT_MS'),
    maxRetries: envNumber('NSF_API_MAX_RETRIES'),
    cacheTtlMs: envNumber('NSF_API_CACHE_TTL_MS')
  };
}

export class NSFApiClient {
  private readonly client: AxiosInstance;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<string, { expires: number; value: Promise<NSFAward[]> }>();

  constructor(config: NSFApiClientConfig = {}) {
    const {
      baseURL = NSF_API_BASE_URL,
      timeout = 15000,
      maxRetries = 2,
      retryDelay = 1000,
      cacheTtlMs = 5 * 60 * 1000
    } = config;
    this.cacheTtlMs = cacheTtlMs;

    this.client = axios.create({
      baseURL,
      timeout,
      headers: {
        Accept: 'application/json',
        'User-Agent': `nsf-awards-mcp/${VERSION}`
      }
    });

    axiosRetry(this.client, {
      retries: maxRetries,
      // Give each attempt the full timeout. With the default (false) the
      // timeout is one budget for all attempts, so a timed-out request would
      // never be retried.
      shouldResetTimeout: true,
      retryDelay: (retryCount) => {
        const delay = retryDelay * 2 ** (retryCount - 1);
        logger.debug('Retrying NSF API request', { retryCount, delay });
        return delay;
      },
      retryCondition: (error: AxiosError) => {
        if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
          return false;
        }
        const status = error.response?.status;
        return (
          axiosRetry.isNetworkError(error) ||
          error.code === 'ECONNABORTED' ||
          status === 429 ||
          (status !== undefined && status >= 500)
        );
      }
    });

    this.client.interceptors.request.use((request) => {
      logger.debug('NSF API request', { url: request.url, params: request.params as unknown });
      return request;
    });
  }

  /**
   * Run one search page (at most 25 records). Throws on invalid dates,
   * API-rejected parameters (AwardAPI-002) and transport failures.
   */
  async searchAwards(params: NSFSearchParams, options: RequestOptions = {}): Promise<SearchResult> {
    return this.searchPage(params, options.signal, NSF_MAX_PAGE_SIZE);
  }

  private async searchPage(
    params: NSFSearchParams,
    signal: AbortSignal | undefined,
    maxPageSize: number
  ): Promise<SearchResult> {
    try {
      const query = this.prepareParams(params, maxPageSize);
      const data = await this.get('/awards.json', query, signal);
      const awards = this.extractAwards(data);

      const offset = query.offset ?? 0;
      const rawTotal = data.response?.metadata?.totalCount;
      // XML bodies carry numbers as strings
      const totalCount =
        rawTotal !== undefined && Number.isFinite(Number(rawTotal)) ? Number(rawTotal) : undefined;
      const hasMore =
        totalCount !== undefined
          ? offset + awards.length < Math.min(totalCount, NSF_RESULT_CAP)
          : awards.length === (query.rpp ?? maxPageSize);

      return { awards, totalResults: totalCount ?? offset + awards.length, hasMore };
    } catch (error) {
      throw this.toError(error, 'search');
    }
  }

  /**
   * Fetch every record of a search, for callers that must merge or re-sort
   * results before paging them. Refuses searches matching more than
   * maxRecords rather than downloading thousands of records. Results are
   * cached briefly so paging through a merged result doesn't refetch it.
   *
   * The cached fetch is shared between concurrent callers, so it never uses
   * one caller's signal; each caller's signal only abandons its own wait.
   */
  async searchAllPages(
    params: NSFSearchParams,
    options: RequestOptions & { maxRecords?: number } = {}
  ): Promise<NSFAward[]> {
    const maxRecords = options.maxRecords ?? 250;
    const { offset: _offset, rpp: _rpp, ...filters } = params;

    if (this.cacheTtlMs <= 0) {
      return this.fetchAllPages(filters, maxRecords, options.signal);
    }

    const key = JSON.stringify([filters, maxRecords]);
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) {
      return withAbort(cached.value, options.signal);
    }

    const value = this.fetchAllPages(filters, maxRecords, undefined);
    this.cache.set(key, { expires: Date.now() + this.cacheTtlMs, value });
    this.pruneCache();
    // Never cache failures
    value.catch(() => {
      if (this.cache.get(key)?.value === value) {
        this.cache.delete(key);
      }
    });
    return withAbort(value, options.signal);
  }

  private async fetchAllPages(
    filters: NSFSearchParams,
    maxRecords: number,
    signal: AbortSignal | undefined
  ): Promise<NSFAward[]> {
    // A normal page first, to learn the total before downloading the rest
    const first = await this.searchAwards(
      { ...filters, offset: 0, rpp: NSF_MAX_PAGE_SIZE },
      { signal }
    );
    if (first.totalResults > maxRecords) {
      throw new Error(
        `Search matches ${first.totalResults} awards, more than the ${maxRecords} that can be merged; narrow it (e.g. add firstName, institution, stateCode or a date range)`
      );
    }

    // The API serves pages larger than 25 when asked, so the remainder
    // usually takes one request; the loop also copes with smaller pages.
    const awards = [...first.awards];
    let page = first;
    while (page.hasMore && page.awards.length > 0 && awards.length < first.totalResults) {
      page = await this.searchPage(
        { ...filters, offset: awards.length, rpp: first.totalResults - awards.length },
        signal,
        maxRecords
      );
      awards.push(...page.awards);
    }
    return awards;
  }

  private pruneCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expires <= now || this.cache.size > 100) {
        this.cache.delete(key);
      }
    }
  }

  /** Full record for one award, or null when the id matches nothing */
  async getAward(awardId: string, options: RequestOptions = {}): Promise<NSFAward | null> {
    return this.fetchSingle(`/awards/${encodeURIComponent(awardId)}.json`, 'award lookup', options);
  }

  /**
   * Project Outcomes Report for an award. Returns null when the award does not
   * exist or has no report (reports exist only for completed awards, and not
   * for older ones).
   */
  async getProjectOutcomes(
    awardId: string,
    options: RequestOptions = {}
  ): Promise<NSFProjectOutcome | null> {
    const award = await this.fetchSingle(
      `/awards/${encodeURIComponent(awardId)}/projectoutcomes.json`,
      'project outcomes lookup',
      options
    );
    const html = award?.projectOutComesReport;
    if (!award || !html) {
      return null;
    }
    return {
      awardId: award.id,
      title: award.title,
      pdPIName: award.pdPIName,
      awardeeName: award.awardeeName ?? award.awardee,
      startDate: award.startDate,
      expDate: award.expDate,
      outcomesReport: htmlToText(html),
      outcomesReportHtml: html
    };
  }

  private async fetchSingle(
    path: string,
    operation: string,
    options: RequestOptions
  ): Promise<NSFAward | null> {
    try {
      // A missing award comes back as HTTP 200 with an empty list, never a
      // 404, so a 404 (like any other error status) means the API is broken
      // or has moved and must not read as "no such award"
      const data = await this.get(path, undefined, options.signal);
      return this.extractAwards(data)[0] ?? null;
    } catch (error) {
      throw this.toError(error, operation);
    }
  }

  private async get(
    path: string,
    params: NSFSearchParams | undefined,
    signal: AbortSignal | undefined
  ): Promise<NSFSearchResponse> {
    const response = await this.client.get<unknown>(path, { params, signal });
    const data = await parseResponse(response.data);
    assertNoServiceError(data);
    assertNSFResponse(data, response.headers?.['content-type']);
    return data;
  }

  private extractAwards(data: NSFSearchResponse): NSFAward[] {
    const raw = data.response?.award;
    if (!raw) {
      return [];
    }
    return (Array.isArray(raw) ? raw : [raw]).map((a: RawNSFAward) => normalizeAward(a));
  }

  /** Normalize dates, clamp rpp, quote phrases, drop empty values */
  private prepareParams(params: NSFSearchParams, maxPageSize: number): NSFSearchParams {
    const query: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(params)) {
      const value: unknown = typeof raw === 'string' ? raw.trim() : raw;
      if (value !== undefined && value !== null && value !== '') {
        query[key] = value;
      }
    }
    const prepared = query as NSFSearchParams;

    for (const field of DATE_FIELDS) {
      const value = prepared[field];
      if (value) {
        const normalized = normalizeToNSFDate(value);
        if (!normalized) {
          // Dropping the filter would return unfiltered results as if it applied
          throw new Error(
            `Invalid date for ${field}: ${value} (expected mm/dd/yyyy or yyyy-mm-dd)`
          );
        }
        prepared[field] = normalized;
      }
    }

    if (prepared.rpp !== undefined) {
      prepared.rpp = Math.min(Math.max(1, Math.trunc(prepared.rpp)), maxPageSize);
      // A page reaching past record 10000 fails upstream (AwardAPI-004), so
      // shorten it to end at the cap
      const offset = prepared.offset ?? 0;
      if (offset < NSF_RESULT_CAP) {
        prepared.rpp = Math.min(prepared.rpp, NSF_RESULT_CAP - offset);
      }
    }

    for (const field of PHRASE_FIELDS) {
      const value = prepared[field];
      if (value && /\s/.test(value)) {
        prepared[field] = `"${value.replace(/"/g, '')}"`;
      }
    }

    return prepared;
  }

  private toError(error: unknown, operation: string): Error {
    if (axios.isAxiosError(error)) {
      if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
        return new Error(`NSF API ${operation} was cancelled`);
      }
      const status = error.response?.status;
      const reason = status
        ? `HTTP ${status}`
        : error.code === 'ECONNABORTED'
          ? 'timed out'
          : error.message || 'network error';
      logger.error('NSF API request failed', { operation, status, url: error.config?.url });
      return new Error(`NSF API ${operation} failed (${reason})`);
    }
    return error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * The API reports rejected requests (unknown parameters, bad values) as an
 * HTTP 200 with a serviceNotification instead of an error status. Surface
 * them as errors rather than as an empty result set.
 */
export function assertNoServiceError(data: NSFSearchResponse): void {
  // ERROR: rejected parameters (AwardAPI-002). FATAL: the request failed
  // upstream, e.g. AwardAPI-004 for pages past record 10000.
  const errors = (data.response?.serviceNotification ?? []).filter((n) =>
    ['ERROR', 'FATAL'].includes(n.notificationType?.toUpperCase())
  );
  if (errors.length > 0) {
    throw new Error(
      errors.map((n) => `${n.notificationCode}: ${n.notificationMessage}`).join('; ')
    );
  }
}

/**
 * Every real NSF reply, including a search with no matches, carries a
 * `response` object. Anything else (an HTML error page, `{}`, a proxy's JSON
 * error) must not read as "no results" or "award not found".
 */
export function assertNSFResponse(data: NSFSearchResponse, contentType?: unknown): void {
  const { response } = data as { response?: unknown };
  if (typeof response !== 'object' || response === null || Array.isArray(response)) {
    const type =
      typeof contentType === 'string' && contentType ? `, content-type ${contentType}` : '';
    throw new Error(`Unexpected NSF API response (no "response" object${type})`);
  }
}

/** Parse a response body: already-parsed JSON, a JSON string, or XML */
export async function parseResponse(data: unknown): Promise<NSFSearchResponse> {
  if (typeof data === 'object' && data !== null) {
    return data;
  }
  if (typeof data !== 'string') {
    throw new Error('Unexpected NSF API response format');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(data) as unknown;
  } catch {
    try {
      parsed = (await parseStringPromise(data, {
        explicitArray: false,
        ignoreAttrs: true
      })) as unknown;
    } catch {
      throw new Error('Failed to parse NSF API response');
    }
  }
  // An empty body or a bare "null" parses to null
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Failed to parse NSF API response');
  }
  return parsed;
}

/** Settle with the promise, or reject as cancelled when the signal aborts first */
function withAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) {
    return promise;
  }
  const cancelled = (): Error => new Error('NSF API search was cancelled');
  if (signal.aborted) {
    return Promise.reject(cancelled());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    );
  });
}

/** Shared client configured from the environment */
export const nsfApiClient = new NSFApiClient(configFromEnv());
