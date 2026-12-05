/**
 * Jest config for the live suite (tests/live), which calls the real NSF
 * Award API and the built server. Run with `npm run test:live`; every suite
 * is skipped unless NSF_LIVE=1.
 */
const base = require('./jest.config.cjs');

/** @type {import('jest').Config} */
module.exports = {
  ...base,
  roots: ['<rootDir>/tests/live'],
  // The base config ignores tests/live so `npm test` stays offline
  testPathIgnorePatterns: ['/node_modules/'],
  testTimeout: 120000,
  // One request stream at a time: be polite to the public API
  maxWorkers: 1
};
