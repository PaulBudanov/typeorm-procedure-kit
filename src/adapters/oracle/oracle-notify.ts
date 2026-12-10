import { randomUUID } from 'crypto';

import oracledb from 'oracledb';

import { DEFAULT_RESOURCE_LIMITS } from '../../utils/resource-limits.js';
import { ServerError } from '../../utils/server-error.js';
import { SqlIdentifier } from '../../utils/sql-identifier.js';
import { DatabaseNotify } from '../abstract/database-notify.js';

import { OracleSqlCommand } from './oracle-sql.js';

import type { IOracleCqnRefetchPlan } from '../../interfaces/oracle-notify.interfaces.js';
import type { ILoggerModule } from '../../types/logger.types.js';
import type {
  IOracleNotifyMsg,
  IOracleNotifyRestoreSettings,
  IOracleOptionsNotify,
  TNotifyCallbackGeneric,
  TOracleNormalizeOptionsNotify,
} from '../../types/notification.types.js';
import type { OracleConnection } from './oracle-connection.js';

export class OracleNotify extends DatabaseNotify<
  oracledb.Connection,
  IOracleOptionsNotify
> {
  private static readonly MAX_ROWIDS_PER_QUERY = 1_000;
  /** Error for a subscription node-oracledb cannot register in Thin mode. */
  private static readonly THICK_MODE_REQUIRED_MESSAGE =
    'Oracle change notifications require node-oracledb Thick mode (set libraryPath, or call oracledb.initOracleClient() before initDatabase()) and the CHANGE NOTIFICATION privilege';
  private readonly subscriptionQueues = new Map<
    string,
    { tail: Promise<void>; size: number }
  >();
  private readonly closingSubscriptionChannels = new Set<string>();
  private readonly registrationNames = new WeakMap<
    oracledb.Connection,
    string
  >();
  /**
   * Creates an Oracle notification adapter for Continuous Query Notification.
   * @param oracleConnection - single-connection helper used by CQN subscriptions.
   * @param logger - logger used by notification operations.
   */
  public constructor(
    private readonly oracleConnection: OracleConnection,
    protected override readonly logger: ILoggerModule,
    private readonly maxNotificationQueue = DEFAULT_RESOURCE_LIMITS.maxNotificationQueue,
    private readonly maxNotificationRows = DEFAULT_RESOURCE_LIMITS.maxNotificationRows
  ) {
    super(logger, oracleConnection);
  }
  /**
   * Builds the CQN query used to watch package metadata changes.
   * @param packages - package names to include in the notification query.
   * @returns SQL query for package metadata update notifications.
   * @example
   * const notifySql = dataBase.getPackagesNotifySql(['PACKAGE_NAME_1', 'PACKAGE_NAME_2']);
   */
  public getPackagesNotifySql(packages: Array<string>): string {
    if (packages.length === 0) {
      throw new ServerError(
        'At least one package is required to build Oracle metadata notification SQL'
      );
    }
    const packageConditions = packages
      .map(
        (pkg) =>
          `NAME = '${SqlIdentifier.validateIdentifier(
            pkg,
            'oracle package notification'
          ).toUpperCase()}'`
      )
      .join(' OR ');
    return OracleSqlCommand.SQL_GET_NOTIFY_UPDATE_PACKAGE.replace(
      ':REPLACER_PACKAGES',
      packageConditions
    );
  }

  /**
   * Reads the package names from the rows the package-change CQN query
   * refetched: the NAME field of every row, matched case-insensitively. Other
   * fields are ignored. A payload that is not an array of rows, and each row
   * without a string NAME field, is logged and skipped.
   * @param payload - rows refetched by the package-change CQN query.
   * @returns package names in row order, as the rows hold them.
   * @example
   * notify.readPackageChangeNotification([{ NAME: 'BILLING' }, { NAME: 'REPORTING' }]);
   * // ['BILLING', 'REPORTING']
   */
  public readPackageChangeNotification(payload: unknown): Array<string> {
    if (!Array.isArray(payload)) {
      this.logger.warn(
        'Ignoring Oracle package notification that is not an array of rows'
      );
      return [];
    }
    const rows: ReadonlyArray<unknown> = payload;
    const packageNames: Array<string> = [];
    for (const row of rows) {
      const packageName = this.readStringField(row, 'name');
      if (!packageName) {
        this.logger.warn(
          'Ignoring Oracle package notification without a string NAME field'
        );
        continue;
      }
      packageNames.push(packageName);
    }
    return packageNames;
  }

  /**
   * Reports whether CQN subscriptions can be registered: node-oracledb
   * supports them only in Thick mode.
   * @returns true in Thick mode, false in Thin mode.
   */
  public isChangeNotificationSupported(): boolean {
    return !oracledb.thin;
  }

  /**
   * Reads one string field of a notification row, matching the field name
   * case-insensitively.
   * @param value - notification row.
   * @param fieldName - field name in any letter case.
   * @returns the field value, or null when it is absent or not a string.
   */
  private readStringField(value: unknown, fieldName: string): string | null {
    if (value === null || typeof value !== 'object') return null;
    const entry = Object.entries(value).find(
      ([key]) => key.toLowerCase() === fieldName.toLowerCase()
    );
    return typeof entry?.[1] === 'string' ? entry[1] : null;
  }
  /**
   * Unsubscribes one CQN subscription and closes its dedicated connection.
   * Restore attempts and health checks are stopped first. If the connection is
   * already unhealthy, Oracle unsubscribe is skipped and the connection is
   * closed directly.
   * @param channelName - subscription name returned by listenNotify.
   */
  public override async unlistenNotify(channelName: string): Promise<void> {
    const channelNames = Array.from(
      new Set(
        channelName
          .split(',')
          .map((value) => value.trim())
          .filter((value) => value.length > 0)
      )
    );
    await Promise.all(
      channelNames.map((name) => this.closeNotificationSubscription(name))
    );
  }

  /**
   * Releases one Oracle CQN registration on a live connection.
   * @param channelName - subscription name to unsubscribe.
   * @param connection - live notification connection.
   */
  protected override async unsubscribeNotificationConnection(
    channelName: string,
    connection: oracledb.Connection
  ): Promise<void> {
    await connection.unsubscribe(
      this.registrationNames.get(connection) ?? channelName
    );
    this.registrationNames.delete(connection);
  }

  protected override beginNotificationQueueClose(
    channelName: string
  ): Promise<void> | undefined {
    this.closingSubscriptionChannels.add(channelName);
    return this.subscriptionQueues.get(channelName)?.tail;
  }

  protected override completeNotificationQueueClose(channelName: string): void {
    this.subscriptionQueues.delete(channelName);
    this.closingSubscriptionChannels.delete(channelName);
  }
  /**
   * Registers an Oracle Continuous Query Notification subscription.
   *
   * Oracle uses the provided SQL query as the CQN subscription query and
   * generates an internal UUID subscription name. When Oracle reports changed
   * ROWIDs, the notifier fetches the changed rows and passes them to the
   * callback. When `operations` is an array, a separate subscription is
   * created for each operation and the returned value is a comma-separated
   * list of subscription names.
   *
   * @param sqlCommand - SQL query to subscribe to.
   * @param notifyCallback - callback invoked with changed rows.
   * @param options - CQN and restore retry options.
   * @returns created subscription name or comma-separated subscription names.
   * @throws ServerError when too many per-operation subscriptions are requested.
   * @throws ServerError in node-oracledb Thin mode, before a connection is
   * opened, because CQN needs Thick mode.
   * @throws Error when Oracle subscription registration fails.
   */
  public override async listenNotify<T>(
    sqlCommand: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: IOracleOptionsNotify = {}
  ): Promise<string> {
    this.assertCanRegisterNotification();
    this.assertNotificationRetryOptions(options);
    this.parseCqnRefetchPlan(sqlCommand);
    if (Array.isArray(options.operations)) {
      if (options.operations.length === 0) {
        throw new TypeError(
          'Oracle notification operations must contain at least one operation'
        );
      }
      if (options.operations.length >= 4)
        throw new ServerError(
          'Operations length must be less than 4, use opcode for all operations:  oracledb.CQN_OPCODE_ALL_OPS,'
        );
    }
    if (!this.isChangeNotificationSupported()) {
      throw new ServerError(OracleNotify.THICK_MODE_REQUIRED_MESSAGE);
    }
    return this.trackNotificationRegistration(() =>
      this.registerSubscriptions(sqlCommand, notifyCallback, options)
    );
  }

  private async registerSubscriptions<T>(
    sqlCommand: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: IOracleOptionsNotify
  ): Promise<string> {
    if (Array.isArray(options.operations)) {
      const subscriptions: Array<string> = [];
      try {
        for (const operation of options.operations) {
          const modifyOptions: TOracleNormalizeOptionsNotify = {
            ...options,
            operations: operation,
          };
          const subscription = await this.subscribe<T>(
            randomUUID(),
            sqlCommand,
            notifyCallback,
            modifyOptions
          );
          subscriptions.push(subscription);
        }
      } catch (error) {
        await Promise.allSettled(
          subscriptions.map((subscription) => this.unlistenNotify(subscription))
        );
        throw error;
      }
      return subscriptions.join(', ');
    } else {
      return this.subscribe<T>(
        randomUUID(),
        sqlCommand,
        notifyCallback,
        options as TOracleNormalizeOptionsNotify
      );
    }
  }
  private generateOptions<T>(
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    settings: TOracleNormalizeOptionsNotify,
    sql: string,
    channelName: string,
    connection: oracledb.Connection
  ): oracledb.SubscribeOptions {
    this.parseCqnRefetchPlan(sql);
    const restoreOptions: TOracleNormalizeOptionsNotify = {
      operations: settings.operations,
      qos: settings.qos,
      timeout: settings.timeout,
      clientInitiated: settings.clientInitiated,
      cqnPort: settings.cqnPort,
      maxRetries: settings.maxRetries,
      retryDelayMs: settings.retryDelayMs,
      retryAfterMaxDelayMs: settings.retryAfterMaxDelayMs,
    };
    const isClientInitiated = settings.clientInitiated ?? true;
    const subscribeOptions = {
      sql,
      clientInitiated: isClientInitiated,
      timeout: settings.timeout ?? 60 * 60 * 12,
      operations: settings.operations ?? oracledb.CQN_OPCODE_ALL_OPS,
      qos: settings.qos ?? oracledb.SUBSCR_QOS_ROWIDS,
      port: isClientInitiated ? undefined : settings.cqnPort,
      callback: (msg: oracledb.SubscriptionMessage): Promise<void> =>
        this.enqueueSubscriptionMessage(
          notifyCallback,
          connection,
          channelName,
          subscribeOptions,
          restoreOptions,
          msg
        ),
    };
    return subscribeOptions;
  }

  private enqueueSubscriptionMessage<T>(
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    client: oracledb.Connection,
    channelName: string,
    subscribeUnionOptions: Omit<oracledb.SubscribeOptions, 'callback'>,
    restoreOptions: TOracleNormalizeOptionsNotify,
    msg: IOracleNotifyMsg
  ): Promise<void> {
    if (this.closingSubscriptionChannels.has(channelName)) {
      return Promise.resolve();
    }
    const queue = this.subscriptionQueues.get(channelName) ?? {
      tail: Promise.resolve(),
      size: 0,
    };
    if (queue.size >= this.maxNotificationQueue) {
      this.logger.error(
        `Oracle notification queue limit (${this.maxNotificationQueue}) exceeded for channel ${channelName}; dropping event`
      );
      return Promise.resolve();
    }
    queue.size += 1;
    const processMessage = (): Promise<void> => {
      if (this.notificationPool.get(channelName) !== client) {
        return Promise.resolve();
      }
      return this.makeSubscriptionHandler(
        notifyCallback,
        client,
        channelName,
        subscribeUnionOptions,
        restoreOptions,
        msg
      );
    };
    const current = queue.tail.then(processMessage, processMessage);
    queue.tail = current;
    this.subscriptionQueues.set(channelName, queue);
    return current.finally(() => {
      queue.size -= 1;
      if (queue.size === 0 && queue.tail === current) {
        this.subscriptionQueues.delete(channelName);
      }
    });
  }
  /**
   * Opens a dedicated Oracle connection and registers one CQN subscription on
   * it. This method owns the connection from the moment it is opened: it is
   * either published to the notification pool after Oracle confirms the
   * subscription, or closed here exactly once, whichever step fails - option
   * building included. Callers never hold the connection themselves.
   * @param channelName - logical name, kept for the subscription's lifetime.
   * @param sqlCommand - original subscription SQL used for restore.
   * @param notifyCallback - callback to reattach during restore.
   * @param options - normalized CQN and restore retry options.
   * @param previousConnection - lost connection whose registration may need cleanup.
   * @returns registered subscription name.
   * @throws Error when Oracle subscription registration fails.
   */
  private async subscribe<T>(
    channelName: string,
    sqlCommand: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: TOracleNormalizeOptionsNotify,
    previousConnection?: oracledb.Connection
  ): Promise<string> {
    const connection = await this.oracleConnection.createSingleConnection();
    // Reusing a driver name can keep its old callback or reference a retired OCI subscription.
    const registrationName = previousConnection ? randomUUID() : channelName;
    let isSubscribed = false;
    try {
      this.assertCanRegisterNotification();
      if (previousConnection) {
        await this.releasePreviousRegistration(
          channelName,
          previousConnection,
          connection
        );
        this.assertCanRegisterNotification();
      }
      await connection.subscribe(
        registrationName,
        this.generateOptions<T>(
          notifyCallback,
          options,
          sqlCommand,
          channelName,
          connection
        )
      );
      isSubscribed = true;
      this.assertCanRegisterNotification();
      this.registrationNames.set(connection, registrationName);
      this.notificationPool.set(channelName, connection);
      this.markNotificationActive(channelName);
      this.startConnectionHealthCheck({
        channelName,
        connection,
        intervalMs: OracleNotify.CONNECTION_HEALTH_CHECK_INTERVAL_MS,
        isHealthy: (connection) =>
          this.oracleConnection.isSingleConnectionHealthy(connection),
        restore: () =>
          this.restoreSubscriptionCallback<T>(
            sqlCommand,
            channelName,
            notifyCallback,
            options
          ),
      });
      this.logger.log(
        `Successfully registered subscription for channel: ${channelName}`
      );
      return channelName;
    } catch (error) {
      this.logger.error(
        `Subscription error: ${(error as Error).message}`,
        (error as Error).stack
      );
      if (this.notificationPool.get(channelName) === connection) {
        this.notificationPool.delete(channelName);
        this.stopConnectionHealthCheck(channelName);
        this.clearNotificationRestoreState(channelName);
      }
      const errors: Array<unknown> = [error];
      try {
        if (isSubscribed) {
          await connection.unsubscribe(registrationName);
          this.registrationNames.delete(connection);
        }
      } catch (unsubscribeError) {
        errors.push(unsubscribeError);
      } finally {
        await this.oracleConnection.closeSingleConnection(connection);
      }
      if (errors.length > 1) {
        throw new AggregateError(
          errors,
          'Oracle subscription registration and cleanup failed',
          { cause: error }
        );
      }
      throw error;
    }
  }

  /** Tries to release an old native registration using the replacement connection. */
  private async releasePreviousRegistration(
    channelName: string,
    previousConnection: oracledb.Connection,
    replacement: oracledb.Connection
  ): Promise<void> {
    const previousName = this.registrationNames.get(previousConnection);
    if (!previousName) return;
    try {
      await replacement.unsubscribe(previousName);
      this.registrationNames.delete(previousConnection);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Could not release previous Oracle CQN registration for ${channelName}: ${message}`
      );
    }
  }

  /**
   * Handles Oracle subscription message.
   * Deregistration or shutdown events trigger restore when the message belongs
   * to the current pooled connection. Change events are expanded by ROWID into
   * SELECT queries, and fetched rows are passed to the callback one chunk at a
   * time. A callback error is logged and does not stop the remaining chunks;
   * a refetch error ends the event.
   * @param notifyCallback - callback invoked for changed rows.
   * @param client - Oracle connection that received the message.
   * @param channelName - subscription name.
   * @param subscribeUnionOptions - subscription options without the callback.
   * @param restoreOptions - normalized options reused by restore.
   * @param msg - Oracle subscription message.
   */
  private async makeSubscriptionHandler<T>(
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    client: oracledb.Connection,
    channelName: string,
    subscribeUnionOptions: Omit<oracledb.SubscribeOptions, 'callback'>,
    restoreOptions: TOracleNormalizeOptionsNotify,
    msg: IOracleNotifyMsg
  ): Promise<void> {
    try {
      if (
        (msg.type === oracledb.SUBSCR_EVENT_TYPE_DEREG ||
          msg.type === oracledb.SUBSCR_EVENT_TYPE_SHUTDOWN_ANY ||
          msg.type === oracledb.SUBSCR_EVENT_TYPE_SHUTDOWN) &&
        !msg.registered
      ) {
        if (this.notificationPool.get(channelName) !== client) return;
        await this.restoreSubscriptionCallback<T>(
          subscribeUnionOptions.sql,
          channelName,
          notifyCallback,
          restoreOptions
        );
        return;
      }
      const tables = [
        ...(msg.tables ?? []),
        ...(msg.queries?.flatMap((query) => query.tables ?? []) ?? []),
      ];
      if (tables.length < 1) {
        this.logger.warn('No tables found in subscription message');
        return;
      }
      const refetchPlan = this.parseCqnRefetchPlan(subscribeUnionOptions.sql);
      const affectedTables = new Map<string, Set<string>>();
      let distinctRowIds = 0;
      for (const table of tables) {
        const { name, rows } = table;
        const tableName = SqlIdentifier.validateQualifiedIdentifier(
          name,
          'oracle notification table'
        );
        if (!this.isSameCqnTable(refetchPlan.tableName, tableName)) {
          this.logger.warn(
            `Ignoring Oracle CQN table ${tableName} because the subscription targets ${refetchPlan.tableName}`
          );
          continue;
        }
        if (!rows || rows.length === 0) {
          if (!affectedTables.has(tableName)) {
            affectedTables.set(tableName, new Set<string>());
          }
          continue;
        }

        const tableEntry = affectedTables.get(tableName) ?? new Set<string>();
        for (const { rowid } of rows) {
          const validatedRowId = SqlIdentifier.validateRowId(rowid);
          const previousSize = tableEntry.size;
          tableEntry.add(validatedRowId);
          if (tableEntry.size > previousSize) {
            distinctRowIds += 1;
            if (distinctRowIds > this.maxNotificationRows) {
              this.logger.error(
                `Oracle CQN event exceeds resourceLimits.maxNotificationRows (${this.maxNotificationRows}); dropping event`
              );
              return;
            }
          }
        }
        affectedTables.set(tableName, tableEntry);
      }
      for (const [tableName, rowIds] of affectedTables) {
        if (rowIds.size === 0) {
          this.logger.warn(
            `Oracle CQN event for ${tableName} did not include ROWIDs; skipping unsafe full-table refresh`
          );
          continue;
        }
        const rowIdList = Array.from(rowIds);
        for (
          let offset = 0;
          offset < rowIdList.length;
          offset += OracleNotify.MAX_ROWIDS_PER_QUERY
        ) {
          const chunk = rowIdList.slice(
            offset,
            offset + OracleNotify.MAX_ROWIDS_PER_QUERY
          );
          const bindings = Object.fromEntries(
            chunk.map((rowId, index) => [`rowid_${index}`, rowId])
          );
          const placeholders = Object.keys(bindings)
            .map((name) => `:${name}`)
            .join(', ');
          const sqlQuery = this.buildCqnRefetchSql(refetchPlan, placeholders);
          const result = await client.execute<T>(sqlQuery, bindings, {
            outFormat: oracledb.OUT_FORMAT_OBJECT,
            maxRows: chunk.length + 1,
          });
          const changedRows = (result.rows ?? []) as TNotifyCallbackGeneric<T>;
          if (Array.isArray(changedRows) && changedRows.length > chunk.length) {
            throw new ServerError(
              'Oracle CQN refetch returned more rows than the changed ROWID set'
            );
          }
          // Refetched rows are table data, not a procedure result, so they are
          // never read as an error envelope: a watched table may well have
          // error_code/error_text columns. A callback error is logged and the
          // remaining chunks are still delivered, as PostgreSQL does per payload.
          try {
            await notifyCallback(changedRows);
          } catch (error) {
            this.logger.error(
              `Unhandled notification callback error for channel "${channelName}": ${
                (error as Error).message
              }`,
              (error as Error).stack
            );
          }
        }
      }
    } catch (error) {
      this.logger.error(
        `Subscription error: ${(error as Error).message}`,
        (error as Error).stack
      );
      return;
    }
  }

  private parseCqnRefetchPlan(sql: string): IOracleCqnRefetchPlan {
    const normalizedSql = sql.trim();
    if (normalizedSql.length === 0 || /;|--|\/\*|\*\//.test(normalizedSql)) {
      throw new ServerError(
        'Oracle CQN SQL must be one simple SELECT statement without comments or terminators'
      );
    }
    const syntaxError =
      'Oracle CQN SQL must be a simple single-table SELECT with an optional alias and WHERE clause';
    const select = this.readCqnToken(normalizedSql, 0);
    if (select?.text.toUpperCase() !== 'SELECT')
      throw new ServerError(syntaxError);

    let fromStart = -1;
    let fromEnd = select.end;
    for (
      let token = this.readCqnToken(normalizedSql, select.end);
      token !== undefined;
      token = this.readCqnToken(normalizedSql, token.end)
    ) {
      if (token.text.toUpperCase() === 'FROM') {
        fromStart = token.start;
        fromEnd = token.end;
        break;
      }
    }
    const table = this.readCqnToken(normalizedSql, fromEnd);
    if (
      fromStart < 0 ||
      !table ||
      !/^[A-Za-z_][A-Za-z0-9_$#]*(?:\.[A-Za-z_][A-Za-z0-9_$#]*)?$/u.test(
        table.text
      )
    )
      throw new ServerError(syntaxError);

    const projection = normalizedSql.slice(select.end, fromStart).trim();
    const tableName = SqlIdentifier.validateQualifiedIdentifier(
      table.text,
      'oracle CQN source table'
    );
    let token = this.readCqnToken(normalizedSql, table.end);
    let alias: string | undefined;
    if (token?.text.toUpperCase() === 'AS') {
      token = this.readCqnToken(normalizedSql, token.end);
      if (!token || token.text.toUpperCase() === 'WHERE')
        throw new ServerError(syntaxError);
    }
    if (token && token.text.toUpperCase() !== 'WHERE') {
      alias = SqlIdentifier.validateIdentifier(
        token.text,
        'oracle CQN table alias'
      );
      token = this.readCqnToken(normalizedSql, token.end);
    }
    let predicate: string | undefined;
    if (token) {
      if (token.text.toUpperCase() !== 'WHERE')
        throw new ServerError(syntaxError);
      predicate = normalizedSql.slice(token.end).trim();
      if (predicate.length === 0) throw new ServerError(syntaxError);
    }
    const forbiddenSql =
      /\b(?:SELECT|DISTINCT|JOIN|UNION|INTERSECT|MINUS|GROUP\s+BY|ORDER\s+BY|HAVING|FETCH|OFFSET|CONNECT\s+BY|START\s+WITH|MODEL)\b/i;
    if (
      projection.length === 0 ||
      forbiddenSql.test(projection) ||
      (predicate && forbiddenSql.test(predicate))
    ) {
      throw new ServerError(
        'Oracle CQN SQL uses a construct that cannot be safely refetched by ROWID'
      );
    }
    return { projection, tableName, alias, predicate };
  }

  /** Keeps SQL literals and parenthesized expressions together when locating FROM. */
  private readCqnToken(
    sql: string,
    offset: number
  ): { text: string; start: number; end: number } | undefined {
    let start: number | undefined;
    let quote: string | undefined;
    let parentheses = 0;
    for (let index = offset; index < sql.length; index += 1) {
      const character = sql.charAt(index);
      if (start === undefined) {
        if (/\s/u.test(character)) continue;
        start = index;
      }
      if (quote !== undefined) {
        if (quote.length > 1) {
          if (sql.startsWith(quote, index)) {
            index += quote.length - 1;
            quote = undefined;
          }
        } else if (character === quote) {
          if (sql[index + 1] === quote) index += 1;
          else quote = undefined;
        }
        continue;
      }
      if ((character === 'q' || character === 'Q') && sql[index + 1] === "'") {
        const delimiterCodePoint = sql.codePointAt(index + 2);
        if (delimiterCodePoint === undefined)
          throw new ServerError(
            'Oracle CQN SQL contains an unterminated quoted value'
          );
        const delimiter = String.fromCodePoint(delimiterCodePoint);
        if (/\s/u.test(delimiter))
          throw new ServerError(
            'Oracle CQN SQL contains an invalid quote delimiter'
          );
        const closingDelimiters: Readonly<Record<string, string>> = {
          '[': ']',
          '{': '}',
          '<': '>',
          '(': ')',
        };
        quote = `${closingDelimiters[delimiter] ?? delimiter}'`;
        index += 1 + delimiter.length;
      } else if (character === "'" || character === '"') {
        quote = character;
      } else if (character === '(') {
        parentheses += 1;
      } else if (character === ')') {
        parentheses -= 1;
        if (parentheses < 0)
          throw new ServerError(
            'Oracle CQN SQL contains unbalanced parentheses'
          );
      } else if (parentheses === 0 && /\s/u.test(character)) {
        return { text: sql.slice(start, index), start, end: index };
      }
    }
    if (quote !== undefined) {
      throw new ServerError(
        'Oracle CQN SQL contains an unterminated quoted value'
      );
    }
    if (parentheses !== 0)
      throw new ServerError('Oracle CQN SQL contains unbalanced parentheses');
    if (start === undefined) return undefined;
    return { text: sql.slice(start), start, end: sql.length };
  }

  private isSameCqnTable(
    configuredTable: string,
    changedTable: string
  ): boolean {
    const configuredParts = configuredTable.toUpperCase().split('.');
    const changedParts = changedTable.toUpperCase().split('.');
    if (configuredParts.at(-1) !== changedParts.at(-1)) return false;
    return (
      configuredParts.length === 1 ||
      changedParts.length === 1 ||
      configuredTable.toUpperCase() === changedTable.toUpperCase()
    );
  }

  private buildCqnRefetchSql(
    plan: IOracleCqnRefetchPlan,
    rowIdPlaceholders: string
  ): string {
    const fromSql = plan.alias
      ? `${plan.tableName} ${plan.alias}`
      : plan.tableName;
    const rowIdColumn = plan.alias ? `${plan.alias}.ROWID` : 'ROWID';
    const rowIdPredicate = `${rowIdColumn} IN (${rowIdPlaceholders})`;
    const whereSql = plan.predicate
      ? `(${plan.predicate}) AND ${rowIdPredicate}`
      : rowIdPredicate;
    return `SELECT ${plan.projection} FROM ${fromSql} WHERE ${whereSql}`;
  }

  /**
   * Replaces a lost CQN registration while keeping the caller's channel name.
   * Closing the lost connection is best effort so a failed close cannot stop recovery.
   * @param settings - SQL, callback and options of the lost subscription.
   * @param channelName - subscription name returned to the caller.
   * @param previousConnection - original connection kept across retries for cleanup.
   */
  private async restoreSubscription<T>(
    settings: IOracleNotifyRestoreSettings<T>,
    channelName: string,
    previousConnection: oracledb.Connection | undefined
  ): Promise<void> {
    try {
      try {
        await this.closeNotificationSubscription(channelName, false, false);
      } catch (error: unknown) {
        this.logger.warn(
          `Could not close lost subscription ${channelName} before restoring it: ${
            (error as Error).message
          }`
        );
      }
      if (this.isNotificationRestoreCancelled(channelName)) return;
      await this.subscribe<T>(
        channelName,
        settings.sqlCommand,
        settings.notifyCallback,
        settings.options,
        previousConnection
      );
      if (this.isNotificationRestoreCancelled(channelName)) {
        await this.closeNotificationSubscription(channelName, false, false);
        return;
      }
    } catch (error: unknown) {
      this.stopConnectionHealthCheck(channelName);
      this.clearNotificationRestoreState(channelName);
      throw error;
    }
    this.logger.log(`Successfully restored subscription: ${channelName}`);
    return;
  }

  /**
   * Schedules a guarded restore for an Oracle CQN subscription.
   * Duplicate restore attempts for the same subscription are ignored. Retry
   * timing comes from options when provided, otherwise from DatabaseNotify
   * defaults.
   * @param sqlCommand - original CQN query to subscribe again.
   * @param channelName - subscription name to restore.
   * @param notifyCallback - callback to reattach to the subscription.
   * @param options - normalized CQN and restore retry options.
   * @param maxRetries - maximum attempts before the long retry delay.
   * @param retryDelayMs - delay between regular retry attempts.
   * @param currentRetry - initial retry counter.
   */
  private async restoreSubscriptionCallback<T>(
    sqlCommand: string,
    channelName: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: TOracleNormalizeOptionsNotify,
    maxRetries = options.maxRetries ?? OracleNotify.RESTORE_MAX_RETRIES,
    retryDelayMs = options.retryDelayMs ?? OracleNotify.RESTORE_RETRY_DELAY_MS,
    currentRetry = OracleNotify.RESTORE_CURRENT_RETRY
  ): Promise<void> {
    const previousConnection = this.notificationPool.get(channelName);
    await this.restoreNotification<IOracleNotifyRestoreSettings<T>>({
      channelName,
      settings: {
        sqlCommand,
        notifyCallback,
        options,
      },
      maxRetries,
      retryDelayMs,
      currentRetry,
      retryAfterMaxDelayMs:
        options.retryAfterMaxDelayMs ??
        OracleNotify.RESTORE_RETRY_AFTER_MAX_DELAY_MS,
      restore: (settings) =>
        this.restoreSubscription(settings, channelName, previousConnection),
    });
  }
}
