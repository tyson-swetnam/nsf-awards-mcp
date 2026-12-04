/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  // tests/live calls the real NSF API; run it with npm run test:live
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/tests/live/'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/types/**'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  moduleNameMapper: {
    // src/version.ts uses import.meta, which CommonJS Jest can't load
    '^(\\.{1,2}/)+version(\\.js)?$': '<rootDir>/tests/support/version.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1'
  },
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      tsconfig: {
        module: 'commonjs',
        moduleResolution: 'node',
        isolatedModules: true,
        allowSyntheticDefaultImports: true,
        esModuleInterop: true
      }
    }]
  },
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  testTimeout: 30000
};