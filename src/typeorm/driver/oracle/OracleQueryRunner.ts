import { AsyncResource } from 'node:async_hooks';
import { Transform } from 'stream';

import { normalizeQueryTimeoutMs } from '../../../utils/query-timeout.js';
import { QueryFailedError } from '../../error/QueryFailedError.js';
import { QueryRunnerAlreadyReleasedError } from '../../error/QueryRunnerAlreadyReleasedError.js';
import { TransactionNotStartedError } from '../../error/TransactionNotStartedError.js';
import { TypeORMError } from '../../error/TypeORMError.js';
import { BaseQueryRunner } from '../../query-runner/BaseQueryRunner.js';
import { QueryResult } from '../../query-runner/QueryResult.js';
import { Table } from '../../schema-builder/table/Table.js';
import { TableCheck } from '../../schema-builder/table/TableCheck.js';
import { TableColumn } from '../../schema-builder/table/TableColumn.js';
import { TableForeignKey } from '../../schema-builder/table/TableForeignKey.js';
import { TableIndex } from '../../schema-builder/table/TableIndex.js';
import { TableUnique } from '../../schema-builder/table/TableUnique.js';
import { View } from '../../schema-builder/view/View.js';
import { Broadcaster } from '../../subscriber/Broadcaster.js';
import { BroadcasterResult } from '../../subscriber/BroadcasterResult.js';
import { InstanceChecker } from '../../util/InstanceChecker.js';
import { OrmUtils } from '../../util/OrmUtils.js';
import { Query } from '../Query.js';
import { MetadataTableType } from '../types/MetadataTableType.js';

import type { ObjectLiteral } from '../../common/ObjectLiteral.js';
import type { DataSource } from '../../data-source/DataSource.js';
import type { SelectQueryBuilder } from '../../query-builder/SelectQueryBuilder.js';
import type { QueryRunner } from '../../query-runner/QueryRunner.js';
import type { TableExclusion } from '../../schema-builder/table/TableExclusion.js';
import type { ColumnType } from '../types/ColumnTypes.js';
import type { IsolationLevel } from '../types/IsolationLevel.js';
import type { ReplicationMode } from '../types/ReplicationMode.js';
import type { OracleDriver } from './OracleDriver.js';
import type oracledb from 'oracledb';
import type { Readable } from 'stream';

type OracleQueryParameters = Array<unknown> | oracledb.BindParameters;

/**
 * Runs queries on a single oracle database connection.
 */
export class OracleQueryRunner extends BaseQueryRunner implements QueryRunner {
  // -------------------------------------------------------------------------
  // Public Implemented Properties
  // -------------------------------------------------------------------------

  /**
   * Database driver used by connection.
   */
  public override get driver(): OracleDriver {
    return this.connection.driver as unknown as OracleDriver;
  }

  // -------------------------------------------------------------------------
  // Protected Properties
  // -------------------------------------------------------------------------

  /**
   * Promise used to obtain a database connection for a first time.
   */
  protected databaseConnectionPromise: Promise<oracledb.Connection> | null =
    null;

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  public constructor(driver: OracleDriver, mode: ReplicationMode) {
    super();
    this.connection = driver.connection;
    this.broadcaster = new Broadcaster(this);
    this.mode = mode;
  }

  // -------------------------------------------------------------------------
  // Private Helper Methods
  // -------------------------------------------------------------------------

  private buildCatalogTableConditions(
    tables: Array<{ owner?: string; tableName: string }>,
    ownerColumn: string,
    tableColumn: string
  ): { condition: string; parameters: Array<unknown> } {
    const parameters: Array<unknown> = [];
    const condition = tables
      .map(({ owner, tableName }) => {
        if (owner) {
          const ownerParam = this.driver.createParameter(
            'owner',
            parameters.length
          );
          parameters.push(owner);
          const tableParam = this.driver.createParameter(
            'table',
            parameters.length
          );
          parameters.push(tableName);
          return `(${ownerColumn} = ${ownerParam} AND ${tableColumn} = ${tableParam})`;
        }

        const tableParam = this.driver.createParameter(
          'table',
          parameters.length
        );
        parameters.push(tableName);
        return `(${tableColumn} = ${tableParam})`;
      })
      .join(' OR ');

    return { condition: condition || '1=0', parameters };
  }

  /**
   * Type guard to check if an object has an array property.
   */
  private hasArrayProperty(obj: unknown, prop: string): boolean {
    return (
      obj != null &&
      typeof obj === 'object' &&
      prop in obj &&
      Array.isArray((obj as Record<string, unknown>)[prop])
    );
  }

  /**
   * Checks if a property exists and contains a non-null object value.
   */
  private hasObjectProperty(obj: unknown, prop: string): boolean {
    return (
      obj != null &&
      typeof obj === 'object' &&
      prop in obj &&
      (obj as Record<string, unknown>)[prop] != null &&
      typeof (obj as Record<string, unknown>)[prop] === 'object'
    );
  }

  /**
   * Type guard to check if an object has a number property.
   */
  private hasNumberProperty(obj: unknown, prop: string): boolean {
    return (
      obj != null &&
      typeof obj === 'object' &&
      prop in obj &&
      typeof (obj as Record<string, unknown>)[prop] === 'number'
    );
  }

  private applyConnectionCallTimeout(connection: oracledb.Connection): void {
    const queryTimeoutMs = normalizeQueryTimeoutMs(
      this.driver.options.queryTimeoutMs
    );
    if (queryTimeoutMs !== undefined) {
      connection.callTimeout = queryTimeoutMs;
    }
  }

  /** Binds the Thick fetch callback to this operation's context before native execution. */
  private getOperationFetchTypeHandler(
    oracleLib: Record<string, unknown>
  ): oracledb.ExecuteOptions['fetchTypeHandler'] {
    const handler = this.driver.getFetchTypeHandler();
    if (!handler || oracleLib.thin !== false) return handler;
    return AsyncResource.bind(handler);
  }

  // -------------------------------------------------------------------------
  // Public Methods
  // -------------------------------------------------------------------------

  /**
   * Creates/uses database connection from the connection pool to perform further operations.
   * Returns obtained database connection.
   */
  public async connect(): Promise<oracledb.Connection> {
    if (this.databaseConnection) {
      return this.databaseConnection as oracledb.Connection;
    }

    if (this.databaseConnectionPromise) {
      await this.databaseConnectionPromise;
      return this.databaseConnection! as oracledb.Connection;
    }

    const connectionPromise: Promise<oracledb.Connection> =
      this.mode === 'slave' && this.driver.isReplicated
        ? this.driver.obtainSlaveConnection()
        : this.driver.obtainMasterConnection();

    this.databaseConnectionPromise = connectionPromise.then((connection) => {
      this.applyConnectionCallTimeout(connection);
      this.databaseConnection = connection;
      return connection;
    });

    await this.databaseConnectionPromise;
    return this.databaseConnection! as oracledb.Connection;
  }

  /**
   * Releases used database connection.
   * You cannot use query runner methods once its released.
   */
  public async release(error?: Error): Promise<void> {
    this.isReleased = true;

    if (!this.databaseConnection) {
      return;
    }

    const connection = this.databaseConnection as oracledb.Connection;
    this.databaseConnection = undefined;
    if (error) {
      await connection.close({ drop: true });
    } else {
      await connection.close();
    }
  }

  /**
   * Starts transaction.
   */
  public async startTransaction(
    isolationLevel: IsolationLevel = 'READ COMMITTED'
  ): Promise<void> {
    if (this.isReleased) throw new QueryRunnerAlreadyReleasedError();

    // await this.query("START TRANSACTION");
    if (
      isolationLevel !== 'SERIALIZABLE' &&
      isolationLevel !== 'READ COMMITTED'
    ) {
      throw new TypeORMError(
        `Oracle only supports SERIALIZABLE and READ COMMITTED isolation`
      );
    }

    this.isTransactionActive = true;
    try {
      await this.broadcaster.broadcast('BeforeTransactionStart');
    } catch (err) {
      this.isTransactionActive = false;
      throw err;
    }

    if (this.transactionDepth === 0) {
      await this.query('SET TRANSACTION ISOLATION LEVEL ' + isolationLevel);
    } else {
      await this.query(`SAVEPOINT typeorm_${this.transactionDepth}`);
    }
    this.transactionDepth += 1;

    await this.broadcaster.broadcast('AfterTransactionStart');
  }

  /**
   * Commits transaction.
   * Error will be thrown if transaction was not started.
   */
  public async commitTransaction(): Promise<void> {
    if (!this.isTransactionActive) throw new TransactionNotStartedError();

    await this.broadcaster.broadcast('BeforeTransactionCommit');

    if (this.transactionDepth === 1) {
      await this.query('COMMIT');
      this.isTransactionActive = false;
    }
    this.transactionDepth -= 1;

    await this.broadcaster.broadcast('AfterTransactionCommit');
  }

  /**
   * Rollbacks transaction.
   * Error will be thrown if transaction was not started.
   */
  public async rollbackTransaction(): Promise<void> {
    if (!this.isTransactionActive) throw new TransactionNotStartedError();

    await this.broadcaster.broadcast('BeforeTransactionRollback');

    if (this.transactionDepth > 1) {
      await this.query(
        `ROLLBACK TO SAVEPOINT typeorm_${this.transactionDepth - 1}`
      );
    } else {
      await this.query('ROLLBACK');
      this.isTransactionActive = false;
    }
    this.transactionDepth -= 1;

    await this.broadcaster.broadcast('AfterTransactionRollback');
  }
  public async getVersion(): Promise<string> {
    const connection = await this.connect();
    return connection.oracleServerVersionString || 'UNKNOWN';
  }

  /**
   * Executes a given SQL query.
   */
  public async query(
    query: string,
    parameters?: Array<unknown>,
    useStructuredResult?: boolean
  ): Promise<unknown>;

  public async query(
    query: string,
    parameters: Array<unknown> | undefined,
    useStructuredResult: true
  ): Promise<QueryResult>;

  public async query<T>(query: string, parameters?: Array<unknown>): Promise<T>;

  public async query(
    query: string,
    parameters?: OracleQueryParameters,
    useStructuredResult?: boolean
  ): Promise<unknown> {
    return this.executeQuery(
      query,
      parameters,
      useStructuredResult ?? false,
      'application'
    );
  }

  /** Reads native column names and values for a fork-owned catalog query. */
  private async queryCatalog(
    query: string,
    parameters?: OracleQueryParameters
  ): Promise<unknown> {
    return this.executeQuery(query, parameters, false, 'catalog');
  }

  /** Executes a query with shared logging, events, and error handling. */
  private async executeQuery(
    query: string,
    parameters: OracleQueryParameters | undefined,
    useStructuredResult: boolean,
    kind: 'application' | 'catalog'
  ): Promise<unknown> {
    if (this.isReleased) throw new QueryRunnerAlreadyReleasedError();

    const oracleConnection = await this.connect();

    this.driver.connection.logger.logQuery(query, parameters, this);
    await this.broadcaster.broadcast('BeforeQuery', query, parameters);

    const broadcasterResult = new BroadcasterResult();
    const queryStartTime = Date.now();
    const maxQueryExecutionTime = this.driver.options.maxQueryExecutionTime;

    try {
      const oracleLib = this.driver.oracle as Record<string, unknown>;
      const fetchTypeHandler =
        kind === 'application'
          ? this.getOperationFetchTypeHandler(oracleLib)
          : undefined;
      const executionOptions = {
        autoCommit: !this.isTransactionActive,
        outFormat: oracleLib.OUT_FORMAT_OBJECT as number,
        ...(fetchTypeHandler ? { fetchTypeHandler } : {}),
      };

      // Thin caches the transformed metadata by SQL text on each connection.
      const statement =
        kind === 'catalog' && oracleLib.thin === true
          ? `/* typeorm catalog */ ${query}`
          : query;
      const raw = await oracleConnection.execute(
        statement,
        parameters || {},
        executionOptions
      );

      // log slow queries if maxQueryExecution time is set
      const queryEndTime = Date.now();
      const queryExecutionTime = queryEndTime - queryStartTime;

      this.broadcaster.broadcastAfterQueryEvent(
        broadcasterResult,
        query,
        parameters,
        true,
        queryExecutionTime,
        raw,
        undefined
      );

      if (maxQueryExecutionTime && queryExecutionTime > maxQueryExecutionTime) {
        this.driver.connection.logger.logQuerySlow(
          queryExecutionTime,
          query,
          parameters,
          this
        );
      }

      const result = new QueryResult();

      // Type guard for Oracle execute result
      const hasRows = this.hasArrayProperty(raw, 'rows');
      const hasOutBinds = this.hasObjectProperty(raw, 'outBinds');
      const hasImplicitResults = this.hasArrayProperty(raw, 'implicitResults');
      const hasRowsAffected = this.hasNumberProperty(raw, 'rowsAffected');

      const rawRecord = raw as Record<string, unknown>;
      result.raw = hasRows
        ? rawRecord.rows
        : hasOutBinds
          ? rawRecord.outBinds
          : hasImplicitResults
            ? rawRecord.implicitResults
            : hasRowsAffected
              ? rawRecord.rowsAffected
              : undefined;

      if (hasRows) {
        result.records = rawRecord.rows as Array<unknown>;
      }

      if (hasOutBinds) {
        const outBinds = rawRecord.outBinds;
        result.records = Array.isArray(outBinds)
          ? (outBinds as Array<unknown>)
          : Object.values(outBinds as Record<string, unknown>);
      }

      if (hasImplicitResults) {
        result.records = rawRecord.implicitResults as Array<unknown>;
      }

      if (hasRowsAffected) {
        result.affected = rawRecord.rowsAffected as number;
      }

      if (useStructuredResult) {
        return result;
      } else {
        return result.raw;
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.driver.connection.logger.logQueryError(
        error,
        query,
        parameters,
        this
      );
      this.broadcaster.broadcastAfterQueryEvent(
        broadcasterResult,
        query,
        parameters,
        false,
        undefined,
        undefined,
        error
      );

      throw new QueryFailedError(query, parameters, error);
    } finally {
      await broadcasterResult.wait();
    }
  }

  /**
   * Returns raw data stream.
   */
  public async stream(
    query: string,
    parameters: Array<unknown> = [],
    onEnd?: () => void | Promise<void>,
    onError?: (err: Error) => void | Promise<void>
  ): Promise<Readable> {
    if (this.isReleased) {
      throw new QueryRunnerAlreadyReleasedError();
    }

    const oracleLib = this.driver.oracle as Record<string, unknown>;
    const fetchTypeHandler = this.getOperationFetchTypeHandler(oracleLib);
    const executionOptions = {
      autoCommit: !this.isTransactionActive,
      outFormat: oracleLib.OUT_FORMAT_OBJECT as number,
      ...(fetchTypeHandler ? { fetchTypeHandler } : {}),
    };

    await this.connect();

    const databaseConnection = this.databaseConnection;

    this.driver.connection.logger.logQuery(query, parameters, this);

    try {
      const sourceStream = (
        databaseConnection as oracledb.Connection
      ).queryStream(query, parameters, executionOptions);
      let finalizationPromise: Promise<void> | undefined;
      const finalizeStream = (error?: Error): Promise<void> => {
        if (!finalizationPromise) {
          finalizationPromise = Promise.resolve().then(async () => {
            if (error) await onError?.(error);
            else await onEnd?.();
          });
        }
        return finalizationPromise;
      };
      let streamCompleted = false;
      const stream = new Transform({
        objectMode: true,
        transform: (row: unknown, _encoding, callback): void => {
          callback(null, row);
        },
        flush: (callback): void => {
          streamCompleted = true;
          void finalizeStream().then(
            () => {
              callback();
            },
            (error: unknown) => {
              callback(
                error instanceof Error ? error : new Error(String(error))
              );
            }
          );
        },
        destroy: (error, callback): void => {
          sourceStream.unpipe(stream);
          if (!sourceStream.destroyed && !sourceStream.readableEnded) {
            sourceStream.destroy(error ?? undefined);
          }
          const finalizationError =
            error ??
            (streamCompleted
              ? undefined
              : new Error('Query stream was closed before completion'));
          void finalizeStream(finalizationError).then(
            () => {
              callback(error);
            },
            (callbackError: unknown) => {
              callback(
                callbackError instanceof Error
                  ? callbackError
                  : new Error(String(callbackError))
              );
            }
          );
        },
      });
      sourceStream.once('error', (error: unknown) => {
        stream.destroy(
          error instanceof Error ? error : new Error(String(error))
        );
      });
      sourceStream.pipe(stream);
      return stream;
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.driver.connection.logger.logQueryError(
        error,
        query,
        parameters,
        this
      );
      throw new QueryFailedError(query, parameters, error);
    }
  }

  /**
   * Returns all available database names including system databases.
   */
  public async getDatabases(): Promise<Array<string>> {
    return Promise.resolve([]);
  }

  /**
   * Returns all available schema names including system schemas.
   * If database parameter specified, returns schemas of that database.
   */
  public async getSchemas(_database?: string): Promise<Array<string>> {
    return Promise.resolve([]);
  }

  /**
   * Checks if database with the given name exist.
   */
  public async hasDatabase(database: string): Promise<boolean> {
    try {
      const query = await this.query(
        `SELECT 1 AS "exists" FROM global_name@"${database}"`
      );

      return Array.isArray(query) && query.length > 0;
    } catch (_e) {
      return false;
    }
  }

  /**
   * Loads currently using database
   */
  public async getCurrentDatabase(): Promise<string | undefined> {
    const query = await this.queryCatalog(
      `SELECT SYS_CONTEXT('USERENV','DB_NAME') AS "db_name" FROM dual`
    );
    if (Array.isArray(query) && query.length > 0) {
      const firstRow = query[0] as Array<Record<string, string>>;
      if (firstRow && typeof firstRow === 'object' && 'db_name' in firstRow) {
        return (firstRow as Record<string, unknown>).db_name as string;
      }
    }
    return undefined;
  }

  /**
   * Checks if schema with the given name exist.
   */
  public async hasSchema(_schema: string): Promise<boolean> {
    return Promise.resolve(false);
  }

  /**
   * Loads currently using database schema
   */
  public async getCurrentSchema(): Promise<string | undefined> {
    const query = await this.queryCatalog(
      `SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AS "schema_name" FROM dual`
    );
    if (Array.isArray(query) && query.length > 0) {
      const firstRow = query[0] as Array<Record<string, string>>;
      if (
        firstRow &&
        typeof firstRow === 'object' &&
        'schema_name' in firstRow
      ) {
        return (firstRow as Record<string, unknown>).schema_name as string;
      }
    }
    return undefined;
  }

  /**
   * Checks if table with the given name exist in the database.
   */
  public async hasTable(tableOrName: Table | string): Promise<boolean> {
    const { tableName } = this.driver.parseTableName(tableOrName);
    const sql = `SELECT "TABLE_NAME" FROM "USER_TABLES" WHERE "TABLE_NAME" = :1`;
    const result = await this.queryCatalog(sql, [tableName]);
    return Array.isArray(result) && result.length > 0;
  }

  /**
   * Checks if column with the given name exist in the given table.
   */
  public async hasColumn(
    tableOrName: Table | string,
    columnName: string
  ): Promise<boolean> {
    const { tableName } = this.driver.parseTableName(tableOrName);
    const sql = `SELECT "COLUMN_NAME" FROM "USER_TAB_COLS" WHERE "TABLE_NAME" = :1 AND "COLUMN_NAME" = :2`;
    const result = await this.queryCatalog(sql, [tableName, columnName]);
    return Array.isArray(result) && result.length > 0;
  }

  /**
   * Creates a new database.
   */
  public async createDatabase(
    database: string,
    ifNotExist?: boolean
  ): Promise<void> {
    // Even with `IF NOT EXISTS` we get:
    //   ORA-01501: CREATE DATABASE failed
    //   ORA-01100: database already mounted
    if (ifNotExist) {
      try {
        await this.query(`CREATE DATABASE IF NOT EXISTS "${database}";`);
      } catch (e: unknown) {
        if (
          e instanceof Error &&
          e.message.includes('ORA-01100: database already mounted')
        ) {
          return;
        }

        throw e;
      }
    } else {
      await this.query(`CREATE DATABASE "${database}"`);
    }
  }

  /**
   * Drops database.
   */
  public async dropDatabase(
    _database: string,
    _ifExist?: boolean
  ): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Creates a new table schema.
   */
  public async createSchema(
    _schemaPath: string,
    _ifNotExist?: boolean
  ): Promise<void> {
    throw new TypeORMError(
      `Schema create queries are not supported by Oracle driver.`
    );
  }

  /**
   * Drops table schema.
   */
  public async dropSchema(
    _schemaPath: string,
    _ifExist?: boolean
  ): Promise<void> {
    throw new TypeORMError(
      `Schema drop queries are not supported by Oracle driver.`
    );
  }

  /**
   * Creates a new table.
   */
  public async createTable(
    table: Table,
    ifNotExist = false,
    createForeignKeys = true,
    createIndices = true
  ): Promise<void> {
    if (ifNotExist) {
      const isTableExist = await this.hasTable(table);
      if (isTableExist) return Promise.resolve();
    }
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];

    upQueries.push(this.createTableSql(table, createForeignKeys));
    downQueries.push(this.dropTableSql(table));

    // if createForeignKeys is true, we must drop created foreign keys in down query.
    // createTable does not need separate method to create foreign keys, because it create fk's in the same query with table creation.
    if (createForeignKeys)
      table.foreignKeys.forEach((foreignKey) =>
        downQueries.push(this.dropForeignKeySql(table, foreignKey))
      );

    if (createIndices) {
      table.indices.forEach((index) => {
        // new index may be passed without name. In this case we generate index name manually.
        if (!index.name)
          index.name = this.connection.namingStrategy.indexName(
            table,
            index.columnNames,
            index.where
          );
        upQueries.push(this.createIndexSql(table, index));
        downQueries.push(this.dropIndexSql(index));
      });
    }

    // if table have column with generated type, we must add the expression to the metadata table
    const generatedColumns = table.columns.filter(
      (column) => column.generatedType && column.asExpression
    );

    for (const column of generatedColumns) {
      const insertQuery = this.insertTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
        value: column.asExpression,
      });

      const deleteQuery = this.deleteTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
      });

      upQueries.push(insertQuery);
      downQueries.push(deleteQuery);
    }

    await this.executeQueries(upQueries, downQueries);
  }

  /**
   * Drops the table.
   */
  public async dropTable(
    tableOrName: Table | string,
    ifExist?: boolean,
    dropForeignKeys = true,
    dropIndices = true
  ): Promise<void> {
    // It needs because if table does not exist and dropForeignKeys or dropIndices is true, we don't need
    // to perform drop queries for foreign keys and indices.
    if (ifExist) {
      const isTableExist = await this.hasTable(tableOrName);
      if (!isTableExist) return Promise.resolve();
    }

    // if dropTable called with dropForeignKeys = true, we must create foreign keys in down query.
    const createForeignKeys: boolean = dropForeignKeys;
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];

    if (dropIndices) {
      table.indices.forEach((index) => {
        upQueries.push(this.dropIndexSql(index));
        downQueries.push(this.createIndexSql(table, index));
      });
    }

    // if dropForeignKeys is true, we just drop the table, otherwise we also drop table foreign keys.
    // createTable does not need separate method to create foreign keys, because it create fk's in the same query with table creation.
    if (dropForeignKeys)
      table.foreignKeys.forEach((foreignKey) =>
        upQueries.push(this.dropForeignKeySql(table, foreignKey))
      );

    upQueries.push(this.dropTableSql(table));
    downQueries.push(this.createTableSql(table, createForeignKeys));

    // if table had columns with generated type, we must remove the expression from the metadata table
    const generatedColumns = table.columns.filter(
      (column) => column.generatedType && column.asExpression
    );

    for (const column of generatedColumns) {
      const deleteQuery = this.deleteTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
      });

      const insertQuery = this.insertTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
        value: column.asExpression,
      });

      upQueries.push(deleteQuery);
      downQueries.push(insertQuery);
    }

    await this.executeQueries(upQueries, downQueries);
  }

  /**
   * Creates a new view.
   */
  public async createView(view: View, syncWithMetadata = false): Promise<void> {
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];
    upQueries.push(this.createViewSql(view));
    if (syncWithMetadata) upQueries.push(this.insertViewDefinitionSql(view));
    downQueries.push(this.dropViewSql(view));
    if (syncWithMetadata) downQueries.push(this.deleteViewDefinitionSql(view));
    await this.executeQueries(upQueries, downQueries);
  }

  /**
   * Drops the view.
   */
  public async dropView(target: View | string): Promise<void> {
    const viewName = InstanceChecker.isView(target) ? target.name : target;
    const view = await this.getCachedView(viewName);

    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];
    upQueries.push(this.deleteViewDefinitionSql(view));
    upQueries.push(this.dropViewSql(view));
    downQueries.push(this.insertViewDefinitionSql(view));
    downQueries.push(this.createViewSql(view));
    await this.executeQueries(upQueries, downQueries);
  }

  /**
   * Renames the given table.
   */
  public async renameTable(
    oldTableOrName: Table | string,
    newTableName: string
  ): Promise<void> {
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];
    const oldTable = InstanceChecker.isTable(oldTableOrName)
      ? oldTableOrName
      : await this.getCachedTable(oldTableOrName);
    const newTable = oldTable.clone();

    const { database: dbName, tableName: oldTableName } =
      this.driver.parseTableName(oldTable);

    newTable.name = dbName ? `${dbName}.${newTableName}` : newTableName;

    // rename table
    upQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(oldTable)} RENAME TO "${newTableName}"`
      )
    );
    downQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(newTable)} RENAME TO "${oldTableName}"`
      )
    );

    // rename primary key constraint
    if (
      newTable.primaryColumns.length > 0 &&
      !newTable.primaryColumns[0]!.primaryKeyConstraintName
    ) {
      const columnNames = newTable.primaryColumns.map((column) => column.name);

      const oldPkName = this.connection.namingStrategy.primaryKeyName(
        oldTable,
        columnNames
      );
      const newPkName = this.connection.namingStrategy.primaryKeyName(
        newTable,
        columnNames
      );

      // build queries
      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            newTable
          )} RENAME CONSTRAINT "${oldPkName}" TO "${newPkName}"`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            newTable
          )} RENAME CONSTRAINT "${newPkName}" TO "${oldPkName}"`
        )
      );
    }

    // rename unique constraints
    newTable.uniques.forEach((unique) => {
      const oldUniqueName = this.connection.namingStrategy.uniqueConstraintName(
        oldTable,
        unique.columnNames
      );

      // Skip renaming if Unique has user defined constraint name
      if (unique.name !== oldUniqueName) return;

      // build new constraint name
      const newUniqueName = this.connection.namingStrategy.uniqueConstraintName(
        newTable,
        unique.columnNames
      );

      // build queries
      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(newTable)} RENAME CONSTRAINT "${
            unique.name
          }" TO "${newUniqueName}"`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            newTable
          )} RENAME CONSTRAINT "${newUniqueName}" TO "${unique.name}"`
        )
      );

      // replace constraint name
      unique.name = newUniqueName;
    });

    // rename index constraints
    newTable.indices.forEach((index) => {
      const oldIndexName = this.connection.namingStrategy.indexName(
        oldTable,
        index.columnNames,
        index.where
      );

      // Skip renaming if Index has user defined constraint name
      if (index.name !== oldIndexName) return;

      // build new constraint name
      const newIndexName = this.connection.namingStrategy.indexName(
        newTable,
        index.columnNames,
        index.where
      );

      // build queries
      upQueries.push(
        new Query(`ALTER INDEX "${index.name}" RENAME TO "${newIndexName}"`)
      );
      downQueries.push(
        new Query(`ALTER INDEX "${newIndexName}" RENAME TO "${index.name}"`)
      );

      // replace constraint name
      index.name = newIndexName;
    });

    // rename foreign key constraints
    newTable.foreignKeys.forEach((foreignKey) => {
      const oldForeignKeyName = this.connection.namingStrategy.foreignKeyName(
        oldTable,
        foreignKey.columnNames,
        this.getTablePath(foreignKey),
        foreignKey.referencedColumnNames
      );

      // Skip renaming if foreign key has user defined constraint name
      if (foreignKey.name !== oldForeignKeyName) return;

      // build new constraint name
      const newForeignKeyName = this.connection.namingStrategy.foreignKeyName(
        newTable,
        foreignKey.columnNames,
        this.getTablePath(foreignKey),
        foreignKey.referencedColumnNames
      );

      // build queries
      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(newTable)} RENAME CONSTRAINT "${
            foreignKey.name
          }" TO "${newForeignKeyName}"`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            newTable
          )} RENAME CONSTRAINT "${newForeignKeyName}" TO "${foreignKey.name}"`
        )
      );

      // replace constraint name
      foreignKey.name = newForeignKeyName;
    });

    await this.executeQueries(upQueries, downQueries);

    // rename old table and replace it in cached tabled;
    oldTable.name = newTable.name;
    this.replaceCachedTable(oldTable, newTable);
  }

  /**
   * Creates a new column from the column in the table.
   */
  public async addColumn(
    tableOrName: Table | string,
    column: TableColumn
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const clonedTable = table.clone();
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];

    upQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(
          table
        )} ADD ${this.buildCreateColumnSql(column)}`
      )
    );
    downQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(table)} DROP COLUMN "${column.name}"`
      )
    );

    // create or update primary key constraint
    if (column.isPrimary) {
      const primaryColumns = clonedTable.primaryColumns;
      // if table already have primary key, me must drop it and recreate again
      if (primaryColumns.length > 0) {
        const pkName = primaryColumns[0]!.primaryKeyConstraintName
          ? primaryColumns[0]!.primaryKeyConstraintName
          : this.connection.namingStrategy.primaryKeyName(
              clonedTable,
              primaryColumns.map((column) => column.name)
            );

        const columnNames = primaryColumns
          .map((column) => `"${column.name}"`)
          .join(', ');

        upQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${pkName}"`
          )
        );
        downQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(
              table
            )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
          )
        );
      }

      primaryColumns.push(column);
      const pkName = primaryColumns[0]!.primaryKeyConstraintName
        ? primaryColumns[0]!.primaryKeyConstraintName
        : this.connection.namingStrategy.primaryKeyName(
            clonedTable,
            primaryColumns.map((column) => column.name)
          );

      const columnNames = primaryColumns
        .map((column) => `"${column.name}"`)
        .join(', ');

      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            table
          )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${pkName}"`
        )
      );
    }

    // create column index
    const columnIndex = clonedTable.indices.find(
      (index) =>
        index.columnNames.length === 1 && index.columnNames[0] === column.name
    );
    if (columnIndex) {
      clonedTable.indices.splice(clonedTable.indices.indexOf(columnIndex), 1);
      upQueries.push(this.createIndexSql(table, columnIndex));
      downQueries.push(this.dropIndexSql(columnIndex));
    }

    // create unique constraint
    if (column.isUnique) {
      const uniqueConstraint = new TableUnique({
        name: this.connection.namingStrategy.uniqueConstraintName(table, [
          column.name,
        ]),
        columnNames: [column.name],
      });
      clonedTable.uniques.push(uniqueConstraint);
      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(table)} ADD CONSTRAINT "${
            uniqueConstraint.name
          }" UNIQUE ("${column.name}")`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${
            uniqueConstraint.name
          }"`
        )
      );
    }

    if (column.generatedType && column.asExpression) {
      const insertQuery = this.insertTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
        value: column.asExpression,
      });

      const deleteQuery = this.deleteTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
      });

      upQueries.push(insertQuery);
      downQueries.push(deleteQuery);
    }

    await this.executeQueries(upQueries, downQueries);

    clonedTable.addColumn(column);
    this.replaceCachedTable(table, clonedTable);
  }

  /**
   * Creates a new columns from the column in the table.
   */
  public async addColumns(
    tableOrName: Table | string,
    columns: Array<TableColumn>
  ): Promise<void> {
    for (const column of columns) {
      await this.addColumn(tableOrName, column);
    }
  }

  /**
   * Renames column in the given table.
   */
  public async renameColumn(
    tableOrName: Table | string,
    oldTableColumnOrName: TableColumn | string,
    newTableColumnOrName: TableColumn | string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const oldColumn = InstanceChecker.isTableColumn(oldTableColumnOrName)
      ? oldTableColumnOrName
      : table.columns.find((c) => c.name === oldTableColumnOrName);
    if (!oldColumn)
      throw new TypeORMError(
        `Column "${oldTableColumnOrName}" was not found in the ${this.escapePath(
          table
        )} table.`
      );

    let newColumn: TableColumn | undefined;
    if (InstanceChecker.isTableColumn(newTableColumnOrName)) {
      newColumn = newTableColumnOrName;
    } else {
      newColumn = oldColumn.clone();
      newColumn.name = newTableColumnOrName;
    }

    await this.changeColumn(table, oldColumn, newColumn);
  }

  /**
   * Changes a column in the table.
   */
  public async changeColumn(
    tableOrName: Table | string,
    oldTableColumnOrName: TableColumn | string,
    newColumn: TableColumn
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    let clonedTable = table.clone();
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];

    const oldColumn = InstanceChecker.isTableColumn(oldTableColumnOrName)
      ? oldTableColumnOrName
      : table.columns.find((column) => column.name === oldTableColumnOrName);
    if (!oldColumn)
      throw new TypeORMError(
        `Column "${oldTableColumnOrName}" was not found in the ${this.escapePath(
          table
        )} table.`
      );

    if (
      (newColumn.isGenerated !== oldColumn.isGenerated &&
        newColumn.generationStrategy !== 'uuid') ||
      oldColumn.type !== newColumn.type ||
      oldColumn.length !== newColumn.length ||
      oldColumn.generatedType !== newColumn.generatedType ||
      oldColumn.asExpression !== newColumn.asExpression
    ) {
      // Oracle does not support changing of IDENTITY column, so we must drop column and recreate it again.
      // Also, we recreate column if column type changed
      await this.dropColumn(table, oldColumn);
      await this.addColumn(table, newColumn);

      // update cloned table
      clonedTable = table.clone();
    } else {
      if (newColumn.name !== oldColumn.name) {
        // rename column
        upQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(table)} RENAME COLUMN "${
              oldColumn.name
            }" TO "${newColumn.name}"`
          )
        );
        downQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(table)} RENAME COLUMN "${
              newColumn.name
            }" TO "${oldColumn.name}"`
          )
        );

        // rename column primary key constraint
        if (oldColumn.isPrimary && !oldColumn.primaryKeyConstraintName) {
          const primaryColumns = clonedTable.primaryColumns;

          // build old primary constraint name
          const columnNames = primaryColumns.map((column) => column.name);
          const oldPkName = this.connection.namingStrategy.primaryKeyName(
            clonedTable,
            columnNames
          );

          // replace old column name with new column name
          columnNames.splice(columnNames.indexOf(oldColumn.name), 1);
          columnNames.push(newColumn.name);

          // build new primary constraint name
          const newPkName = this.connection.namingStrategy.primaryKeyName(
            clonedTable,
            columnNames
          );

          upQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} RENAME CONSTRAINT "${oldPkName}" TO "${newPkName}"`
            )
          );
          downQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} RENAME CONSTRAINT "${newPkName}" TO "${oldPkName}"`
            )
          );
        }

        // rename unique constraints
        clonedTable.findColumnUniques(oldColumn).forEach((unique) => {
          const oldUniqueName =
            this.connection.namingStrategy.uniqueConstraintName(
              clonedTable,
              unique.columnNames
            );

          // Skip renaming if Unique has user defined constraint name
          if (unique.name !== oldUniqueName) return;

          // build new constraint name
          unique.columnNames.splice(
            unique.columnNames.indexOf(oldColumn.name),
            1
          );
          unique.columnNames.push(newColumn.name);
          const newUniqueName =
            this.connection.namingStrategy.uniqueConstraintName(
              clonedTable,
              unique.columnNames
            );

          // build queries
          upQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(table)} RENAME CONSTRAINT "${
                unique.name
              }" TO "${newUniqueName}"`
            )
          );
          downQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} RENAME CONSTRAINT "${newUniqueName}" TO "${unique.name}"`
            )
          );

          // replace constraint name
          unique.name = newUniqueName;
        });

        // rename index constraints
        clonedTable.findColumnIndices(oldColumn).forEach((index) => {
          const oldIndexName = this.connection.namingStrategy.indexName(
            clonedTable,
            index.columnNames,
            index.where
          );

          // Skip renaming if Index has user defined constraint name
          if (index.name !== oldIndexName) return;

          // build new constraint name
          index.columnNames.splice(
            index.columnNames.indexOf(oldColumn.name),
            1
          );
          index.columnNames.push(newColumn.name);
          const newIndexName = this.connection.namingStrategy.indexName(
            clonedTable,
            index.columnNames,
            index.where
          );

          // build queries
          upQueries.push(
            new Query(`ALTER INDEX "${index.name}" RENAME TO "${newIndexName}"`)
          );
          downQueries.push(
            new Query(`ALTER INDEX "${newIndexName}" RENAME TO "${index.name}"`)
          );

          // replace constraint name
          index.name = newIndexName;
        });

        // rename foreign key constraints
        clonedTable.findColumnForeignKeys(oldColumn).forEach((foreignKey) => {
          const foreignKeyName = this.connection.namingStrategy.foreignKeyName(
            clonedTable,
            foreignKey.columnNames,
            this.getTablePath(foreignKey),
            foreignKey.referencedColumnNames
          );

          // Skip renaming if foreign key has user defined constraint name
          if (foreignKey.name !== foreignKeyName) return;

          // build new constraint name
          foreignKey.columnNames.splice(
            foreignKey.columnNames.indexOf(oldColumn.name),
            1
          );
          foreignKey.columnNames.push(newColumn.name);
          const newForeignKeyName =
            this.connection.namingStrategy.foreignKeyName(
              clonedTable,
              foreignKey.columnNames,
              this.getTablePath(foreignKey),
              foreignKey.referencedColumnNames
            );

          // build queries
          upQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(table)} RENAME CONSTRAINT "${
                foreignKey.name
              }" TO "${newForeignKeyName}"`
            )
          );
          downQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} RENAME CONSTRAINT "${newForeignKeyName}" TO "${
                foreignKey.name
              }"`
            )
          );

          // replace constraint name
          foreignKey.name = newForeignKeyName;
        });

        // rename old column in the Table object
        const oldTableColumn = clonedTable.columns.find(
          (column) => column.name === oldColumn.name
        );
        if (oldTableColumn) {
          const columnIndex = clonedTable.columns.indexOf(oldTableColumn);
          if (columnIndex !== -1) {
            clonedTable.columns[columnIndex]!.name = newColumn.name;
          }
          oldColumn.name = newColumn.name;
        }
      }

      if (this.isColumnChanged(oldColumn, newColumn, true)) {
        let defaultUp = '';
        let defaultDown = '';
        let nullableUp = '';
        let nullableDown = '';

        // changing column default
        if (newColumn.default !== null && newColumn.default !== undefined) {
          defaultUp = `DEFAULT ${newColumn.default}`;

          if (oldColumn.default !== null && oldColumn.default !== undefined) {
            defaultDown = `DEFAULT ${oldColumn.default}`;
          } else {
            defaultDown = 'DEFAULT NULL';
          }
        } else if (
          oldColumn.default !== null &&
          oldColumn.default !== undefined
        ) {
          defaultUp = 'DEFAULT NULL';
          defaultDown = `DEFAULT ${oldColumn.default}`;
        }

        // changing column isNullable property
        if (newColumn.isNullable !== oldColumn.isNullable) {
          if (newColumn.isNullable) {
            nullableUp = 'NULL';
            nullableDown = 'NOT NULL';
          } else {
            nullableUp = 'NOT NULL';
            nullableDown = 'NULL';
          }
        }

        upQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(table)} MODIFY "${
              oldColumn.name
            }" ${this.driver.createFullType(
              newColumn
            )} ${defaultUp} ${nullableUp}`
          )
        );
        downQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(table)} MODIFY "${
              oldColumn.name
            }" ${this.driver.createFullType(
              oldColumn
            )} ${defaultDown} ${nullableDown}`
          )
        );
      }

      if (newColumn.isPrimary !== oldColumn.isPrimary) {
        const primaryColumns = clonedTable.primaryColumns;

        // if primary column state changed, we must always drop existed constraint.
        if (primaryColumns.length > 0) {
          const pkName = primaryColumns[0]!.primaryKeyConstraintName
            ? primaryColumns[0]!.primaryKeyConstraintName
            : this.connection.namingStrategy.primaryKeyName(
                clonedTable,
                primaryColumns.map((column) => column.name)
              );

          const columnNames = primaryColumns
            .map((column) => `"${column.name}"`)
            .join(', ');

          upQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} DROP CONSTRAINT "${pkName}"`
            )
          );
          downQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
            )
          );
        }

        if (newColumn.isPrimary) {
          primaryColumns.push(newColumn);
          // update column in table
          const column = clonedTable.columns.find(
            (column) => column.name === newColumn.name
          );
          if (column) {
            column.isPrimary = true;
          }
          const pkName = primaryColumns[0]!.primaryKeyConstraintName
            ? primaryColumns[0]!.primaryKeyConstraintName
            : this.connection.namingStrategy.primaryKeyName(
                clonedTable,
                primaryColumns.map((column) => column.name)
              );

          const columnNames = primaryColumns
            .map((column) => `"${column.name}"`)
            .join(', ');

          upQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
            )
          );
          downQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} DROP CONSTRAINT "${pkName}"`
            )
          );
        } else {
          const primaryColumn = primaryColumns.find(
            (c) => c.name === newColumn.name
          );
          if (primaryColumn) {
            primaryColumns.splice(primaryColumns.indexOf(primaryColumn), 1);
          }

          // update column in table
          const column = clonedTable.columns.find(
            (column) => column.name === newColumn.name
          );
          if (column) {
            column.isPrimary = false;
          }

          // if we have another primary keys, we must recreate constraint.
          if (primaryColumns.length > 0) {
            const pkName = primaryColumns[0]!.primaryKeyConstraintName
              ? primaryColumns[0]!.primaryKeyConstraintName
              : this.connection.namingStrategy.primaryKeyName(
                  clonedTable,
                  primaryColumns.map((column) => column.name)
                );

            const columnNames = primaryColumns
              .map((column) => `"${column.name}"`)
              .join(', ');

            upQueries.push(
              new Query(
                `ALTER TABLE ${this.escapePath(
                  table
                )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
              )
            );
            downQueries.push(
              new Query(
                `ALTER TABLE ${this.escapePath(
                  table
                )} DROP CONSTRAINT "${pkName}"`
              )
            );
          }
        }
      }

      if (newColumn.isUnique !== oldColumn.isUnique) {
        if (newColumn.isUnique) {
          const uniqueConstraint = new TableUnique({
            name: this.connection.namingStrategy.uniqueConstraintName(table, [
              newColumn.name,
            ]),
            columnNames: [newColumn.name],
          });
          clonedTable.uniques.push(uniqueConstraint);
          upQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(table)} ADD CONSTRAINT "${
                uniqueConstraint.name
              }" UNIQUE ("${newColumn.name}")`
            )
          );
          downQueries.push(
            new Query(
              `ALTER TABLE ${this.escapePath(
                table
              )} DROP CONSTRAINT "${uniqueConstraint.name}"`
            )
          );
        } else {
          const uniqueConstraint = clonedTable.uniques.find((unique) => {
            return (
              unique.columnNames.length === 1 &&
              !!unique.columnNames.find(
                (columnName) => columnName === newColumn.name
              )
            );
          });
          if (uniqueConstraint) {
            clonedTable.uniques.splice(
              clonedTable.uniques.indexOf(uniqueConstraint),
              1
            );
            upQueries.push(
              new Query(
                `ALTER TABLE ${this.escapePath(
                  table
                )} DROP CONSTRAINT "${uniqueConstraint.name}"`
              )
            );
            downQueries.push(
              new Query(
                `ALTER TABLE ${this.escapePath(table)} ADD CONSTRAINT "${
                  uniqueConstraint.name
                }" UNIQUE ("${newColumn.name}")`
              )
            );
          }
        }
      }

      await this.executeQueries(upQueries, downQueries);
      this.replaceCachedTable(table, clonedTable);
    }
  }

  /**
   * Changes a column in the table.
   */
  public async changeColumns(
    tableOrName: Table | string,
    changedColumns: Array<{ newColumn: TableColumn; oldColumn: TableColumn }>
  ): Promise<void> {
    for (const { oldColumn, newColumn } of changedColumns) {
      await this.changeColumn(tableOrName, oldColumn, newColumn);
    }
  }

  /**
   * Drops column in the table.
   */
  public async dropColumn(
    tableOrName: Table | string,
    columnOrName: TableColumn | string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const column = InstanceChecker.isTableColumn(columnOrName)
      ? columnOrName
      : table.findColumnByName(columnOrName);
    if (!column)
      throw new TypeORMError(
        `Column "${columnOrName}" was not found in table ${this.escapePath(
          table
        )}`
      );

    const clonedTable = table.clone();
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];

    // drop primary key constraint
    if (column.isPrimary) {
      const pkName = column.primaryKeyConstraintName
        ? column.primaryKeyConstraintName
        : this.connection.namingStrategy.primaryKeyName(
            clonedTable,
            clonedTable.primaryColumns.map((column) => column.name)
          );

      const columnNames = clonedTable.primaryColumns
        .map((primaryColumn) => `"${primaryColumn.name}"`)
        .join(', ');

      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            clonedTable
          )} DROP CONSTRAINT "${pkName}"`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            clonedTable
          )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
        )
      );

      // update column in table
      const tableColumn = clonedTable.findColumnByName(column.name);
      if (tableColumn) {
        tableColumn.isPrimary = false;
      }

      // if primary key have multiple columns, we must recreate it without dropped column
      if (clonedTable.primaryColumns.length > 0) {
        const pkName = clonedTable.primaryColumns[0]!.primaryKeyConstraintName
          ? clonedTable.primaryColumns[0]!.primaryKeyConstraintName
          : this.connection.namingStrategy.primaryKeyName(
              clonedTable,
              clonedTable.primaryColumns.map((column) => column.name)
            );

        const columnNames = clonedTable.primaryColumns
          .map((primaryColumn) => `"${primaryColumn.name}"`)
          .join(', ');

        upQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(
              clonedTable
            )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNames})`
          )
        );
        downQueries.push(
          new Query(
            `ALTER TABLE ${this.escapePath(
              clonedTable
            )} DROP CONSTRAINT "${pkName}"`
          )
        );
      }
    }

    // drop column index
    const columnIndex = clonedTable.indices.find(
      (index) =>
        index.columnNames.length === 1 && index.columnNames[0] === column.name
    );
    if (columnIndex) {
      upQueries.push(this.dropIndexSql(columnIndex));
      downQueries.push(this.createIndexSql(table, columnIndex));
    }

    // drop column check
    const columnCheck = clonedTable.checks.find(
      (check) =>
        !!check.columnNames &&
        check.columnNames.length === 1 &&
        check.columnNames[0] === column.name
    );
    if (columnCheck) {
      clonedTable.checks.splice(clonedTable.checks.indexOf(columnCheck), 1);
      upQueries.push(this.dropCheckConstraintSql(table, columnCheck));
      downQueries.push(this.createCheckConstraintSql(table, columnCheck));
    }

    // drop column unique
    const columnUnique = clonedTable.uniques.find(
      (unique) =>
        unique.columnNames.length === 1 && unique.columnNames[0] === column.name
    );
    if (columnUnique) {
      clonedTable.uniques.splice(clonedTable.uniques.indexOf(columnUnique), 1);
      upQueries.push(this.dropUniqueConstraintSql(table, columnUnique));
      downQueries.push(this.createUniqueConstraintSql(table, columnUnique));
    }

    upQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(table)} DROP COLUMN "${column.name}"`
      )
    );
    downQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(
          table
        )} ADD ${this.buildCreateColumnSql(column)}`
      )
    );

    if (column.generatedType && column.asExpression) {
      const deleteQuery = this.deleteTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
      });
      const insertQuery = this.insertTypeormMetadataSql({
        table: table.name,
        type: MetadataTableType.GENERATED_COLUMN,
        name: column.name,
        value: column.asExpression,
      });

      upQueries.push(deleteQuery);
      downQueries.push(insertQuery);
    }

    await this.executeQueries(upQueries, downQueries);

    clonedTable.removeColumn(column);
    this.replaceCachedTable(table, clonedTable);
  }

  /**
   * Drops the columns in the table.
   */
  public async dropColumns(
    tableOrName: Table | string,
    columns: Array<TableColumn> | Array<string>
  ): Promise<void> {
    for (const column of [...columns]) {
      await this.dropColumn(tableOrName, column);
    }
  }

  /**
   * Creates a new primary key.
   */
  public async createPrimaryKey(
    tableOrName: Table | string,
    columnNames: Array<string>,
    constraintName?: string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const clonedTable = table.clone();

    const up = this.createPrimaryKeySql(table, columnNames, constraintName);

    // mark columns as primary, because dropPrimaryKeySql build constraint name from table primary column names.
    clonedTable.columns.forEach((column) => {
      if (columnNames.find((columnName) => columnName === column.name))
        column.isPrimary = true;
    });
    const down = this.dropPrimaryKeySql(clonedTable);

    await this.executeQueries(up, down);
    this.replaceCachedTable(table, clonedTable);
  }

  /**
   * Updates composite primary keys.
   */
  public async updatePrimaryKeys(
    tableOrName: Table | string,
    columns: Array<TableColumn>
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const columnNames = columns.map((column) => column.name);
    const clonedTable = table.clone();
    const upQueries: Array<Query> = [];
    const downQueries: Array<Query> = [];

    // if table already have primary columns, we must drop them.
    const primaryColumns = clonedTable.primaryColumns;
    if (primaryColumns.length > 0) {
      const pkName = primaryColumns[0]!.primaryKeyConstraintName
        ? primaryColumns[0]!.primaryKeyConstraintName
        : this.connection.namingStrategy.primaryKeyName(
            clonedTable,
            primaryColumns.map((column) => column.name)
          );

      const columnNamesString = primaryColumns
        .map((column) => `"${column.name}"`)
        .join(', ');

      upQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${pkName}"`
        )
      );
      downQueries.push(
        new Query(
          `ALTER TABLE ${this.escapePath(
            table
          )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNamesString})`
        )
      );
    }

    // update columns in table.
    clonedTable.columns
      .filter((column) => columnNames.includes(column.name))
      .forEach((column) => (column.isPrimary = true));

    const pkName = primaryColumns[0]!.primaryKeyConstraintName
      ? primaryColumns[0]!.primaryKeyConstraintName
      : this.connection.namingStrategy.primaryKeyName(clonedTable, columnNames);

    const columnNamesString = columnNames
      .map((columnName) => `"${columnName}"`)
      .join(', ');
    upQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(
          table
        )} ADD CONSTRAINT "${pkName}" PRIMARY KEY (${columnNamesString})`
      )
    );
    downQueries.push(
      new Query(
        `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${pkName}"`
      )
    );

    await this.executeQueries(upQueries, downQueries);
    this.replaceCachedTable(table, clonedTable);
  }

  /**
   * Drops a primary key.
   */
  public async dropPrimaryKey(
    tableOrName: Table | string,
    constraintName?: string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const up = this.dropPrimaryKeySql(table);
    const down = this.createPrimaryKeySql(
      table,
      table.primaryColumns.map((column) => column.name),
      constraintName
    );
    await this.executeQueries(up, down);
    table.primaryColumns.forEach((column) => {
      column.isPrimary = false;
    });
  }

  /**
   * Creates a new unique constraint.
   */
  public async createUniqueConstraint(
    tableOrName: Table | string,
    uniqueConstraint: TableUnique
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);

    // new unique constraint may be passed without name. In this case we generate unique name manually.
    if (!uniqueConstraint.name)
      uniqueConstraint.name =
        this.connection.namingStrategy.uniqueConstraintName(
          table,
          uniqueConstraint.columnNames
        );

    const up = this.createUniqueConstraintSql(table, uniqueConstraint);
    const down = this.dropUniqueConstraintSql(table, uniqueConstraint);
    await this.executeQueries(up, down);
    table.addUniqueConstraint(uniqueConstraint);
  }

  /**
   * Creates a new unique constraints.
   */
  public async createUniqueConstraints(
    tableOrName: Table | string,
    uniqueConstraints: Array<TableUnique>
  ): Promise<void> {
    const promises = uniqueConstraints.map((uniqueConstraint) =>
      this.createUniqueConstraint(tableOrName, uniqueConstraint)
    );
    await Promise.all(promises);
  }

  /**
   * Drops a unique constraint.
   */
  public async dropUniqueConstraint(
    tableOrName: Table | string,
    uniqueOrName: TableUnique | string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const uniqueConstraint = InstanceChecker.isTableUnique(uniqueOrName)
      ? uniqueOrName
      : table.uniques.find((u) => u.name === uniqueOrName);
    if (!uniqueConstraint)
      throw new TypeORMError(
        `Supplied unique constraint was not found in table ${table.name}`
      );

    const up = this.dropUniqueConstraintSql(table, uniqueConstraint);
    const down = this.createUniqueConstraintSql(table, uniqueConstraint);
    await this.executeQueries(up, down);
    table.removeUniqueConstraint(uniqueConstraint);
  }

  /**
   * Creates a unique constraints.
   */
  public async dropUniqueConstraints(
    tableOrName: Table | string,
    uniqueConstraints: Array<TableUnique>
  ): Promise<void> {
    const promises = uniqueConstraints.map((uniqueConstraint) =>
      this.dropUniqueConstraint(tableOrName, uniqueConstraint)
    );
    await Promise.all(promises);
  }

  /**
   * Creates new check constraint.
   */
  public async createCheckConstraint(
    tableOrName: Table | string,
    checkConstraint: TableCheck
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);

    // new unique constraint may be passed without name. In this case we generate unique name manually.
    if (!checkConstraint.name)
      checkConstraint.name = this.connection.namingStrategy.checkConstraintName(
        table,
        checkConstraint.expression!
      );

    const up = this.createCheckConstraintSql(table, checkConstraint);
    const down = this.dropCheckConstraintSql(table, checkConstraint);
    await this.executeQueries(up, down);
    table.addCheckConstraint(checkConstraint);
  }

  /**
   * Creates new check constraints.
   */
  public async createCheckConstraints(
    tableOrName: Table | string,
    checkConstraints: Array<TableCheck>
  ): Promise<void> {
    const promises = checkConstraints.map((checkConstraint) =>
      this.createCheckConstraint(tableOrName, checkConstraint)
    );
    await Promise.all(promises);
  }

  /**
   * Drops check constraint.
   */
  public async dropCheckConstraint(
    tableOrName: Table | string,
    checkOrName: TableCheck | string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const checkConstraint = InstanceChecker.isTableCheck(checkOrName)
      ? checkOrName
      : table.checks.find((c) => c.name === checkOrName);
    if (!checkConstraint)
      throw new TypeORMError(
        `Supplied check constraint was not found in table ${table.name}`
      );

    const up = this.dropCheckConstraintSql(table, checkConstraint);
    const down = this.createCheckConstraintSql(table, checkConstraint);
    await this.executeQueries(up, down);
    table.removeCheckConstraint(checkConstraint);
  }

  /**
   * Drops check constraints.
   */
  public async dropCheckConstraints(
    tableOrName: Table | string,
    checkConstraints: Array<TableCheck>
  ): Promise<void> {
    const promises = checkConstraints.map((checkConstraint) =>
      this.dropCheckConstraint(tableOrName, checkConstraint)
    );
    await Promise.all(promises);
  }

  /**
   * Creates a new exclusion constraint.
   */
  public async createExclusionConstraint(
    _tableOrName: Table | string,
    _exclusionConstraint: TableExclusion
  ): Promise<void> {
    throw new TypeORMError(`Oracle does not support exclusion constraints.`);
  }

  /**
   * Creates a new exclusion constraints.
   */
  public async createExclusionConstraints(
    _tableOrName: Table | string,
    _exclusionConstraints: Array<TableExclusion>
  ): Promise<void> {
    throw new TypeORMError(`Oracle does not support exclusion constraints.`);
  }

  /**
   * Drops exclusion constraint.
   */
  public async dropExclusionConstraint(
    _tableOrName: Table | string,
    _exclusionOrName: TableExclusion | string
  ): Promise<void> {
    throw new TypeORMError(`Oracle does not support exclusion constraints.`);
  }

  /**
   * Drops exclusion constraints.
   */
  public async dropExclusionConstraints(
    _tableOrName: Table | string,
    _exclusionConstraints: Array<TableExclusion>
  ): Promise<void> {
    throw new TypeORMError(`Oracle does not support exclusion constraints.`);
  }

  /**
   * Creates a new foreign key.
   */
  public async createForeignKey(
    tableOrName: Table | string,
    foreignKey: TableForeignKey
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);

    // new FK may be passed without name. In this case we generate FK name manually.
    if (!foreignKey.name)
      foreignKey.name = this.connection.namingStrategy.foreignKeyName(
        table,
        foreignKey.columnNames,
        this.getTablePath(foreignKey),
        foreignKey.referencedColumnNames
      );

    const up = this.createForeignKeySql(table, foreignKey);
    const down = this.dropForeignKeySql(table, foreignKey);
    await this.executeQueries(up, down);
    table.addForeignKey(foreignKey);
  }

  /**
   * Creates a new foreign keys.
   */
  public async createForeignKeys(
    tableOrName: Table | string,
    foreignKeys: Array<TableForeignKey>
  ): Promise<void> {
    const promises = foreignKeys.map((foreignKey) =>
      this.createForeignKey(tableOrName, foreignKey)
    );
    await Promise.all(promises);
  }

  /**
   * Drops a foreign key from the table.
   */
  public async dropForeignKey(
    tableOrName: Table | string,
    foreignKeyOrName: TableForeignKey | string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const foreignKey = InstanceChecker.isTableForeignKey(foreignKeyOrName)
      ? foreignKeyOrName
      : table.foreignKeys.find((fk) => fk.name === foreignKeyOrName);
    if (!foreignKey)
      throw new TypeORMError(
        `Supplied foreign key was not found in table ${table.name}`
      );

    const up = this.dropForeignKeySql(table, foreignKey);
    const down = this.createForeignKeySql(table, foreignKey);
    await this.executeQueries(up, down);
    table.removeForeignKey(foreignKey);
  }

  /**
   * Drops a foreign keys from the table.
   */
  public async dropForeignKeys(
    tableOrName: Table | string,
    foreignKeys: Array<TableForeignKey>
  ): Promise<void> {
    const promises = foreignKeys.map((foreignKey) =>
      this.dropForeignKey(tableOrName, foreignKey)
    );
    await Promise.all(promises);
  }

  /**
   * Creates a new index.
   */
  public async createIndex(
    tableOrName: Table | string,
    index: TableIndex
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);

    // new index may be passed without name. In this case we generate index name manually.
    if (!index.name) index.name = this.generateIndexName(table, index);

    const up = this.createIndexSql(table, index);
    const down = this.dropIndexSql(index);
    await this.executeQueries(up, down);
    table.addIndex(index);
  }

  /**
   * Creates a new indices
   */
  public async createIndices(
    tableOrName: Table | string,
    indices: Array<TableIndex>
  ): Promise<void> {
    const promises = indices.map((index) =>
      this.createIndex(tableOrName, index)
    );
    await Promise.all(promises);
  }

  /**
   * Drops an index from the table.
   */
  public async dropIndex(
    tableOrName: Table | string,
    indexOrName: TableIndex | string
  ): Promise<void> {
    const table = InstanceChecker.isTable(tableOrName)
      ? tableOrName
      : await this.getCachedTable(tableOrName);
    const index = InstanceChecker.isTableIndex(indexOrName)
      ? indexOrName
      : table.indices.find((i) => i.name === indexOrName);
    if (!index)
      throw new TypeORMError(
        `Supplied index ${indexOrName} was not found in table ${table.name}`
      );
    // old index may be passed without name. In this case we generate index name manually.
    if (!index.name) index.name = this.generateIndexName(table, index);

    const up = this.dropIndexSql(index);
    const down = this.createIndexSql(table, index);
    await this.executeQueries(up, down);
    table.removeIndex(index);
  }

  /**
   * Drops an indices from the table.
   */
  public async dropIndices(
    tableOrName: Table | string,
    indices: Array<TableIndex>
  ): Promise<void> {
    const promises = indices.map((index) => this.dropIndex(tableOrName, index));
    await Promise.all(promises);
  }

  /**
   * Clears all table contents.
   * Note: this operation uses SQL's TRUNCATE query which cannot be reverted in transactions.
   */
  public async clearTable(tableName: string): Promise<void> {
    await this.query(`TRUNCATE TABLE ${this.escapePath(tableName)}`);
  }

  /**
   * Removes all tables from the currently connected database.
   */
  public async clearDatabase(): Promise<void> {
    const isAnotherTransactionActive = this.isTransactionActive;
    if (!isAnotherTransactionActive) await this.startTransaction();
    try {
      // drop views
      const dropViewsQuery = `SELECT 'DROP VIEW "' || VIEW_NAME || '"' AS "query" FROM "USER_VIEWS"`;
      const dropViewQueries = (await this.queryCatalog(
        dropViewsQuery
      )) as Array<Record<string, unknown>>;
      await Promise.all(
        dropViewQueries.map((query) => this.query(query.query as string))
      );

      // drop materialized views
      const dropMatViewsQuery = `SELECT 'DROP MATERIALIZED VIEW "' || MVIEW_NAME || '"' AS "query" FROM "USER_MVIEWS"`;
      const dropMatViewQueries = (await this.queryCatalog(
        dropMatViewsQuery
      )) as Array<Record<string, unknown>>;
      await Promise.all(
        dropMatViewQueries.map((query) => this.query(query.query as string))
      );

      // drop tables
      const dropTablesQuery = `SELECT 'DROP TABLE "' || TABLE_NAME || '" CASCADE CONSTRAINTS' AS "query" FROM "USER_TABLES"`;
      const dropTableQueries = (await this.queryCatalog(
        dropTablesQuery
      )) as Array<Record<string, unknown>>;
      await Promise.all(
        dropTableQueries.map((query) => this.query(query.query as string))
      );
      if (!isAnotherTransactionActive) await this.commitTransaction();
    } catch (error) {
      try {
        // we throw original error even if rollback thrown an error
        if (!isAnotherTransactionActive) await this.rollbackTransaction();
      } catch {
        //no
      }
      throw error;
    }
  }

  // -------------------------------------------------------------------------
  // Protected Methods
  // -------------------------------------------------------------------------

  protected async loadViews(viewNames?: Array<string>): Promise<Array<View>> {
    const hasTable = await this.hasTable(this.getTypeormMetadataTableName());
    if (!hasTable) {
      return [];
    }

    if (!viewNames) {
      viewNames = [];
    }

    const currentDatabase = await this.getCurrentDatabase();
    const currentSchema = await this.getCurrentSchema();

    const viewsCondition = viewNames
      .map((viewName) => this.driver.parseTableName(viewName))
      .map(({ schema, tableName }) => {
        if (!schema) {
          schema = this.driver.options.schema || currentSchema;
        }

        return `("T"."schema" = '${schema}' AND "T"."name" = '${tableName}')`;
      })
      .join(' OR ');

    let query =
      `SELECT "T".* FROM ${this.escapePath(
        this.getTypeormMetadataTableName()
      )} "T" ` +
      `INNER JOIN "USER_OBJECTS" "O" ON "O"."OBJECT_NAME" = "T"."name" AND "O"."OBJECT_TYPE" IN ( 'MATERIALIZED VIEW', 'VIEW' ) ` +
      `WHERE "T"."type" IN ('${MetadataTableType.MATERIALIZED_VIEW}', '${MetadataTableType.VIEW}')`;
    if (viewsCondition.length > 0) query += ` AND ${viewsCondition}`;

    const dbViews = (await this.queryCatalog(query)) as Array<
      Record<string, unknown>
    >;
    return dbViews.map((dbView) => {
      const parsedName = this.driver.parseTableName(dbView.name as string);

      const view = new View();
      view.database =
        parsedName.database ||
        (dbView.database as string | undefined) ||
        currentDatabase;
      view.schema =
        parsedName.schema ||
        (dbView.schema as string | undefined) ||
        currentSchema;
      view.name = parsedName.tableName;
      view.expression = dbView.value as
        | string
        | ((connection: DataSource) => SelectQueryBuilder<ObjectLiteral>);
      view.materialized = dbView.type === MetadataTableType.MATERIALIZED_VIEW;
      return view;
    });
  }

  /**
   * Loads all tables (with given names) from the database and creates a Table from them.
   */
  protected async loadTables(
    tableNames?: Array<string>
  ): Promise<Array<Table>> {
    if (tableNames?.length === 0) {
      return [];
    }

    const dbTables: Array<{ TABLE_NAME: string; OWNER: string }> = [];

    const currentSchema = await this.getCurrentSchema();
    const currentDatabase = await this.getCurrentDatabase();

    if (!tableNames) {
      const tablesSql = `SELECT "TABLE_NAME", "OWNER" FROM "ALL_TABLES"`;
      dbTables.push(
        ...((await this.queryCatalog(tablesSql)) as Array<{
          TABLE_NAME: string;
          OWNER: string;
        }>)
      );
    } else {
      const tableFilters = tableNames.map((tableName) => {
        const parts = tableName.split('.');

        if (parts.length >= 3) {
          const [, schema, name] = parts;
          return { owner: schema, tableName: name! };
        } else if (parts.length === 2) {
          const [schema, name] = parts;
          return { owner: schema, tableName: name! };
        } else if (parts.length === 1) {
          const [name] = parts;
          return { tableName: name! };
        } else {
          return { tableName: '' };
        }
      });
      const { condition: tablesCondition, parameters } =
        this.buildCatalogTableConditions(
          tableFilters,
          '"OWNER"',
          '"TABLE_NAME"'
        );
      const tablesSql = `SELECT "TABLE_NAME", "OWNER" FROM "ALL_TABLES" WHERE ${tablesCondition}`;
      dbTables.push(
        ...((await this.queryCatalog(tablesSql, parameters)) as Array<{
          TABLE_NAME: string;
          OWNER: string;
        }>)
      );
    }

    // if tables were not found in the db, no need to proceed
    if (dbTables.length === 0) {
      return [];
    }

    // load tables, columns, indices and foreign keys
    const { condition: columnsCondition, parameters: columnsParameters } =
      this.buildCatalogTableConditions(
        dbTables.map(({ TABLE_NAME, OWNER }) => ({
          owner: OWNER,
          tableName: TABLE_NAME,
        })),
        '"C"."OWNER"',
        '"C"."TABLE_NAME"'
      );
    const columnsSql = `SELECT * FROM "ALL_TAB_COLS" "C" WHERE (${columnsCondition})`;

    const indicesSql =
      `SELECT "C"."INDEX_NAME", "C"."OWNER", "C"."TABLE_NAME", "C"."UNIQUENESS", ` +
      `LISTAGG ("COL"."COLUMN_NAME", ',') WITHIN GROUP (ORDER BY "COL"."COLUMN_NAME") AS "COLUMN_NAMES" ` +
      `FROM "ALL_INDEXES" "C" ` +
      `INNER JOIN "ALL_IND_COLUMNS" "COL" ON "COL"."INDEX_OWNER" = "C"."OWNER" AND "COL"."INDEX_NAME" = "C"."INDEX_NAME" ` +
      `LEFT JOIN "ALL_CONSTRAINTS" "CON" ON "CON"."OWNER" = "C"."OWNER" AND "CON"."CONSTRAINT_NAME" = "C"."INDEX_NAME" ` +
      `WHERE (${columnsCondition}) AND "CON"."CONSTRAINT_NAME" IS NULL ` +
      `GROUP BY "C"."INDEX_NAME", "C"."OWNER", "C"."TABLE_NAME", "C"."UNIQUENESS"`;

    const foreignKeysSql =
      `SELECT "C"."CONSTRAINT_NAME", "C"."OWNER", "C"."TABLE_NAME", "COL"."COLUMN_NAME", "REF_COL"."TABLE_NAME" AS "REFERENCED_TABLE_NAME", ` +
      `"REF_COL"."COLUMN_NAME" AS "REFERENCED_COLUMN_NAME", "C"."DELETE_RULE" AS "ON_DELETE" ` +
      `FROM "ALL_CONSTRAINTS" "C" ` +
      `INNER JOIN "ALL_CONS_COLUMNS" "COL" ON "COL"."OWNER" = "C"."OWNER" AND "COL"."CONSTRAINT_NAME" = "C"."CONSTRAINT_NAME" ` +
      `INNER JOIN "ALL_CONS_COLUMNS" "REF_COL" ON "REF_COL"."OWNER" = "C"."R_OWNER" AND "REF_COL"."CONSTRAINT_NAME" = "C"."R_CONSTRAINT_NAME" AND "REF_COL"."POSITION" = "COL"."POSITION" ` +
      `WHERE (${columnsCondition}) AND "C"."CONSTRAINT_TYPE" = 'R'`;

    const constraintsSql =
      `SELECT "C"."CONSTRAINT_NAME", "C"."CONSTRAINT_TYPE", "C"."OWNER", "C"."TABLE_NAME", "COL"."COLUMN_NAME", "C"."SEARCH_CONDITION" ` +
      `FROM "ALL_CONSTRAINTS" "C" ` +
      `INNER JOIN "ALL_CONS_COLUMNS" "COL" ON "COL"."OWNER" = "C"."OWNER" AND "COL"."CONSTRAINT_NAME" = "C"."CONSTRAINT_NAME" ` +
      `WHERE (${columnsCondition}) AND "C"."CONSTRAINT_TYPE" IN ('C', 'U', 'P') AND "C"."GENERATED" = 'USER NAME'`;

    const [dbColumns, dbIndices, dbForeignKeys, dbConstraints] =
      (await Promise.all([
        this.queryCatalog(columnsSql, columnsParameters),
        this.queryCatalog(indicesSql, columnsParameters),
        this.queryCatalog(foreignKeysSql, columnsParameters),
        this.queryCatalog(constraintsSql, columnsParameters),
      ])) as [
        Array<Record<string, unknown>>,
        Array<Record<string, unknown>>,
        Array<Record<string, unknown>>,
        Array<Record<string, unknown>>,
      ];

    // create tables for loaded tables
    return Promise.all(
      dbTables.map(async (dbTable) => {
        const table = new Table();
        const owner =
          dbTable.OWNER === currentSchema &&
          (!this.driver.options.schema ||
            this.driver.options.schema === currentSchema)
            ? undefined
            : dbTable.OWNER;
        table.database = currentDatabase;
        table.schema = dbTable.OWNER;
        table.name = this.driver.buildTableName(dbTable.TABLE_NAME, owner);

        // create columns from the loaded columns
        table.columns = await Promise.all(
          dbColumns
            .filter(
              (dbColumn) =>
                dbColumn.OWNER === dbTable.OWNER &&
                dbColumn.TABLE_NAME === dbTable.TABLE_NAME &&
                // Filter out auto-generated virtual columns,
                // since TypeORM will have no info about them.
                !(
                  dbColumn.VIRTUAL_COLUMN === 'YES' &&
                  dbColumn.USER_GENERATED === 'NO'
                )
            )
            .map(async (dbColumn) => {
              const columnConstraints = dbConstraints.filter(
                (dbConstraint) =>
                  dbConstraint.OWNER === dbColumn.OWNER &&
                  dbConstraint.TABLE_NAME === dbColumn.TABLE_NAME &&
                  dbConstraint.COLUMN_NAME === dbColumn.COLUMN_NAME
              );

              const uniqueConstraints = columnConstraints.filter(
                (constraint) => constraint.CONSTRAINT_TYPE === 'U'
              );
              const isConstraintComposite = uniqueConstraints.every(
                (uniqueConstraint) => {
                  return dbConstraints.some(
                    (dbConstraint) =>
                      dbConstraint.OWNER === dbColumn.OWNER &&
                      dbConstraint.TABLE_NAME === dbColumn.TABLE_NAME &&
                      dbConstraint.COLUMN_NAME !== dbColumn.COLUMN_NAME &&
                      dbConstraint.CONSTRAINT_NAME ===
                        uniqueConstraint.CONSTRAINT_NAME &&
                      dbConstraint.CONSTRAINT_TYPE === 'U'
                  );
                }
              );

              const tableColumn = new TableColumn();
              tableColumn.name = dbColumn.COLUMN_NAME as string;
              tableColumn.type = (dbColumn.DATA_TYPE as string).toLowerCase();
              if (tableColumn.type.includes('('))
                tableColumn.type = tableColumn.type.replace(/\([0-9]*\)/, '');

              // check only columns that have length property
              if (
                this.driver.withLengthColumnTypes.includes(
                  tableColumn.type as ColumnType
                )
              ) {
                const length = (
                  tableColumn.type === 'raw'
                    ? (dbColumn.DATA_LENGTH as number)
                    : (dbColumn.CHAR_COL_DECL_LENGTH as number)
                ).toString();
                tableColumn.length =
                  length &&
                  !this.isDefaultColumnLength(table, tableColumn, length)
                    ? length
                    : '';
              }

              if (
                tableColumn.type === 'number' ||
                tableColumn.type === 'float'
              ) {
                if (
                  (dbColumn.DATA_PRECISION as number | null) !== null &&
                  !this.isDefaultColumnPrecision(
                    table,
                    tableColumn,
                    dbColumn.DATA_PRECISION as number
                  )
                )
                  tableColumn.precision = dbColumn.DATA_PRECISION as number;
                if (
                  (dbColumn.DATA_SCALE as number | null) !== null &&
                  !this.isDefaultColumnScale(
                    table,
                    tableColumn,
                    dbColumn.DATA_SCALE as number
                  )
                )
                  tableColumn.scale = dbColumn.DATA_SCALE as number;
              } else if (
                (tableColumn.type === 'timestamp' ||
                  tableColumn.type === 'timestamp with time zone' ||
                  tableColumn.type === 'timestamp with local time zone') &&
                (dbColumn.DATA_SCALE as number | null) !== null
              ) {
                tableColumn.precision = !this.isDefaultColumnPrecision(
                  table,
                  tableColumn,
                  dbColumn.DATA_SCALE as number
                )
                  ? (dbColumn.DATA_SCALE as number)
                  : undefined;
              }

              tableColumn.default =
                dbColumn.DATA_DEFAULT !== null &&
                dbColumn.DATA_DEFAULT !== undefined &&
                dbColumn.VIRTUAL_COLUMN === 'NO' &&
                String(dbColumn.DATA_DEFAULT).trim() !== 'NULL'
                  ? (tableColumn.default = String(dbColumn.DATA_DEFAULT).trim())
                  : undefined;

              const primaryConstraint = columnConstraints.find(
                (constraint) => constraint.CONSTRAINT_TYPE === 'P'
              );
              if (primaryConstraint) {
                tableColumn.isPrimary = true;
                // find another columns involved in primary key constraint
                const anotherPrimaryConstraints = dbConstraints.filter(
                  (constraint) =>
                    constraint.OWNER === dbColumn.OWNER &&
                    constraint.TABLE_NAME === dbColumn.TABLE_NAME &&
                    constraint.COLUMN_NAME !== dbColumn.COLUMN_NAME &&
                    constraint.CONSTRAINT_TYPE === 'P'
                );

                // collect all column names
                const columnNames = anotherPrimaryConstraints.map(
                  (constraint) => constraint.COLUMN_NAME as string
                );
                columnNames.push(dbColumn.COLUMN_NAME as string);

                // build default primary key constraint name
                const pkName = this.connection.namingStrategy.primaryKeyName(
                  table,
                  columnNames
                );

                // if primary key has user-defined constraint name, write it in table column
                if ((primaryConstraint.CONSTRAINT_NAME as string) !== pkName) {
                  tableColumn.primaryKeyConstraintName =
                    primaryConstraint.CONSTRAINT_NAME as string;
                }
              }

              tableColumn.isNullable = (dbColumn.NULLABLE as string) === 'Y';
              tableColumn.isUnique =
                uniqueConstraints.length > 0 && !isConstraintComposite;
              tableColumn.isGenerated =
                (dbColumn.IDENTITY_COLUMN as string) === 'YES';
              if (tableColumn.isGenerated) {
                tableColumn.generationStrategy = 'increment';
                tableColumn.default = undefined;
              }
              tableColumn.comment = ''; // todo

              if ((dbColumn.VIRTUAL_COLUMN as string) === 'YES') {
                tableColumn.generatedType = 'VIRTUAL';

                const asExpressionQuery = this.selectTypeormMetadataSql({
                  table: dbTable.TABLE_NAME,
                  type: MetadataTableType.GENERATED_COLUMN,
                  name: tableColumn.name,
                });

                const results = (await this.queryCatalog(
                  asExpressionQuery.query,
                  asExpressionQuery.parameters
                )) as Array<Record<string, unknown>>;
                if (results.length > 0 && 'value' in results[0]!) {
                  tableColumn.asExpression = results[0].value as string;
                } else {
                  tableColumn.asExpression = '';
                }
              }

              return tableColumn;
            })
        );

        // find unique constraints of table, group them by constraint name and build TableUnique.
        const tableUniqueConstraints = OrmUtils.uniq(
          dbConstraints.filter((dbConstraint) => {
            return (
              dbConstraint.TABLE_NAME === dbTable.TABLE_NAME &&
              dbConstraint.OWNER === dbTable.OWNER &&
              dbConstraint.CONSTRAINT_TYPE === 'U'
            );
          }),
          (dbConstraint) => dbConstraint.CONSTRAINT_NAME as string
        );

        table.uniques = tableUniqueConstraints.map((constraint) => {
          const uniques = dbConstraints.filter(
            (dbC) => dbC.CONSTRAINT_NAME === constraint.CONSTRAINT_NAME
          );
          return new TableUnique({
            name: constraint.CONSTRAINT_NAME as string,
            columnNames: uniques.map((u) => u.COLUMN_NAME as string),
          });
        });

        // find check constraints of table, group them by constraint name and build TableCheck.
        const tableCheckConstraints = OrmUtils.uniq(
          dbConstraints.filter((dbConstraint) => {
            return (
              dbConstraint.TABLE_NAME === dbTable.TABLE_NAME &&
              dbConstraint.OWNER === dbTable.OWNER &&
              dbConstraint.CONSTRAINT_TYPE === 'C'
            );
          }),
          (dbConstraint) => dbConstraint.CONSTRAINT_NAME as string
        );

        table.checks = tableCheckConstraints.map((constraint) => {
          const checks = dbConstraints.filter(
            (dbC) =>
              dbC.TABLE_NAME === constraint.TABLE_NAME &&
              dbC.OWNER === constraint.OWNER &&
              dbC.CONSTRAINT_NAME === constraint.CONSTRAINT_NAME
          );
          return new TableCheck({
            name: constraint.CONSTRAINT_NAME as string,
            columnNames: checks.map((c) => c.COLUMN_NAME as string),
            expression: constraint.SEARCH_CONDITION as string | undefined,
          });
        });

        // find foreign key constraints of table, group them by constraint name and build TableForeignKey.
        const tableForeignKeyConstraints = OrmUtils.uniq(
          dbForeignKeys.filter(
            (dbForeignKey) =>
              dbForeignKey.OWNER === dbTable.OWNER &&
              dbForeignKey.TABLE_NAME === dbTable.TABLE_NAME
          ),
          (dbForeignKey) => dbForeignKey.CONSTRAINT_NAME as string
        );

        table.foreignKeys = tableForeignKeyConstraints.map((dbForeignKey) => {
          const foreignKeys = dbForeignKeys.filter(
            (dbFk) =>
              dbFk.TABLE_NAME === dbForeignKey.TABLE_NAME &&
              dbFk.OWNER === dbForeignKey.OWNER &&
              dbFk.CONSTRAINT_NAME === dbForeignKey.CONSTRAINT_NAME
          );
          return new TableForeignKey({
            name: dbForeignKey.CONSTRAINT_NAME as string,
            columnNames: foreignKeys.map((dbFk) => dbFk.COLUMN_NAME as string),
            referencedDatabase: table.database,
            referencedSchema: dbForeignKey.OWNER as string,
            referencedTableName: dbForeignKey.REFERENCED_TABLE_NAME as string,
            referencedColumnNames: foreignKeys.map(
              (dbFk) => dbFk.REFERENCED_COLUMN_NAME as string
            ),
            onDelete: dbForeignKey.ON_DELETE as string | undefined,
            onUpdate: 'NO ACTION', // Oracle does not have onUpdate option in FK's, but we need it for proper synchronization
          });
        });

        // Attempt to map auto-generated virtual columns to their
        // referenced columns, through its 'DATA_DEFAULT' property.
        //
        // An example of this happening is when a column of type
        // TIMESTAMP WITH TIME ZONE is indexed. Oracle will create a
        // virtual column of type TIMESTAMP with a default value of
        // SYS_EXTRACT_UTC(<column>).
        const autoGenVirtualDbColumns = dbColumns
          .filter(
            (dbColumn) =>
              dbColumn.OWNER === dbTable.OWNER &&
              dbColumn.TABLE_NAME === dbTable.TABLE_NAME &&
              (dbColumn.VIRTUAL_COLUMN as string) === 'YES' &&
              (dbColumn.USER_GENERATED as string) === 'NO'
          )
          .reduce<Record<string, string>>((acc, x) => {
            const referencedDbColumn = dbColumns.find((dbColumn) =>
              (x.DATA_DEFAULT as string).includes(
                dbColumn.COLUMN_NAME as string
              )
            );

            if (!referencedDbColumn) return acc;

            return {
              ...acc,
              [x.COLUMN_NAME as string]:
                referencedDbColumn.COLUMN_NAME as string,
            };
          }, {});

        // create TableIndex objects from the loaded indices
        table.indices = dbIndices
          .filter(
            (dbIndex) =>
              dbIndex.TABLE_NAME === dbTable.TABLE_NAME &&
              dbIndex.OWNER === dbTable.OWNER
          )
          .map((dbIndex) => {
            //
            const columnNames = (dbIndex.COLUMN_NAMES as string)
              .split(',')
              .map(
                (columnName: string) =>
                  autoGenVirtualDbColumns[columnName] ?? columnName
              );

            return new TableIndex({
              name: dbIndex.INDEX_NAME as string | undefined,
              columnNames,
              isUnique: (dbIndex.UNIQUENESS as string) === 'UNIQUE',
            });
          });

        return table;
      })
    );
  }

  /**
   * Builds and returns SQL for create table.
   */
  protected createTableSql(table: Table, createForeignKeys?: boolean): Query {
    const columnDefinitions = table.columns
      .map((column) => this.buildCreateColumnSql(column))
      .join(', ');
    let sql = `CREATE TABLE ${this.escapePath(table)} (${columnDefinitions}`;

    table.columns
      .filter((column) => column.isUnique)
      .forEach((column) => {
        const isUniqueExist = table.uniques.some(
          (unique) =>
            unique.columnNames.length === 1 &&
            unique.columnNames[0] === column.name
        );
        if (!isUniqueExist)
          table.uniques.push(
            new TableUnique({
              name: this.connection.namingStrategy.uniqueConstraintName(table, [
                column.name,
              ]),
              columnNames: [column.name],
            })
          );
      });

    if (table.uniques.length > 0) {
      const uniquesSql = table.uniques
        .map((unique) => {
          const uniqueName = unique.name
            ? unique.name
            : this.connection.namingStrategy.uniqueConstraintName(
                table,
                unique.columnNames
              );
          const columnNames = unique.columnNames
            .map((columnName) => `"${columnName}"`)
            .join(', ');
          return `CONSTRAINT "${uniqueName}" UNIQUE (${columnNames})`;
        })
        .join(', ');

      sql += `, ${uniquesSql}`;
    }

    if (table.checks.length > 0) {
      const checksSql = table.checks
        .map((check) => {
          const checkName = check.name
            ? check.name
            : this.connection.namingStrategy.checkConstraintName(
                table,
                check.expression!
              );
          return `CONSTRAINT "${checkName}" CHECK (${check.expression})`;
        })
        .join(', ');

      sql += `, ${checksSql}`;
    }

    if (table.foreignKeys.length > 0 && createForeignKeys) {
      const foreignKeysSql = table.foreignKeys
        .map((fk) => {
          const columnNames = fk.columnNames
            .map((columnName) => `"${columnName}"`)
            .join(', ');
          if (!fk.name)
            fk.name = this.connection.namingStrategy.foreignKeyName(
              table,
              fk.columnNames,
              this.getTablePath(fk),
              fk.referencedColumnNames
            );
          const referencedColumnNames = fk.referencedColumnNames
            .map((columnName) => `"${columnName}"`)
            .join(', ');
          let constraint = `CONSTRAINT "${
            fk.name
          }" FOREIGN KEY (${columnNames}) REFERENCES ${this.escapePath(
            this.getTablePath(fk)
          )} (${referencedColumnNames})`;
          if (fk.onDelete && fk.onDelete !== 'NO ACTION') {
            // Oracle does not support NO ACTION, but we set NO ACTION by default in EntityMetadata
            constraint += ` ON DELETE ${fk.onDelete}`;
          }
          return constraint;
        })
        .join(', ');

      sql += `, ${foreignKeysSql}`;
    }

    const primaryColumns = table.columns.filter((column) => column.isPrimary);
    if (primaryColumns.length > 0) {
      const primaryKeyName = primaryColumns[0]!.primaryKeyConstraintName
        ? primaryColumns[0]!.primaryKeyConstraintName
        : this.connection.namingStrategy.primaryKeyName(
            table,
            primaryColumns.map((column) => column.name)
          );

      const columnNames = primaryColumns
        .map((column) => `"${column.name}"`)
        .join(', ');
      sql += `, CONSTRAINT "${primaryKeyName}" PRIMARY KEY (${columnNames})`;
    }

    sql += `)`;

    return new Query(sql);
  }

  /**
   * Builds drop table sql.
   */
  protected dropTableSql(
    tableOrName: Table | string,
    ifExist?: boolean
  ): Query {
    const query = ifExist
      ? `DROP TABLE IF EXISTS ${this.escapePath(tableOrName)}`
      : `DROP TABLE ${this.escapePath(tableOrName)}`;
    return new Query(query);
  }

  protected createViewSql(view: View): Query {
    const materializedClause = view.materialized ? 'MATERIALIZED ' : '';
    if (typeof view.expression === 'string') {
      return new Query(
        `CREATE ${materializedClause}VIEW ${this.escapePath(view)} AS ${
          view.expression
        }`
      );
    } else {
      return new Query(
        `CREATE ${materializedClause}VIEW ${this.escapePath(
          view
        )} AS ${view.expression(this.connection).getQuery()}`
      );
    }
  }

  protected insertViewDefinitionSql(view: View): Query {
    const expression =
      typeof view.expression === 'string'
        ? view.expression.trim()
        : view.expression(this.connection).getQuery();
    const type = view.materialized
      ? MetadataTableType.MATERIALIZED_VIEW
      : MetadataTableType.VIEW;
    const { schema, tableName } = this.driver.parseTableName(view);
    return this.insertTypeormMetadataSql({
      type: type,
      name: tableName,
      schema: schema,
      value: expression,
    });
  }

  /**
   * Builds drop view sql.
   */
  protected dropViewSql(view: View): Query {
    const materializedClause = view.materialized ? 'MATERIALIZED ' : '';
    return new Query(`DROP ${materializedClause}VIEW ${this.escapePath(view)}`);
  }

  /**
   * Builds remove view sql.
   */
  protected deleteViewDefinitionSql(view: View): Query {
    const type = view.materialized
      ? MetadataTableType.MATERIALIZED_VIEW
      : MetadataTableType.VIEW;
    return this.deleteTypeormMetadataSql({ type, name: view.name });
  }

  /**
   * Builds create index sql.
   */
  protected createIndexSql(table: Table, index: TableIndex): Query {
    const columns = index.columnNames
      .map((columnName) => `"${columnName}"`)
      .join(', ');
    return new Query(
      `CREATE ${index.isUnique ? 'UNIQUE ' : ''}INDEX "${
        index.name
      }" ON ${this.escapePath(table)} (${columns})`
    );
  }

  /**
   * Builds drop index sql.
   */
  protected dropIndexSql(indexOrName: TableIndex | string): Query {
    const indexName = InstanceChecker.isTableIndex(indexOrName)
      ? indexOrName.name
      : indexOrName;
    return new Query(`DROP INDEX "${indexName}"`);
  }

  /**
   * Builds create primary key sql.
   */
  protected createPrimaryKeySql(
    table: Table,
    columnNames: Array<string>,
    constraintName?: string
  ): Query {
    const primaryKeyName = constraintName
      ? constraintName
      : this.connection.namingStrategy.primaryKeyName(table, columnNames);

    const columnNamesString = columnNames
      .map((columnName) => `"${columnName}"`)
      .join(', ');

    return new Query(
      `ALTER TABLE ${this.escapePath(
        table
      )} ADD CONSTRAINT "${primaryKeyName}" PRIMARY KEY (${columnNamesString})`
    );
  }

  /**
   * Builds drop primary key sql.
   */
  protected dropPrimaryKeySql(table: Table): Query {
    if (!table.primaryColumns.length)
      throw new TypeORMError(`Table ${table} has no primary keys.`);

    const columnNames = table.primaryColumns.map((column) => column.name);
    const constraintName = table.primaryColumns[0]!.primaryKeyConstraintName;
    const primaryKeyName = constraintName
      ? constraintName
      : this.connection.namingStrategy.primaryKeyName(table, columnNames);

    return new Query(
      `ALTER TABLE ${this.escapePath(
        table
      )} DROP CONSTRAINT "${primaryKeyName}"`
    );
  }

  /**
   * Builds create unique constraint sql.
   */
  protected createUniqueConstraintSql(
    table: Table,
    uniqueConstraint: TableUnique
  ): Query {
    const columnNames = uniqueConstraint.columnNames
      .map((column) => `"` + column + `"`)
      .join(', ');
    return new Query(
      `ALTER TABLE ${this.escapePath(table)} ADD CONSTRAINT "${
        uniqueConstraint.name
      }" UNIQUE (${columnNames})`
    );
  }

  /**
   * Builds drop unique constraint sql.
   */
  protected dropUniqueConstraintSql(
    table: Table,
    uniqueOrName: TableUnique | string
  ): Query {
    const uniqueName = InstanceChecker.isTableUnique(uniqueOrName)
      ? uniqueOrName.name
      : uniqueOrName;
    return new Query(
      `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${uniqueName}"`
    );
  }

  /**
   * Builds create check constraint sql.
   */
  protected createCheckConstraintSql(
    table: Table,
    checkConstraint: TableCheck
  ): Query {
    return new Query(
      `ALTER TABLE ${this.escapePath(table)} ADD CONSTRAINT "${
        checkConstraint.name
      }" CHECK (${checkConstraint.expression})`
    );
  }

  /**
   * Builds drop check constraint sql.
   */
  protected dropCheckConstraintSql(
    table: Table,
    checkOrName: TableCheck | string
  ): Query {
    const checkName = InstanceChecker.isTableCheck(checkOrName)
      ? checkOrName.name
      : checkOrName;
    return new Query(
      `ALTER TABLE ${this.escapePath(table)} DROP CONSTRAINT "${checkName}"`
    );
  }

  /**
   * Builds create foreign key sql.
   */
  protected createForeignKeySql(
    table: Table,
    foreignKey: TableForeignKey
  ): Query {
    const columnNames = foreignKey.columnNames
      .map((column) => `"` + column + `"`)
      .join(', ');
    const referencedColumnNames = foreignKey.referencedColumnNames
      .map((column) => `"` + column + `"`)
      .join(',');
    let sql =
      `ALTER TABLE ${this.escapePath(table)} ADD CONSTRAINT "${
        foreignKey.name
      }" FOREIGN KEY (${columnNames}) ` +
      `REFERENCES ${this.escapePath(
        this.getTablePath(foreignKey)
      )} (${referencedColumnNames})`;
    // Oracle does not support NO ACTION, but we set NO ACTION by default in EntityMetadata
    if (foreignKey.onDelete && foreignKey.onDelete !== 'NO ACTION') {
      sql += ` ON DELETE ${foreignKey.onDelete}`;
    }
    return new Query(sql);
  }

  /**
   * Builds drop foreign key sql.
   */
  protected dropForeignKeySql(
    table: Table,
    foreignKeyOrName: TableForeignKey | string
  ): Query {
    const foreignKeyName = InstanceChecker.isTableForeignKey(foreignKeyOrName)
      ? foreignKeyOrName.name
      : foreignKeyOrName;
    return new Query(
      `ALTER TABLE ${this.escapePath(
        table
      )} DROP CONSTRAINT "${foreignKeyName}"`
    );
  }

  /**
   * Builds a query for create column.
   */
  protected buildCreateColumnSql(column: TableColumn): string {
    let c = `"${column.name}" ` + this.driver.createFullType(column);
    if (column.charset) c += ' CHARACTER SET ' + column.charset;
    if (column.collation) c += ' COLLATE ' + column.collation;

    if (column.asExpression) c += ` AS (${column.asExpression}) VIRTUAL`;

    if (column.default !== undefined && column.default !== null)
      // DEFAULT must be placed before NOT NULL
      c += ' DEFAULT ' + column.default;
    if (!column.isNullable && !column.isGenerated)
      // NOT NULL is not supported with GENERATED
      c += ' NOT NULL';
    if (column.isGenerated && column.generationStrategy === 'increment')
      c += ' GENERATED BY DEFAULT AS IDENTITY';

    return c;
  }

  /**
   * Escapes given table or view path.
   */
  protected escapePath(target: Table | View | string): string {
    // Ignore database when escaping paths
    const { schema, tableName } = this.driver.parseTableName(target);

    if (schema && schema !== this.driver.schema) {
      return `"${schema}"."${tableName}"`;
    }

    return `"${tableName}"`;
  }

  /**
   * Change table comment.
   */
  public changeTableComment(
    _tableOrName: Table | string,
    _comment?: string
  ): Promise<void> {
    throw new TypeORMError(
      `oracle driver does not support change table comment.`
    );
  }
}
