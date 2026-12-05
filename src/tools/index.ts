/**
 * All MCP tools exposed by the server
 */

import { searchNSFAwardsTool } from './search-awards.js';
import { getAwardDetailsTool } from './get-award-details.js';
import { getProjectOutcomesTool } from './get-project-outcomes.js';
import { searchByInstitutionTool } from './search-by-institution.js';
import { searchByPITool } from './search-by-pi.js';

export {
  searchNSFAwardsTool,
  getAwardDetailsTool,
  getProjectOutcomesTool,
  searchByInstitutionTool,
  searchByPITool
};

export const allTools = [
  searchNSFAwardsTool,
  getAwardDetailsTool,
  getProjectOutcomesTool,
  searchByInstitutionTool,
  searchByPITool
] as const;
