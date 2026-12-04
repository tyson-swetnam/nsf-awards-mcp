/**
 * Single source of the package version (package.json), shared by the MCP
 * server info and the API client's User-Agent.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { name: string; version: string };

export const PACKAGE_NAME = pkg.name;
export const VERSION = pkg.version;
