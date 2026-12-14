# Contributing

Use Node.js 20, 22, or 24 and the npm version pinned in
[`package.json`](package.json). Install from the lockfile and run the local
checks from the repository root.

```bash
npm ci
npm run check
```

TypeScript 7 builds both module formats and checks the source and tests.
The `@typescript/native-7` npm alias provides `tsc`. Its name avoids the
optional `@typescript/native` peer for newer compiler APIs in typescript-eslint.
The `typescript` alias provides the TypeScript 6 API for typed linting and
madge, plus `tsc6`. Keep optional dependencies enabled so npm installs the
native compiler for your platform.

`npm run check:package-consumer` checks the packed declarations with both
TypeScript 6 and 7 using strict `Node16` and `NodeNext` configurations. For
NestJS 12, the CommonJS Nest entry point requires `NodeNext`.

Run database integration tests with PostgreSQL and Oracle connection variables
from the [CI workflow](https://github.com/PaulBudanov/typeorm-procedure-kit/blob/master/.github/workflows/tests.yml). Set
`RUN_INTEGRATION_TESTS=1` when running the full live suite so incomplete
credentials fail the run. For an Oracle-only run, use `ORACLE_INTEGRATION=1`.
Oracle defaults to Thin mode. Configure the Oracle Client library search path
and `ORACLE_CLIENT_LIB_DIR` to run the Thick-mode tests, including CQN.

Before changing the bundled TypeORM runtime, read the
[fork maintenance guide](docs/TYPEORM_FORK.md).

## Manual PostgreSQL materialization benchmark

Run `npm run benchmark:postgres-materialization` after closing noisy
background workloads. The JSON output includes the median, raw samples,
nanoseconds per row, and the Node.js version, platform, and architecture.
The benchmark runs from a repository checkout and measures materialization
without database or network latency. CI does not enforce a baseline.

To compare results, supply a positive baseline in nanoseconds per
materialization and the maximum permitted regression percentage.

```bash
npm run benchmark:postgres-materialization -- \
  --baseline-ns 20000 \
  --max-regression-percent 10
```

The command exits unsuccessfully when the measured median exceeds the
permitted regression.
