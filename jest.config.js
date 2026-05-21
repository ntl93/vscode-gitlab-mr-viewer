module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  moduleNameMapper: {
    '^vscode$': '<rootDir>/test/support/vscode'
  },
  clearMocks: true
};
