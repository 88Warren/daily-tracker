/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/jest.setup.js'],
  transform: {
    // isolatedModules: transpile only. Full type-checking through ts-jest with TypeScript 6 ran
    // out of memory (it grew past 60 GB). Types are still checked by `tsc --noEmit` in CI.
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: { strict: false, isolatedModules: true },
      compiler: '@typescript/typescript6',
    }],
  },
}
