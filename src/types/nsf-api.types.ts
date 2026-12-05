/**
 * TypeScript definitions for the NSF Award API (research.gov awardapi-service v1).
 *
 * `RawNSFAward` is the record exactly as the live API sends it (every scalar is
 * a string, including amounts and booleans). The client converts it to
 * `NSFAward` (see utils/normalize.ts) before anything else sees it.
 */

/** Article entry in the `jrnl` array */
export interface NSFJournalArticle {
  artTitl?: string;
  artPageNum?: string;
  auth?: string;
  dgtlObjId?: string;
  jrnlTitl?: string;
  jrnlVol?: string;
  jrnlYr?: string;
  parPblcId?: string;
  [key: string]: unknown;
}

/**
 * Fields that keep the same shape in raw and normalized records.
 * Optional because older awards omit some of them.
 */
interface AwardCommonFields {
  id: string;
  title?: string;
  agency?: string;
  transType?: string;
  cfdaNumber?: string;

  // Awardee
  awardee?: string;
  awardeeName?: string;
  awardeeAddress?: string;
  awardeeCity?: string;
  awardeeStateCode?: string;
  awardeeCountryCode?: string;
  awardeeZipCode?: string;
  awardeeDistrict?: string;
  awardeeDistrictCode?: string;
  awardeePhone?: string;
  ueiNumber?: string;
  parentUeiNumber?: string;

  // People. `pi` and `coPDPI` entries are "First M Last email", sometimes
  // with "(Former)" after the name.
  pdPIName?: string;
  piFirstName?: string;
  piLastName?: string;
  piEmail?: string;
  piId?: string;
  poName?: string;
  poEmail?: string;
  poPhone?: string;

  // Dates (mm/dd/yyyy)
  startDate?: string;
  expDate?: string;
  /** Award action date; this is what dateStart/dateEnd filter on */
  date?: string;
  initAmendmentDate?: string;
  latestAmendmentDate?: string;

  /** Per-year obligations, e.g. "FY 2011 = $1,498,027.00" */
  fundsObligated?: string[];

  // Organization and program
  fundProgramName?: string;
  program?: string;
  progEleCode?: string;
  progRefCode?: string;
  dirAbbr?: string;
  divAbbr?: string;
  orgLongName?: string;
  orgLongName2?: string;
  orgUrl?: string;
  orgCodeDir?: string;
  orgCodeDiv?: string;
  managingPec?: string;
  fundAgencyCode?: string;
  awardAgencyCode?: string;

  // Place of performance
  perfLocation?: string;
  perfAddress?: string;
  perfCity?: string;
  perfStateCode?: string;
  perfCountryCode?: string;
  perfZipCode?: string;
  perfDistrict?: string;
  perfDistrictCode?: string;

  // Long text
  abstractText?: string;
  /** Project Outcomes Report HTML (capital C), absent until the PI files one */
  projectOutComesReport?: string;
  publicationResearch?: string[];
  publicationConference?: string[];
  jrnl?: NSFJournalArticle[];
}

/** Award record exactly as the live API sends it */
export interface RawNSFAward extends AwardCommonFields {
  /** "First M Last email", sometimes with "(Former)" after the name */
  pi?: string[];
  coPDPI?: string[];
  /** Sic: the API misspells this field */
  piMiddeInitial?: string;
  /** Strings of whole dollars, e.g. "1498027" */
  estimatedTotalAmt?: string;
  fundsObligatedAmt?: string;
  /** "true"/"false" */
  activeAwd?: string;
  histAwd?: string;
  /** "1"/"0" */
  publicAccessMandate?: string;
  primaryProgram?: string[] | string;
  [key: string]: unknown;
}

/** A PI or Co-PI parsed from the API's "Name email" strings */
export interface NSFPerson {
  name: string;
  email?: string;
  /** The API marks people who left the award with "(Former)" */
  former: boolean;
}

/**
 * Normalized award: amounts are numbers, flags are booleans, `primaryProgram`
 * is always an array, people are parsed, and `piMiddleInitial` is spelled
 * correctly. Unknown fields the API adds later pass through unchanged.
 */
export interface NSFAward extends AwardCommonFields {
  piMiddleInitial?: string;
  pi?: NSFPerson[];
  coPDPI?: NSFPerson[];
  estimatedTotalAmt?: number;
  fundsObligatedAmt?: number;
  activeAwd?: boolean;
  histAwd?: boolean;
  publicAccessMandate?: boolean;
  primaryProgram?: string[];
  /** Derived: true when the record carries a Project Outcomes Report */
  hasOutcomesReport: boolean;
  [key: string]: unknown;
}

/** Search/detail response envelope */
export interface NSFSearchResponse {
  response?: {
    award?: RawNSFAward | RawNSFAward[];
    metadata?: NSFResponseMetadata;
    serviceNotification?: NSFServiceNotification[];
  };
}

/** Paging metadata returned alongside search results */
export interface NSFResponseMetadata {
  offset?: number;
  rpp?: number;
  /** Total matches, capped by the API at 10000 */
  totalCount?: number;
}

/**
 * Notification the API returns (with HTTP 200) for rejected requests,
 * e.g. AwardAPI-002 "Invalid parameter(s) sent in the request"
 */
export interface NSFServiceNotification {
  notificationCode: string;
  notificationMessage: string;
  notificationType: string;
}

/** Project Outcomes Report for an award */
export interface NSFProjectOutcome {
  awardId: string;
  title?: string;
  pdPIName?: string;
  awardeeName?: string;
  startDate?: string;
  expDate?: string;
  /** The report as plain text */
  outcomesReport: string;
  /** The report as returned by the API (HTML) */
  outcomesReportHtml?: string;
}

/**
 * Search parameters accepted by the live API. Everything here was verified
 * against the live service; the API rejects unknown names with AwardAPI-002.
 * Not accepted: *From/*To date spellings, awardeeOrganization, sortBy/sortDir,
 * estimatedAwardAmountFrom/To. Accepted but useless (always 0 results or no
 * effect): awardAgencyCode, primaryProgram, agency, printFields.
 */
export interface NSFSearchParams {
  keyword?: string;
  id?: string;
  ueiNumber?: string;
  parentUeiNumber?: string;
  cfdaNumber?: string;
  awardeeName?: string;
  awardeeCity?: string;
  awardeeStateCode?: string;
  awardeeCountryCode?: string;
  awardeeZipCode?: string;
  awardeeDistrictCode?: string;
  piFirstName?: string;
  piLastName?: string;
  pdPIName?: string;
  coPDPI?: string;
  // Date ranges, mm/dd/yyyy
  startDateStart?: string;
  startDateEnd?: string;
  expDateStart?: string;
  expDateEnd?: string;
  dateStart?: string;
  dateEnd?: string;
  estimatedTotalAmtFrom?: number;
  estimatedTotalAmtTo?: number;
  fundsObligatedAmtFrom?: number;
  fundsObligatedAmtTo?: number;
  fundProgramName?: string;
  transType?: string;
  perfLocation?: string;
  perfStateCode?: string;
  perfCountryCode?: string;
  /** true limits results to active awards */
  ActiveAwards?: boolean;
  /** true limits results to expired awards */
  ExpiredAwards?: boolean;
  /** 0-based record offset */
  offset?: number;
  /** Results per page (the client clamps tool pages to 25; the API serves more) */
  rpp?: number;
}
