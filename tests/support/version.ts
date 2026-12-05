/**
 * Jest stand-in for src/version.ts, which uses import.meta (ESM only).
 * Reads the same package.json, so tests see the real version.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pkg = require('../../package.json') as { name: string; version: string };

export const PACKAGE_NAME = pkg.name;
export const VERSION = pkg.version;
