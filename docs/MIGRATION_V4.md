# Migrating to typeorm-procedure-kit v4

Version 4 aligns the Oracle and PostgreSQL contracts for result columns,
procedure arguments, and error envelopes. This guide covers application
changes when moving from v3. The NestJS service and its injected providers use
the same runtime contracts.

The Oracle peer range remains `^6.0.0 || ^7.0.0`. Use `npm install oracledb@7`
for new Oracle installations. Version 4.0.0 declared the optional NestJS peer
`@nestjs/common@^10.4.16 || ^11.0.16`. See the [current compatibility table](../README.md#supported-versions)
and [NestJS integration guide](../README.md#nestjs-integration) for later releases.

## Upgrade checklist

1. Give result columns unique output names in `call()`, `callSqlTransaction()`,
   and custom procedure metadata queries. Outside these calls the DataSource
   warns and returns rows. Alias columns there too if you need every value.
   The Oracle collision check requires node-oracledb 6.9.0 or later.
2. Provide an own key for each raw SQL placeholder. An explicit `undefined`
   binds SQL `NULL`. Use one key per name regardless of case, and replace
   `:...name` with a single placeholder or explicit binds.
3. Pass each procedure argument under one key only, `amount` or `p_amount`,
   even when one of the two values is `null`.
4. Copy matching prototype getters into own properties. Convert a procedure
   `Map` payload to an object and a positional `Set` payload to an array.
5. Review error-envelope checks on single rows, mixed row shapes, and output
   bindings. Use `executionOptions.errorEnvelopeKeys` for business data and
   account for writes that may already be committed when an envelope is reported.
6. Raise notification `retryAfterMaxDelayMs` to at least `100`.
7. Review notification callbacks, which now also receive payloads that look
   like error envelopes. On PostgreSQL, review the package-change trigger:
   every payload that names a configured package now refreshes it.
8. Enable Oracle Thick mode and grant `CHANGE NOTIFICATION` if you use CQN.
   Review registered Oracle serializers for scalar `OUT` and `IN OUT`,
   fetched national character types, and fetched BLOBs.
9. Do not rely on `deleteSerializer()` to ignore an unknown type, register only
   function strategies, and do not mutate `databaseAdapter.serializerMapping`.
10. Remove obsolete imports and update the two renamed PostgreSQL types.
    Replace `ServerError.unsafeGetContextAs()` with `errorContext`.
11. If you read `databaseAdapter.makeSqlBindings()` on Oracle, read `bindings`
    as an object keyed by placeholder name.
12. If you branch on the error thrown when no pooled connection is available,
    read the driver error from `error.cause`.
13. If you construct `QueryTimer` yourself, call `start()`. If you alert on log
    text, review the changed messages.
14. Handle asynchronous facade errors with `await` or a promise rejection
    handler. Update custom implementations of `IDatabaseAdapterContract`.

## Result column names must be unique

On PostgreSQL and on Oracle with node-oracledb 6.9.0 or later, `call()`,
`callSqlTransaction()`, and the kit's own procedure metadata queries reject
two result columns that share an output name. The check covers repeated names
in the SQL and names that become equal after the configured column case
strategy. This includes REF CURSOR results returned by a kit call.

| Database                         | Inside a kit call | Outside a kit call                                               |
| -------------------------------- | ----------------- | ---------------------------------------------------------------- |
| PostgreSQL                       | Error             | Warning. The last column for an output name supplies the value.  |
| Oracle with node-oracledb 6.9.0+ | Error             | Warning. The driver suffixes names, for example `id` and `id_1`. |

Before:

```sql
SELECT o.id, c.id, o.total
  FROM orders o
  JOIN customers c ON c.id = o.customer_id;
```

After:

```sql
SELECT o.id AS order_id, c.id AS customer_id, o.total
  FROM orders o
  JOIN customers c ON c.id = o.customer_id;
```

The error names both source columns and the shared output name:

```text
PostgreSQL result columns "id" and "id" have conflicting transformed name "id"
Oracle result columns "ID" and "ID" have conflicting transformed name "id"
```

On PostgreSQL, node-postgres builds each row object by column name. The kit
uses the row description to detect a collision even when the first value has
already been overwritten or the query returns zero rows. Outside calls,
the warning policy applies to `dataSource.query()`, direct entity manager
queries, repositories, query builders, and streams when their queries
produce duplicate names. Review any error handlers that expect
`QueryFailedError` when two column names become equal after case conversion.
Common sources of duplicate names include

- constant columns: `SELECT 1, 2` names both columns `?column?`;
- repeated functions: `SELECT count(a), count(b)` names both columns `count`;
- `SELECT *` across joined tables that share a column such as `id` or
  `created_at`;
- `UPDATE ... FROM ... RETURNING *`, which returns the columns of every table in
  `FROM`.

The check runs after PostgreSQL has executed the statement. An
`UPDATE ... FROM ... RETURNING *` with duplicate names outside a transaction
still applies the write, returns rows, and logs a warning. A collision detected
inside `callSqlTransaction()` rejects with a `ServerError` and rolls back
the transaction.

Node-oracledb added the rowset metadata needed for this check in 6.9.0.
Versions 6.0 through 6.8 use the driver's normal naming without the kit's
collision check. With rowset metadata available, Oracle Thin preserves the
original column names on cached statements. Repeating the same SQL on the same
connection produces stable keys and applies the current call site's error or
warning policy. The exact suffixed name outside a kit call depends on the
driver and the result columns. [node-oracledb 6.9.0 release notes](https://node-oracledb.readthedocs.io/en/stable/release_notes.html#node-oracledb-v6-9-0-18-jul-2025)

## Procedure payload keys

An object payload is matched to procedure arguments by name. Each argument
reads the key equal to its lowercase argument name (`p_amount`) or the same
name without a leading `p_` (`amount`). v4 applies one rule to both databases:

- Supplying both keys for one argument is rejected for scalar, cursor, and
  structured arguments alike. In v3, Oracle silently preferred the key without
  `p_`, and PostgreSQL rejected the pair only for composite arguments.
- A key set to `null` counts as supplied and binds SQL `NULL`. A key set to
  `undefined` counts as absent, so spreading an object with unset optional
  properties does not cause a conflict. In v3, an explicit `null` lost to the
  other key.
- Only the payload's own properties are read. A key that the payload inherits
  from a prototype other than `Object.prototype`, such as a getter, method, or
  prototype property of a class, is rejected with a `ServerError` that names
  the key and the argument. In v3 that value was read and bound.
  `Object.prototype` members such as `toString`, and the implicit
  `constructor` of a class, are ignored.
- Keys that match no argument are still ignored, so a misspelt key leaves its
  argument `NULL`. Argument names are matched in lower case and do not pass
  through the case strategy: `customerId` does not match `p_customer_id`.
- An array payload still binds its elements by argument position; a missing,
  `null`, or `undefined` element binds `NULL`.
- `Map` and `Set` payloads are rejected when the kit reads input arguments,
  even if the collection has additional own properties. Convert a map of
  named values with `Object.fromEntries(map)`. Convert a set of positional
  values with `Array.from(set)`.

Before:

```ts
// v3 bound 1 on Oracle and for PostgreSQL scalar arguments.
await db.call('billing.create_invoice', { amount: 1, p_amount: 2 });

// v3 bound 5: the explicit null lost to the other key.
await db.call('billing.set_flag', { flag: null, p_flag: 5 });
```

After:

```ts
await db.call('billing.create_invoice', { amount: 1 });
await db.call('billing.set_flag', { flag: null });
```

Class instances as payloads:

```ts
class InvoiceInput {
  public constructor(private readonly cents: number) {}

  public get amount(): number {
    return this.cents / 100;
  }
}

const input = new InvoiceInput(1000);

// v3 bound 10. v4 throws:
// Inherited PostgreSQL procedure payload key "amount" for argument "p_amount": ...
await db.call('billing.create_invoice', input);

// Object spread leaves prototype getters behind. Copy the value into an own property.
await db.call('billing.create_invoice', { amount: input.amount });
```

The procedure log now pairs every value with its own argument on PostgreSQL. In
v3, from the first composite `OUT` argument onwards, values were logged under
the name of the next argument, which also bypassed `redact-by-name` redaction.

## Error envelopes in multi-row results

The error-envelope check inspects the single row of a result or the first row
when its own keys differ from the second row's. Rows with the same keys in
both positions are treated as business data. This lets a procedure signal a
failure with an error row followed by rows of another shape.

The check applies to `call()` rows (the concatenated REF CURSOR rows),
`call()` output bindings, and `callSqlTransaction()` results. Only own
properties count.

A business query that may return a single row with a nonzero `error_code`
and an `error_text` can opt out of envelope detection. A multi-row result
from the same query goes through as business data when the rows share one shape.

```ts
await db.callSqlTransaction<ImportLogRow>(
  'SELECT ERROR_CODE, ERROR_TEXT, CREATED_AT FROM BILLING.IMPORT_LOG',
  undefined,
  { errorEnvelopeKeys: { errorCodeKeys: [] } }
);
```

`errorEnvelopeKeys` has two lists:

- `errorCodeKeys`, default `['error_code', 'err_code', 'errorCode', 'errCode']`;
- `errorTextKeys`, default `['error_text', 'err_text', 'errorText', 'errText']`.

A list you leave out keeps its default. An empty list switches the check off for
that call, for rows and output bindings alike. To use your own envelope, pass
both lists, for example
`{ errorCodeKeys: ['status_code'], errorTextKeys: ['status_text'] }`.

The kit inspects error envelopes after the database transaction has completed.
A successful `INSERT ... RETURNING` on PostgreSQL or an Oracle procedure that
writes and returns an error envelope can commit and then reject the promise.
If the database statement or procedure raises an error during execution, the
kit rolls back its transaction. Use a database exception when the write must
roll back, and account for a possible commit before retrying a rejected call.

## Notifications

### Restore delays

`retryDelayMs` accepts integers in `0..2_147_483_647` milliseconds.
`retryAfterMaxDelayMs` now accepts `100..2_147_483_647` milliseconds.
`makeNotify()` rejects an out-of-range value with a `RangeError`.

```text
RangeError: retryAfterMaxDelayMs must be an integer between 100 and 2147483647
```

The restore loop starts another round after `maxRetries`. Use a short
`retryDelayMs` and `retryAfterMaxDelayMs: 100` for tests that need quick
recovery attempts with a pause between rounds.

### Callbacks receive every payload

PostgreSQL NOTIFY payloads and Oracle CQN refetched rows reach the callback
without procedure error-envelope checks. PostgreSQL parses JSON payloads.
Invalid JSON is logged and delivered as raw text. Oracle delivers refetched
rows in batches. A thrown or rejected Oracle callback is logged once for that
batch and the remaining batches can still be delivered. A refetch failure
ends that event.

### Oracle Continuous Query Notification

With the supported node-oracledb peer versions, CQN requires Thick mode and
the `CHANGE NOTIFICATION` privilege. Set `libraryPath` or call
`oracledb.initOracleClient()` before `initDatabase()`. Client-initiated CQN
requires Oracle Database and Oracle Client 19.4 or newer. [node-oracledb 7 CQN documentation](https://node-oracledb.readthedocs.io/en/v7.0.1/user_guide/cqn.html)

In Thin mode, `makeNotify()` rejects before opening a subscription
connection. When dynamic package refresh is configured, `initDatabase()`
loads the initial metadata, warns once, and starts without subscribing.

On the tested Oracle 23.26 and node-oracledb 7.0.0 stack, unsubscribing one
of two client-initiated subscriptions on the same table removed both
registrations. Use one subscription for that table and dispatch to your
application callbacks from it if you need multiple handlers.

An Oracle package-change subscription reads the `NAME` column from each
refetched row. The default query reads `SOLUTION_ROOT.DB_OBJECT_LOG` for
configured packages where `ACTION='REPLACE'` and `TYPE='PACKAGE'`. Set
`packagesSettings.metadataNotificationSql` to watch a different table or
condition. Return a `NAME` column with each changed package name.

### PostgreSQL package-change payloads

Dynamic package metadata refresh no longer reads the `event` field on
PostgreSQL. Every NOTIFY payload that is a JSON object with a string `object`
field naming a configured package refreshes that package. In v3, only `CREATE`
and `DROP` events refreshed, so `CREATE OR REPLACE` refreshed on Oracle but not
on PostgreSQL.

```sql
SELECT pg_notify(
  'db_object_event',
  json_build_object('event', 'ALTER', 'object', 'billing')::text
);
```

If your trigger sends a notification for every DDL statement in a configured
schema, expect more refreshes than before. Limit the trigger to changes that
can alter procedure signatures, such as creating, replacing, altering, or
dropping a procedure or a composite type. A payload without a string `object`
field is now logged as a warning and skipped. v3 skipped it without a log.

### Shutdown and restore

- `destroy()` no longer waits without limit for a driver unsubscribe that does
  not settle. Each unsubscribe is bounded like restores and pending
  registrations, and a shutdown task that fails is logged.
- PostgreSQL now stops a channel's health check before it drains the callback
  queue, and clears the restore state when the channel closes, as Oracle
  already did.
- Oracle restore preserves the channel name that
  `makeNotify()` returned. In v3 it could switch to a new name, so
  `unlistenNotify()` could no longer find the subscription.
- Returning to an active subscription after a disconnect covers subsequent
  changes. Treat notifications during the outage as potentially missed.

Custom implementations of `IDatabaseAdapterContract` must now implement
`isChangeNotificationSupported(): boolean` and
`readPackageChangeNotification(payload: unknown): Array<string>`. Built-in
adapters interpret their own payload formats. The kit matches the returned
package names against configuration without regard to case.

## Oracle serializers and REF CURSOR rows

Registered serializers now also process the following Oracle scalar `OUT` and
`IN OUT` bindings:

| Oracle argument type               | Serializer |
| ---------------------------------- | ---------- |
| `BOOLEAN`, `PL/SQL BOOLEAN`        | `BOOLEAN`  |
| `CHAR`, `NCHAR`                    | `CHAR`     |
| `VARCHAR`, `VARCHAR2`, `NVARCHAR2` | `VARCHAR`  |
| `RAW`, `BLOB`                      | `BINARY`   |

The value reaches the strategy with `context.source: 'scalar-out'`. If you
registered one of these serializers, the matching `outBinds` values now hold
what the strategy returns.

Registered `CHAR` and `VARCHAR` strategies now also receive Oracle `NCHAR`
and `NVARCHAR2` values, respectively, from query columns and `REF CURSOR`
rows with `context.source: 'fetch'`. Review existing strategies that assumed
those types would arrive without conversion.

On Oracle, `BINARY` also handles fetched `BLOB` columns, including REF CURSOR
columns. A BLOB reaches the strategy as a Buffer containing its bytes. With
no registered `BINARY` strategy, fetched BLOBs return as Buffers. Fetched CLOBs
return as strings.

The `resourceLimits.maxLobBytes` limit applies when the kit drains a supported
scalar output LOB. It counts bytes for BLOBs and UTF-8 bytes for CLOBs. Query
and REF CURSOR columns already materialized by the fetch handler are outside
that per-LOB limit. A PL/SQL `RECORD` with a CLOB field is rejected during
procedure metadata loading.

REF CURSOR columns are named and serialized once, by the fetch type handler,
exactly like the columns of a plain query. In v3 the case strategy and the
temporal serializers ran a second time on cursor rows. That second pass
changed nothing for the built-in strategies on most names. It did change names
that the strategy does not map onto themselves: under `camelCase`, `A_B_C` now
becomes `aBC` in a cursor row, as in a plain query, not `aBc`. A custom temporal
strategy is no longer handed a value it has already produced.

A REF CURSOR that comes back without a usable column description is returned
as the driver produced it, and a warning names the cursor. LOB handles inside
REF CURSOR rows are now released with the rest of the call's resources when a
row fails part-way through.

## Serializer registration

- `setSerializer()` rejects a strategy that is not a function when you
  register it. In v3 it was stored and failed later, once per value.
- `deleteSerializer()` throws for a type that is not a supported serializer
  key. In v3 that call did nothing. Deleting a supported key that has no
  registered strategy still does nothing.
- Both methods throw for a non-object argument and for names that exist only
  on `Object.prototype`, such as `toString`.
- Oracle `XML` registration requires node-oracledb 6.3.0 or later. On older
  drivers, `setSerializer()` rejects `XML` and leaves existing strategies in
  place. [node-oracledb 6.3.0 release notes](https://node-oracledb.readthedocs.io/en/stable/release_notes.html#node-oracledb-v6-3-0-21-dec-2023)
- `serializerReadOnlyMapping` returns the same frozen object until the registry
  changes. `databaseAdapter.serializerMapping` returns that same object, so its
  `set`, `delete`, and `clear` now throw. In v3 the adapter getter returned a
  new mutable copy.

```text
Unknown serializer type: INTERVAL
Serializer strategy for DATE must be a function
Serializer options must be an object
Read-only map: cannot modify
```

## Raw SQL placeholders

Placeholders in `callSqlTransaction()` follow these rules on both databases:

- Every placeholder needs an own key of `params`, matched without
  regard to letter case. Both `null` and an explicit `undefined` bind SQL
  `NULL`. A missing or inherited key is rejected with a `ServerError` before
  the statement runs. If a class DTO exposes the matching value on its
  prototype, pass it in an own property such as `{ amount: dto.amount }`.
- The error names the placeholder and the keys you supplied, never their
  values.
- Keys that match no placeholder are still ignored.
- If two own keys differ only in case, values other than `undefined` count
  toward ambiguity, including `null`. For `:id`, `{ id: 1, ID: 2 }` throws
  and `{ id: undefined, ID: 2 }` binds `2`.
- Placeholders are recognized in any letter case: `:userId`, `:USERID`, and
  `:UserId` all read the `userId` key. v3 recognized only upper-case
  placeholders and left the others in the SQL text, where Oracle reported an
  unbound variable and PostgreSQL a syntax error.
- The placeholder scanner skips string literals, PostgreSQL dollar-quoted
  strings, quoted identifiers, comments, casts such as `::text`, and qualified
  references such as `:new.id`. Write `tags[1:2]` or `tags[1: n]` for
  PostgreSQL array slices, and `JSON_OBJECT('id' : id)` on Oracle.
- Raw SQL rejects spread placeholders such as `:...ids`. Use a single
  placeholder for an array where the database supports it, for example
  `= ANY(:ids)` on PostgreSQL, or use distinct placeholders for each value.

Before:

```ts
// v3 bound NULL even when the caller supplied no matching key.
await db.callSqlTransaction(
  'SELECT * FROM ORDERS WHERE (:FROM_DATE IS NULL OR ORDER_DATE >= :FROM_DATE)',
  { FROMDATE: filters.fromDate }
);
```

After:

```ts
await db.callSqlTransaction(
  'SELECT * FROM ORDERS WHERE (:FROM_DATE IS NULL OR ORDER_DATE >= :FROM_DATE)',
  { FROM_DATE: filters.fromDate }
);
```

```text
Raw SQL placeholder :USER_ID has no value in params; supplied keys: "USERID"
Raw SQL placeholder :id has more than one value in params; supplied keys that differ only in letter case: "id", "ID"
Raw SQL placeholder :...ids expands an array, which raw SQL does not support; bind the array to one placeholder instead, for example = ANY(:IDS) on PostgreSQL
```

### Oracle bindings by name

Oracle raw SQL is bound by name. `databaseAdapter.makeSqlBindings()` returns
`bindings` as an object keyed by placeholder name, and the driver sends each
value to every occurrence of that name. In v3 it returned an array with one
value per occurrence.

Before:

```ts
const { bindings } = db.databaseAdapter.makeSqlBindings(
  'SELECT * FROM ORDERS WHERE (:FROM_DATE IS NULL OR ORDER_DATE >= :FROM_DATE)',
  { FROM_DATE: '2024-01-01' }
);
// ['2024-01-01', '2024-01-01']
```

After:

```ts
// { FROM_DATE: '2024-01-01' }
```

`ISqlBindingsObjectReturn['bindings']` is now
`Array<unknown> | Record<string, unknown>`. PostgreSQL still returns an array.
A PL/SQL block that repeats a placeholder, which failed in v3, now works.
Calls to `callSqlTransaction()` need no change for this.

## Errors and logs

### Rejected promises

The asynchronous facade methods report errors by rejecting their promise,
including invalid lifecycle calls and arguments. Put `await` inside
`try/catch`, or attach a rejection handler. This applies to
`initDatabase()`, `call()`, `callSqlTransaction()`, `makeNotify()`,
`unlistenNotify()`, `getEntityManager()`, `releaseEntityManager()`, and
`destroy()`. Synchronous APIs such as the `databaseAdapter` getter can
still throw. Before initialization, `callSqlTransaction()` and that getter
use the message `TypeOrmProcedureKit is not initialized`.

### Connection acquisition and startup

When no pooled connection can be obtained, `call()` and
`callSqlTransaction()` now reject with a `ServerError` that carries the query
id. The original error, which can be an `AggregateError` when cleanup also
failed, is in `error.cause`. In v3 the driver error was thrown as it was.

```ts
import { ServerError } from 'typeorm-procedure-kit';

try {
  await db.call('billing.find_invoices', { customer_id: 42 });
} catch (error) {
  const driverError = error instanceof ServerError ? error.cause : error;
  // inspect driverError.code and similar driver fields here
}
```

During PostgreSQL initialization, a failed connection probe or another
startup failure closes the pools already opened by that attempt. A replica
pool that finishes opening after startup has failed is also closed. The
original startup error is propagated. When cleanup also fails during
initialization, the startup `AggregateError` carries the initiating error
as its `cause`.

After a rejected PostgreSQL initialization, `destroy()` waits for outstanding
replica probes under the driver's connection timeout settings. It retries the
closure of any pools still pending cleanup and reports failures through the
shutdown `AggregateError`.

`ServerError.unsafeGetContextAs()` was removed. Read the public
`error.errorContext` field instead.

### Query and notification logging

Query logging reports a row count for row arrays and skips the count for
other results. A driver result of `null` previously raised a `TypeError`
while logging the completed query.

`QueryTimer` no longer logs from its constructor. Code that creates a
`QueryTimer` directly must call `start()` when the statement is sent to the
database. The kit now logs the start of a query after it has a connection, so
a pool failure produces a failure line and no start line.
The kit still releases the connection if start logging throws. If a
configured logger throws while reporting an existing failure, the
`AggregateError` retains that failure as its cause.

- On notification close in both databases, the warning for a channel without a
  connection is now `No active notification connection for channel`. It was
  `No listener found for channel` on PostgreSQL and
  `No active subscription for channel` on Oracle.
- PostgreSQL now logs `Unsubscribed from channel: <channel>` on successful
  notification close and `Error unsubscribing from channel <channel>: <error>`
  on failure.
- A failed close during Oracle restore logs
  `Could not close lost subscription <channel> before restoring it: <error>`.
- When a restore exhausts its short retries, the log states the configured
  delay before the next round in `Scheduling recovery in <seconds> seconds.`.
- `Unknown database type!` now also names the value it received and the
  supported types.

## Renamed and removed exports

`AsyncUtils`, `TypeGuards`, `QueueManager`, and `EventBusService` are no longer
exported, together with the `IEventBusService`, `ICollectionStrategy`,
`TMapKey`, and `TQueueType` types. The kit did not use them. Copy the code you
need from the v3 sources, or use a dedicated library.

The root export list is now explicit. Update these two public PostgreSQL type
imports.

| v3                              | v4                               |
| ------------------------------- | -------------------------------- |
| `INotifyPackageCallbackPostgre` | `INotifyPackageCallbackPostgres` |
| `IPostgreNotifyRestoreSettings` | `IPostgresNotifyRestoreSettings` |

Use `ServerError.ensure()` to wrap errors. `ServerError.ENSURE_SERVER_ERROR()`
is a deprecated alias scheduled for removal in v5.

In this repository, the benchmark command is now
`npm run benchmark:postgres-materialization`. Update any development script
that calls the former `benchmark:postgre-materialization` command.

## New in v4

These changes need no action:

- Oracle scalar procedure arguments accept `CHAR`, `NCHAR`, `VARCHAR`,
  `NVARCHAR2`, `BOOLEAN`, `PLS_INTEGER`,
  `BINARY_INTEGER`, `BINARY_FLOAT`, `BINARY_DOUBLE`, and the `NUMBER` subtypes.
  `OUT` bindings of variable-length types get an explicit `maxSize`. `NCLOB`,
  `BFILE`, `LONG`, `ROWID`, `JSON`, `VECTOR`, `XMLTYPE`, `INTERVAL` types,
  collections, and object types are still rejected with
  `Invalid data type: <TYPE>`.
- With node-oracledb in Thin mode, scalar `NCHAR` `OUT` and `IN OUT` use a
  `maxSize` of at most 8,191. Oracle's fixed-width padding is preserved in
  scalar `CHAR` and `NCHAR` output, including values passed to a serializer.
- `IExecutionOptions.errorEnvelopeKeys`, described above.
- `IErrorEnvelopeKeys` is exported from the package root.
- An explicit `undefined` in `resourceLimits` leaves that limit at its default.
- Oracle execution specifies the output format on each call that requires it.
  Initialization leaves the application's global `oracledb.outFormat` intact.
- `NO_ARGUMENT_SENTINEL` is exported. A custom `procedureMetadataSql` must
  return this value as the argument name of a procedure without arguments.

Unchanged, and now documented: Oracle `NUMBER` values, including the
`INTEGER`, `DECIMAL`, `NUMERIC`, `FLOAT`, `REAL`, and `DOUBLE PRECISION`
subtypes, arrive as JavaScript numbers in scalar `OUT`/`INOUT` values, `RECORD`
fields, and REF CURSOR rows. Integers beyond `Number.MAX_SAFE_INTEGER` and
values with more than 15 significant digits are rounded. Return such values as
`VARCHAR2`, for example with `TO_CHAR`, when exact digits matter, and pass
exact integer inputs as `bigint`.

## Oracle schema synchronization and identifier quoting

Schema synchronization can create case-sensitive names on Oracle. When you
use those names through QueryBuilder, set `identifierQuoting: 'enabled'`.
With quoting disabled, Oracle resolves the generated identifiers in uppercase.

## Verification

After installing the v4 package and updating application code, run

```bash
npx tsc --noEmit
npm test
```

Most v4 changes are runtime checks that the compiler cannot see: duplicate
result columns, payload keys, error envelopes, and retry delays. Run the
application's database tests against a real Oracle or PostgreSQL instance
before deployment.
