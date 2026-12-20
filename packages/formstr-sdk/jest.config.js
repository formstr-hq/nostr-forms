module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  transform: {
    // Transpile only: type errors are tsc's job, and existing ones would
    // otherwise stop every suite from running.
    "^.+\\.(t|j)s?$": ["ts-jest", { isolatedModules: true }],
  },
  moduleNameMapper: {
    "^@formstr/core/relay$":
      "<rootDir>/../../node_modules/@formstr/core/dist/relay/module-defaults.js",
  },
  transformIgnorePatterns: ["<rootDir>/node_modules/"],
  // Sources import siblings as "./x.js" (ESM output); resolve those to the .ts files.
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};
