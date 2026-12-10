import { CaseStrategyFactory } from '../case-strategy/case-strategy-factory.js';
import { DataSource } from '../typeorm/data-source/DataSource.js';
import { PostgresDriver } from '../typeorm/driver/postgres/PostgresDriver.js';
import { ProcedureKitLogger } from '../typeorm/logger/ProcedureKitLogger.js';
import {
  assertValidQueryTimeoutMs,
  normalizeQueryTimeoutMs,
} from '../utils/query-timeout.js';
import { resolveResourceLimits } from '../utils/resource-limits.js';
import { safeStringify } from '../utils/safe-stringify.js';
import { ServerError } from '../utils/server-error.js';

import type { OracleConnectionOptions } from '../typeorm/driver/oracle/OracleConnectionOptions.js';
import type { PostgresConnectionOptions } from '../typeorm/driver/postgres/PostgresConnectionOptions.js';
import type { DataSourceOptions } from '../typeorm/index.js';
import type {
  IRegisteredFetchHandlerOptions,
  TAdapterUtilsClassTypes,
} from '../types/adapter.types.js';
import type { IModuleLoggerConfig } from '../types/base.types.js';
import type {
  IDatabaseCredentials,
  IEntityOptions,
  IMigrationOptions,
  IResourceLimits,
  TDbConfig,
  TOracleDbConfig,
  TPostgresDbConfig,
} from '../types/config.types.js';
import type { ILoggerModule } from '../types/logger.types.js';
import type { ICaseStrategyFactory } from '../types/strategy.types.js';

/**
 * Identity function that accepts a list only when it names every member of `TDbConfig['type']`.
 *
 * `const TList extends ReadonlyArray<...>` proves each entry is a real database type; the
 * `Record<Exclude<...>, never>` intersection proves the opposite direction, demanding a property
 * named after any member the list forgot. Without the second half a new vendor would compile here
 * and only the error message would be wrong.
 */
const listAllDatabaseTypes = <
  const TList extends ReadonlyArray<TDbConfig['type']>,
>(
  list: TList & Record<Exclude<TDbConfig['type'], TList[number]>, never>
): TList => list;

/** Every database type the vendor switches below handle, in the order they branch. */
const SUPPORTED_DATABASE_TYPES = listAllDatabaseTypes(['postgres', 'oracle']);

export class DatabaseInitializerBase {
  private static readonly BINDING_LOG_MODES = new Set([
    'metadata-only',
    'redact-by-name',
    'unsafe-values',
  ]);
  public readonly caseSettings: ICaseStrategyFactory;
  private appDataSourceInstance: DataSource | null = null;
  private databaseAdapterInstance: TAdapterUtilsClassTypes | null = null;
  private readonly logger: ILoggerModule;
  private readonly resourceLimits: Readonly<IResourceLimits>;
  public constructor(
    public readonly dbConfig: TDbConfig,
    private readonly loggerConfig: IModuleLoggerConfig,
    private readonly entity?: IEntityOptions,
    private readonly migration?: IMigrationOptions
  ) {
    this.logger = loggerConfig.module;
    if (
      loggerConfig.bindingLogMode !== undefined &&
      !DatabaseInitializerBase.BINDING_LOG_MODES.has(
        loggerConfig.bindingLogMode
      )
    ) {
      throw new RangeError(
        'logger.bindingLogMode must be metadata-only, redact-by-name, or unsafe-values'
      );
    }
    assertValidQueryTimeoutMs(this.dbConfig.queryTimeoutMs);
    if (
      !Number.isSafeInteger(this.dbConfig.poolSize) ||
      this.dbConfig.poolSize <= 0
    ) {
      throw new RangeError('poolSize must be a positive safe integer');
    }
    this.resourceLimits = resolveResourceLimits(this.dbConfig.resourceLimits);
    this.caseSettings = CaseStrategyFactory.caseStrategyFactory(
      this.dbConfig.outKeyTransformCase
    );
  }

  public get appDataSource(): DataSource {
    if (!this.appDataSourceInstance)
      throw new ServerError('DataSource is not initialized');
    return this.appDataSourceInstance;
  }

  public get databaseAdapter(): TAdapterUtilsClassTypes {
    if (!this.databaseAdapterInstance)
      throw new ServerError('Database adapter is not initialized');
    return this.databaseAdapterInstance;
  }

  public get isDataSourceInitialized(): boolean {
    return this.appDataSourceInstance?.isInitialized ?? false;
  }

  public get resolvedResourceLimits(): Readonly<IResourceLimits> {
    return this.resourceLimits;
  }

  /**
   * Drops resources that were already closed by an initialization rollback.
   * Preserves the PostgreSQL driver and its unused adapter while startup pools
   * still need cleanup, so a retry cannot bypass that driver's guard. After
   * notification shutdown, a later initialization must build a fresh adapter.
   */
  public resetAfterFailedInitialization(): void {
    if (this.isDataSourceInitialized) {
      throw new ServerError(
        'Cannot reset DatabaseInitializerBase while DataSource is initialized'
      );
    }
    const driver = this.appDataSourceInstance?.driver;
    if (driver instanceof PostgresDriver && driver.hasPendingBootstrapCleanup)
      return;

    this.appDataSourceInstance = null;
    this.databaseAdapterInstance = null;
  }

  /**
   * Finishes PostgreSQL startup cleanup after initialization rejected and the kit is shutting down.
   * @throws An error if a remaining PostgreSQL startup pool cannot be closed.
   */
  public async finishFailedBootstrapCleanup(): Promise<void> {
    const driver = this.appDataSourceInstance?.driver;
    if (driver instanceof PostgresDriver && driver.hasPendingBootstrapCleanup)
      await driver.finishFailedBootstrapCleanup();
  }

  /**
   * Initializes the data source with the provided configuration
   * and runs the database migrations if they are available and synchronization is needed
   * @returns {Promise<void>} - promise that resolves when the data source is initialized
   * @throws {Error} - error that occurs during the initialization process
   */
  public async initDatabaseModule(): Promise<void> {
    try {
      await this.initDataSource();
      if (!this.appDataSource.isInitialized)
        await this.appDataSource.initialize();
      if (
        this.migration &&
        Array.isArray(this.migration.migrationPath) &&
        this.migration.migrationPath.length > 0
      ) {
        this.logger.log('Showing migrations...');
        await this.appDataSource.showMigrations();
        if (this.migration.isNeedMigrationStart) {
          this.logger.log('Running migrations...');
          await this.appDataSource.runMigrations();
        } else this.logger.log('Migrations skipped');
      }
      // this.initExecuteTypeormWithoutDoubleQuotes();
      this.logger.log('DataSource is initialized');
    } catch (error) {
      this.logger.error(
        `Database module initialization error: ${(error as Error).message}`
      );
      throw error;
    }
  }

  /**
   * Creates the TypeORM DataSource and the matching database adapter.
   *
   * The method is idempotent: if both objects already exist, it returns without
   * rebuilding them. Adapter fetch hooks are registered immediately after the
   * adapter is created so native query results use the configured serializers
   * and output-key casing.
   *
   * @throws {ServerError} - If the configured database type is not supported.
   */
  private async initDataSource(): Promise<void> {
    if (this.appDataSourceInstance && this.databaseAdapterInstance) return;

    const options: DataSourceOptions = {
      ...(await this.configFactory()),
      synchronize: this.entity?.isNeedEntitySync,
      logger: new ProcedureKitLogger(
        this.logger,
        this.loggerConfig.typeormLogLevels,
        this.loggerConfig.bindingLogMode
      ),
      poolSize: this.dbConfig.poolSize,
      maxQueryExecutionTime: this.dbConfig.maxQueryExecutionTime,
      namingStrategy: this.caseSettings.strategy,
      isolateWhereStatements: true,
      invalidWhereValuesBehavior: {
        null: 'sql-null',
        undefined: 'throw',
      },
      identifierQuoting: this.dbConfig.identifierQuoting ?? 'disabled',
      migrations:
        this.migration?.migrationPath &&
        Array.isArray(this.migration.migrationPath)
          ? this.migration.migrationPath
          : [],
      entities:
        this.entity?.entityPath && Array.isArray(this.entity.entityPath)
          ? this.entity.entityPath
          : [],
    } as const;

    this.appDataSourceInstance = new DataSource(options);
    this.databaseAdapterInstance = await this.databaseAdapterFactory();
    this.databaseAdapterInstance.registerFetchHandlerHook();
  }

  private async configFactory(): Promise<
    PostgresConnectionOptions | OracleConnectionOptions
  > {
    switch (this.dbConfig.type) {
      case 'postgres': {
        const pg = (await import('pg')).default;
        return {
          ...this.getPostgresOptions(this.dbConfig, undefined, pg),
          replication: {
            master: this.getPostgresOptions(
              this.dbConfig,
              this.dbConfig.master,
              pg
            ),
            slaves:
              this.dbConfig.slaves?.map((slave) =>
                this.getPostgresOptions(
                  this.dbConfig as TPostgresDbConfig,
                  slave,
                  pg
                )
              ) ?? [],
          },
        };
      }
      case 'oracle': {
        const oracledb = (await import('oracledb')).default;
        return {
          ...this.getOracleOptions(this.dbConfig, undefined, oracledb),
          replication: {
            master: this.getOracleOptions(
              this.dbConfig,
              this.dbConfig.master,
              oracledb
            ),
            slaves:
              this.dbConfig.slaves?.map((slave) =>
                this.getOracleOptions(
                  this.dbConfig as TOracleDbConfig,
                  slave,
                  oracledb
                )
              ) ?? [],
          },
        };
      }
      default:
        return DatabaseInitializerBase.rejectUnsupportedDatabaseType(
          this.dbConfig
        );
    }
  }

  /**
   * Creates a database adapter for the given database type.
   * The adapter is responsible for serializing and deserializing data
   * from the database.
   * @returns {TAdapterUtilsClassTypes} - the database adapter
   */
  private async databaseAdapterFactory(): Promise<TAdapterUtilsClassTypes> {
    const fetchHandlerOptions: IRegisteredFetchHandlerOptions = {
      isNeedRegisterDefaultSerializers:
        this.dbConfig.isNeedRegisterDefaultSerializers ?? false,
      caseStrategy: this.caseSettings.strategy,
      resourceLimits: this.resourceLimits,
    };
    switch (this.dbConfig.type) {
      case 'postgres': {
        const { PostgresAdapter } =
          await import('../adapters/postgres/postgres-adapter.js');
        return new PostgresAdapter(
          this.appDataSource,
          this.logger,
          fetchHandlerOptions,
          this.dbConfig.packagesSettings?.listenEventName
        );
      }
      case 'oracle': {
        const { OracleAdapter } =
          await import('../adapters/oracle/oracle-adapter.js');
        return new OracleAdapter(
          this.appDataSource,
          this.logger,
          fetchHandlerOptions
        );
      }
      default:
        return DatabaseInitializerBase.rejectUnsupportedDatabaseType(
          this.dbConfig
        );
    }
  }

  /**
   * Reports a `dbConfig.type` value that no vendor branch handles.
   *
   * The parameter is typed `never`, so adding a third database type to
   * `TDbConfig` without extending every vendor `switch` fails to compile here.
   * At runtime the same call guards JavaScript consumers, who can reach these
   * branches with a typo'd or externally supplied `type`.
   *
   * @param config - The configuration left unhandled by every vendor branch.
   * @throws {ServerError} - Always.
   */
  private static rejectUnsupportedDatabaseType(config: never): never {
    const { type } = config as { type: unknown };
    throw new ServerError(
      `Unknown database type! Received ${safeStringify(type)}, supported types are ${SUPPORTED_DATABASE_TYPES.join(', ')}.`
    );
  }

  /**
   * Returns the options for the Postgres data source connection.
   * These options are used to configure the data source connection.
   * @returns {PostgresConnectionOptions} - the options for the Postgres data source connection
   * @private
   */
  private getPostgresOptions(
    config: TPostgresDbConfig,
    credentials: IDatabaseCredentials | undefined,
    driver: PostgresConnectionOptions['driver']
  ): PostgresConnectionOptions {
    const queryTimeoutMs = normalizeQueryTimeoutMs(config.queryTimeoutMs);
    const defaultObject: PostgresConnectionOptions = {
      type: 'postgres',
      driver,
      parseInt8: config.parseInt8AsNumber,
      installExtensions: true,
      uuidExtension: 'uuid-ossp',
      applicationName: config.appName,
      sessionTimeZone: config.sessionTimeZone,
      ...(queryTimeoutMs !== undefined
        ? { statement_timeout: queryTimeoutMs }
        : {}),
    };
    if (!credentials) return defaultObject;
    return {
      ...defaultObject,
      database: credentials.database,
      username: credentials.username,
      password: credentials.password,
      host: credentials.host,
      port: credentials.port,
    };
  }

  /**
   * Returns the options for the Oracle data source connection.
   * These options are used to configure the data source connection.
   * @returns {OracleConnectionOptions} - the options for the Oracle data source connection
   * @private
   */
  private getOracleOptions(
    config: TOracleDbConfig,
    credentials: IDatabaseCredentials | undefined,
    driver: OracleConnectionOptions['driver']
  ): OracleConnectionOptions {
    const queryTimeoutMs = normalizeQueryTimeoutMs(config.queryTimeoutMs);
    const thickMode: OracleConnectionOptions['thickMode'] = config.libraryPath
      ? { libDir: config.libraryPath }
      : undefined;
    const defaultObject: OracleConnectionOptions = {
      type: 'oracle',
      driver,
      serviceName: config.master.database,
      thickMode,
      sessionTimeZone: config.sessionTimeZone,
      ...(queryTimeoutMs !== undefined ? { queryTimeoutMs } : {}),
    };
    if (!credentials) return defaultObject;
    return {
      ...defaultObject,
      database: credentials.database,
      username: credentials.username,
      password: credentials.password,
      host: credentials.host,
      port: credentials.port,
      serviceName: credentials.database,
    };
  }
}
