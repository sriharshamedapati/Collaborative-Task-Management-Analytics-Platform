module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/index.ts'],
  coverageThreshold: {
    global: { lines: 60, functions: 60, branches: 50, statements: 60 }
  },
  setupFiles: ['<rootDir>/tests/setup.ts']
};
