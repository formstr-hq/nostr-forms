module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  transform: {
    // Transpile only: type errors are tsc's job, and existing ones would
    // otherwise stop every suite from running.
    "^.+\\.(t|j)s?$": ["ts-jest", { isolatedModules: true }],
  },
  transformIgnorePatterns: ["<rootDir>/node_modules/"],
  // dist is build output and can contain stale compiled tests from older builds.
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/dist/"],
  // Sources import siblings as "./x.js" (ESM output); resolve those to the .ts files.
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};
