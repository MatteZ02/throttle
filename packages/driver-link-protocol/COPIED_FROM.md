# Copied from Lever

Source: `packages/driver-link-protocol/` in https://github.com/MatteZ02/lever, commit `298426f`
(branch `feat/driver-link`; the package is unchanged since `5084a23`). Lever holds the master copy;
do not edit this one. Report problems so they are fixed in Lever and copied again.

| What                  | Source                                         |
| --------------------- | ---------------------------------------------- |
| `src/*.ts`            | `packages/driver-link-protocol/src/`           |
| `src/__tests__/*.ts`  | `packages/driver-link-protocol/src/__tests__/` |
| `fixtures/*.json`     | `packages/driver-link-protocol/fixtures/`      |

## Differences from the source

- None. The folder layout is the same as in Lever, so the tests' paths to the fixtures are unchanged.
- Not copied: `package.json` and `README.md` (Throttle imports the package by path, through
  `src/driverLink/protocol.ts`).

## How Throttle uses it

- `tsconfig.json` has `allowImportingTsExtensions` (the package's relative imports end in `.ts`).
- Metro bundles it and Hermes compiles it as is; Jest runs its tests and fixtures with the rest
  (`npm test`).
- `.prettierignore` keeps formatting runs away from the copy.
- `zod` 4.6.7 is a dependency of the app, the same version as Lever.
