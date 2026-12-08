import { DEFAULT_RESOURCE_LIMITS } from '../../utils/resource-limits.js';
import { ServerError } from '../../utils/server-error.js';
import { SqlIdentifier } from '../../utils/sql-identifier.js';
import { DatabaseNotify } from '../abstract/database-notify.js';

import { PostgresSqlCommand } from './postgres-sql.js';

import type { ILoggerModule } from '../../types/logger.types.js';
import type {
  INotifyRetryOptions,
  IPostgresNotifyRestoreSettings,
  TNotifyCallbackGeneric,
} from '../../types/notification.types.js';
import type { PostgresConnection } from './postgres-connection.js';
import type { Client } from 'pg';

export class PostgresNotify extends DatabaseNotify<Client> {
  private readonly pendingRegistrationChannels = new Set<string>();
  private readonly notificationQueues = new Map<
    string,
    { tail: Promise<void>; size: number }
  >();
  private readonly closingNotificationChannels = new Set<string>();

  public constructor(
    private readonly postgresConnection: PostgresConnection,
    protected override readonly logger: ILoggerModule,
    private readonly listenEventName?: string,
    private readonly maxNotificationQueue = DEFAULT_RESOURCE_LIMITS.maxNotificationQueue
  ) {
    super(logger, postgresConnection);
  }

  /**
   * Gets the LISTEN command used to receive package metadata update events.
   * @returns configured package update LISTEN command.
   */
  public getPackagesNotifySql(): string {
    if (this.listenEventName)
      return PostgresSqlCommand.generateNotifyUpdatePackage(
        this.listenEventName
      );
    return PostgresSqlCommand.SQL_GET_NOTIFY_UPDATE_PACKAGE;
  }

  /**
   * Reads the package name from a package-change NOTIFY payload: the
   * `object` field of one JSON object, matched case-insensitively. Other
   * fields are ignored. Any other payload - an array included - is logged
   * without its content and skipped.
   * @param payload - parsed NOTIFY payload, or the raw text when it is not JSON.
   * @returns the package (schema) name, or no name.
   * @example
   * notify.readPackageChangeNotification({ event: 'CREATE', object: 'billing' });
   * // ['billing']
   */
  public readPackageChangeNotification(payload: unknown): Array<string> {
    const packageName = Array.isArray(payload)
      ? null
      : this.readStringField(payload, 'object');
    if (!packageName) {
      this.logger.warn(
        'Ignoring PostgreSQL package notification without a string "object" field'
      );
      return [];
    }
    return [packageName];
  }

  /**
   * Reports whether LISTEN subscriptions can be registered; PostgreSQL
   * supports them in every driver mode.
   * @returns always true.
   */
  public isChangeNotificationSupported(): boolean {
    return true;
  }

  /**
   * Reads one string field of a notification object, matching the field name
   * case-insensitively.
   * @param value - notification object.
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
   * Registers a PostgreSQL LISTEN subscription on a dedicated client.
   * The channel is parsed from `LISTEN channel`, normalized with identifier
   * quoting, and stored under the raw channel name returned by this method.
   * Connection-loss handlers and periodic health checks restore the listener
   * with the same callback and retry options.
   * @param sqlCommand - LISTEN command, for example `LISTEN channel_name`.
   * @param notifyCallback - callback invoked with parsed JSON payload, raw payload, or an empty object.
   * @param options - restore retry options.
   * @returns registered channel name.
   * @throws ServerError when the SQL command is not a LISTEN command or the channel is already active.
   */
  public override async listenNotify<T>(
    sqlCommand: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: INotifyRetryOptions = {}
  ): Promise<string> {
    this.assertCanRegisterNotification();
    this.assertNotificationRetryOptions(options);
    const channelName = this.parseListenChannel(sqlCommand);
    const listenSql = `LISTEN ${SqlIdentifier.quotePostgresIdentifier(
      channelName
    )}`;
    if (
      this.notificationPool.has(channelName) ||
      this.pendingRegistrationChannels.has(channelName)
    ) {
      throw new ServerError(
        `Listener for channel "${channelName}" already registered`
      );
    }
    return this.trackNotificationRegistration(() =>
      this.registerListener(channelName, listenSql, notifyCallback, options)
    );
  }

  private async registerListener<T>(
    channelName: string,
    listenSql: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: INotifyRetryOptions
  ): Promise<string> {
    if (
      this.notificationPool.has(channelName) ||
      this.pendingRegistrationChannels.has(channelName)
    ) {
      throw new ServerError(
        `Listener for channel "${channelName}" already registered`
      );
    }
    this.pendingRegistrationChannels.add(channelName);

    let client: Client | undefined;
    try {
      client = await this.postgresConnection.createSingleConnection();
      this.assertCanRegisterNotification();
      await client.query(listenSql);
      this.assertCanRegisterNotification();
      const registeredClient = client;
      this.postgresConnection.registerConnectionErrorHandler(
        registeredClient,
        () => {
          if (this.notificationPool.get(channelName) !== registeredClient)
            return;
          void this.restoreClientConnectionCallback<T>(
            channelName,
            notifyCallback,
            options
          );
        }
      );
      registeredClient.on('notification', (msg) => {
        if (msg.channel.toLowerCase() === channelName.toLowerCase()) {
          void this.enqueueNotificationPayload<T>(
            channelName,
            registeredClient,
            msg.payload,
            notifyCallback
          );
        }
        return;
      });
      this.notificationPool.set(channelName, registeredClient);
      this.markNotificationActive(channelName);
      this.startConnectionHealthCheck({
        channelName,
        connection: registeredClient,
        intervalMs: PostgresNotify.CONNECTION_HEALTH_CHECK_INTERVAL_MS,
        isHealthy: (connection) =>
          this.postgresConnection.isSingleConnectionHealthy(connection),
        restore: () =>
          this.restoreClientConnectionCallback<T>(
            channelName,
            notifyCallback,
            options
          ),
      });
      this.logger.log(
        `Successfully registered listener for channel: ${channelName}`
      );
      return channelName;
    } catch (error: unknown) {
      this.logger.error(
        `Error registering notification listener: ${(error as Error).message}`,
        (error as Error).stack
      );
      if (client) await this.postgresConnection.closeSingleConnection(client);
      throw error;
    } finally {
      this.pendingRegistrationChannels.delete(channelName);
    }
  }

  private enqueueNotificationPayload<T>(
    channelName: string,
    client: Client,
    rawPayload: string | undefined,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>
  ): Promise<void> {
    if (this.closingNotificationChannels.has(channelName)) {
      return Promise.resolve();
    }
    const queue = this.notificationQueues.get(channelName) ?? {
      tail: Promise.resolve(),
      size: 0,
    };
    if (queue.size >= this.maxNotificationQueue) {
      this.logger.error(
        `PostgreSQL notification queue limit (${this.maxNotificationQueue}) exceeded for channel ${channelName}; dropping event`
      );
      return Promise.resolve();
    }
    queue.size += 1;
    const processPayload = (): void | Promise<void> => {
      if (this.notificationPool.get(channelName) !== client) return;
      return this.handleNotificationPayload(
        channelName,
        rawPayload,
        notifyCallback
      );
    };
    const current = queue.tail.then(processPayload, processPayload);
    queue.tail = current;
    this.notificationQueues.set(channelName, queue);
    return current.finally(() => {
      queue.size -= 1;
      if (queue.size === 0 && queue.tail === current) {
        this.notificationQueues.delete(channelName);
      }
    });
  }

  private parseListenChannel(sqlCommand: string): string {
    const match =
      /^LISTEN\s+(?:"([A-Za-z_][A-Za-z0-9_$#]*)"|([A-Za-z_][A-Za-z0-9_$#]*))\s*;?$/i.exec(
        sqlCommand.trim()
      );
    const channelName = match?.[1] ?? match?.[2]?.toLowerCase();
    if (!channelName) {
      throw new ServerError(
        'SQL command must contain LISTEN for notification, example: LISTEN'
      );
    }
    if (Buffer.byteLength(channelName, 'utf8') > 63) {
      throw new ServerError('PostgreSQL LISTEN channel exceeds 63 UTF-8 bytes');
    }
    return channelName;
  }

  private async handleNotificationPayload<T>(
    channelName: string,
    rawPayload: string | undefined,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>
  ): Promise<void> {
    let payload: TNotifyCallbackGeneric<T>;
    try {
      payload = (
        rawPayload ? (JSON.parse(rawPayload) as T) : {}
      ) as TNotifyCallbackGeneric<T>;
    } catch {
      this.logger.error(
        `Error parsing JSON payload in notification from channel ${channelName}; payload length: ${Buffer.byteLength(rawPayload ?? '')}`
      );
      payload = rawPayload as TNotifyCallbackGeneric<T>;
    }

    // A NOTIFY payload is application data, not a procedure result, so it is
    // never read as an error envelope: the callback decides what it means.
    try {
      await notifyCallback(payload);
    } catch (error) {
      this.logger.error(
        `Unhandled notification callback error for channel "${channelName}": ${
          (error as Error).message
        }`,
        (error as Error).stack
      );
    }
  }

  /**
   * Unregisters a PostgreSQL notification listener.
   * Restore attempts and health checks are stopped first. If the client is
   * still healthy, UNLISTEN is sent before closing the dedicated connection.
   * @param channel - registered channel name.
   */
  public override async unlistenNotify(channel: string): Promise<void> {
    await this.closeNotificationSubscription(channel);
  }

  /**
   * Releases one PostgreSQL LISTEN registration on a live client.
   * @param channel - registered channel name to unlisten.
   * @param client - live notification client.
   */
  protected override async unsubscribeNotificationConnection(
    channel: string,
    client: Client
  ): Promise<void> {
    await client.query(
      `UNLISTEN ${SqlIdentifier.quotePostgresIdentifier(channel)}`
    );
  }

  protected override beginNotificationQueueClose(
    channelName: string
  ): Promise<void> | undefined {
    this.closingNotificationChannels.add(channelName);
    return this.notificationQueues.get(channelName)?.tail;
  }

  protected override completeNotificationQueueClose(channelName: string): void {
    this.notificationQueues.delete(channelName);
    this.closingNotificationChannels.delete(channelName);
  }

  /**
   * Schedules a guarded restore for a PostgreSQL listener.
   * Duplicate restore attempts for the same channel are ignored. Retry timing
   * comes from options when provided, otherwise from DatabaseNotify defaults.
   * @param channelName - channel to restore.
   * @param notifyCallback - callback to reattach to the restored listener.
   * @param options - restore retry options.
   * @param maxRetries - maximum attempts before the long retry delay.
   * @param retryDelayMs - delay between regular retry attempts.
   * @param currentRetry - initial retry counter.
   */
  private async restoreClientConnectionCallback<T>(
    channelName: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: INotifyRetryOptions = {},
    maxRetries = options.maxRetries ?? PostgresNotify.RESTORE_MAX_RETRIES,
    retryDelayMs = options.retryDelayMs ??
      PostgresNotify.RESTORE_RETRY_DELAY_MS,
    currentRetry = PostgresNotify.RESTORE_CURRENT_RETRY
  ): Promise<void> {
    await this.restoreNotification<IPostgresNotifyRestoreSettings<T>>({
      channelName,
      settings: {
        notifyCallback,
        options,
      },
      maxRetries,
      retryDelayMs,
      currentRetry,
      retryAfterMaxDelayMs:
        options.retryAfterMaxDelayMs ??
        PostgresNotify.RESTORE_RETRY_AFTER_MAX_DELAY_MS,
      restore: (settings) =>
        this.restoreClientConnection(
          channelName,
          settings.notifyCallback,
          settings.options
        ),
    });
  }

  private async restoreClientConnection<T>(
    channelName: string,
    notifyCallback: (args: TNotifyCallbackGeneric<T>) => void | Promise<void>,
    options: INotifyRetryOptions
  ): Promise<void> {
    await this.closeNotificationSubscription(channelName, false);
    if (this.isNotificationRestoreCancelled(channelName)) return;
    const listenSql = `LISTEN ${SqlIdentifier.quotePostgresIdentifier(
      channelName
    )}`;
    const restoredChannelName = await this.listenNotify(
      listenSql,
      notifyCallback,
      options
    );
    if (this.isNotificationRestoreCancelled(restoredChannelName)) {
      await this.closeNotificationSubscription(restoredChannelName, false);
      return;
    }
    this.logger.log(
      `Successfully restored listener for sqlCommand: ${channelName}`
    );
    return;
  }
}
