import { ConnectionIsNotSetError } from '../../error/ConnectionIsNotSetError.js';
import { DriverPackageNotInstalledError } from '../../error/DriverPackageNotInstalledError.js';
import { TypeORMError } from '../../error/TypeORMError.js';
import { PlatformTools } from '../../platform/PlatformTools.js';
import { RdbmsSchemaBuilder } from '../../schema-builder/RdbmsSchemaBuilder.js';
import { ApplyValueTransformers } from '../../util/ApplyValueTransformers.js';
import { DateUtils } from '../../util/DateUtils.js';
import { InstanceChecker } from '../../util/InstanceChecker.js';
import { replaceNamedParameters } from '../../util/NamedParameterUtils.js';
import { OrmUtils } from '../../util/OrmUtils.js';
import { VersionUtils } from '../../util/VersionUtils.js';
import { DriverUtils } from '../DriverUtils.js';
import { normalizeSessionTimeZone } from '../SessionTimeZone.js';

import { PostgresQueryRunner } from './PostgresQueryRunner.js';
import { PostgresTypeOverrides } from './PostgresTypeOverrides.js';

import type { ObjectLiteral } from '../../common/ObjectLiteral.js';
import type { DataSource } from '../../data-source/DataSource.js';
import type { ColumnMetadata } from '../../metadata/ColumnMetadata.js';
import type { EntityMetadata } from '../../metadata/EntityMetadata.js';
import type { QueryRunner } from '../../query-runner/QueryRunner.js';
import type { Table } from '../../schema-builder/table/Table.js';
import type { TableColumn } from '../../schema-builder/table/TableColumn.js';
import type { TableForeignKey } from '../../schema-builder/table/TableForeignKey.js';
import type { View } from '../../schema-builder/view/View.js';
import type { Driver } from '../Driver.js';
import type { ColumnType } from '../types/ColumnTypes.js';
import type { CteCapabilities } from '../types/CteCapabilities.js';
import type { DataTypeDefaults } from '../types/DataTypeDefaults.js';
import type { MappedColumnTypes } from '../types/MappedColumnTypes.js';
import type { ReplicationMode } from '../types/ReplicationMode.js';
import type { UpsertType } from '../types/UpsertType.js';
import type { PostgresConnectionCredentialsOptions } from './PostgresConnectionCredentialsOptions.js';
import type { PostgresConnectionOptions } from './PostgresConnectionOptions.js';
import type { CustomTypesConfig, FieldDef, Pool, PoolClient } from 'pg';
import type pg from 'pg';

interface IMutableCustomTypesConfig extends CustomTypesConfig {
  setTypeParser(oid: number, parseFn: (value: string) => unknown): void;
}

interface IPostgresTypeRegistry {
  builtins: {
    INT4: number;
    INT8: number;
  };
  getTypeParser(oid: number): (value: string) => unknown;
}

function hasMutableTypeParsers(
  value: unknown
): value is IMutableCustomTypesConfig {
  return (
    typeof value === 'object' &&
    value !== null &&
    'setTypeParser' in value &&
    typeof value.setTypeParser === 'function'
  );
}

function isPostgresTypeRegistry(
  value: unknown
): value is IPostgresTypeRegistry {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('builtins' in value) ||
    typeof value.builtins !== 'object' ||
    value.builtins === null ||
    !('getTypeParser' in value) ||
    typeof value.getTypeParser !== 'function'
  )
    return false;

  return (
    'INT4' in value.builtins &&
    typeof value.builtins.INT4 === 'number' &&
    'INT8' in value.builtins &&
    typeof value.builtins.INT8 === 'number'
  );
}

const POSTGRES_INT8_ARRAY_OID = 1016;
const POSTGRES_INT4_ARRAY_OID = 1007;

/**
 * Organizes communication with PostgreSQL DBMS.
 */
export class PostgresDriver implements Driver {
  // -------------------------------------------------------------------------
  // Public Properties
  // -------------------------------------------------------------------------

  /**
   * Connection used by driver.
   */
  public connection!: DataSource;

  /**
   * Postgres underlying library.
   */
  public postgres!: typeof pg;

  /**
   * Pool for master database.
   */
  public master: Pool | undefined;

  /**
   * Pool for slave databases.
   * Used in replication.
   */
  public slaves: Array<Pool> = [];

  /**
   * We store all created query runners because we need to release them.
   */
  public connectedQueryRunners: Array<QueryRunner> = [];

  // -------------------------------------------------------------------------
  // Public Implemented Properties
  // -------------------------------------------------------------------------

  /**
   * Connection options.
   */
  public options!: PostgresConnectionOptions;

  /** Validated session time zone applied through the connection startup packet. */
  public readonly sessionTimeZone?: string;

  private readonly failedBootstrapPools: Array<Pool> = [];

  /** Includes probes that are still closing their pools after a failed startup. */
  private bootstrapOperations = 0;

  /** Completion of every replica probe, including cleanup after a failed startup. */
  private replicaBootstrapCompletion?: Promise<void>;

  private typeOverrides?: CustomTypesConfig;
  private resultRowTransformer?: (
    rows: Array<unknown>,
    fields: Array<FieldDef>
  ) => Array<unknown>;

  /**
   * Version of Postgres. Requires a SQL query to the DB, so it is set on the first
   * connection attempt.
   */
  public version?: string;

  /**
   * Database name used to perform all write queries.
   */
  public database?: string;

  /**
   * Schema name used to perform all write queries.
   */
  public schema?: string;

  /**
   * Schema that's used internally by Postgres for object resolution.
   *
   * Because we never set this we have to track it in separately from the `schema` so
   * we know when we have to specify the full schema or not.
   *
   * In most cases this will be `public`.
   */
  public searchSchema?: string;

  /**
   * Indicates if replication is enabled.
   */
  public isReplicated = false;

  /**
   * Indicates if tree tables are supported by this driver.
   */
  public treeSupport = true;

  /**
   * Represent transaction support by this driver
   */
  public transactionSupport = 'nested' as const;

  /**
   * Gets list of supported column data types by a driver.
   *
   * @see https://www.postgresql.org/docs/current/datatype.html
   */
  public supportedDataTypes: Array<ColumnType> = [
    'int',
    'int2',
    'int4',
    'int8',
    'smallint',
    'integer',
    'bigint',
    'decimal',
    'numeric',
    'real',
    'float',
    'float4',
    'float8',
    'double precision',
    'money',
    'character varying',
    'varchar',
    'character',
    'char',
    'text',
    'citext',
    'hstore',
    'bytea',
    'bit',
    'varbit',
    'bit varying',
    'timetz',
    'timestamptz',
    'timestamp',
    'timestamp without time zone',
    'timestamp with time zone',
    'date',
    'time',
    'time without time zone',
    'time with time zone',
    'interval',
    'bool',
    'boolean',
    'enum',
    'point',
    'line',
    'lseg',
    'box',
    'path',
    'polygon',
    'circle',
    'cidr',
    'inet',
    'macaddr',
    'macaddr8',
    'tsvector',
    'tsquery',
    'uuid',
    'xml',
    'json',
    'jsonb',
    'jsonpath',
    'int4range',
    'int8range',
    'numrange',
    'tsrange',
    'tstzrange',
    'daterange',
    'int4multirange',
    'int8multirange',
    'nummultirange',
    'tsmultirange',
    'tstzmultirange',
    'datemultirange',
    'geometry',
    'geography',
    'cube',
    'ltree',
    'vector',
    'halfvec',
  ];

  /**
   * Returns type of upsert supported by driver if any
   */
  public supportedUpsertTypes: Array<UpsertType> = ['on-conflict-do-update'];

  /**
   * Gets list of spatial column data types.
   */
  public spatialTypes: Array<ColumnType> = ['geometry', 'geography'];

  /**
   * Gets list of column data types that support length by a driver.
   */
  public withLengthColumnTypes: Array<ColumnType> = [
    'character varying',
    'varchar',
    'character',
    'char',
    'bit',
    'varbit',
    'bit varying',
    'vector',
    'halfvec',
  ];

  /**
   * Gets list of column data types that support precision by a driver.
   */
  public withPrecisionColumnTypes: Array<ColumnType> = [
    'numeric',
    'decimal',
    'interval',
    'time without time zone',
    'time with time zone',
    'timestamp without time zone',
    'timestamp with time zone',
  ];

  /**
   * Gets list of column data types that support scale by a driver.
   */
  public withScaleColumnTypes: Array<ColumnType> = ['numeric', 'decimal'];

  /**
   * Orm has special columns and we need to know what database column types should be for those types.
   * Column types are driver dependant.
   */
  public mappedDataTypes: MappedColumnTypes = {
    createDate: 'timestamp',
    createDateDefault: 'now()',
    updateDate: 'timestamp',
    updateDateDefault: 'now()',
    deleteDate: 'timestamp',
    deleteDateNullable: true,
    version: 'int4',
    treeLevel: 'int4',
    migrationId: 'int4',
    migrationName: 'varchar',
    migrationTimestamp: 'int8',
    cacheId: 'int4',
    cacheIdentifier: 'varchar',
    cacheTime: 'int8',
    cacheDuration: 'int4',
    cacheQuery: 'text',
    cacheResult: 'text',
    metadataType: 'varchar',
    metadataDatabase: 'varchar',
    metadataSchema: 'varchar',
    metadataTable: 'varchar',
    metadataName: 'varchar',
    metadataValue: 'text',
  };

  /**
   * The prefix used for the parameters
   */
  public parametersPrefix = '$';

  /**
   * Default values of length, precision and scale depends on column data type.
   * Used in the cases when length/precision/scale is not specified by user.
   */
  public dataTypeDefaults: DataTypeDefaults = {
    character: { length: 1 },
    bit: { length: 1 },
    interval: { precision: 6 },
    'time without time zone': { precision: 6 },
    'time with time zone': { precision: 6 },
    'timestamp without time zone': { precision: 6 },
    'timestamp with time zone': { precision: 6 },
  };

  /**
   * Max length allowed by Postgres for aliases.
   * @see https://www.postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-IDENTIFIERS
   */
  public maxAliasLength = 63;

  public isGeneratedColumnsSupported = false;

  public cteCapabilities: CteCapabilities = {
    enabled: true,
    writable: true,
    requiresRecursiveHint: true,
    materializedHint: true,
  };

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  public constructor(connection?: DataSource) {
    if (!connection) {
      return;
    }

    this.connection = connection;
    this.options = connection.options as PostgresConnectionOptions;
    this.isReplicated = this.options.replication ? true : false;
    this.sessionTimeZone = normalizeSessionTimeZone(
      this.options.sessionTimeZone
    );
    // load postgres package
    this.loadDependencies();

    this.database =
      DriverUtils.buildDriverOptions<PostgresConnectionCredentialsOptions>(
        this.options.replication
          ? this.options.replication.master
          : this.options
      ).database;
    this.schema = DriverUtils.buildDriverOptions(this.options).schema;
  }

  // -------------------------------------------------------------------------
  // Public Implemented Methods
  // -------------------------------------------------------------------------

  /**
   * Indicates that startup probes or failed pool closures still need this driver.
   * @internal
   */
  public get hasPendingBootstrapCleanup(): boolean {
    return this.bootstrapOperations > 0 || this.failedBootstrapPools.length > 0;
  }

  /**
   * Connects to PostgreSQL and rolls back resources and metadata if startup fails.
   */
  public async connect(): Promise<void> {
    if (this.bootstrapOperations > 0)
      throw new TypeORMError(
        'PostgreSQL startup or cleanup is still in progress'
      );

    this.bootstrapOperations++;
    try {
      if (this.failedBootstrapPools.length > 0) await this.disconnect();
      await this.bootstrapConnection();
    } finally {
      this.bootstrapOperations--;
    }
  }

  /**
   * Waits for outstanding replica probes and retries any remaining pool closure once.
   * Probes retain the configured PostgreSQL connection timeout behavior.
   * @throws The cleanup error or an aggregate if retrying multiple pools fails.
   * @internal
   */
  public async finishFailedBootstrapCleanup(): Promise<void> {
    if (this.replicaBootstrapCompletion) await this.replicaBootstrapCompletion;
    if (this.failedBootstrapPools.length > 0) await this.disconnect();
  }

  /** Initializes the configured pools, retaining ownership until startup succeeds. */
  private async bootstrapConnection(): Promise<void> {
    const previousMetadata = {
      version: this.version,
      database: this.database,
      searchSchema: this.searchSchema,
    };
    const readyPools: Array<Pool> = [];
    const cleanupErrors: Array<unknown> = [];
    let hasBootstrapFailed = false;
    let master: Pool | undefined;

    try {
      const { replication } = this.options;
      let slaves: Array<Pool> = [];
      if (replication) {
        const probes = replication.slaves.map(async (slave): Promise<Pool> => {
          this.bootstrapOperations++;
          try {
            const pool = await this.createPool(this.options, slave);
            // A late success still owns a pool even though Promise.all rejected.
            if (hasBootstrapFailed) {
              const errors = await this.closeBootstrapPools([pool]);
              if (errors.length > 0) {
                this.connection.logger.log(
                  'warn',
                  'Failed to close a PostgreSQL replica pool after failed startup. The pool was retained for cleanup.'
                );
              }
            } else {
              readyPools.push(pool);
            }
            return pool;
          } catch (error: unknown) {
            if (hasBootstrapFailed && error instanceof AggregateError) {
              this.connection.logger.log(
                'warn',
                'A PostgreSQL replica probe reported additional cleanup errors after failed startup.'
              );
            }
            throw error;
          } finally {
            this.bootstrapOperations--;
          }
        });
        this.replicaBootstrapCompletion = Promise.allSettled(probes).then(
          () => undefined
        );
        slaves = await Promise.all(probes);
      }

      master = await this.createPool(
        this.options,
        replication?.master ?? this.options
      );
      this.master = master;
      if (!this.version || !this.database || !this.searchSchema) {
        await this.loadConnectionMetadata(cleanupErrors);
      }
      if (!this.schema) this.schema = this.searchSchema;
      this.slaves = slaves;
    } catch (error: unknown) {
      hasBootstrapFailed = true;
      if (master) {
        this.master = undefined;
        // Attempt the replicas before draining the pool used by the bootstrap runner.
        readyPools.push(master);
      }
      Object.assign(this, previousMetadata);
      cleanupErrors.push(...(await this.closeBootstrapPools(readyPools)));
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          [error, ...cleanupErrors],
          'PostgreSQL connection initialization and cleanup failed',
          { cause: error }
        );
      }
      throw error;
    }
  }

  /** Loads missing bootstrap metadata and releases the reader even if a query fails. */
  private async loadConnectionMetadata(
    cleanupErrors: Array<unknown>
  ): Promise<void> {
    const queryRunner = this.createQueryRunner('master');
    let metadataFailure: { error: unknown } | undefined;
    try {
      if (!this.version) {
        this.version = await queryRunner.getVersion();
      }

      if (!this.database) {
        this.database = await queryRunner.getCurrentDatabase();
      }

      if (!this.searchSchema) {
        this.searchSchema = await queryRunner.getCurrentSchema();
      }
    } catch (error: unknown) {
      metadataFailure = { error };
    }

    try {
      await queryRunner.release();
    } catch (error: unknown) {
      // A PostgreSQL runner marks itself released before returning its client.
      // If that callback throws, a later disconnect must not retry a released runner.
      const index = this.connectedQueryRunners.indexOf(queryRunner);
      if (queryRunner.isReleased && index !== -1) {
        this.connectedQueryRunners.splice(index, 1);
      }
      if (!metadataFailure) throw error;
      cleanupErrors.push(error);
    }
    if (metadataFailure) throw metadataFailure.error;
  }

  public configureResultHandling(
    typeOverrides: CustomTypesConfig,
    rowTransformer: (
      rows: Array<unknown>,
      fields: Array<FieldDef>
    ) => Array<unknown>
  ): void {
    this.typeOverrides = typeOverrides;
    this.resultRowTransformer = rowTransformer;
  }

  /** Applies parseInt8 to this driver's pools without mutating pg globals. */
  private configureInt8Parsing(parseInt8: boolean | undefined): void {
    if (parseInt8 !== true) return;

    if (this.typeOverrides && !hasMutableTypeParsers(this.typeOverrides))
      throw new TypeORMError(
        'Configured PostgreSQL type overrides do not support setTypeParser'
      );

    const typeRegistry: unknown = this.postgres.types;
    if (!isPostgresTypeRegistry(typeRegistry))
      throw new TypeORMError(
        'PostgreSQL driver does not expose the expected type parser registry'
      );

    const typeOverrides =
      this.typeOverrides ?? new PostgresTypeOverrides(typeRegistry);
    typeOverrides.setTypeParser(
      typeRegistry.builtins.INT8,
      typeRegistry.getTypeParser(typeRegistry.builtins.INT4)
    );
    typeOverrides.setTypeParser(
      POSTGRES_INT8_ARRAY_OID,
      typeRegistry.getTypeParser(POSTGRES_INT4_ARRAY_OID)
    );
    this.typeOverrides = typeOverrides;
  }

  public transformResultRows(
    rows: Array<unknown>,
    fields: Array<FieldDef>
  ): Array<unknown> {
    return this.resultRowTransformer?.(rows, fields) ?? rows;
  }

  /**
   * Makes any action after connection (e.g. create extensions in Postgres driver).
   */
  public async afterConnect(): Promise<void> {
    const extensionsMetadata = await this.checkMetadataForExtensions();
    const [connection, release] = await this.obtainMasterConnection();

    const installExtensions =
      this.options.installExtensions === undefined ||
      this.options.installExtensions;
    if (installExtensions && extensionsMetadata.hasExtensions) {
      await this.enableExtensions(extensionsMetadata, connection);
    }

    this.isGeneratedColumnsSupported = VersionUtils.isGreaterOrEqual(
      this.version,
      '12.0'
    );

    await release();
  }

  protected async enableExtensions(
    extensionsMetadata: unknown,
    connection: pg.PoolClient
  ): Promise<void> {
    const { logger } = this.connection;

    const metadata = extensionsMetadata as {
      hasUuidColumns: boolean;
      hasCitextColumns: boolean;
      hasHstoreColumns: boolean;
      hasCubeColumns: boolean;
      hasGeometryColumns: boolean;
      hasLtreeColumns: boolean;
      hasVectorColumns: boolean;
      hasExclusionConstraints: boolean;
    };

    const {
      hasUuidColumns,
      hasCitextColumns,
      hasHstoreColumns,
      hasCubeColumns,
      hasGeometryColumns,
      hasLtreeColumns,
      hasVectorColumns,
      hasExclusionConstraints,
    } = metadata;

    if (hasUuidColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "${
            this.options.uuidExtension || 'uuid-ossp'
          }"`
        );
      } catch (_) {
        logger.log(
          'warn',
          `At least one of the entities has uuid column, but the '${
            this.options.uuidExtension || 'uuid-ossp'
          }' extension cannot be installed automatically. Please install it manually using superuser rights, or select another uuid extension.`
        );
      }
    if (hasCitextColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "citext"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has citext column, but the 'citext' extension cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
    if (hasHstoreColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "hstore"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has hstore column, but the 'hstore' extension cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
    if (hasGeometryColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "postgis"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has a geometry column, but the 'postgis' extension cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
    if (hasCubeColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "cube"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has a cube column, but the 'cube' extension cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
    if (hasLtreeColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "ltree"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has a ltree column, but the 'ltree' extension cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
    if (hasVectorColumns)
      try {
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "vector"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has a vector column, but the 'vector' extension (pgvector) cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
    if (hasExclusionConstraints)
      try {
        // The btree_gist extension provides operator support in PostgreSQL exclusion constraints
        await this.executeQuery(
          connection,
          `CREATE EXTENSION IF NOT EXISTS "btree_gist"`
        );
      } catch (_) {
        logger.log(
          'warn',
          "At least one of the entities has an exclusion constraint, but the 'btree_gist' extension cannot be installed automatically. Please install it manually using superuser rights"
        );
      }
  }

  protected async checkMetadataForExtensions(): Promise<{
    hasUuidColumns: boolean;
    hasCitextColumns: boolean;
    hasHstoreColumns: boolean;
    hasCubeColumns: boolean;
    hasGeometryColumns: boolean;
    hasLtreeColumns: boolean;
    hasVectorColumns: boolean;
    hasExclusionConstraints: boolean;
    hasExtensions: boolean;
  }> {
    const hasUuidColumns = this.connection.entityMetadatas.some((metadata) => {
      return (
        metadata.generatedColumns.filter(
          (column) => column.generationStrategy === 'uuid'
        ).length > 0
      );
    });
    const hasCitextColumns = this.connection.entityMetadatas.some(
      (metadata) => {
        return (
          metadata.columns.filter((column) => column.type === 'citext').length >
          0
        );
      }
    );
    const hasHstoreColumns = this.connection.entityMetadatas.some(
      (metadata) => {
        return (
          metadata.columns.filter((column) => column.type === 'hstore').length >
          0
        );
      }
    );
    const hasCubeColumns = this.connection.entityMetadatas.some((metadata) => {
      return (
        metadata.columns.filter((column) => column.type === 'cube').length > 0
      );
    });
    const hasGeometryColumns = this.connection.entityMetadatas.some(
      (metadata) => {
        return (
          metadata.columns.filter((column) =>
            this.spatialTypes.includes(column.type)
          ).length > 0
        );
      }
    );
    const hasLtreeColumns = this.connection.entityMetadatas.some((metadata) => {
      return (
        metadata.columns.filter((column) => column.type === 'ltree').length > 0
      );
    });
    const hasVectorColumns = this.connection.entityMetadatas.some(
      (metadata) => {
        return metadata.columns.some(
          (column) => column.type === 'vector' || column.type === 'halfvec'
        );
      }
    );
    const hasExclusionConstraints = this.connection.entityMetadatas.some(
      (metadata) => {
        return metadata.exclusions.length > 0;
      }
    );

    return {
      hasUuidColumns,
      hasCitextColumns,
      hasHstoreColumns,
      hasCubeColumns,
      hasGeometryColumns,
      hasLtreeColumns,
      hasVectorColumns,
      hasExclusionConstraints,
      hasExtensions:
        hasUuidColumns ||
        hasCitextColumns ||
        hasHstoreColumns ||
        hasGeometryColumns ||
        hasCubeColumns ||
        hasLtreeColumns ||
        hasVectorColumns ||
        hasExclusionConstraints,
    };
  }

  /**
   * Closes the active pools and retries any pool left by a failed bootstrap.
   */
  public async disconnect(): Promise<void> {
    const master = this.master;
    const slaves = [...this.slaves];
    if (
      !master &&
      slaves.length === 0 &&
      this.failedBootstrapPools.length === 0
    ) {
      throw new ConnectionIsNotSetError('postgres');
    }

    const errors: Array<unknown> = [];
    if (master) {
      try {
        await this.closePool(master);
        if (this.master === master) this.master = undefined;
      } catch (error: unknown) {
        errors.push(error);
      }
    }

    const failedSlaves: Array<Pool> = [];
    for (const slave of slaves) {
      try {
        await this.closePool(slave);
      } catch (error: unknown) {
        errors.push(error);
        failedSlaves.push(slave);
      }
    }
    this.slaves = failedSlaves;
    errors.push(
      ...(await this.closeBootstrapPools(this.failedBootstrapPools.splice(0)))
    );

    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, 'Failed to close PostgreSQL pools', {
        cause: errors[0],
      });
    }
  }

  /**
   * Creates a schema builder used to build and sync a schema.
   */
  public createSchemaBuilder(): RdbmsSchemaBuilder {
    return new RdbmsSchemaBuilder(this.connection);
  }

  /**
   * Creates a query runner used to execute database queries.
   */
  public createQueryRunner(mode: ReplicationMode): QueryRunner {
    return new PostgresQueryRunner(this, mode);
  }

  /**
   * Prepares given value to a value to be persisted, based on its column type and metadata.
   */
  public preparePersistentValue(
    value: unknown,
    columnMetadata: ColumnMetadata
  ): unknown {
    if (columnMetadata.transformer)
      value = ApplyValueTransformers.transformTo(
        columnMetadata.transformer,
        value
      );

    if (value === null || value === undefined) return value;

    if (columnMetadata.type === Boolean) {
      return value === true ? 1 : 0;
    } else if (columnMetadata.type === 'date') {
      return DateUtils.mixedDateToDateString(value as string | Date, {
        utc: columnMetadata.utc,
      });
    } else if (columnMetadata.type === 'time') {
      return DateUtils.mixedDateToTimeString(value);
    } else if (
      columnMetadata.type === Date ||
      columnMetadata.type === 'timestamp' ||
      columnMetadata.type === 'timestamp with time zone' ||
      columnMetadata.type === 'timestamp without time zone'
    ) {
      return DateUtils.mixedDateToDate(value as string | Date);
    } else if (
      ['json', 'jsonb', ...this.spatialTypes].includes(columnMetadata.type)
    ) {
      return JSON.stringify(value);
    } else if (
      columnMetadata.type === 'vector' ||
      columnMetadata.type === 'halfvec'
    ) {
      if (Array.isArray(value)) {
        return `[${value.join(',')}]`;
      } else {
        return value;
      }
    } else if (columnMetadata.type === 'hstore') {
      if (typeof value === 'string') {
        return value;
      } else {
        // https://www.postgresql.org/docs/9.0/hstore.html
        const quoteString = (value: unknown): string => {
          // If a string to be quoted is `null` or `undefined`, we return a literal unquoted NULL.
          // This way, NULL values can be stored in the hstore object.
          if (value === null || typeof value === 'undefined') {
            return 'NULL';
          }
          // Convert non-null values to string since HStore only stores strings anyway.
          // To include a double quote or a backslash in a key or value, escape it with a backslash.
          return `"${`${value}`.replace(/(?=["\\])/g, '\\')}"`;
        };
        const recordValue = value as Record<string, unknown>;
        return Object.keys(recordValue)
          .map((key) => quoteString(key) + '=>' + quoteString(recordValue[key]))
          .join(',');
      }
    } else if (columnMetadata.type === 'simple-array') {
      return DateUtils.simpleArrayToString(value);
    } else if (columnMetadata.type === 'simple-json') {
      return DateUtils.simpleJsonToString(value);
    } else if (columnMetadata.type === 'cube') {
      if (columnMetadata.isArray) {
        return `{${(value as Array<Array<number>>)
          .map((cube: Array<number>) => `"(${cube.join(',')})"`)
          .join(',')}}`;
      }
      return `(${(value as Array<number>).join(',')})`;
    } else if (columnMetadata.type === 'ltree') {
      return String(value)
        .split('.')
        .filter(Boolean)
        .join('.')
        .replace(/[\s]+/g, '_');
    } else if (
      (columnMetadata.type === 'enum' ||
        columnMetadata.type === 'simple-enum') &&
      !columnMetadata.isArray
    ) {
      return '' + value;
    }

    return value;
  }

  /**
   * Prepares given value to a value to be persisted, based on its column type or metadata.
   */
  public prepareHydratedValue(
    value: unknown,
    columnMetadata: ColumnMetadata
  ): unknown {
    if (value === null || value === undefined)
      return columnMetadata.transformer
        ? ApplyValueTransformers.transformFrom(
            columnMetadata.transformer,
            value
          )
        : value;

    if (columnMetadata.type === Boolean) {
      value = value ? true : false;
    } else if (
      (columnMetadata.type as string) === 'datetime' ||
      columnMetadata.type === Date ||
      columnMetadata.type === 'timestamp' ||
      columnMetadata.type === 'timestamp with time zone' ||
      columnMetadata.type === 'timestamp without time zone'
    ) {
      value = DateUtils.normalizeHydratedDate(value as string | Date);
    } else if (columnMetadata.type === 'date') {
      value = DateUtils.mixedDateToDateString(value as string | Date, {
        utc: columnMetadata.utc,
      });
    } else if (columnMetadata.type === 'time') {
      value = DateUtils.mixedTimeToString(value);
    } else if (
      columnMetadata.type === 'vector' ||
      columnMetadata.type === 'halfvec'
    ) {
      if (
        typeof value === 'string' &&
        value.startsWith('[') &&
        value.endsWith(']')
      ) {
        if (value === '[]') return [];
        return value.slice(1, -1).split(',').map(Number);
      }
    } else if (columnMetadata.type === 'hstore') {
      if (columnMetadata.hstoreType === 'object') {
        const unescapeString = (str: string): string =>
          str.replace(/\\./g, (m: string) => m[1]!);
        const regexp =
          /"([^"\\]*(?:\\.[^"\\]*)*)"=>(?:(NULL)|"([^"\\]*(?:\\.[^"\\]*)*)")(?:,|$)/g;
        const object: ObjectLiteral = {};
        `${value}`.replace(regexp, (_, key, nullValue, stringValue) => {
          const stringValueSafe = (stringValue as string) ?? '';
          object[unescapeString(key as string)] = nullValue
            ? null
            : unescapeString(stringValueSafe);
          return '';
        });
        value = object;
      }
    } else if (columnMetadata.type === 'simple-array') {
      value = DateUtils.stringToSimpleArray(value);
    } else if (columnMetadata.type === 'simple-json') {
      value = DateUtils.stringToSimpleJson(value);
    } else if (columnMetadata.type === 'cube') {
      value = String(value).replace(/[()\s]+/g, ''); // remove whitespace
      if (columnMetadata.isArray) {
        /**
         * Strips these groups from `{"1,2,3","",NULL}`:
         * 1. ["1,2,3", undefined]  <- cube of arity 3
         * 2. ["", undefined]         <- cube of arity 0
         * 3. [undefined, "NULL"]     <- NULL
         */
        const regexp = /(?:"((?:[\d\s.,])*)")|(?:(NULL))/g;
        const unparsedArrayString = value as string;

        value = [];
        let cube: RegExpExecArray | null;
        // Iterate through all regexp matches for cubes/null in array
        while ((cube = regexp.exec(unparsedArrayString)) !== null) {
          if (cube[1] !== undefined) {
            (value as Array<Array<number>>).push(
              cube[1].split(',').filter(Boolean).map(Number)
            );
          } else {
            (value as Array<Array<number>>).push(
              undefined as unknown as Array<number>
            );
          }
        }
      } else {
        value = (value as string).split(',').filter(Boolean).map(Number);
      }
    } else if (
      columnMetadata.type === 'enum' ||
      columnMetadata.type === 'simple-enum'
    ) {
      if (columnMetadata.isArray) {
        if (value === '{}') return [];

        // manually convert enum array to array of values (pg does not support, see https://github.com/brianc/node-pg-types/issues/56)
        value = (value as string)
          .slice(1, -1)
          .split(',')
          .map((val) => {
            // replace double quotes from the beginning and from the end
            if (val.startsWith(`"`) && val.endsWith(`"`))
              val = val.slice(1, -1);
            // replace escaped backslash and double quotes
            return val.replace(/\\(\\|")/g, '$1');
          });

        // convert to number if that exists in possible enum options
        value = (value as Array<string>).map((val: string) => {
          return !isNaN(+val) && columnMetadata.enum!.includes(parseInt(val))
            ? parseInt(val)
            : val;
        });
      } else {
        // convert to number if that exists in possible enum options
        value =
          !isNaN(+(value as string)) &&
          columnMetadata.enum!.includes(parseInt(value as string))
            ? parseInt(value as string)
            : value;
      }
    } else if (columnMetadata.type === Number) {
      // convert to number if number
      value = !isNaN(+(value as string)) ? parseInt(value as string) : value;
    }

    if (columnMetadata.transformer)
      value = ApplyValueTransformers.transformFrom(
        columnMetadata.transformer,
        value
      );
    return value;
  }

  /**
   * Replaces parameters in the given sql with special escaping character
   * and an array of parameter names to be passed to a query.
   */
  public escapeQueryWithParameters(
    sql: string,
    parameters: ObjectLiteral,
    nativeParameters: ObjectLiteral
  ): [string, Array<unknown>] {
    const escapedParameters: Array<unknown> = Object.keys(nativeParameters).map(
      (key) => nativeParameters[key]
    );
    if (!parameters || !Object.keys(parameters).length)
      return [sql, escapedParameters];

    const parameterIndexMap = new Map<string, number>();
    sql = replaceNamedParameters(sql, ({ full, isArray, key }): string => {
      if (!Object.prototype.hasOwnProperty.call(parameters, key)) {
        return full;
      }

      if (parameterIndexMap.has(key)) {
        return this.parametersPrefix + parameterIndexMap.get(key);
      }

      const value: unknown = parameters[key];

      if (isArray) {
        return (value as Array<unknown>)
          .map((v: unknown) => {
            escapedParameters.push(v);
            return this.createParameter(key, escapedParameters.length - 1);
          })
          .join(', ');
      }

      if (typeof value === 'function') {
        return (value as () => string)();
      }

      escapedParameters.push(value);
      parameterIndexMap.set(key, escapedParameters.length);
      return this.createParameter(key, escapedParameters.length - 1);
    }); // todo: make replace only in value statements, otherwise problems
    return [sql, escapedParameters];
  }

  /**
   * Escapes a column name.
   */
  public escape(columnName: string): string {
    if (
      Array.from(columnName).some((char) => {
        const code = char.charCodeAt(0);
        return code <= 31 || code === 127;
      })
    ) {
      throw new TypeORMError(
        'SQL identifiers cannot contain control characters.'
      );
    }
    return '"' + columnName.replace(/"/g, '""') + '"';
  }

  /**
   * Build full table name with schema name and table name.
   * E.g. myDB.mySchema.myTable
   */
  public buildTableName(tableName: string, schema?: string): string {
    const tablePath = [tableName];

    if (schema) {
      tablePath.unshift(schema);
    }

    return tablePath.join('.');
  }

  /**
   * Parse a target table name or other types and return a normalized table definition.
   */
  public parseTableName(
    target: EntityMetadata | Table | View | TableForeignKey | string
  ): { database?: string; schema?: string; tableName: string } {
    const driverDatabase = this.database;
    const driverSchema = this.schema;

    if (InstanceChecker.isTable(target) || InstanceChecker.isView(target)) {
      const parsed = this.parseTableName(target.name);

      return {
        database: target.database || parsed.database || driverDatabase,
        schema: target.schema || parsed.schema || driverSchema,
        tableName: parsed.tableName,
      };
    }

    if (InstanceChecker.isTableForeignKey(target)) {
      const parsed = this.parseTableName(target.referencedTableName);

      return {
        database:
          target.referencedDatabase || parsed.database || driverDatabase,
        schema: target.referencedSchema || parsed.schema || driverSchema,
        tableName: parsed.tableName,
      };
    }

    if (InstanceChecker.isEntityMetadata(target)) {
      // EntityMetadata tableName is never a path

      return {
        database: target.database || driverDatabase,
        schema: target.schema || driverSchema,
        tableName: target.tableName,
      };
    }

    const parts = target.split('.');

    return {
      database: driverDatabase,
      schema: (parts.length > 1 ? parts[0] : undefined) || driverSchema,
      tableName: parts.length > 1 ? parts[1]! : parts[0]!,
    };
  }

  /**
   * Creates a database type from a given column metadata.
   */
  public normalizeType(column: {
    type?: ColumnType;
    length?: number | string;
    precision?: number | null;
    scale?: number;
    isArray?: boolean;
  }): string {
    if (
      column.type === Number ||
      column.type === 'int' ||
      column.type === 'int4'
    ) {
      return 'integer';
    } else if (column.type === String || column.type === 'varchar') {
      return 'character varying';
    } else if (column.type === Date || column.type === 'timestamp') {
      return 'timestamp without time zone';
    } else if (column.type === 'timestamptz') {
      return 'timestamp with time zone';
    } else if (column.type === 'time') {
      return 'time without time zone';
    } else if (column.type === 'timetz') {
      return 'time with time zone';
    } else if (column.type === Boolean || column.type === 'bool') {
      return 'boolean';
    } else if (column.type === 'simple-array') {
      return 'text';
    } else if (column.type === 'simple-json') {
      return 'text';
    } else if (column.type === 'simple-enum') {
      return 'enum';
    } else if (column.type === 'int2') {
      return 'smallint';
    } else if (column.type === 'int8') {
      return 'bigint';
    } else if (column.type === 'decimal') {
      return 'numeric';
    } else if (column.type === 'float8' || column.type === 'float') {
      return 'double precision';
    } else if (column.type === 'float4') {
      return 'real';
    } else if (column.type === 'char') {
      return 'character';
    } else if (column.type === 'varbit') {
      return 'bit varying';
    } else {
      return (column.type as string) || '';
    }
  }

  /**
   * Normalizes "default" value of the column.
   */
  public normalizeDefault(columnMetadata: ColumnMetadata): string | undefined {
    const defaultValue = columnMetadata.default;

    if (defaultValue === null || defaultValue === undefined) {
      return undefined;
    }

    if (columnMetadata.isArray && Array.isArray(defaultValue)) {
      return `'{${defaultValue.map((val) => String(val)).join(',')}}'`;
    }

    if (
      (columnMetadata.type === 'enum' ||
        columnMetadata.type === 'simple-enum' ||
        typeof defaultValue === 'number' ||
        typeof defaultValue === 'string') &&
      defaultValue !== undefined
    ) {
      return `'${defaultValue}'`;
    }

    if (typeof defaultValue === 'boolean') {
      return defaultValue ? 'true' : 'false';
    }

    if (typeof defaultValue === 'function') {
      const value = defaultValue() as unknown;

      return this.normalizeDatetime(value) as string | undefined;
    }

    if (typeof defaultValue === 'object') {
      return `'${JSON.stringify(defaultValue)}'`;
    }

    return defaultValue !== undefined ? String(defaultValue) : undefined;
  }

  /**
   * Compares "default" value of the column.
   * Postgres sorts json values before it is saved, so in that case a deep comparison has to be performed to see if has changed.
   */
  private defaultEqual(
    columnMetadata: ColumnMetadata,
    tableColumn: TableColumn
  ): boolean {
    if (
      ['json', 'jsonb'].includes(columnMetadata.type as string) &&
      !['function', 'undefined'].includes(typeof columnMetadata.default)
    ) {
      const tableColumnDefault =
        typeof tableColumn.default === 'string'
          ? (JSON.parse(
              tableColumn.default.substring(1, tableColumn.default.length - 1)
            ) as unknown)
          : tableColumn.default;

      return OrmUtils.deepCompare(columnMetadata.default, tableColumnDefault);
    }

    const columnDefault = this.lowerDefaultValueIfNecessary(
      this.normalizeDefault(columnMetadata)
    );
    return columnDefault === tableColumn.default;
  }

  /**
   * Normalizes "isUnique" value of the column.
   */
  public normalizeIsUnique(column: ColumnMetadata): boolean {
    return column.entityMetadata.uniques.some(
      (uq) => uq.columns.length === 1 && uq.columns[0] === column
    );
  }

  /**
   * Returns default column lengths, which is required on column creation.
   */
  public getColumnLength(column: ColumnMetadata): string {
    return column.length ? column.length.toString() : '';
  }

  /**
   * Creates column type definition including length, precision and scale
   */
  public createFullType(column: TableColumn): string {
    let type = column.type;

    if (column.length) {
      type += '(' + column.length + ')';
    } else if (
      column.precision !== null &&
      column.precision !== undefined &&
      column.scale !== null &&
      column.scale !== undefined
    ) {
      type += '(' + column.precision + ',' + column.scale + ')';
    } else if (column.precision !== null && column.precision !== undefined) {
      type += '(' + column.precision + ')';
    }

    if (column.type === 'time without time zone') {
      type =
        'TIME' +
        (column.precision !== null && column.precision !== undefined
          ? '(' + column.precision + ')'
          : '');
    } else if (column.type === 'time with time zone') {
      type =
        'TIME' +
        (column.precision !== null && column.precision !== undefined
          ? '(' + column.precision + ')'
          : '') +
        ' WITH TIME ZONE';
    } else if (column.type === 'timestamp without time zone') {
      type =
        'TIMESTAMP' +
        (column.precision !== null && column.precision !== undefined
          ? '(' + column.precision + ')'
          : '');
    } else if (column.type === 'timestamp with time zone') {
      type =
        'TIMESTAMP' +
        (column.precision !== null && column.precision !== undefined
          ? '(' + column.precision + ')'
          : '') +
        ' WITH TIME ZONE';
    } else if (this.spatialTypes.includes(column.type as ColumnType)) {
      if (column.spatialFeatureType != null && column.srid != null) {
        type = `${column.type}(${column.spatialFeatureType},${column.srid})`;
      } else if (column.spatialFeatureType != null) {
        type = `${column.type}(${column.spatialFeatureType})`;
      } else {
        type = column.type;
      }
    } else if (column.type === 'vector' || column.type === 'halfvec') {
      type = column.type + (column.length ? '(' + column.length + ')' : '');
    }

    if (column.isArray) type += ' array';

    return type;
  }

  /**
   * Obtains a new database connection to a master server.
   * Used for replication.
   * If replication is not setup then returns default connection's database connection.
   */
  public async obtainMasterConnection(): Promise<[PoolClient, () => void]> {
    if (!this.master) {
      throw new TypeORMError('Driver not Connected');
    }

    return new Promise<[PoolClient, () => void]>((resolve, reject) => {
      this.master!.connect(
        (
          err: Error | undefined,
          client: PoolClient | undefined,
          done: (release?: PoolClient['release']) => void
        ) => {
          if (err || !client) {
            reject(err);
          } else {
            resolve([client, done]);
          }
        }
      );
    });
  }

  /**
   * Obtains a new database connection to a slave server.
   * Used for replication.
   * If replication is not setup then returns master (default) connection's database connection.
   */
  public async obtainSlaveConnection(): Promise<[PoolClient, () => void]> {
    if (!this.slaves.length) {
      return this.obtainMasterConnection();
    }

    const random = Math.floor(Math.random() * this.slaves.length);
    const slavePool = this.slaves[random];

    if (!slavePool) {
      throw new TypeORMError('Slave connection not available');
    }

    return new Promise<[PoolClient, () => void]>((resolve, reject) => {
      slavePool.connect(
        (
          err: Error | undefined,
          client: PoolClient | undefined,
          done: (release?: PoolClient['release']) => void
        ) => {
          if (err || !client) {
            reject(err);
          } else {
            resolve([client, done]);
          }
        }
      );
    });
  }

  /**
   * Creates generated map of values generated or returned by database after INSERT query.
   *
   * todo: slow. optimize Object.keys(), OrmUtils.mergeDeep and column.createValueMap parts
   */
  public createGeneratedMap(
    metadata: EntityMetadata,
    insertResult: ObjectLiteral
  ): ObjectLiteral | undefined {
    if (!insertResult) return undefined;

    return Object.keys(insertResult).reduce<ObjectLiteral>((map, key) => {
      const column = metadata.findColumnWithDatabaseName(key);
      if (column) {
        OrmUtils.mergeDeep(map, column.createValueMap(insertResult[key]));
        // OrmUtils.mergeDeep(map, column.createValueMap(this.prepareHydratedValue(insertResult[key], column))); // TODO: probably should be like there, but fails on enums, fix later
      }
      return map;
    }, {});
  }

  public findChangedColumns(
    tableColumns: Array<TableColumn>,
    columnMetadatas: Array<ColumnMetadata>
  ): Array<ColumnMetadata> {
    return columnMetadatas.filter((columnMetadata) => {
      const tableColumn = tableColumns.find(
        (c) => c.name === columnMetadata.databaseName
      );
      if (!tableColumn) return false; // we don't need new columns, we only need exist and changed

      const isColumnChanged =
        tableColumn.name !== columnMetadata.databaseName ||
        tableColumn.type !== this.normalizeType(columnMetadata) ||
        tableColumn.length !== columnMetadata.length ||
        tableColumn.isArray !== columnMetadata.isArray ||
        tableColumn.precision !== columnMetadata.precision ||
        (columnMetadata.scale !== undefined &&
          tableColumn.scale !== columnMetadata.scale) ||
        tableColumn.comment !== this.escapeComment(columnMetadata.comment) ||
        (!tableColumn.isGenerated &&
          !this.defaultEqual(columnMetadata, tableColumn)) || // we included check for generated here, because generated columns already can have default values
        tableColumn.isPrimary !== columnMetadata.isPrimary ||
        tableColumn.isNullable !== columnMetadata.isNullable ||
        tableColumn.isUnique !== this.normalizeIsUnique(columnMetadata) ||
        tableColumn.enumName !== columnMetadata.enumName ||
        (tableColumn.enum &&
          columnMetadata.enum &&
          !OrmUtils.isArraysEqual(
            tableColumn.enum,
            columnMetadata.enum.map((val) => val + '')
          )) || // enums in postgres are always strings
        tableColumn.isGenerated !== columnMetadata.isGenerated ||
        (tableColumn.spatialFeatureType || '').toLowerCase() !==
          (columnMetadata.spatialFeatureType || '').toLowerCase() ||
        tableColumn.srid !== columnMetadata.srid ||
        tableColumn.generatedType !== columnMetadata.generatedType ||
        (tableColumn.asExpression || '').trim() !==
          (columnMetadata.asExpression || '').trim() ||
        tableColumn.collation !== columnMetadata.collation;
      return isColumnChanged;
    });
  }

  private lowerDefaultValueIfNecessary(
    value: string | undefined
  ): string | undefined {
    // Postgres saves function calls in default value as lowercase #2733
    if (!value) {
      return value;
    }
    return value
      .split(`'`)
      .map((v, i) => {
        return i % 2 === 1 ? v : v.toLowerCase();
      })
      .join(`'`);
  }

  /**
   * Returns true if driver supports RETURNING / OUTPUT statement.
   */
  public isReturningSqlSupported(): boolean {
    return true;
  }

  /**
   * Returns true if driver supports uuid values generation on its own.
   */
  public isUUIDGenerationSupported(): boolean {
    return true;
  }

  /**
   * Returns true if driver supports fulltext indices.
   */
  public isFullTextColumnTypeSupported(): boolean {
    return false;
  }

  public get uuidGenerator(): string {
    return this.options.uuidExtension === 'pgcrypto'
      ? 'gen_random_uuid()'
      : 'uuid_generate_v4()';
  }

  /**
   * Creates an escaped parameter.
   */
  public createParameter(_parameterName: string, index: number): string {
    return this.parametersPrefix + (index + 1);
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  /**
   * If driver dependency is not given explicitly, then try to load it via "require".
   */
  protected loadDependencies(): void {
    try {
      const postgres = (this.options.driver ??
        PlatformTools.load('pg')) as typeof pg;
      this.postgres = postgres;
      if (this.options.nativeDriver && this.postgres.native)
        this.postgres = this.postgres.native;
    } catch {
      // todo: better error for browser env
      throw new DriverPackageNotInstalledError('Postgres', 'pg');
    }
  }

  /**
   * Creates a pool and owns its cleanup until the initial connection probe passes.
   */
  protected async createPool(
    options: PostgresConnectionOptions,
    credentials: PostgresConnectionCredentialsOptions
  ): Promise<pg.Pool> {
    const { logger } = this.connection;
    credentials = Object.assign({}, credentials);
    this.configureInt8Parsing(options.parseInt8);

    // build connection options for the driver
    // See: https://github.com/brianc/node-postgres/tree/master/packages/pg-pool#create
    const connectionOptions = Object.assign(
      {},
      {
        connectionString: credentials.url,
        host: credentials.host,
        user: credentials.username,
        password: credentials.password,
        database: credentials.database,
        port: credentials.port,
        ssl: credentials.ssl,
        connectionTimeoutMillis: options.connectTimeoutMS,
        statement_timeout: options.statement_timeout,
        application_name:
          options.applicationName ?? credentials.applicationName,
        options: `-c timezone=${this.sessionTimeZone}`,
        types: this.typeOverrides,
        max: options.poolSize,
      }
    );

    // create a connection pool
    const pool = new this.postgres.Pool(connectionOptions as pg.PoolConfig);

    const poolErrorHandler =
      options.poolErrorHandler ||
      ((error: unknown): void => {
        logger.log('warn', `Postgres pool raised an error. ${error}`);
      });

    /*
          Attaching an error handler to pool errors is essential, as, otherwise, errors raised will go unhandled and
          cause the hosting app to crash.
         */
    try {
      pool.on('error', poolErrorHandler);
      await this.probePool(pool, options.logNotifications);
    } catch (error: unknown) {
      const cleanupErrors = await this.closeBootstrapPools([pool]);
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          [error, ...cleanupErrors],
          'PostgreSQL pool probe and cleanup failed',
          { cause: error }
        );
      }
      throw error;
    }
    return pool;
  }

  /** Checks out a client, installs optional listeners and returns it to the pool. */
  private probePool(pool: Pool, logNotifications?: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      pool.connect((error, client, release) => {
        if (error || !client) {
          reject(error);
          return;
        }

        try {
          if (logNotifications) {
            client.on('notice', (msg: unknown) => {
              const message = msg as Record<string, unknown>;
              if (message) this.connection.logger.log('info', message.message);
            });
            client.on('notification', (msg: unknown) => {
              const message = msg as Record<string, unknown>;
              if (message)
                this.connection.logger.log(
                  'info',
                  `Received NOTIFY on channel ${message.channel}: ${message.payload}.`
                );
            });
          }
        } catch (setupError: unknown) {
          try {
            release(true);
          } catch (releaseError: unknown) {
            reject(
              new AggregateError(
                [setupError, releaseError],
                'PostgreSQL pool client setup and release failed',
                { cause: setupError }
              )
            );
            return;
          }
          reject(setupError);
          return;
        }

        try {
          release();
          resolve();
        } catch (releaseError: unknown) {
          reject(releaseError);
        }
      });
    });
  }

  /** Drains startup pools in order and keeps failed closures out of query routing. */
  private async closeBootstrapPools(
    pools: ReadonlyArray<Pool>
  ): Promise<Array<unknown>> {
    const errors: Array<unknown> = [];
    this.bootstrapOperations++;
    try {
      for (const pool of pools) {
        try {
          await this.endPool(pool);
        } catch (error: unknown) {
          this.failedBootstrapPools.push(pool);
          errors.push(error);
        }
      }
    } finally {
      this.bootstrapOperations--;
    }
    return errors;
  }

  /**
   * Closes connection pool.
   */
  protected async closePool(pool: pg.Pool): Promise<void> {
    while (this.connectedQueryRunners.length) {
      await this.connectedQueryRunners[0]!.release();
    }

    await this.endPool(pool);
  }

  /** Drains the clients of one pool after its borrowers have released them. */
  private async endPool(pool: Pool): Promise<void> {
    return new Promise<void>((ok, fail) => {
      const end = pool.end as
        | ((callback?: (err?: Error) => void) => void)
        | undefined;
      if (end) {
        end.call(pool, (err?: Error) => {
          if (err) {
            fail(err);
          } else {
            ok();
          }
        });
      } else {
        ok();
      }
    });
  }

  /**
   * Executes given query.
   */
  protected executeQuery(
    connection: pg.PoolClient,
    query: string
  ): Promise<pg.QueryResult> {
    this.connection.logger.logQuery(query);

    return new Promise((ok, fail) => {
      connection.query(
        query,
        (err: Error | undefined, result: pg.QueryResult) => {
          if (err) {
            fail(err);
          } else {
            ok(result);
          }
        }
      );
    });
  }

  /**
   * If parameter is a datetime function, e.g. "CURRENT_TIMESTAMP", normalizes it.
   * Otherwise returns original input.
   */
  protected normalizeDatetime(value: unknown): unknown {
    if (typeof value !== 'string') {
      return value;
    }
    // check if input is datetime function
    const upperCaseValue = value.toUpperCase();
    const isDatetimeFunction =
      upperCaseValue.includes('CURRENT_TIMESTAMP') ||
      upperCaseValue.includes('CURRENT_DATE') ||
      upperCaseValue.includes('CURRENT_TIME') ||
      upperCaseValue.includes('LOCALTIMESTAMP') ||
      upperCaseValue.includes('LOCALTIME');

    if (isDatetimeFunction) {
      // extract precision, e.g. "(3)"
      const precision = /\(\d+\)/.exec(value);

      if (upperCaseValue.includes('CURRENT_TIMESTAMP')) {
        return precision
          ? `('now'::text)::timestamp${precision[0]} with time zone`
          : 'now()';
      } else if (upperCaseValue === 'CURRENT_DATE') {
        return "('now'::text)::date";
      } else if (upperCaseValue.includes('CURRENT_TIME')) {
        return precision
          ? `('now'::text)::time${precision[0]} with time zone`
          : "('now'::text)::time with time zone";
      } else if (upperCaseValue.includes('LOCALTIMESTAMP')) {
        return precision
          ? `('now'::text)::timestamp${precision[0]} without time zone`
          : "('now'::text)::timestamp without time zone";
      } else if (upperCaseValue.includes('LOCALTIME')) {
        return precision
          ? `('now'::text)::time${precision[0]} without time zone`
          : "('now'::text)::time without time zone";
      }
    }

    return value;
  }

  /**
   * Escapes a given comment.
   */
  protected escapeComment(comment?: string): string | undefined {
    if (!comment) return comment;

    // eslint-disable-next-line no-control-regex
    comment = comment.replace(/\u0000/g, ''); // Null bytes aren't allowed in comments

    return comment;
  }
}
