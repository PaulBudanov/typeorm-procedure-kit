import { randomBytes } from 'node:crypto';

import oracledb from 'oracledb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ServerError } from '../../src/index.js';
import { createLogger } from '../support/helpers.js';

import {
  createOracleIntegrationSettings,
  withKit,
  withOracleConnection,
} from './database-integration.helpers.js';

import type { TOracleDbConfig } from '../../src/index.js';

interface INotificationRow {
  ID: number;
  LABEL: string;
}

interface ISessionIdentity {
  SID: number;
  SERIAL_NUMBER: number;
}

const settings = createOracleIntegrationSettings();
const isThick = Boolean(settings?.config.libraryPath);
const canKillSession = process.env.ORACLE_CQN_ENABLE_SESSION_KILL === '1';
const fixtureSuffix = randomBytes(4).toString('hex');
const rowsTable = `TPK_IT_CQN_ROWS_${fixtureSuffix.toUpperCase()}`;
const packageLog = `TPK_IT_CQN_PKG_LOG_${fixtureSuffix.toUpperCase()}`;
// The prefix and hexadecimal suffix are lowercase.
const packageName = `tpk_it_cqn_pkg_${fixtureSuffix}` as Lowercase<string>;
const procedureName = `${packageName}.read_value`;
const configWithDynamicMetadata = {
  packagesSettings: {
    packages: [packageName],
    procedureObjectList: { readValue: procedureName },
    isNeedDynamicallyUpdatePackagesInfo: true,
    metadataNotificationSql: `SELECT NAME FROM ${packageLog}`,
  },
} satisfies Partial<TOracleDbConfig>;
const watchRows = `SELECT ID, LABEL FROM ${rowsTable}`;
const watchInserts = {
  clientInitiated: true,
  operations: oracledb.CQN_OPCODE_INSERT,
};
const outFormat = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const deliveryWait = { timeout: 15_000, interval: 100 };
const thickRequired =
  'Oracle change notifications require node-oracledb Thick mode (set libraryPath, or call oracledb.initOracleClient() before initDatabase()) and the CHANGE NOTIFICATION privilege';

/** Supplies Oracle credentials to the environment-gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('Oracle integration settings are missing');
  return settings;
}

/** Writes a fixture row within the caller's independent transaction. */
async function insertRow(
  connection: oracledb.Connection,
  row: INotificationRow
): Promise<void> {
  await connection.execute(
    `INSERT INTO ${rowsTable} (ID, LABEL) VALUES (:id, :label)`,
    { id: row.ID, label: row.LABEL },
    { autoCommit: false }
  );
}

/** Creates the first fixture package signature or replaces it with the revised one. */
async function writePackage(
  connection: oracledb.Connection,
  hasLabel: boolean
): Promise<void> {
  const parameters = hasLabel
    ? 'P_VALUE IN NUMBER, P_LABEL IN VARCHAR2, P_RESULT OUT NUMBER'
    : 'P_VALUE IN NUMBER, P_RESULT OUT NUMBER';
  const calculation = hasLabel ? 'P_VALUE + LENGTH(P_LABEL)' : 'P_VALUE';
  await connection.execute(`
    CREATE OR REPLACE PACKAGE ${packageName} AS
      PROCEDURE READ_VALUE(${parameters});
    END ${packageName};
  `);
  await connection.execute(`
    CREATE OR REPLACE PACKAGE BODY ${packageName} AS
      PROCEDURE READ_VALUE(${parameters}) IS
      BEGIN
        P_RESULT := ${calculation};
      END;
    END ${packageName};
  `);
  const diagnostics = await connection.execute(
    `SELECT TYPE, LINE, POSITION, TEXT FROM USER_ERRORS
     WHERE NAME = :name AND ATTRIBUTE = 'ERROR' ORDER BY TYPE, SEQUENCE`,
    { name: packageName.toUpperCase() },
    outFormat
  );
  expect(diagnostics.rows).toEqual([]);
}

/**
 * Reads both identifiers of the exact standalone connection in this test's
 * CQN registration. The adapter exposes diagnostic pool values as unknown.
 */
async function identifySubscriptionSession(
  connection: unknown
): Promise<ISessionIdentity> {
  if (
    typeof connection !== 'object' ||
    connection === null ||
    !('execute' in connection) ||
    typeof connection.execute !== 'function'
  ) {
    throw new Error('The CQN registration has no Oracle connection');
  }
  // Only Oracle's standalone connection occupies this pool entry.
  const subscription = connection as Pick<oracledb.Connection, 'execute'>;
  const result = await subscription.execute<ISessionIdentity>(
    `SELECT SID, SERIAL# AS SERIAL_NUMBER FROM V$SESSION
     WHERE SID = TO_NUMBER(SYS_CONTEXT('USERENV', 'SID'))
       AND USERNAME = SYS_CONTEXT('USERENV', 'SESSION_USER')`,
    [],
    outFormat
  );
  const session = result.rows?.[0];
  if (
    !session ||
    !Number.isSafeInteger(session.SID) ||
    !Number.isSafeInteger(session.SERIAL_NUMBER)
  ) {
    throw new Error('Could not identify the test CQN session');
  }
  return session;
}

describe.skipIf(!settings)(
  'Oracle change notification integration',
  { timeout: 60_000 },
  (): void => {
    const cleanup: Array<string> = [];

    beforeAll(async (): Promise<void> => {
      await withOracleConnection(requireSettings(), async (connection) => {
        await connection.execute(
          `CREATE TABLE ${rowsTable} (ID NUMBER(10) PRIMARY KEY, LABEL VARCHAR2(100))`
        );
        cleanup.unshift(`DROP TABLE ${rowsTable} PURGE`);
        await connection.execute(
          `CREATE TABLE ${packageLog} (NAME VARCHAR2(128) NOT NULL)`
        );
        cleanup.unshift(`DROP TABLE ${packageLog} PURGE`);
        cleanup.unshift(`DROP PACKAGE ${packageName}`);
        await writePackage(connection, false);
      });
    }, 60_000);

    afterAll(async (): Promise<void> => {
      if (cleanup.length === 0) return;
      await withOracleConnection(requireSettings(), async (connection) => {
        for (const statement of cleanup) {
          try {
            await connection.execute(statement);
          } catch (error: unknown) {
            if (
              error instanceof Error &&
              'errorNum' in error &&
              error.errorNum === 4043
            )
              continue;
            throw error;
          }
        }
      });
    }, 60_000);

    it.skipIf(isThick)(
      'rejects explicit Thin CQN and keeps the subscription pool empty',
      async (): Promise<void> => {
        await withKit(requireSettings(), {}, async (kit): Promise<void> => {
          expect(oracledb.thin).toBe(true);
          const callback = vi.fn();
          await expect(
            kit.makeNotify(
              { sql: watchRows, notifyCallback: callback },
              watchInserts
            )
          ).rejects.toMatchObject({
            name: ServerError.name,
            message: thickRequired,
          });
          expect(kit.databaseAdapter.getNotificationPool().size).toBe(0);
          expect(callback).not.toHaveBeenCalled();
        });
      }
    );

    it.skipIf(isThick)(
      'loads initial package metadata and warns once for configured Thin refresh',
      async (): Promise<void> => {
        const logger = createLogger();
        await withKit(
          { ...requireSettings(), logger: { module: logger } },
          configWithDynamicMetadata,
          async (kit): Promise<void> => {
            expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
              `Dynamic package metadata refresh is switched off: ${thickRequired}. Package metadata is loaded once and is not refreshed when packages change.`
            );
            expect(kit.databaseAdapter.getNotificationPool().size).toBe(0);
            await expect(
              kit.call(procedureName, { value: 41 })
            ).resolves.toEqual({
              rows: [],
              outBinds: { p_result: 41 },
            });
          }
        );
      }
    );

    it.skipIf(!isThick)(
      'delivers committed rows from another session and stops delivering after unlisten',
      async (): Promise<void> => {
        await withKit(requireSettings(), {}, async (kit): Promise<void> => {
          expect(oracledb.thin).toBe(false);
          const callback = vi.fn<(rows: Array<INotificationRow>) => void>();
          const channel = await kit.makeNotify<Array<INotificationRow>>(
            { sql: watchRows, notifyCallback: callback },
            watchInserts
          );
          const pool = kit.databaseAdapter.getNotificationPool();
          expect(pool.has(channel)).toBe(true);

          await withOracleConnection(requireSettings(), async (writer) => {
            const registrationSql = `
              SELECT COUNT(*) AS TOTAL FROM USER_CHANGE_NOTIFICATION_REGS
              WHERE TABLE_NAME IN (:table_name, USER || '.' || :table_name)
            `;
            const table = { table_name: rowsTable };
            const registered = await writer.execute(
              registrationSql,
              table,
              outFormat
            );
            expect(registered.rows).toEqual([{ TOTAL: 1 }]);

            const first = { ID: 1, LABEL: 'delivered' };
            await insertRow(writer, first);
            await writer.commit();
            await vi.waitFor(() => {
              expect(callback).toHaveBeenCalledExactlyOnceWith([first]);
            }, deliveryWait);

            await kit.unlistenNotify(channel);
            expect(pool.has(channel)).toBe(false);
            // Confirm the server has removed the registration before another commit.
            await vi.waitFor(async () => {
              const remaining = await writer.execute(
                registrationSql,
                table,
                outFormat
              );
              expect(remaining.rows).toEqual([{ TOTAL: 0 }]);
            }, deliveryWait);

            await insertRow(writer, { ID: 2, LABEL: 'after-unlisten' });
            await writer.commit();
            expect(callback).toHaveBeenCalledExactlyOnceWith([first]);
          });
        });
      }
    );

    it.skipIf(!isThick)(
      'destroys a kit with an active CQN subscription',
      async (): Promise<void> => {
        await withKit(requireSettings(), {}, async (kit): Promise<void> => {
          const channel = await kit.makeNotify(
            { sql: watchRows, notifyCallback: vi.fn() },
            watchInserts
          );
          const pool = kit.databaseAdapter.getNotificationPool();
          expect(pool.has(channel)).toBe(true);
          await expect(kit.destroy()).resolves.toBeUndefined();
          expect(pool.size).toBe(0);
        });
      }
    );

    it.skipIf(!isThick)(
      'refreshes package metadata after a committed row from custom notification SQL',
      async (): Promise<void> => {
        await withKit(
          requireSettings(),
          configWithDynamicMetadata,
          async (kit): Promise<void> => {
            expect(kit.databaseAdapter.getNotificationPool().size).toBe(1);
            await expect(
              kit.call(procedureName, { value: 41 })
            ).resolves.toEqual({
              rows: [],
              outBinds: { p_result: 41 },
            });

            await withOracleConnection(requireSettings(), async (writer) => {
              await writePackage(writer, true);
              await expect(
                kit.call(procedureName, { value: 41, label: 'fresh' })
              ).rejects.toThrow('PLS-00306');
              await writer.execute(
                `INSERT INTO ${packageLog} (NAME) VALUES (:name)`,
                { name: packageName.toUpperCase() }
              );
              await writer.commit();
            });

            await vi.waitFor(async () => {
              await expect(
                kit.call(procedureName, { value: 41, label: 'fresh' })
              ).resolves.toEqual({ rows: [], outBinds: { p_result: 46 } });
            }, deliveryWait);
          }
        );
      }
    );

    it.skipIf(!isThick || !canKillSession)(
      'restores delivery under the same channel after terminating the CQN session',
      async (): Promise<void> => {
        const logger = createLogger();
        await withKit(
          { ...requireSettings(), logger: { module: logger } },
          {},
          async (kit): Promise<void> => {
            const callback = vi.fn<(rows: Array<INotificationRow>) => void>();
            const channel = await kit.makeNotify<Array<INotificationRow>>(
              { sql: watchRows, notifyCallback: callback },
              { ...watchInserts, maxRetries: 2, retryDelayMs: 100 }
            );
            const pool = kit.databaseAdapter.getNotificationPool();
            const initialConnection = pool.get(channel);
            const { SID: sid, SERIAL_NUMBER: serial } =
              await identifySubscriptionSession(initialConnection);
            await withOracleConnection(requireSettings(), async (control) => {
              control.callTimeout = 5000;
              // Session identifiers are validated integers from the fixture connection.
              await control.execute(
                `ALTER SYSTEM KILL SESSION '${sid},${serial}' IMMEDIATE`
              );
            });

            await vi.waitFor(
              () => {
                const errorCodes = logger.error.mock.calls.flatMap(
                  ([message]) =>
                    typeof message === 'string'
                      ? (message.match(/\b(?:ORA|DPI|NJS)-\d+\b/g) ?? [])
                      : []
                );
                const codes = Array.from(new Set(errorCodes)).join(', ');
                expect(
                  pool.has(channel),
                  `CQN recovery logged ${logger.error.mock.calls.length} errors (${codes})`
                ).toBe(true);
                expect(pool.get(channel)).not.toBe(initialConnection);
              },
              { timeout: 35_000, interval: 100 }
            );

            const row = { ID: 3, LABEL: 'after-restore' };
            await withOracleConnection(requireSettings(), async (writer) => {
              await insertRow(writer, row);
              await writer.commit();
            });
            await vi.waitFor(() => {
              expect(callback).toHaveBeenCalledExactlyOnceWith([row]);
            }, deliveryWait);
            await kit.unlistenNotify(channel);
            expect(pool.size).toBe(0);
          }
        );
      }
    );
  }
);
