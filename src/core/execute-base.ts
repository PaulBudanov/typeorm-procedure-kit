import { randomUUID } from 'crypto';

import { DatabaseErrorHandler } from '../utils/database-error-handler.js';
import { runInKitCall } from '../utils/kit-call-context.js';
import { QueryTimer } from '../utils/query-timer.js';
import { ServerError } from '../utils/server-error.js';

import { reportOperationError } from './report-operation-error.js';

import type { EntityManager } from '../typeorm/entity-manager/EntityManager.js';
import type { TAdapterUtilsClassTypes } from '../types/adapter.types.js';
import type {
  IExecutionOptions,
  TConnectionMode,
} from '../types/config.types.js';
import type { ILoggerModule, TBindingLogMode } from '../types/logger.types.js';
import type {
  IBindingsObjectReturn,
  IProcedureOutBinding,
  IProcedureResult,
} from '../types/utility.types.js';
import type { ConnectionBase } from './connection-base.js';

export class ExecuteBase {
  /**
   * Constructor for ExecuteBase
   * @param connectionBase - connection base object to use for executing queries and procedures
   * @param databaseAdapter - database adapter object to use for serializing and deserializing data
   * @param logger - logger module to use for logging
   */
  public constructor(
    private readonly connectionBase: ConnectionBase,
    private readonly databaseAdapter: TAdapterUtilsClassTypes,
    private readonly logger: ILoggerModule,
    private readonly bindingLogMode: TBindingLogMode = 'metadata-only'
  ) {}

  /**
   * Executes a SQL query or procedure with the given bindings and options.
   *
   * @param sql - SQL query string
   * @param bindings - bindings for the SQL query or procedure
   * @param cursorsNames - names of the cursors to fetch results from
   * @param executionOptions - execution options such as connection mode, setup commands, and query id
   *
   * @returns a promise that resolves with an array of the results of the query or procedure
   */
  public async execute<T>(
    sql: string,
    bindings: IBindingsObjectReturn['bindings'] = [],
    cursorsNames: Array<string> = [],
    executionOptions: IExecutionOptions = {}
  ): Promise<Awaited<Array<T>>> {
    return this.runWithConnection<Awaited<Array<T>>>(
      sql,
      bindings,
      executionOptions,
      (
        client: EntityManager,
        optionsCommands: Array<string>
      ): Promise<Awaited<Array<T>>> =>
        this.databaseAdapter.execute<T>(
          sql,
          client,
          optionsCommands,
          bindings,
          cursorsNames
        ),
      (result: Awaited<Array<T>>, queryId: string): number | undefined => {
        DatabaseErrorHandler.checkForDatabaseError(
          result,
          queryId,
          undefined,
          executionOptions.errorEnvelopeKeys
        );
        return ExecuteBase.resolveRowCount(result);
      }
    );
  }

  /**
   * Executes a stored procedure and returns cursor rows together with all
   * scalar and cursor output bindings.
   */
  public async executeProcedure<
    TRow,
    TOut extends Record<string, unknown> = Record<string, unknown>,
  >(
    sql: string,
    bindings: IBindingsObjectReturn['bindings'] = [],
    cursorsNames: Array<string> = [],
    outBindings: Array<IProcedureOutBinding> = [],
    executionOptions: IExecutionOptions = {}
  ): Promise<IProcedureResult<TRow, TOut>> {
    return this.runWithConnection<IProcedureResult<TRow, TOut>>(
      sql,
      bindings,
      executionOptions,
      (
        client: EntityManager,
        optionsCommands: Array<string>
      ): Promise<IProcedureResult<TRow, TOut>> =>
        this.databaseAdapter.executeProcedure<TRow, TOut>(
          sql,
          client,
          optionsCommands,
          bindings,
          cursorsNames,
          outBindings
        ),
      (
        result: IProcedureResult<TRow, TOut>,
        queryId: string
      ): number | undefined => {
        const { errorEnvelopeKeys } = executionOptions;
        DatabaseErrorHandler.checkForDatabaseError(
          result.rows,
          queryId,
          undefined,
          errorEnvelopeKeys
        );
        DatabaseErrorHandler.checkForDatabaseError(
          result.outBinds,
          queryId,
          undefined,
          errorEnvelopeKeys
        );
        return ExecuteBase.resolveRowCount(result.rows);
      }
    );
  }

  /**
   * Shared scaffold behind every adapter call: query timing, entity manager
   * lifecycle, error wrapping and the mandatory release of the manager.
   *
   * Only the adapter call and the inspection of its result run as a kit call
   * (`runInKitCall`). The entity manager is taken and released outside it: a
   * connection the pool opens here keeps the context it was opened in, and a
   * marked one would make later raw queries on it strict too.
   *
   * @param sql - SQL query string, logged by the query timer
   * @param bindings - bindings for the SQL query or procedure, logged by the query timer
   * @param executionOptions - execution options such as connection mode, setup commands, and query id
   * @param runOperation - adapter call to run against the acquired entity manager
   * @param inspectResult - validates the adapter result and returns the row count to log
   * @returns the adapter result after inspection and release of the connection
   * @throws ServerError or AggregateError for an unsuccessful operation
   */
  private async runWithConnection<TResult>(
    sql: string,
    bindings: IBindingsObjectReturn['bindings'],
    executionOptions: IExecutionOptions,
    runOperation: (
      client: EntityManager,
      optionsCommands: Array<string>
    ) => Promise<TResult>,
    inspectResult: (result: TResult, queryId: string) => number | undefined
  ): Promise<TResult> {
    const {
      mode = 'master',
      optionsCommands = [],
      queryId = randomUUID(),
    } = executionOptions;
    const queryTimer = new QueryTimer(
      sql,
      this.logger,
      queryId,
      bindings,
      this.bindingLogMode
    );
    const client: EntityManager = await this.acquireEntityManager(
      mode,
      queryTimer,
      queryId
    );
    let operationError: Error | undefined;
    try {
      queryTimer.start();
      const [result, rowCount] = await runInKitCall(
        async (): Promise<[TResult, number | undefined]> => {
          const operationResult = await runOperation(client, optionsCommands);
          return [operationResult, inspectResult(operationResult, queryId)];
        }
      );
      queryTimer.success(rowCount);
      return result;
    } catch (error: unknown) {
      const serverError = ServerError.ensure({
        error,
        errorId: queryId,
      });
      operationError = reportOperationError(serverError, () => {
        queryTimer.error(serverError);
      });
      throw operationError;
    } finally {
      await this.releaseEntityManager(client, operationError);
    }
  }

  /**
   * Takes a connection from the pool before the query is reported as started.
   * A pool that never hands one over produces a failure line and nothing else,
   * so the log never shows a query that did not run.
   * @param mode - selects the source connection pool.
   * @param queryTimer - reports acquisition failure for this query.
   * @param queryId - identifies the query when wrapping the acquisition error.
   * @returns the connected entity manager.
   */
  private async acquireEntityManager(
    mode: TConnectionMode,
    queryTimer: QueryTimer,
    queryId: string
  ): Promise<EntityManager> {
    try {
      return await this.connectionBase.getEntityManager(mode);
    } catch (error: unknown) {
      const serverError = ServerError.ensure({
        error,
        errorId: queryId,
      });
      throw reportOperationError(serverError, () => {
        queryTimer.error(serverError);
      });
    }
  }

  /**
   * Row count to log for an adapter result. Statements that do not return a
   * rowset (a non-SELECT, for example) have no row count, so nothing is logged
   * instead of a misleading number.
   */
  private static resolveRowCount(result: unknown): number | undefined {
    return Array.isArray(result) ? result.length : undefined;
  }

  /**
   * Returns the connection to the pool and preserves any earlier failure.
   * @param client - the acquired manager to release.
   * @param operationError - the failure already raised by the operation, if any.
   * @throws the release failure, grouped with the operation failure if both occurred.
   */
  private async releaseEntityManager(
    client: EntityManager,
    operationError: Error | undefined
  ): Promise<void> {
    let releaseFailure: { error: unknown } | undefined;
    try {
      await this.connectionBase.releaseEntityManager(client);
    } catch (releaseError: unknown) {
      if (!operationError) throw releaseError;
      releaseFailure = { error: releaseError };
    }
    if (releaseFailure) {
      throw new AggregateError(
        [operationError, releaseFailure.error],
        'Database operation and connection release both failed',
        { cause: operationError }
      );
    }
  }
}
