# typeorm-procedure-kit

Call stored procedures in Oracle PL/SQL packages and PostgreSQL schemas by name from
Node.js and TypeScript. At startup, the kit reads argument metadata for the procedures
you configure. Pass named or positional arguments and receive REF CURSOR rows and
`OUT` values as plain objects.

The kit also runs parameterized SQL in transactions, listens for database changes,
and ships a NestJS module and an Oracle/PostgreSQL TypeORM-compatible ORM.

<p align="center">
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="npm version" src="https://img.shields.io/npm/v/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Monthly npm downloads" src="https://img.shields.io/npm/dm/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="types included" src="https://img.shields.io/npm/types/typeorm-procedure-kit?color=3178c6&logo=typescript"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="node version" src="https://img.shields.io/node/v/typeorm-procedure-kit?color=339933&logo=node.js"></a>
  <a href="LICENSE.md"><img alt="license" src="https://img.shields.io/npm/l/typeorm-procedure-kit?color=0ea5e9"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="CI workflow" src="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="Security checks with CodeQL and npm audit" src="https://img.shields.io/badge/security-CodeQL%20%2B%20npm%20audit-2563eb?logo=github"></a>
  <a href="https://socket.dev/npm/package/typeorm-procedure-kit"><img alt="Socket package score" src="https://socket.dev/api/badge/npm/package/typeorm-procedure-kit"></a>
  <a href="#supported-versions"><img alt="Oracle and PostgreSQL" src="https://img.shields.io/badge/databases-Oracle%20%7C%20PostgreSQL-336791"></a>
  <a href="#nestjs-integration"><img alt="NestJS 10, 11 and 12" src="https://img.shields.io/badge/NestJS-10%20%7C%2011%20%7C%2012-e0234e?logo=nestjs"></a>
</p>

## Translations

[English](README.md) · [Русский](docs/README.ru.md) · [Deutsch](docs/README.de.md) · [中文](docs/README.zh.md)

## Contents

- [What it does](#what-it-does)
- [Supported versions](#supported-versions) and [installation](#installation)
- [Quick start](#quick-start) for [PostgreSQL](#quick-start-postgresql) and [Oracle](#quick-start-oracle)
- [Upgrading to v4](#upgrading-to-v4)
- [Configuration](#configuration-shape) and [supported databases](#supported-databases)
- [Stored procedures](#stored-procedures) and [raw SQL transactions](#raw-sql-transactions)
- [Notifications](#notifications) and [serializers](#serializers)
- [NestJS integration](#nestjs-integration) and [bundled ORM](#bundled-typeorm-compatible-api)
- [FAQ](#faq) and [common errors](#common-errors)

## What it does

- **Call stored procedures by name.** `db.call('billing.find_invoices', { customer_id: 42 })` binds the procedure's arguments from database metadata.
- **Read cursor rows and `OUT` values.** Oracle `SYS_REFCURSOR` and PostgreSQL `refcursor` arguments return rows. Cursor rows and other `OUT`/`IN OUT` values appear separately in `outBinds`.
- **Bind structured values.** Oracle package-spec PL/SQL `RECORD` arguments and PostgreSQL named composite types use plain objects.
- **Run parameterized SQL.** `db.callSqlTransaction()` accepts named placeholders on both databases and uses the same transaction and error handling as procedure calls.
- **Listen for changes.** PostgreSQL `LISTEN/NOTIFY` and Oracle Continuous Query Notification (CQN) in Thick mode use dedicated connections with health checks and recovery. You can use notifications to refresh procedure metadata.
- **Use NestJS and the bundled ORM.** The package includes a NestJS module, a [TypeORM 0.3.28-based fork](docs/TYPEORM_FORK.md), and entity-extension decorators for database-specific variants. ESM, CommonJS, and TypeScript declarations are included. npm publishing is configured with provenance.

## When to use it

Use the kit when a Node.js or NestJS service calls procedures already defined in
Oracle or PostgreSQL and needs one API for arguments, cursor results, and output
key casing. The same API can support deployments on both databases through
database-specific entity variants.

## Scope and limitations

- The bundled ORM supports Oracle and PostgreSQL. `call()` reads Oracle procedures from PL/SQL packages in the current schema and PostgreSQL procedures from configured schemas. Use [raw SQL](#raw-sql-transactions) for database functions.
- Each `call()` or `callSqlTransaction()` uses its own transaction. To group statements in one transaction, use the bundled DataSource's transaction API.
- Supply TypeScript row, payload, and output types yourself. The kit reads database metadata when it starts.
- See [stored procedures](#stored-procedures) for supported structured arguments and [Oracle CQN](#oracle-continuous-query-notification) for Thick mode requirements.
- The bundled ORM includes the runtime schema and migration APIs. For details about the CLI and upstream compatibility, see [fork maintenance](docs/TYPEORM_FORK.md).

## How it compares

| Task                | `oracledb` or `pg` directly                                                                                      | Upstream TypeORM                                   | `typeorm-procedure-kit`                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Call a procedure    | Write the PL/SQL block or `CALL` statement and supply binds                                                      | Execute the statement through `DataSource.query()` | Pass the procedure name and arguments to `db.call()`                                   |
| Read cursor results | Oracle returns a result set to read and close. PostgreSQL uses `FETCH` on a named portal in the same transaction | Use the underlying database's cursor API           | Read combined rows in `result.rows` and individual cursor results in `result.outBinds` |
| ORM                 | Drivers expose database APIs                                                                                     | TypeORM's own runtime and CLI                      | Bundled TypeORM 0.3-based runtime with Oracle and PostgreSQL adapters                  |

## Supported versions

| Component                    | Requirement                                                                                                              | Repository checks                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Node.js                      | `>=20`                                                                                                                   | CI matrix configures 20, 22, and 24                 |
| PostgreSQL driver `pg`       | `^8.5.1`                                                                                                                 | PostgreSQL integration uses 8.x from the lockfile   |
| Oracle driver `oracledb`     | `^6.0.0 \|\| ^7.0.0`                                                                                                     | Oracle integration uses 7.x in Thin and Thick modes |
| `@nestjs/common` (optional)  | `^10.4.16 \|\| ^11.0.16 \|\| ^12.0.1`                                                                                    | Installed consumers with NestJS 10, 11 and 12       |
| `pg-query-stream` (optional) | `^4.12.0`                                                                                                                | PostgreSQL streaming APIs                           |
| PostgreSQL                   | Procedures were introduced in 11 and pure `OUT` parameters in 14                                                         | PostgreSQL 16 integration                           |
| Oracle Database              | PL/SQL `RECORD` arguments need 12.1 or later. Client-initiated CQN needs Oracle Database and Oracle Client 19.4 or later | Oracle Database Free 23.26 integration              |

We build with TypeScript 7 and check the published declarations with TypeScript 6 and 7.
Published ESM and CommonJS builds target ES2022. Enable TypeScript decorators when
using entity decorators. Install `@nestjs/core` when your application uses NestJS.

## Installation

Install the kit with the driver for your database.

PostgreSQL

```bash
npm install typeorm-procedure-kit pg
```

Oracle

```bash
npm install typeorm-procedure-kit oracledb@7
```

Install `pg-query-stream` when using PostgreSQL streaming APIs such as
`SelectQueryBuilder.stream()` or `QueryRunner.stream()`.

```bash
npm install pg-query-stream
```

## Quick start

Run the SQL for your database as the user your application connects with. The examples
create and read an invoice for customer 42. Use a fresh development schema and replace
the connection settings with those for your database.

### Quick start PostgreSQL

```sql
CREATE SCHEMA billing;

CREATE TABLE billing.invoices (
  invoice_id integer PRIMARY KEY,
  customer_id integer NOT NULL,
  status text NOT NULL
);

INSERT INTO billing.invoices VALUES (1, 42, 'paid');

CREATE PROCEDURE billing.find_invoices(
  IN p_customer_id integer,
  INOUT p_invoices refcursor
)
LANGUAGE plpgsql
AS $$
BEGIN
  OPEN p_invoices FOR
    SELECT invoice_id, status FROM billing.invoices
    WHERE customer_id = p_customer_id;
END;
$$;
```

The kit supplies a portal name for the omitted `INOUT refcursor` argument. It fetches
the rows and closes the portal in the same transaction.

```ts
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';

const db = new TypeOrmProcedureKit({
  logger: { module: console },
  config: {
    type: 'postgres',
    parseInt8AsNumber: false,
    master: {
      host: 'localhost',
      port: 5432,
      username: 'app',
      password: process.env.POSTGRES_PASSWORD ?? '',
      database: 'app_db',
    },
    poolSize: 2,
    packagesSettings: {
      packages: ['billing'],
      procedureObjectList: { findInvoices: 'billing.find_invoices' },
    },
  },
});

type InvoiceRow = { invoiceId: number; status: string };
type InvoiceResult = { pInvoices: Array<InvoiceRow> };

try {
  await db.initDatabase();
  const result = await db.call<
    InvoiceRow,
    { customer_id: number },
    InvoiceResult
  >('billing.find_invoices', { customer_id: 42 });

  console.log(result.rows); // [{ invoiceId: 1, status: 'paid' }]
  console.log(result.outBinds.pInvoices); // [{ invoiceId: 1, status: 'paid' }]
} finally {
  await db.destroy();
}
```

### Quick start Oracle

Execute the package definitions in SQL\*Plus, SQLcl, or another client supporting
`/` as the PL/SQL statement delimiter.

```sql
CREATE TABLE invoices (
  invoice_id NUMBER(10) PRIMARY KEY,
  customer_id NUMBER(10) NOT NULL,
  status VARCHAR2(20) NOT NULL
);

INSERT INTO invoices VALUES (1, 42, 'paid');
COMMIT;

CREATE OR REPLACE PACKAGE billing AS
  PROCEDURE find_invoices(
    p_customer_id IN NUMBER,
    p_invoices OUT SYS_REFCURSOR,
    p_invoice_count OUT NUMBER
  );
END billing;
/

CREATE OR REPLACE PACKAGE BODY billing AS
  PROCEDURE find_invoices(
    p_customer_id IN NUMBER,
    p_invoices OUT SYS_REFCURSOR,
    p_invoice_count OUT NUMBER
  ) IS
  BEGIN
    OPEN p_invoices FOR
      SELECT invoice_id, status FROM invoices
      WHERE customer_id = p_customer_id;
    SELECT COUNT(*) INTO p_invoice_count FROM invoices
      WHERE customer_id = p_customer_id;
  END find_invoices;
END billing;
/
```

`master.database` is the Oracle service name. The kit binds `OUT SYS_REFCURSOR` and
the scalar `OUT` argument from the package metadata.

```ts
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';

const db = new TypeOrmProcedureKit({
  logger: { module: console },
  config: {
    type: 'oracle',
    master: {
      host: 'localhost',
      port: 1521,
      username: 'app',
      password: process.env.ORACLE_PASSWORD ?? '',
      database: 'FREEPDB1',
    },
    poolSize: 2,
    packagesSettings: {
      packages: ['billing'],
      procedureObjectList: { findInvoices: 'billing.find_invoices' },
    },
  },
});

type InvoiceRow = { invoiceId: number; status: string };
type InvoiceResult = { pInvoices: Array<InvoiceRow>; pInvoiceCount: number };

try {
  await db.initDatabase();
  const result = await db.call<
    InvoiceRow,
    { customer_id: number },
    InvoiceResult
  >('billing.find_invoices', { customer_id: 42 });

  console.log(result.rows); // [{ invoiceId: 1, status: 'paid' }]
  console.log(result.outBinds.pInvoices); // [{ invoiceId: 1, status: 'paid' }]
  console.log(result.outBinds.pInvoiceCount); // 1
} finally {
  await db.destroy();
}
```

## Import entry points

```ts
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';
import type { IModuleConfig } from 'typeorm-procedure-kit';

import { TypeOrmProcedureKitNestModule } from 'typeorm-procedure-kit/nestjs';

import { Entity, Column, PrimaryColumn } from 'typeorm-procedure-kit/typeorm';

import {
  AbstractTypeormRepository,
  ExtendColumn,
  ExtendEntity,
  ExtendPrimaryColumn,
  ExtendPrimaryGeneratedColumn,
} from 'typeorm-procedure-kit/typeorm-extend';
```

| Import path                            | Use it for                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| `typeorm-procedure-kit`                | `TypeOrmProcedureKit`, public types, constants, utilities                       |
| `typeorm-procedure-kit/nestjs`         | NestJS module, service, method injection decorators                             |
| `typeorm-procedure-kit/typeorm`        | Bundled TypeORM-compatible decorators, DataSource, repositories, query builders |
| `typeorm-procedure-kit/typeorm-extend` | Entity metadata extension decorators and database-specific repository helpers   |

For entities managed by this package, import TypeORM APIs from
`typeorm-procedure-kit/typeorm`. The package includes the TypeORM-compatible API
it uses internally.

## Migrating from TypeORM

Minimal migration path:

Replace imports:

```ts
// before
import { Entity, Column } from 'typeorm';

// after
import { Entity, Column } from 'typeorm-procedure-kit/typeorm';
```

Then gradually adopt advanced features:

- stored procedures;
- repository helpers;
- multi-database entity inheritance;
- notification infrastructure;
- serializer pipeline;
- database-specific repositories.

The package keeps a TypeORM-compatible developer experience while extending the
runtime with Oracle/PostgreSQL-focused workflows and stricter typing support.

## Upgrading to v4

Read the [v4 migration guide](docs/MIGRATION_V4.md) before upgrading.

- Duplicate output column names reject `call()` and `callSqlTransaction()`.
  Direct DataSource and ORM queries log a warning and keep returning results.
  On Oracle, this check requires node-oracledb 6.9.0 or later.
- Procedure arguments supplied through both aliases, such as `amount` and
  `p_amount`, are rejected. Copy DTO getters into own properties before binding.
  Raw SQL names match case-insensitively, every placeholder needs an own key,
  and an explicitly `undefined` value binds SQL `NULL`.
- Promise-returning kit methods report errors as rejected promises, including
  lifecycle guards.
- Oracle serializers also apply to supported scalar `OUT` and `IN OUT`
  arguments. The `CHAR` and `VARCHAR` serializers receive fetched `NCHAR`
  and `NVARCHAR2` columns, and `BINARY` covers `BLOB` as well as `RAW`.
  The kit sets object row format per execute and preserves the global
  `oracledb.outFormat`.
- Oracle CQN requires Thick mode. [Dynamic metadata refresh](#dynamic-package-metadata-refresh)
  starts without a subscription in Thin mode.
- The root entry point exposes an explicit API. Update renamed PostgreSQL
  notification types to `INotifyPackageCallbackPostgres` and
  `IPostgresNotifyRestoreSettings`. Use `ServerError.ensure()`. The deprecated
  `ServerError.ENSURE_SERVER_ERROR()` alias is available through v4.
  See the migration guide for removed exports.

Upgrading from v2? See the [v3 migration guide](docs/MIGRATION_V3.md).

## API map

| Task                               | API                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------- |
| Initialize database access         | `new TypeOrmProcedureKit(settings)`, `initDatabase()`                      |
| Call a stored procedure            | `db.call<T>(name, params, options?)`                                       |
| Execute raw SQL transaction        | `db.callSqlTransaction<T>(sql, params?, options?)`                         |
| Subscribe to notifications         | `db.makeNotify<T>(options, oracleOptions?)`                                |
| Unsubscribe from notifications     | `db.unlistenNotify(channel)`                                               |
| Register serializers               | `db.setSerializer()`, `db.deleteSerializer()`, `db.deleteAllSerializers()` |
| Access DataSource or EntityManager | `db.dataSource`, `db.getEntityManager()`                                   |
| Graceful shutdown                  | `db.destroy()`, `db.registerShutdownHandlers()`                            |

## Configuration shape

Every setup uses an `IModuleConfig` object:

```ts
import type { IModuleConfig, ILoggerModule } from 'typeorm-procedure-kit';

const logger: ILoggerModule = {
  error: (message, ...optionalParams) =>
    console.error(message, ...optionalParams),
  log: (message, ...optionalParams) => console.log(message, ...optionalParams),
  warn: (message, ...optionalParams) =>
    console.warn(message, ...optionalParams),
};

const settings: IModuleConfig = {
  logger: {
    module: logger,
    typeormLogLevels: ['query', 'error', 'warn', 'migration'],
  },
  isRegisterShutdownHandlers: true,
  config: {
    type: 'postgres',
    parseInt8AsNumber: true,
    master: {
      host: 'localhost',
      port: 5432,
      username: 'app',
      password: 'secret',
      database: 'app_db',
    },
    poolSize: 10,
    appName: 'procedure-service',
    sessionTimeZone: 'UTC',
    maxQueryExecutionTime: 30_000,
    outKeyTransformCase: 'camelCase',
    isNeedRegisterDefaultSerializers: true,
    packagesSettings: {
      packages: ['billing'],
      procedureObjectList: {
        createInvoice: 'billing.create_invoice',
        findInvoices: 'billing.find_invoices',
      },
      isNeedDynamicallyUpdatePackagesInfo: true,
      listenEventName: 'package_changed',
    },
  },
  entity: {
    isNeedEntitySync: false,
    entityPath: ['dist/entities/*.js'],
  },
  migration: {
    isNeedMigrationStart: false,
    migrationPath: ['dist/migrations/*.js'],
  },
};
```

Common options:

- `master`: primary database credentials.
- `slaves`: optional read replicas used by TypeORM replication.
- `poolSize`: connection pool size.
- `appName`: application name passed to supported drivers.
- `sessionTimeZone`: validated database session time zone, for example `UTC`,
  `Europe/Moscow`, or `+03:00`; it defaults to `UTC`. PostgreSQL includes it in
  every pool connection's startup options. Oracle applies it through the pool
  session callback when each physical connection is created. Reused pool
  connections retain that state unless application SQL changes it.
- `maxQueryExecutionTime`: slow-query threshold passed to the underlying
  DataSource; it logs slow queries without cancelling them.
- `logger.typeormLogLevels`: TypeORM log levels routed through `logger.module`.
  Supported values are `query`, `error`, `schema`, `info`, `warn`, `migration`,
  or `all`.
- `logger.bindingLogMode`: binding-value logging policy. The secure default,
  `metadata-only`, hides every value. `redact-by-name` is a less strict
  compatibility mode that exposes values whose names do not match its
  sensitive-name heuristic. `unsafe-values` is an explicit opt-in that may
  expose credentials and personal data.
- `queryTimeoutMs`: optional positive integer query timeout in milliseconds.
  PostgreSQL passes it to the `pg` pool as `statement_timeout`, a statement-level
  timeout. Oracle applies it to each acquired physical connection as `oracledb`
  `connection.callTimeout`; this limits each database round-trip, not the total
  statement duration. Invalid, fractional, or out-of-range values fail during
  configuration instead of silently disabling the timeout.
- `resourceLimits`: optional materialization bounds. Secure defaults are
  `maxProcedureRows: 100000`, `maxProcedureBytes: 67108864` (64 MiB),
  `maxMetadataRows: 10000`, `maxLobBytes: 16777216` (16 MiB),
  `maxNotificationQueue: 1000`, and `maxNotificationRows: 10000` distinct
  Oracle CQN ROWIDs per event. `maxProcedureBytes` uses approximate logical
  payload accounting; it is not an exact heap, wire, or driver-allocation
  measurement. Omitting a limit or setting it to `undefined` keeps its default.
  Other explicit values must be positive safe integers.
  On Oracle, `maxLobBytes` bounds scalar `CLOB` and `BLOB` output binds the
  kit reads. It counts UTF-8 bytes for a `CLOB`. The driver reads fetched LOB
  columns in SQL and REF CURSOR rows in full before the kit receives them,
  outside this per-LOB limit.
- `outKeyTransformCase`: `camelCase`, `lowerCase`, or `snakeCase`; defaults to
  `camelCase`.
- `isNeedRegisterDefaultSerializers`: opt-in flag for the default temporal
  serializers; it defaults to `false`.
- `entity`: entity discovery and optional synchronization settings.
- `migration`: migration discovery and optional startup execution settings.
- `isRegisterShutdownHandlers`: registers standalone-process signal handlers.
  The first signal removes the kit handlers, awaits `destroy()`, and re-sends
  the same signal so the process keeps its standard signal exit semantics.

PostgreSQL options:

- `parseInt8AsNumber`: required by the PostgreSQL config type and passed to the
  bundled driver as `parseInt8`. When `true`, `node-postgres` parses `int8`
  values as JavaScript numbers instead of strings; values above
  `Number.MAX_SAFE_INTEGER` can lose precision.
- `packagesSettings.listenEventName`: optional override of the
  `db_object_event` channel for metadata refresh.

Oracle options:

- `libraryPath`: optional Oracle Client library directory. Setting it enables
  node-oracledb Thick mode. You can also call `oracledb.initOracleClient()`
  before `initDatabase()` to reuse an already-active Thick mode. On Linux,
  configure the system library search path and call `initOracleClient()`
  without `libDir`. [node-oracledb initialization](https://node-oracledb.readthedocs.io/en/v6.7.2/user_guide/initialization.html)
- Oracle CQN options such as `clientInitiated` and legacy `cqnPort` are passed as
  the second `makeNotify()` argument, not as database config.

`packagesSettings.packages` contains real database package/schema names and
should use lowercase values. `procedureObjectList` values must be real
procedure names such as `billing.find_invoices`; keys are labels inside the
configuration object and are not call aliases.

`call()` can use `package.procedure` or `schema.procedure`. A bare `procedure`
name is accepted only when exactly one package/schema is configured.

## Built-in case strategy

The same case strategy is used for native result keys and bundled
TypeORM-compatible column naming. Configure it with `outKeyTransformCase`.

| Value       | Example database key            | Output key |
| ----------- | ------------------------------- | ---------- |
| `camelCase` | `USER_ID`, `user_id`, `user id` | `userId`   |
| `snakeCase` | `USER_ID`, `userId`, `User Id`  | `user_id`  |
| `lowerCase` | `USER_ID`, `User_Id`            | `user_id`  |

## Supported databases

| Database   | Adapter support                                      |
| ---------- | ---------------------------------------------------- |
| PostgreSQL | Procedure metadata, raw SQL, LISTEN/NOTIFY, ORM APIs |
| Oracle     | Package metadata, raw SQL, CQN, ORM APIs             |

## Stored procedures

```ts
const result = await db.call<InvoiceRow>('billing.find_invoices', {
  customer_id: 42,
});

console.log(result.rows);
console.log(result.outBinds);
```

Procedure metadata is loaded from the configured database packages/schemas
during `initDatabase()`. The database user must be able to inspect the
configured packages/schemas. `call()` cannot be used without
`config.packagesSettings`.

### Bind procedure arguments

Procedure payloads can be objects, arrays, `null`, or `undefined`. Scalar
strings and numbers are rejected at runtime. An object uses the lowercase
argument name or the same name without a leading `p_`. For example,
`p_customer_id` reads `customer_id` or `p_customer_id`. The result case
strategy applies to output keys. Unknown input keys are ignored, so
`customerId` leaves `p_customer_id` unbound and it receives SQL `NULL`.

Only own properties supply named arguments. Supplying both aliases for one
argument is an error. A `null` value counts as supplied and binds SQL `NULL`.
An `undefined` value counts as absent. The kit rejects a matching inherited
class getter, method, or prototype property. Copy getter values explicitly,
for example `{ ...dto, amount: dto.amount }`. Members of `Object.prototype`,
such as `toString`, and the default class `constructor` property are ignored.

Arrays bind by position. A missing, `null`, or `undefined` element binds SQL
`NULL`. For payloads read to bind arguments, convert a `Map` with
`Object.fromEntries(map)` or use `Array.from(set)` to bind `Set` values
positionally. The kit rejects both collection types as payloads.

### Bind structured arguments

Named structured arguments use plain objects. Oracle package-spec PL/SQL
`RECORD` arguments and PostgreSQL named composite/table-row arguments support
`IN`, `OUT`, and `INOUT`. Missing declared fields bind as SQL `NULL`; unknown or
conflicting field names are rejected. Structured outputs are plain objects in
`outBinds`, with field names transformed by `outKeyTransformCase`.

Oracle PL/SQL `RECORD` binding requires Oracle Database 12.1 or later and, in
Thick mode, Oracle Client 12.1 or later subject to the installed driver's
client requirements. node-oracledb 7 requires Oracle Client 19c or later.
Oracle supports scalar `NUMBER` and numeric subtypes, `BOOLEAN`, `CHAR`,
`NCHAR`, `VARCHAR2`, `NVARCHAR2`, `RAW`, `DATE`, `TIMESTAMP` and its zoned
variants, `CLOB`, and `BLOB`. The kit rejects LOB fields, including `CLOB`
and `BLOB`, when loading Oracle PL/SQL `RECORD` metadata.

Nested structured values and structured arrays are unsupported. Oracle
excludes collections such as index-by tables, VARRAYs, and nested tables, as
well as object types, anonymous/local records, and `%ROWTYPE`. Scalar binds
of types such as `NCLOB`, `BFILE`, `LONG`, `ROWID`, `JSON`, `VECTOR`,
`XMLTYPE`, and intervals are unsupported. PostgreSQL excludes dynamic PL/pgSQL
`RECORD` and anonymous `ROW(...)`. It passes supported scalar arrays to the
driver as native arrays.

### Read cursor rows and output binds

Successful `call()` results use an `IProcedureResult`:

```ts
interface IProcedureResult<TRow, TOut extends Record<string, unknown>> {
  rows: Array<TRow>;
  outBinds: TOut;
}
```

`rows` concatenates all REF CURSOR rows in procedure metadata order. `outBinds`
preserves every cursor and scalar `OUT`/`INOUT` value under the configured
`outKeyTransformCase`; scalar-only procedures return an empty `rows` array.
`callSqlTransaction()` continues to return its row array directly.

For PostgreSQL `refcursor` parameters, missing `IN`/`INOUT` portal names are
generated automatically. A pure `OUT refcursor` is passed as `NULL`, as required
by PostgreSQL, so the stored procedure must assign and open an explicit portal
name. Any server result matching `<unnamed portal ...>` (including
`<unnamed portal 1>`) is rejected; all accepted names are safely quoted before
`FETCH` and `CLOSE` and must fit in 63 UTF-8 bytes. Cursor rows are fetched in
batches of at most 1,000 so row and byte limits are enforced incrementally.

Oracle `NUMBER` values and its SQL numeric subtypes, including `INTEGER`,
`DECIMAL`, `NUMERIC`, `FLOAT`, `REAL`, and `DOUBLE PRECISION`, arrive as
JavaScript numbers in scalar outputs, `RECORD` fields, and REF CURSOR rows.
For exact digits beyond JavaScript number precision, return a string with
`TO_CHAR`. Use `bigint` for exact integer input with a driver that supports
BigInt binds.

Oracle preserves the padding it returns for fixed-width `CHAR` and `NCHAR`
scalar outputs. For scalar `NCHAR` `OUT` and `IN OUT` in Thin mode, the kit
caps the bind's `maxSize` at 8191.

## Raw SQL transactions

```ts
await db.callSqlTransaction<{ total: number }>(
  'SELECT COUNT(*) AS total FROM invoices WHERE customer_id = :CUSTOMER_ID',
  { CUSTOMER_ID: 42 },
  { mode: 'master' }
);
```

Placeholders such as `:userId` or `:USER_ID` match own keys in `params` without
regard to case. A missing or inherited key is rejected before SQL execution.
Explicit `null` and `undefined` both bind SQL `NULL`. If multiple differently
cased keys match a placeholder, they conflict when more than one has a value
other than `undefined`. Keys unused by the SQL are ignored.

PostgreSQL allocates a positional bind for every placeholder occurrence.
Repeated names receive the same resolved value. Oracle sends named binds to
the driver.
Placeholders in string literals, quoted identifiers, and comments are ignored.
Put a space after the colon of an array slice bounded by a column
(`tags[1: n]`) or an Oracle JSON separator (`JSON_OBJECT('id' : id)`).
Spread syntax such as `:...ids` is rejected. On PostgreSQL, bind the array
as one value with `WHERE id = ANY(:ids)`.

Execution options:

- `mode`: `master` or `slave`, default `master`.
- `optionsCommands`: restricted setup commands executed in the same transaction
  before the main query. Each item must be one safe command without comments or
  separators. PostgreSQL accepts `SET LOCAL ROLE`, `SET LOCAL search_path`,
  `SET LOCAL TIME ZONE`, namespaced `SET LOCAL app.*`, and supported
  `SET TRANSACTION` forms. Oracle accepts only the supported `NLS_*` format
  settings. Their original values are captured and restored before the pooled
  connection is released; a restoration failure drops that physical
  connection. Configure Oracle time zones with `sessionTimeZone`.
- `queryId`: custom id used in logs and wrapped database errors.
- `errorEnvelopeKeys`: custom error-envelope keys or per-call opt-out.
  See [database error envelopes](#database-error-envelopes).

## Notifications

Restore delays are integer milliseconds. `retryDelayMs` accepts
`0..2_147_483_647` and `retryAfterMaxDelayMs` accepts `100..2_147_483_647`.
Invalid values fail with a `RangeError` when registering the subscription.
The lower bound on `retryAfterMaxDelayMs` provides a pause between rounds
when the retry counter restarts.

### PostgreSQL LISTEN/NOTIFY

```ts
const channel = await db.makeNotify<{ invoiceId: number }>({
  sql: 'LISTEN invoice_changed',
  notifyCallback: (payload) => {
    console.log(payload);
  },
});

await db.unlistenNotify(channel);
```

The PostgreSQL adapter parses JSON payloads when possible. If parsing fails it
passes the raw string to the callback; an empty payload is passed as `{}`.
Listeners use dedicated connections, periodic health checks, and guarded
restore attempts after connection loss.
Valid unquoted channel names are folded to lowercase. Quoted names retain
their case. Payloads that resemble error envelopes are passed to the callback
as data.

### Oracle Continuous Query Notification

With node-oracledb 6 or 7, CQN requires Thick mode and the
`CHANGE NOTIFICATION` privilege. Enable Thick mode with `libraryPath` or call
`oracledb.initOracleClient()` before `initDatabase()`. In Thin mode
`makeNotify()` rejects before opening a subscription connection.

```ts
import oracledb from 'oracledb';

const channel = await db.makeNotify<Array<{ ID: number }>>(
  {
    sql: 'SELECT ID, STATUS FROM BILLING.INVOICES',
    notifyCallback: (rows) => {
      console.log(rows);
    },
  },
  {
    operations: oracledb.CQN_OPCODE_ALL_OPS,
    qos: oracledb.SUBSCR_QOS_ROWIDS,
    timeout: 60 * 60,
    clientInitiated: true,
  }
);

await db.unlistenNotify(channel);
```

Oracle generates subscription names internally. When CQN reports changed
ROWIDs, the adapter fetches changed rows and passes those rows to the callback.
The refetch preserves the configured projection and predicate. To make ROWID
refetch deterministic and bounded, Oracle CQN SQL must be a single-table
`SELECT` with an optional alias and `WHERE`; joins, set operations, grouping,
ordering, and nested queries are rejected before a connection is created.
Oracle subscriptions are monitored and restored after CQN deregistration,
shutdown events, connection errors, or silent connection loss.
Refetched rows that resemble error envelopes are passed to the callback as data.
The default `clientInitiated: true` requires Oracle Database and Oracle Client
19.4 or later. Set `clientInitiated: false` for server-initiated subscriptions
and specify `cqnPort` if the installation requires a database callback port.

On Oracle Database Free 23.26.0 with node-oracledb 7.0.0 and Instant Client
23.26.2 Thick mode, a driver-only check opened two client-initiated registrations
on the same table. Unsubscribing one removed both database registrations and
stopped delivery to the second subscription.

### Dynamic package metadata refresh

Dynamic refresh is enabled only when all of these are true:

- `packagesSettings` is configured;
- `packagesSettings.packages` is non-empty;
- `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` is `true`.

Each event that names a configured package or schema reloads its procedure
metadata. The kit matches notification field names without regard to case,
warns about malformed notifications, and skips names outside the configured
list. The database-side query or trigger determines which DDL sends an event.

PostgreSQL listens on `db_object_event` unless `listenEventName` overrides it.
Send a JSON object with the schema name in its string `object` field. Other
fields, such as `event`, are ignored. For example, after a schema change that
affects procedure signatures, run:

```sql
SELECT pg_notify('db_object_event', json_build_object('object', 'billing')::text);
```

The Oracle default query watches `ACTION='REPLACE'` and `TYPE='PACKAGE'` in
`SOLUTION_ROOT.DB_OBJECT_LOG`, a table specific to installations that provide
that log. Supply `metadataNotificationSql` for your installation's event source
or to watch additional actions. Oracle reads a string `NAME` column from each
changed row. With Oracle in Thin mode, `initDatabase()` loads metadata once,
logs that dynamic refresh is off, and continues without the subscription.

`packagesSettings.procedureMetadataSql` and
`packagesSettings.metadataNotificationSql` are trusted developer SQL config, not
runtime SQL builders. Keep them static or assemble them only from reviewed
constants; never build them from user input.

`packagesSettings.procedureMetadataSql` can replace the default procedure
metadata query for both databases. The SQL must contain `:PACKAGE_NAME` and
must return columns compatible with `IProcedureArgumentBase` after snake_case to
camelCase conversion: `procedure_name`, `argument_name`, `argument_type`,
`order`, `mode`, and optional `size`. Overloaded PostgreSQL routines must also
return `specific_name`; Oracle routines should return `owner`, `subprogram_id`,
and `overload`. Ambiguous overload metadata is rejected instead of merging
signatures. Modes must be `IN`, `OUT`, or `INOUT`/`IN/OUT`; `order` and `size`
must be valid integers. Built-in metadata SQL fetches at most
`maxMetadataRows + 1` rows for overflow detection. A custom metadata query is
still rejected after that limit, but should include its own database-side limit
when it reads an unbounded source to avoid materializing an oversized result.

`packagesSettings.metadataNotificationSql` can replace the default metadata
refresh subscription SQL. PostgreSQL expects a full `LISTEN ...` command. Oracle
expects a CQN `SELECT ...` query subject to the single-table restrictions above.
An absent, empty, or whitespace-only value uses the adapter default; a non-empty
value is trimmed before use.

## Serializers

Enable built-in serializers:

```ts
const settings = {
  config: {
    // ...
    isNeedRegisterDefaultSerializers: true,
  },
};
```

Enable `isNeedRegisterDefaultSerializers` to apply the following formats.

- `DATE` as `yyyy-MM-dd HH:mm:ss` (whole-second precision)
- `TIMESTAMP` as `yyyy-MM-dd HH:mm:ss.SSS` (millisecond precision)
- `TIMESTAMP_TZ` as UTC `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`
- `TIMESTAMP_LTZ` as UTC `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`

Temporal strategies accept either the driver's native `Date` or a strict
SQL/ISO string. Zoned string values must include `Z` or a numeric offset.
Fractional input up to nanoseconds is validated, while JavaScript output is
intentionally normalized to milliseconds. DST and offset conversion use the
explicit input offset/session time zone; ambiguous unzoned values are not
silently treated as zoned timestamps.

Register and remove custom serializers:

```ts
db.setSerializer({
  serializerType: 'JSON',
  strategy: ({ serializerType, value, context }) => {
    console.log(serializerType, context?.source, context?.databaseType);
    return typeof value === 'string' ? JSON.parse(value) : value;
  },
});

const serializers = db.serializerReadOnlyMapping;

db.deleteSerializer({ serializerType: 'JSON' });
db.deleteAllSerializers();
```

Every strategy receives `{ serializerType, value, context? }`. Context can
identify `source` (`fetch`, `scalar-out`, or `manual`), database, column/output
name, and native database type. `null`/`undefined` values bypass the strategy
and normalize to `null`.

Supported serializer keys are `DATE`, `TIMESTAMP`, `TIMESTAMP_TZ`,
`TIMESTAMP_LTZ`, `BOOLEAN`, `CHAR`, `VARCHAR`, `JSON`, `BINARY`, and `XML`.
`setSerializer()` and `deleteSerializer()` reject non-object options and
unknown keys, including inherited names such as `toString`. Registration
requires a function strategy. Deleting a supported key with no registered
strategy has no effect.
On Oracle, registering `XML` requires node-oracledb 6.3.0 or later.

`serializerReadOnlyMapping` is an immutable snapshot. Its `set`, `delete`,
and `clear` operations throw. Repeated reads return the same snapshot until
the registry changes, and later registrations leave older snapshots intact.

Runtime scope:

- Each kit instance owns its registry. PostgreSQL attaches type parsers to its
  pools. `JSON` covers both JSON and JSONB, and deletion restores both parsers.
- The Oracle DataSource uses object row format per execute and attaches its
  fetch handler to application queries. Standalone node-oracledb consumers
  retain their global `oracledb.outFormat`.
- Both drivers use native catalog results for schema discovery, synchronization,
  and migration introspection. Ordinary DataSource and ORM queries continue
  using the instance's casing strategy and serializers.

On Oracle, `CHAR` covers `CHAR` and `NCHAR`, and `VARCHAR` covers `VARCHAR2`
and `NVARCHAR2`, in fetched columns, REF CURSOR rows, scalar output binds,
and supported `RECORD` fields. Scalar `BOOLEAN` output and metadata labeled
`PL/SQL BOOLEAN` use the `BOOLEAN` strategy. `BINARY` covers fetched `RAW`
and `BLOB` columns and scalar output of these types. The strategy receives a
`BLOB` as a `Buffer`.

The Oracle fetch handler applies column casing and serialization once to REF
CURSOR rows, as it does to query rows. Cursor rows without usable column
metadata are returned as supplied by the driver with a warning. A failed
cursor read releases remaining LOB handles discovered in the rows.

Both adapters reject raw or case-transformed name collisions inside `call()`
and `callSqlTransaction()`, even when the query returns zero rows. Use distinct
column aliases. Outside those kit methods, DataSource, EntityManager, repository,
QueryBuilder, and stream operations return results and log a warning when a
collision is detected. Oracle requires node-oracledb 6.9.0 or later for this
check. Earlier drivers use their normal column naming without the kit's check.
With rowset metadata available, Oracle Thin preserves the output keys of
repeated executions of a statement.

`DateFormatter.convertTimeZone()` includes the numeric offset by default
(`2024-01-02T03:00:00.000+03:00`). UTC serializers keep their `Z` format.

## NestJS integration

For **NestJS 12**, install matching versions of `@nestjs/common` and
`@nestjs/core` in your application, starting at 12.0.1. Use Node.js 20.19+
on 20.x, 22.12+ on 22.x, or 24.x. CommonJS requires [`require(esm)` support](https://docs.nestjs.com/migration-guide).

For strict TypeScript checks of `typeorm-procedure-kit/nestjs` with NestJS 12,
set both `module` and `moduleResolution` to `NodeNext` for CommonJS.
ESM supports both `Node16` and `NodeNext`.

```ts
import { Logger, Module } from '@nestjs/common';
import { TypeOrmProcedureKitNestModule } from 'typeorm-procedure-kit/nestjs';
import type { IModuleConfig } from 'typeorm-procedure-kit';

const config: IModuleConfig['config'] = {
  type: 'postgres',
  parseInt8AsNumber: true,
  master: {
    host: 'localhost',
    port: 5432,
    username: 'app',
    password: 'secret',
    database: 'app_db',
  },
  poolSize: 10,
};

@Module({
  imports: [
    TypeOrmProcedureKitNestModule.forRoot({
      logger: { module: new Logger('TypeOrmProcedureKit') },
      config,
    }),
  ],
})
export class AppModule {}
```

Async setup:

```ts
TypeOrmProcedureKitNestModule.forRootAsync({
  isGlobal: true,
  useFactory: async (): Promise<IModuleConfig> => ({
    logger: { module: new Logger('TypeOrmProcedureKit') },
    config,
  }),
});
```

For synchronous setup, pass `true` as the second `forRoot()` argument to make
the module global. The Nest service initializes the database during
`onModuleInit()` and calls `destroy()` during application shutdown.
Use Nest's `app.enableShutdownHooks()` and leave `isRegisterShutdownHandlers`
disabled in Nest applications; enabling both lifecycle owners can terminate the
process before unrelated Nest providers finish cleanup.

The NestJS entry point also exports decorators for injecting individual methods
and lazy DataSource access:

| Decorator                       | Delegates to                                 |
| ------------------------------- | -------------------------------------------- |
| `@InjectCallProcedure()`        | `TypeOrmProcedureKit.call()`                 |
| `@InjectCallSql()`              | `TypeOrmProcedureKit.callSqlTransaction()`   |
| `@InjectGetDataSource()`        | `() => TypeOrmProcedureKit.dataSource`       |
| `@InjectMakeNotify()`           | `TypeOrmProcedureKit.makeNotify()`           |
| `@InjectUnlistenNotify()`       | `TypeOrmProcedureKit.unlistenNotify()`       |
| `@InjectSetSerializer()`        | `TypeOrmProcedureKit.setSerializer()`        |
| `@InjectDeleteSerializer()`     | `TypeOrmProcedureKit.deleteSerializer()`     |
| `@InjectDeleteAllSerializers()` | `TypeOrmProcedureKit.deleteAllSerializers()` |

## Bundled TypeORM-compatible API

The `typeorm-procedure-kit/typeorm` entry point exports decorators, DataSource,
EntityManager, repositories, query builders, and related types. The runtime is
based on a maintained TypeORM-compatible fork optimized for Oracle and
PostgreSQL workflows. The 0.3.28 baseline comes from the parent manifest at the
time of import. [Fork provenance and synchronization policy](docs/TYPEORM_FORK.md)

Use the documented entry points instead of deep imports into bundled TypeORM
files. For SQL tagged templates, scalar values are parameterized automatically.
`SqlTagUtils` no longer treats TypeORM-compatible raw function expressions as a
raw SQL path, so callbacks returning SQL text are rejected. Migration path: use
`unsafeRawSql()` only for reviewed trusted SQL fragments, `sqlIdentifier()` for
dynamic identifiers, and `sqlParameterList()` for parameter lists. A callback
returning a non-empty array remains parameter-list expansion, not raw SQL.

Enhancements include:

- stricter repository, query builder, and entity manager typing;
- generic-aware entity metadata in more places;
- `FindOptionsWhere`, `DeepPartial`, and `QueryPartialEntity` types aligned
  with the entity shape exported by this package;
- `EntityMetadata.propertiesMap` for TypeORM property paths, including
  relations, and `EntityMetadata.databasePropertiesMap` for database column
  names after explicit `@Column({ name })` options and naming strategy rules;
- `identifierQuoting: 'disabled'` by default for physical database, schema,
  table, and column names, while generated aliases remain quoted. Set
  `identifierQuoting: 'enabled'` on the kit config or direct `DataSource`, or
  call `setIdentifierQuoting('enabled')` on one query builder. `escape(name)`
  always performs explicit quoting regardless of this policy.

Oracle synchronization creates quoted physical names. Use
`identifierQuoting: 'enabled'` in QueryBuilder for a mixed-case or lowercase
table or column created this way. Oracle resolves unquoted names in uppercase.

## TypeORM extension decorators

`typeorm-procedure-kit/typeorm-extend` exports:

- `ExtendEntity`
- `ExtendColumn`
- `ExtendPrimaryColumn`
- `ExtendPrimaryGeneratedColumn`
- `AbstractTypeormRepository`

Shared base entity:

```ts
import { Entity, PrimaryColumn } from 'typeorm-procedure-kit/typeorm';

@Entity()
export abstract class UserBase {
  @PrimaryColumn()
  public abstract readonly id: number;
}
```

Database-specific variants:

```ts
import {
  ExtendEntity,
  ExtendPrimaryColumn,
} from 'typeorm-procedure-kit/typeorm-extend';

@ExtendEntity()
export class UserOracle extends UserBase {
  @ExtendPrimaryColumn({ type: 'number' })
  declare public readonly id: number;
}

@ExtendEntity()
export class UserPostgres extends UserBase {
  @ExtendPrimaryColumn({ type: 'int8' })
  declare public readonly id: number;
}
```

`ExtendColumn` changes uniqueness only when `unique` is explicitly provided. Composite and function-based entity constraints are preserved; an existing inherited single-column UNIQUE is not duplicated. Removing an inherited UNIQUE only for a child is unsupported and throws before metadata changes. Use a neutral shared-fields base with UNIQUE on the relevant concrete entity instead. An own single-column UNIQUE can be removed with `unique: false`.

Repository helper:

```ts
import type { DataSource, EntityTarget } from 'typeorm-procedure-kit/typeorm';
import { AbstractTypeormRepository } from 'typeorm-procedure-kit/typeorm-extend';

class UserRepository extends AbstractTypeormRepository<
  UserBase,
  EntityTarget<UserBase>
> {
  public constructor(getDataSource: () => DataSource) {
    super(
      getDataSource,
      AbstractTypeormRepository.createEntityTargetFactory({
        oracle: UserOracle,
        postgres: UserPostgres,
      })
    );
  }

  public findById(id: number): Promise<UserBase | null> {
    const { alias, builder, propertyPaths } = this.buildBaseQueryContext('u');

    return builder.where(`${alias}.${propertyPaths.id} = :id`, { id }).getOne();
  }
}
```

`propertyPaths` is a relation-aware TypeORM property path map built from entity
metadata. Use it for QueryBuilder property expressions such as `where`,
`leftJoin`, `orderBy`, `take`, and `skip`; relation fields are available through
dot access, for example `propertyPaths.additionalMessage.isDeleted` resolves to
`additionalMessage.isDeleted`.

`property` is a database column path map compatible with
`EntityMetadata.databasePropertiesMap`. Use it only for raw SQL fragments that
need real database column names; relation fields are available through dot
access for joined aliases, for example `property.additionalMessage.isDeleted`
resolves to `IS_DELETED`.

Repository maps support direct typed access to mapped columns and relations. Their runtime structure follows ORM metadata: JSON/array columns remain column strings, and cyclic relations stop at a terminal path or an omitted entry.

Migration note: this is a breaking repository API behavior change for code that
expected QueryBuilder property paths in `property` or database column names in
`databaseProperty`. Move QueryBuilder usages to `propertyPaths` and raw SQL
column usages to `property`.

## EntityManager and DataSource access

```ts
const manager = await db.getEntityManager('master');

try {
  const rows = await manager.query('SELECT 1 AS value');
  console.log(rows);
} finally {
  await db.releaseEntityManager(manager);
}

const dataSource = db.dataSource;
const adapter = db.databaseAdapter;
```

`getEntityManager()` accepts `master` or `slave`. Requesting `slave` without a
configured slave logs a warning and uses the master connection.

## Shutdown

Call `destroy()` when the application stops:

```ts
await db.destroy();
```

`destroy()` unsubscribes notifications, destroys the DataSource pool, clears
procedure and naming caches, and rejects with `AggregateError` if part of
cleanup fails. Calls to `destroy()` during or after shutdown share the first
call's promise. Concurrent calls to `initDatabase()` likewise share the
pending initialization promise.

After shutdown starts, promise-returning operations such as `call()`,
`callSqlTransaction()`, `makeNotify()`, and `getEntityManager()` reject with
`TypeOrmProcedureKit is shutting down or destroyed`. Synchronous operations,
such as accessing the `dataSource` getter, throw.

Set `isRegisterShutdownHandlers: true` to register process signal
handlers automatically, or call `db.registerShutdownHandlers()` yourself.
These handlers are intended for standalone processes: after cleanup the
original signal is re-sent, while a second signal during cleanup uses Node.js's
default termination behavior. Framework-managed applications should call
`destroy()` from their own lifecycle hook instead.

## FAQ

### How do I read a procedure cursor?

For Oracle, declare an `OUT SYS_REFCURSOR` and let the kit bind it. For
PostgreSQL, an `INOUT refcursor` can use the portal name generated by the kit.
If you declare a pure `OUT refcursor`, assign the portal an explicit name
before opening it. `result.rows` contains the combined rows and
`result.outBinds` contains each cursor under its argument name. See the
[Oracle quick start](#quick-start-oracle) and
[PostgreSQL quick start](#quick-start-postgresql).

### How do I call a PostgreSQL function?

Use raw SQL, for example
`db.callSqlTransaction('SELECT billing.invoice_total(:customer_id)', { customer_id: 42 })`.
The procedure API uses `CALL`.

### Why is my procedure argument NULL?

Match the database argument's lowercase spelling, with or without its `p_`
prefix. Use `customer_id` for `p_customer_id`. If you are passing a class
instance, copy inherited values to own properties. See
[argument binding](#bind-procedure-arguments).

### Do I need Oracle Instant Client?

Run procedure calls and parameterized SQL in Thin mode without Instant Client.
Install Oracle Client and enable Thick mode for [CQN](#oracle-continuous-query-notification).

### Can this package share a process with upstream TypeORM?

Using upstream `typeorm` or `@nestjs/typeorm` in the same process is
unsupported and untested. Import the entities and decorators managed by
this kit from `typeorm-procedure-kit/typeorm` and see the
[fork documentation](docs/TYPEORM_FORK.md).

### How do I use the kit in NestJS?

Import `TypeOrmProcedureKitNestModule.forRoot()` or `forRootAsync()` from
`typeorm-procedure-kit/nestjs`. Its service initializes and destroys the
kit through NestJS lifecycle hooks. Enable `app.enableShutdownHooks()` and
leave `isRegisterShutdownHandlers` off. See [NestJS integration](#nestjs-integration).

### How do I refresh metadata when a procedure changes?

Set `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` to `true` and have
the database notify the kit of the changed schema or package. See
[metadata refresh](#dynamic-package-metadata-refresh) for the PostgreSQL
payload and the Oracle CQN query.

## Common errors

- `TypeOrmProcedureKit is not initialized`: call `await initDatabase()` before
  using runtime methods.
- `Procedure packages are not configured`: add `config.packagesSettings` before
  using `call()`.
- `Procedure or package with name '...' not found`: check the name format,
  `procedureObjectList`, and database metadata visibility.
- `Payload for call procedure must be an object or array or undefined or null`:
  do not pass a scalar payload to `call()`.
- `Conflicting Oracle procedure payload keys: "amount" and "p_amount"`:
  supply only one alias. PostgreSQL reports the same error with its own name.
- `Raw SQL placeholder :id has no value in params; supplied keys: none`:
  supply an own key for the placeholder. The error lists key names only.
- `Unsafe SQL identifier for ...`: procedure, cursor, or notification channel
  names must match the supported identifier pattern.

### Database error envelopes

The kit treats a row as a database error envelope when it has a code key
(`error_code`, `err_code`, `errorCode`, or `errCode`), a text key
(`error_text`, `err_text`, `errorText`, or `errText`), and a failure code.
Zero, a string of zeros, and a blank or absent code indicate success. For a
row array, only the first row is considered, and only when it is the sole
row or its set of keys differs from the second row's. The kit also checks
the top-level procedure `outBinds`. Nested objects and notification data
are outside this check.

For business columns that use these names, change the keys in execution
options or pass an empty key list to disable detection for the call.

```ts
const rows = await db.callSqlTransaction(
  'SELECT error_code, error_text FROM import_log',
  {},
  { errorEnvelopeKeys: { errorCodeKeys: [] } }
);
```

Database exceptions roll back the transaction. An application error
envelope is evaluated after execution commits, so a call can reject after
its writes have committed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development checks and the manual
materialization benchmark. Use
[GitHub Discussions](https://github.com/PaulBudanov/typeorm-procedure-kit/discussions)
for questions about usage.

## License

[MIT](LICENSE.md).
