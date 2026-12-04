/**
 * Jest test setup file
 */

// Set test environment
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error'; // Reduce log noise during tests

// The offline suite must never reach the real NSF API: point the shared client
// at a closed local port so an unmocked request fails fast. Live tests
// (NSF_LIVE=1) keep the real endpoint.
if (process.env.NSF_LIVE !== '1') {
  process.env.NSF_API_BASE_URL = 'http://127.0.0.1:9/awardapi-service/v1';
  process.env.NSF_API_MAX_RETRIES = '0';
  process.env.NSF_API_TIMEOUT_MS = '2000';
}

// Mock logger to prevent console output during tests
jest.mock('../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    verbose: jest.fn()
  }
}));
