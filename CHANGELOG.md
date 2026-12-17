# Changelog

## [4.1.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v4.1.0...v4.1.1) (2026-12-17)


### Bug Fixes

* agg getting session time zone from env properties ([08d1f4c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/08d1f4c996fadfea58ef1fe5b6187ec7df636deb))

## [4.1.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v4.0.0...v4.1.0) (2026-12-14)


### Features

* **nestjs:** support NestJS 12 alongside versions 10 and 11 ([0289425](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/028942540471982123f3b2a8b2ae94f595704ad8))

## [4.0.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v3.0.0...v4.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* The v4 release enforces stricter procedure payload and raw SQL binding contracts, changes result and error handling, requires Thick mode for Oracle CQN, and renames two PostgreSQL types while removing legacy root exports. See docs/MIGRATION_V4.md for upgrade steps.
* **core:** the seven promise-returning facade methods reject instead of throwing synchronously. Before initDatabase(), callSqlTransaction() and the databaseAdapter getter report "TypeOrmProcedureKit is not initialized" instead of "Database adapter is not initialized".
* **adapters:** a raw SQL spread placeholder such as :...ids throws a ServerError instead of binding the array as one value on PostgreSQL or failing in the database on Oracle.
* **bindings:** a Map or Set procedure payload throws a ServerError instead of binding NULL to every argument.
* **notify:** IDatabaseAdapterContract and IAdapterNotificationCapability gain readPackageChangeNotification() and isChangeNotificationSupported(); custom implementations must add them. makeNotify() on Oracle in Thin mode rejects with a ServerError instead of the driver's NJS-089 error.
* **oracle:** the kit no longer changes oracledb.outFormat. Application code that relied on rows as objects after the kit started must pass
* **oracle:** with a BINARY serializer registered on Oracle, fetched RAW and BLOB columns and RAW/BLOB OUT values are returned through the strategy instead of as a raw Buffer (BLOB columns used to make the query fail).
* **adapters:** raw SQL params with two keys that differ only in letter case now throw when a placeholder reads them, instead of binding the last.
* **adapters:** a raw SQL placeholder with no value in params throws a ServerError instead of binding NULL, including a key set to undefined — write value ?? null for an optional filter. Mixed-case placeholders are now bound, so a colon directly followed by a name is always a placeholder: write tags[1: n] for a PostgreSQL array slice bounded by a column and JSON_OBJECT('id' : id) on Oracle.
* **core:** ServerError.unsafeGetContextAs() is removed; read the public error.errorContext field instead.
* **bindings:** a payload whose prototype chain (other than Object.prototype) defines an argument name or its p_-stripped alias now throws at bind time instead of binding NULL. An own key next to an inherited alias for the same argument also throws.
* **serializers:** a PostgreSQL result with two columns of one name throws, including SELECT 1, 2 and SELECT * across a join with shared names. deleteSerializer() throws for a type outside the union instead of doing nothing. setSerializer() rejects a non-function strategy at registration.
* **notify:** envelope-shaped notification payloads and rows reach the callback instead of being turned into an error. PostgreSQL package-change notifications refresh metadata for any event naming a configured package, not only CREATE and DROP. The Oracle restore warning text changed.
* **bindings:** a payload supplying both `x` and `p_x` for one argument now throws on Oracle for every argument and on PostgreSQL for scalar and cursor arguments too. Values inherited from a prototype no longer count as supplied. PostgreSQL composite keys set to undefined no longer count as a conflict.
* **oracle:** Oracle REF CURSOR columns whose names are not idempotent under the configured case strategy change shape (A_B_C now yields aBC, as a plain query already did, not aBc). Scalar OUT binds of type BOOLEAN, CHAR, NCHAR, VARCHAR, VARCHAR2, NVARCHAR2, JSON, RAW and XMLTYPE now reach a registered serializer and return what it produces.
* **core:** a result whose first row is an error envelope now throws even when more rows follow; pass executionOptions.errorEnvelopeKeys with an empty array to opt a statement out. QueryTimer no longer logs from its constructor — a direct consumer of that class must call start().
* **notify:** retryDelayMs and retryAfterMaxDelayMs below 100 ms are rejected with a RangeError when the subscription is registered. Values of 0..99 previously registered and produced a delay-free restore loop.
* **notify:** PostgreSQL now stops a channel's health check before draining its callback queue rather than after, and clears restore state as part of the close. Both bring it in line with Oracle and with the documented contract.
* **oracle:** OracleAdapter.makeSqlBindings now returns bindings as a Record<string, unknown> keyed by placeholder name rather than a positional array, and ISqlBindingsObjectReturn.bindings is widened accordingly. Callers reading that array directly must read the object.
* **oracle:** duplicate raw column names, as in SELECT a.ID, b.ID, now raise instead of yielding id and id_1. 8d1e962 introduced this deliberately but labelled itself a patch and left README:608 describing only collisions that appear after case conversion. The README and its three translations now cover both cases.
* AsyncUtils, TypeGuards, QueueManager and EventBusService are no longer exported from typeorm-procedure-kit, along with the IEventBusService, TEventBusListener, TQueueType, TMapKey and ICollectionStrategy types. None had an internal caller; consumers importing them must inline their own equivalents.

### Features

* complete the 4.0 release candidate ([ecc2b8f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/ecc2b8f10b2258ec58dcaaf43c2c2574bea0b5c9))


### Bug Fixes

* **adapters:** bind an undefined raw SQL value as NULL and log every bound placeholder ([6e92ee1](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/6e92ee1688e2a226c6265e4f88dc5553e4f9abe4))
* **adapters:** reject duplicate result columns only inside a kit call ([6a76cf8](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/6a76cf8adaa9f4547a01361ca8f2e9786527f6ec))
* **adapters:** reject raw SQL params that differ only in letter case ([e960564](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e9605645a9453348f20996da1bc18e0f2e54de85))
* **adapters:** reject spread placeholders in raw SQL ([875ae3b](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/875ae3b28f2dccc003977a378dbbb0ce6e80fcc3))
* **adapters:** throw for a raw SQL placeholder without a value, and match placeholders case-insensitively ([1013920](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/10139202358c55560237a1471bbe55136b339fc8))
* **bindings:** log each value under its own argument and read payloads by own keys ([710390e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/710390e4404d1f6963d099d0ce0bb6c312821a05))
* **bindings:** refuse a payload key inherited from a caller-defined prototype ([ceb82af](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/ceb82afd55887838ff82f8b93a4eb9b4ba961b6c))
* **bindings:** reject a Map or Set procedure payload ([f64590a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f64590a25dd4f1a0cf8739ee277c247b46a9cd00))
* **config:** keep the default for a resource limit set to undefined ([47340ec](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/47340ec4293adeb3935c94a5313a386e936da706))
* **core:** detect the error envelope past the first row and log a start that happened ([c1d4a33](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c1d4a33266a775bce8a685ff4bc22bb02e816d9a))
* **core:** read the first row as an error envelope only when its shape differs ([174a4e9](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/174a4e9b9a2e087c4e9e12a4e98839b857189ff2))
* **core:** reject an unknown database type where it is detected ([2c9bd21](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/2c9bd2184be0f463e8d053a62a7b38250865d165))
* **core:** report a row count only when the result is a rowset ([104a6b6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/104a6b6f55b7a950a01a3bb6522068965d639884))
* **core:** report facade errors by rejecting the returned promise ([42a4ba6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/42a4ba6b98b85477a47d79d4f103ec17708331a5))
* **notify,tracker:** release shutdown bookkeeping and let the key cache evict ([1915168](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/19151688ecc15cea287c133a2c136ced08eedee2))
* **notify:** bound the shutdown unsubscribe and unify the close order ([d6bac74](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d6bac745b999b04c985647ee8afc32c107bf817d))
* **notify:** floor the restore delays and surface failed shutdown tasks ([cacfbda](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/cacfbda3dea493f30c4f44901ca32d4fb64a7da5))
* **notify:** keep the 100 ms floor for retryAfterMaxDelayMs only ([c522bc4](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c522bc4d154802ece76a127c972611d3bd2bf9bf))
* **notify:** read notification payloads in the adapters and reject CQN in Thin mode ([09fa2f8](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/09fa2f86581cc9fa21beca52edaef93e7c865bc5))
* **notify:** require the connection helper and make the unsubscribe abstract ([ae935a4](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/ae935a49c6c6e2f938d8b54c7eb9b5d66cff044f))
* **notify:** treat notification payloads as data and keep restored subscriptions reachable ([80b665d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/80b665daf9d59b35531707a380bc2ab0124e69d3))
* **oracle:** accept the same scalar types as arguments and as RECORD fields ([28c381f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/28c381f58d33c3910e2968fb937660f0c8fa0e6e))
* **oracle:** bind a repeated named parameter once in raw SQL ([ad7996f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/ad7996ff9f70d4fc257f2f0a678f5bc160dc1fc2))
* **oracle:** bind raw SQL parameters by name instead of by position ([4c31ea6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/4c31ea6bab4607db7cc061dfaa93a9311feed0ac))
* **oracle:** keep surrogate pairs whole when a CLOB is read in chunks ([2515293](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/2515293260ce73f204b7c053633cc3dab9796d6f))
* **oracle:** make the BINARY serializer read BLOB as a Buffer, and match PL/SQL BOOLEAN ([1438357](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/14383575defb7869219cccb2c133faa5099bf305))
* **oracle:** make the rowset collision guard correct in thick mode ([778427e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/778427eda57283c853b40e5ec24dc9b32f82d929))
* **oracle:** reject colliding column names on the direct-query path too ([8d1e962](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/8d1e962381fbf2657879814cc3d6c34c692623aa))
* **oracle:** reject cursor column names that collide after case conversion ([890b06f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/890b06fb87f735236c346fc667c83b8c209da5d1))
* **oracle:** stop redoing what the fetch handler already did, and serialize every scalar OUT ([1de2c2c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1de2c2cd83e0980766dc96e8ed611695add78019))
* **oracle:** stop setting the global oracledb.outFormat ([39f4a32](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/39f4a328e38b1ee77524a389f83b3a173f878af5))
* **serializers:** validate serializer types once and reject duplicate PostgreSQL columns ([67f641d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/67f641d674d4ab2331071bb185ac46e1f9b718f4))


### Code Refactoring

* **core:** drop the serializer middle layer and the per-component guards ([a90ca68](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a90ca68ef51f74b7e317466a6c9ed91e2d0c7b7b))
* drop four unused utilities from the public surface ([e60910f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e60910f0187e80282f49079327640db038c74849))

## [Unreleased]

### Breaking changes

- Align result-column, SQL binding, procedure payload, and error-envelope contracts for Oracle and PostgreSQL. See the [v4 migration guide](docs/MIGRATION_V4.md) for updated serializer behavior, CQN requirements, and public type names.

### Fixes

- Keep Oracle and PostgreSQL schema introspection independent of application result naming so synchronization and migrations can read catalog columns by their database names.
- Preserve Oracle result keys and duplicate-column checks when a pooled connection reuses a statement.
- Restore Oracle Thick CQN delivery after a lost connection while preserving the original channel name.
- Close PostgreSQL pools created during an unsuccessful startup. Final shutdown retries closures that failed, including those for late replica pools.
- Release pooled connections even when query logging fails, and preserve the original error if error reporting also fails.
- Coordinate Oracle LOB cleanup with streaming reads when materialization stops at a configured limit.
- Reject XML serializer registration on Oracle drivers that lack XMLTYPE before changing the registry.
- Publish separate CommonJS TypeScript declarations and include the contributor guide linked from the README.

## [3.0.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.3.1...v3.0.0) (2026-09-14)


### ⚠ BREAKING CHANGES

* call() now resolves to a { rows, outBinds } envelope instead of an array. Custom serializer strategies receive { serializerType, value, context }. Temporal formats changed and sessionTimeZone defaults to UTC. The boolean quoting switch is replaced by identifierQuoting, and optionsCommands accepts only transaction-local PostgreSQL or restored Oracle NLS forms. Database errors are recognized only in a strict top-level envelope, and procedureObjectList is always a strict allowlist. parseInt8AsBigInt is renamed to parseInt8AsNumber and callTimeout is replaced by maxQueryExecutionTime. The misspelled ISerialzerValues and ICaseStratefyFactory aliases, TypeGuards.clone() and TypeGuards.deepEqual() were removed. @nestjs/core is no longer a peer dependency and @nestjs/common narrows to ^10.4.16 || ^11.0.16. Node.js 20 or newer is required, published ESM and CJS builds target ES2022, and source and declaration maps are excluded from the package. See docs/MIGRATION_V3.md for the full upgrade checklist.

### Features

* added get oracle version method ([8434bbe](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/8434bbe901244c7ae78090ed75994586cbef644e))
* release the v3 procedure, serializer and temporal contracts ([bb706ea](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bb706eaadd60e7f27362f02019a7461776e80213))


### Bug Fixes

* address audit findings and Oracle metadata compatibility ([d70673a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d70673a333a58468272aa42c9f45227847b977e3))
* address audit findings and Oracle metadata compatibility ([0378123](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/037812373d502163b08abbf4f71a18bd66a3da5f))
* **ci:** stop pinning the release manifest version in the release gate ([fe9c6fe](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/fe9c6fe2284c2edc149e96b64e8b219f7de459d8))
* error handling logic ([1e41d1a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1e41d1a0dd305a684b644c7c5189296c1f4eb2a9))

## [2.3.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.3.0...v2.3.1) (2026-08-13)


### Bug Fixes

* **ci:** remove the manual trigger and verified SHA input from the release workflow ([3721f12](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/3721f1254c8904434e1b4f4628e2ce8830e2f6bf))
* error handling name ([e48f1e6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e48f1e617d2b9830df4c9aa19de59552606c78b7))
* **ci:** remove release workflow steps for validating and rechecking the target commit ([55727d2](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/55727d2e321d1244c7b11946bb339367e0f184e2))

## [2.3.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.2.2...v2.3.0) (2026-06-26)


### Bug Fixes

* **ci:** create and use github app for release ([666ce63](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/666ce63b89ca0d0dc79d465267f50eedeace6d47))
* **ci:** prevent release from waiting on missing security checks ([31c8d89](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/31c8d8960cdf50d4c8e07c1545bf9e39a2462a53))
* **dependency:** change oracledb peer dependency version ([fe60dcf](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/fe60dcfc5b614f757b7dc4115cfb05d1492d06dc))
* **query-builder:** avoid forced quoting in count distinct columns ([f6ea9fc](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f6ea9fc202e216b147c83ef2b22eded8ad42d9cb))
* **security:** use sha256 for internal alias hashing ([b248b9c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/b248b9cb638d3ed881a66971d2c2cca02d2b8aad))
* **typeorm-extend:** add check for unsafe property names ([32c6258](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/32c6258e3d0f070f1b7bc817f194c4baa2795300))


### Features

* **typeorm:** support session time zones and database column paths ([feabb8d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/feabb8de7a4def945e30ae0847f9a4ad408396d2))

## [2.2.2](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.2.1...v2.2.2) (2026-06-23)


### Bug Fixes

* add generic type for isNull operator. ([#21](https://github.com/PaulBudanov/typeorm-procedure-kit/issues/21)) ([d25a97a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d25a97adbee45d591183cacf7ef1f186867e9f53))
* **ci:** audit production dependencies only ([0a8889a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/0a8889aac70d8f2f707df41105ec54eef22605f9))

## [2.2.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.2.0...v2.2.1) (2026-06-17)


### Bug Fixes

* **oracle:** add close cursor after read result set ([5b76a1a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5b76a1aafc43f48c6acb13f2b9067157d6c6e172))
* **oracle:** close result sets after cursor stream drain ([eaca2a8](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/eaca2a897de7d463d7173a720593106fdf9a3b88))
* **test:** change tests object structure ([471d2a4](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/471d2a4a637b19f22152383329165b7781d0e174))
* **typeorm/oracle:** share query method for raw sql, use for oracle object bindings instead of array, use in cursor fetch method cursor name instead of index. ([8ecde11](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/8ecde114a8b01b017892c38c7fa3fad0526a398c))

## [2.2.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.1.1...v2.2.0) (2026-06-15)


### Features

* **nest:** add lazy DataSource injection decorator ([9c36e51](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/9c36e5195a566ce8d235d7943ec9796cc070d166))

## [2.1.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.1.0...v2.1.1) (2026-06-11)


### Bug Fixes

* **case-strategy:** include custom column names in ORM naming cache ([e304cdf](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e304cdf4a09f8ac9f45ba11e96bb7f275ed8bfc4))

## [2.1.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.0.3...v2.1.0) (2026-06-04)


### Features

* **logging:** route TypeORM and query logs through ProcedureKit logger, fix(typeorm) - circular dependency fix, fix(global) - security bugs ([f4235f7](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f4235f7b7a4a89ec6ddcbbed3d1feb7086666af8))

## [2.0.3](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.0.2...v2.0.3) (2026-05-25)


### Bug Fixes

* **docs:** update README translations ([a13a6a8](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a13a6a82963acd776b5731da4b595228ed66a849))

## [2.0.2](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.0.1...v2.0.2) (2026-05-21)


### Bug Fixes

* install database driver types with package ([e9535fa](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e9535face4834c5c6186fd11176b45f32689e5bc))

## [2.0.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v2.0.0...v2.0.1) (2026-05-21)


### Bug Fixes

* warn on missing slave fallback ([014296c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/014296c2d5208594a07e2465c53ec327c30c677f))

## [2.0.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.5.0...v2.0.0) (2026-05-21)


* feat!: add execution options and strict slave routing ([3fa5322](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/3fa53225b18ceb5d02513f2a7da1d40e5fa58211))


### BREAKING CHANGES

* call() and callSqlTransaction() no longer accept an array as
the third argument. Pass an execution options object instead:

  { mode?: 'master' | 'slave', optionsCommands?: string[], queryId?: string }
* getEntityManager('slave'), call(..., { mode: 'slave' }), and
callSqlTransaction(..., { mode: 'slave' }) now throw when no slave databases are
configured instead of silently falling back to master.

- support explicit master/slave mode for procedure and SQL execution
- move setup SQL commands to executionOptions.optionsCommands
- update Nest method provider types for execution options
- document scoped/global Nest registration behavior and multi-registration limits
- expand integration coverage for procedure calls, replication routing, and SelectQueryBuilder slave reads

## [1.5.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.4.0...v1.5.0) (2026-05-19)


### Features

* **typeorm:** unify case strategy and raw result mapping ([034a18e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/034a18ea264df10f9cfe5d967b964c4a771410fc))

## [1.4.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.3.1...v1.4.0) (2026-05-18)


### Bug Fixes

* added flag tracking isNeedDynamicallyUpdatePackagesInfo for oracle. ([35b5b9b](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/35b5b9b592b31e4836ff19112cae95dc0277df12))


### Features

* **typeorm:** add typed entity metadata property maps ([c8e84dc](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c8e84dc79608cfb36ff02ca792c3368d2cd65bcc))

## [1.3.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.3.0...v1.3.1) (2026-05-14)


### Bug Fixes

* avoid optional pg-native load rejection ([db9e953](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/db9e9539630fb9de5a5c0261452a9dd4c89c537b))
* release postgres query runners correctly ([12ebc61](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/12ebc61b8d59e6e6eea11727dd808d6b03b13d53))
* restore database notification connections reliably ([84c196c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/84c196cd845b7792019905e047d9ba77c3d9b03a))

## [1.3.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.2.1...v1.3.0) (2026-05-12)


### Features

* improve db notification resilience and cjs compatibility ([#8](https://github.com/PaulBudanov/typeorm-procedure-kit/issues/8)) ([e7f59dc](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e7f59dc7bf0ca3dbe31dca1bb71d460cd7386972))

## [1.2.1](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.2.0...v1.2.1) (2026-04-30)


### Bug Fixes

* delete npm tokens ([5d6d03e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5d6d03e46eab01ee0ad7925832c59c4ade8754ff))
* delete unuses file from repo. ([b117b10](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/b117b103062e78436011124d3dd25f4ae60427c3))

## [1.2.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.1.0...v1.2.0) (2026-04-30)


### Features

* **nest:** add injectable decorators for core methods ([357bd2c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/357bd2c18bba7a330be368c3c18261d5bd7a6b18))

## [1.1.0](https://github.com/PaulBudanov/typeorm-procedure-kit/compare/v1.0.0...v1.1.0) (2026-04-30)


### Bug Fixes

* delete unuses code checker for github ([9ade782](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/9ade782002b48da0cf355962a836a2d07f099c74))
* github actions workflow, added security action and dependabot ([e7b8a99](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e7b8a990181caeea4b195b7feb1d6f03dbcc608a))
* logic with lock file ([1bb302b](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1bb302b85243ec300d8b8d115d4536956236ef79))


### Features

* added unit tests, migrate README. ([717f8b0](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/717f8b0da465f982e5ce2373ad27a31717791c16))

## 1.0.0 (2026-04-29)

### Bug Fixes

- add correct update generation metadata in decorator ExtendPrimaryGeneratedColumn ([3e3d797](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/3e3d7970ef6a926fd1daf7cd59e2ab5dec78e371))
- add awaiting promise in async method. ([231c15d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/231c15df46e70ea382b28fc0747510571a7bc1a1))
- add check to packages settings. ([e0b3381](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e0b3381a822e8276f74473a431ebc5b37e888dba))
- add comments to code, add public get method for export data source. ([1960065](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1960065ac22169e24ac1a07a1feadf5491915569))
- add default property name to finder ([aa7d38f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/aa7d38f9141b0d8d849f623e6078aec26132cfad))
- add default quoting disable ([1745806](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/17458061a3ab2f3c4de5fedf27584354e0cd1418))
- add destruct for dataSource connection object. ([f2802c6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f2802c662540386dfdfc1c35ccdbba5abef8e650))
- add entity copy push ([5d5a6f6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5d5a6f6606095647ff6eded6f5bda0cfb18a2bb5))
- add extend decorator type export to main types index ([a5ac326](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a5ac326b3a838e5e29b3ae0592a32b096e9e34f9))
- add generic type for map property. ([695bce3](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/695bce312da35f2d4361e30216d5440453756309))
- add global true ([bc6b036](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bc6b03692885ec1331f92120194fa72ce4426f3b))
- add interface implements for class ([fb5beda](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/fb5beda4352f4ffce0788aeeb524a3486d36cf0d))
- add log to datasource options. ([4134af0](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/4134af07845d2b0550bd21d49d14c676f73fbed2))
- add register shutdown handlers ([23a3632](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/23a36321260158b9e8fc687e26bfa93913fca956))
- add script "semantic-release" ([1e76de8](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1e76de8407421776b9ee53fb3ce1bec6b97cf651))
- add throw error if found target is not a function. ([cb5d77e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/cb5d77e89fd39ff2f92fa2a4dc1514476a042eab))
- add typecheck ([a082dc3](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a082dc3ab789e9b5ef1ff1594f501f746385b3b2))
- add types for overriding source after extemd ([76d1cff](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/76d1cff953b40a87cde10c4f16c7b3ff7415da75))
- add types install auto. ([4db3f8d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/4db3f8d0f8e2535c5567269c171654b6edae3366))
- add union method for generate options, fix type for this method. ([7299a4e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/7299a4eff2868a6a10036fded2a06d02687a6adf))
- added alias escape. ([dfda11e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/dfda11ef1b8d64494242098be8733c135d7bb249))
- added if for dots. ([bf024f0](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bf024f09155b7d96533509a4fa21f93881159370))
- added import "reflect-metadata"; ([40289b8](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/40289b827035c8bfa53a09de445f08c7ac11a683))
- added imports for forRootAsync ([f4ddb9c](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f4ddb9cd8a187134bd6940010168e5823c831b6b))
- added isQuotingDisabled true ([bb807ae](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bb807ae2b5c50c35c1b8ae863d116e951f6d2397))
- added logic and config for work with slaves databases. ([f05c004](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f05c004d7be98088250ed46dba6526c8668a1929))
- added mandatory quotation. ([463e83d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/463e83de92c0e6eb5c4fc87776944ecb8b8491b9))
- added override to adapter methods. ([a00bc50](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a00bc50193a3949969ad7be6c298fcd71c508bdd))
- added public comments, fix dependency, migrate from private repository to public npm lib. ([53fce83](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/53fce837e86410e066a5a580d6dd5988317141e5))
- added push metadata entity clone exist checking ([2c4a12a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/2c4a12a47fd751fda8bcb647426deac212c5994e))
- added push to array copys of array mutable values. ([5ab2e79](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5ab2e79b04456cea5a216bb14cc781086e808153))
- added tslib for build helper function. ([6ccceb5](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/6ccceb58ac260d67ace7d0b3f9cbe09a2acab4c9))
- alias escaping in driver utils ([bb51e58](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bb51e58ec6971f980d6733594d3aca92069cf939))
- ALL types in lib ([5b8932f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5b8932f474ad92f2086d91244acd9b1a6540fc60))
- change build script. ([9425428](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/9425428541d97aa11ab196083ec010e8cb83772a))
- change camel case transform algorithm, added processing for another cases ([05c804e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/05c804e36147c22de99693c7f8f8a5b22e9ebfb7))
- change circular dependency ([b45891f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/b45891ff4f9c88ceb7e97ce19967ee648f944898))
- change const name from to upper snake case ([c018174](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c01817465ae52c1c411f63ffcc0c217f86cf4157))
- change custom string utils to lodash methods. ([c307756](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c307756d5a4d9fcff69a7319cc07146ca9f60faf))
- change default js Date to DateTime from luxon. ([d4ec91f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d4ec91f7fae1c7b3d9b6176d8b4782fd1e5c975a))
- change generic type for method get repository ([e3523de](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/e3523dea8cea3da779e43bc57a784852b528a367))
- change import util to function ([bb423c2](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bb423c28d6ee24b2c62a19fd930ccbf8baa33ed0))
- change in package json nestjs path. ([b293194](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/b293194a7552e532788439062bbec750e62ab01a))
- change init data source logic, set all fields. ([0e7f014](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/0e7f0142d3dc14ce4038dd1aa219572cb22d330a))
- change lodash to lodash es ([f1ef4e0](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f1ef4e0ca97ef548579341932c126fb0535b6cef))
- change logger types and delete logic with logger debug. ([bab20cc](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bab20ccb654a538aa84359e9cf9b137d79ab77d8))
- change logic of set cqnPort for notify ([1343e77](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1343e7768a012de8465a943ab5da7a033a678f86))
- change message for bindings ([307a221](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/307a221ce556ef60e82fdcf1777334109f4d1da4))
- change method for lowercase transform. ([7a8cdb7](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/7a8cdb738a2bf8620b6532c9ff2fab958aed836c))
- change migration start logic and entity added. ([3ef7983](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/3ef7983cb6405529ac258967425c9350cd1038a6))
- change named import package json rules. ([337f9d6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/337f9d69036a6b76d9acbefdab502839114b4f98))
- change options object for get connection data. ([77edd19](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/77edd190a4a4a11cea65d433099b6c0337224844))
- change orm strategy case. ([58e40e9](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/58e40e951752b610b29bf2c8a23d1ca9f2c5ec1d))
- change package json dependency ([db51d9f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/db51d9fc82de03397e331b4bf3cb578e2b45a68a))
- change package json dependency. ([3fdac18](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/3fdac18a076ba75921270fb2ed254a8af5249c07))
- change public API types ([a9d4571](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a9d457158a980a96464611d052d3056813ee8b07))
- change reflect metadata dependency ([3b6a1be](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/3b6a1be1d42cf0f18daa21c45aed912cd38729b3))
- change require to import for pg query. ([14230b3](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/14230b3076269b0bbb46c09dc274637ed36b0c6c))
- change target logic in entity extend. ([f664078](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f6640780483d19a3131709f7bfb96caa165b7e8c))
- change target value in decorator for target register. ([5e3f92e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5e3f92e869532d8b149e261255ae6b62aa2dbc57))
- change tsconfig for esm. ([6f1164b](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/6f1164baae67efbd09fe33f88f2667554d18092f))
- change types to generic with default value unknown. ([1f560fc](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/1f560fce263943b5f986d1f9c623c803aeb40f2a))
- delete all pg-native ([df150aa](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/df150aaf2023620102ddb326bf2854daa35398f0))
- delete bind for notify callback, delete default export for main class. ([02a2c53](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/02a2c536e1fbdc0efd71292dcd38f1f1534c69ec))
- delete check for double quoutes. ([daf7684](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/daf7684c1a3e1d71434ed10f497af01b137c1d23))
- delete comment for require eslint rule. ([32dc3d9](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/32dc3d94148679542ba8bc88df7c1ff020c0dcba))
- delete console.log ([da16e6e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/da16e6ea310c862b92e00e06164c6e0e5388849a))
- delete Excessive flags for destroy data. added clean cache after promise map. ([4fb7052](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/4fb70527ff1562a984fb528eac887ad1a6be875a))
- delete execute registerFetchHandlerHook from abstract class constructor ([eced79f](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/eced79f5da4fec2bbc90041f8355523fb774ee10))
- delete log duplicate ([c853741](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c853741276971e8368273a1845d3754b130be390))
- delete pg-native from devDepend ([fef842e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/fef842efac9023d521b60a4c12647a8a92ca7958))
- delete pg-native, make require for it. ([9eb6409](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/9eb6409939c7fff92fd2ca2491a324b709c9cfef))
- dependepcy install changes. ([9b24c2d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/9b24c2d66a022bfb50988ae012fe2b02a33463a4))
- find and fixed bug with typeorm mehod context. ([73467f3](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/73467f39c8ab648f0c0bc86e3517d0d291aeb5bc))
- fix types datasource and half types entity manager. ([d5d05c6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d5d05c6a53e323e307444a1d6ae63d1c0c7345d2))
- forRootAsync types. ([af9721a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/af9721a7c9c8a8f955a128865ec407ea735fe044))
- get pg native lib from pg lib. ([d99daa3](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d99daa34caf99ebce018b731233195bea885c05f))
- handle table aliases names, delete unuses deprecated method. ([962a419](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/962a419937d5d8013c58f727526435e3df2e7813))
- lint script change, added export for typeorm core. ([70319df](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/70319dfb360d9ed172b90861e4830098e83ba105))
- make register global default flag isNeedClientNotificationInit. Can be overriding by makeNotify method settings. ([fcfc0f5](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/fcfc0f5c9829683b2f45dd0b4b5698c776bfb3d9))
- make all aliases escaped if quoting disabled. ([9513723](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/9513723a51d456679ce31b1e66c48f25acb60ec5))
- make function without arrow function for typeorm class context. ([902873e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/902873ef082cda210c5084d4d9ec2b0a96af83db))
- migrate nest.js consts ([7ce5802](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/7ce58028532b8738647ddbc3a6da8c26eec74c87))
- prefix map logic. ([8de4e39](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/8de4e3974e24ea40feaca4d10f0e0cb5c0b8d100))
- query builder clone function. ([f6500f3](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/f6500f3892172a083c5267c6895f96198e7f851f))
- recursive method for find package json ([534af99](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/534af99da20ba2906cc95cc92e36ff8e03554ca8))
- require dynamicly context. ([6b54870](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/6b548704cca1bbf7642d5914ca9e5cfadd22ed7c))
- require imports ([45a1703](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/45a1703dd2021cb48eeec17aa6490139897418ca))
- return as is ([ccb56ec](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/ccb56ec1085b7f48c2267f6be329c0b8e7769400))
- return build alias as is ([00ab7bd](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/00ab7bdb55d41a35cc47a19f2caf5c42485b3ecc))
- return serviceName ([65592d4](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/65592d46d81feaff95ab8630220bc503ebdf5b43))
- return to build scripts. ([2e2e565](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/2e2e565f4f4f0b06fa464af4971dc8e7f500c323))
- set options to replication, and in default settings object. ([4d9a657](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/4d9a65741a2c459044bb3e9642beb99a58968b2b))
- set options varaible for quoting in global. Added method for enable escaping. ([6db132e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/6db132ee90791ce9112e0e5668488007b8b34c44))
- signal logic ([c4cc961](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c4cc96137cc039f783121676bfc47a32f67e97cc))
- TRUE FLAG FOR METHOD, NOT INTERPOLATE(replacePropertyNamesForTheWholeQuery) ([a1b13ff](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a1b13ff3c390a75cd9db4927d9004b7d600c62a3))
- type for create query builder, make cast to generic type. ([7d4c403](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/7d4c4039a72b6e083a4c10c452f4702c011c464f))
- types for postgres, make packagesSettingsOptional ([a7d0bee](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a7d0beec5aba61eba84fd22b58134efa9bbe826b))
- work with metadata for extend columns and entity ([d544000](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/d544000af1202d0f04c70937ed24333f2831ef7b))

### Features

- add client initiated property to config ([5a1b98d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5a1b98dba2fecca9af5282d0618b509ee70000b4))
- add flag for enable default shutdown handlers. ([2afee52](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/2afee525e6743a0b1289add0246acce86043eafd))
- added abstract classes, factorys, utilities classes. ([b515b5e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/b515b5e8f235e617bbe7d3faf8b97ad3fa180021))
- added const folder ([7de3544](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/7de3544229380eaf99ba100af20acf1e5cf38617))
- added destroy components logic ([08cf75a](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/08cf75a37da6d3dc484ce1aca30def8193c775b8))
- added extend decorators for typeorm, extend metadata columns and entity. ([5a1657d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/5a1657db1473ed63658e4b352e4e59e99f7253a4))
- added extends and override for current target or parent target. ([80b4b3d](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/80b4b3dfb165abbff156750c4e8e620dbedf4f54))
- added merge helper utils ([2db4fb6](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/2db4fb67803a6715889a6c8537312d247e32ea71))
- added nest js implementation, fix types. ([cfbe60e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/cfbe60e86c7b5dda2504258fa8ae6111af889bff))
- added public methods getEntityManager and rekeaseEntityManager ([c31c11e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/c31c11e9f3e241d16b4966f089a54437fa753ab0))
- added setting variable listenEventName variable for custom pg notify name ([bc8837e](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/bc8837e4721499404724e9fdce59c2dbbd2849e9))
- added typeorm fork ([37fb510](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/37fb510f1332381b5d767e11413bc4406a2283f6))
- make connection single to only master for notification for perfomance, ([a28384b](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/a28384bf08cb156805044f92c445592b839e9965))
- refactor typeorm lib types in entity , tree ,errors and relations. ([18d7711](https://github.com/PaulBudanov/typeorm-procedure-kit/commit/18d7711d880f0d766d8b73332bfabcda49a7ace2))
