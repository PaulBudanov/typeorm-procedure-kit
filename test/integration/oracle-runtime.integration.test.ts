import { randomBytes } from 'node:crypto';

import oracledb from 'oracledb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ServerError, TypeOrmProcedureKit } from '../../src/index.js';
import { createLogger } from '../support/helpers.js';

import {
  createOracleIntegrationSettings,
  withKit,
  withOracleConnection,
} from './database-integration.helpers.js';

import type { TOracleDbConfig } from '../../src/index.js';

const settings = createOracleIntegrationSettings();
const fixtureSuffix = randomBytes(4).toString('hex');
const fixturePackage =
  `tpk_it_runtime_pkg_${fixtureSuffix}` as Lowercase<string>;
const fixtureTable = `TPK_IT_RUNTIME_ROWS_${fixtureSuffix.toUpperCase()}`;
const lobRecordPackage =
  `tpk_it_lob_record_${fixtureSuffix}` as Lowercase<string>;
const outFormat = { outFormat: oracledb.OUT_FORMAT_OBJECT };
const procedureNames = [
  'read_envelope',
  'write_envelope',
  'fail_write',
  'read_amount',
  'read_large',
] as const;
const packageConfig = {
  packagesSettings: {
    packages: [fixturePackage],
    procedureObjectList: Object.fromEntries(
      procedureNames.map((procedure) => [
        procedure,
        `${fixturePackage}.${procedure}`,
      ])
    ),
  },
} satisfies Partial<TOracleDbConfig>;
const envelopeRow = { error_code: 1, error_text: 'tpk boom' };
const envelopeError = {
  name: ServerError.name,
  message: 'Database error: tpk boom',
};
const shutdownError = {
  name: ServerError.name,
  message: 'TypeOrmProcedureKit is shutting down or destroyed',
};

/** Supplies Oracle credentials to the environment-gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('Oracle integration settings are missing');
  return settings;
}

/** Counts a fixture row on a separate connection so it sees committed state only. */
async function expectCommittedCount(id: number, count: number): Promise<void> {
  await withOracleConnection(requireSettings(), async (connection) => {
    const result = await connection.execute(
      `SELECT COUNT(*) AS ROW_COUNT FROM ${fixtureTable} WHERE id = :id`,
      { id },
      outFormat
    );
    expect(result.rows).toEqual([{ ROW_COUNT: count }]);
  });
}

class InheritedAmount {
  /** Prototype getter for a field the payload reader accepts only as an own property. */
  public get amount(): number {
    return 17;
  }
}

describe.skipIf(!settings)(
  'Oracle runtime integration',
  { timeout: 60_000 },
  (): void => {
    let isTableCreated = false;
    const createdPackages: Array<string> = [];

    beforeAll(async (): Promise<void> => {
      await withOracleConnection(requireSettings(), async (connection) => {
        await connection.execute(
          `CREATE TABLE ${fixtureTable} (id NUMBER(10) PRIMARY KEY)`,
          [],
          outFormat
        );
        isTableCreated = true;
        await connection.execute(
          `CREATE PACKAGE ${fixturePackage} AS
            PROCEDURE READ_ENVELOPE(P_KIND IN VARCHAR2, OUT_FIRST OUT SYS_REFCURSOR,
                                    OUT_SECOND OUT SYS_REFCURSOR);
            PROCEDURE WRITE_ENVELOPE(P_ID IN NUMBER, OUT_CURSOR OUT SYS_REFCURSOR);
            PROCEDURE FAIL_WRITE(P_ID IN NUMBER);
            PROCEDURE READ_AMOUNT(P_AMOUNT IN NUMBER, P_RESULT OUT NUMBER);
            PROCEDURE READ_LARGE(P_RESULT OUT CLOB);
          END ${fixturePackage};`,
          [],
          outFormat
        );
        createdPackages.push(fixturePackage);
        await connection.execute(
          `CREATE PACKAGE BODY ${fixturePackage} AS
            PROCEDURE READ_ENVELOPE(P_KIND IN VARCHAR2, OUT_FIRST OUT SYS_REFCURSOR,
                                    OUT_SECOND OUT SYS_REFCURSOR) IS
            BEGIN
              OPEN OUT_FIRST FOR
                SELECT 1 AS ERROR_CODE, 'tpk boom' AS ERROR_TEXT FROM dual
                UNION ALL
                SELECT 1 AS ERROR_CODE, 'tpk boom' AS ERROR_TEXT FROM dual WHERE P_KIND = 'uniform';
              OPEN OUT_SECOND FOR
                SELECT 9 AS RESULT_VALUE FROM dual WHERE P_KIND = 'mixed';
            END;
            PROCEDURE WRITE_ENVELOPE(P_ID IN NUMBER, OUT_CURSOR OUT SYS_REFCURSOR) IS
            BEGIN
              INSERT INTO ${fixtureTable} (id) VALUES (P_ID);
              OPEN OUT_CURSOR FOR SELECT 1 AS ERROR_CODE, 'tpk boom' AS ERROR_TEXT FROM dual;
            END;
            PROCEDURE FAIL_WRITE(P_ID IN NUMBER) IS
            BEGIN
              INSERT INTO ${fixtureTable} (id) VALUES (P_ID);
              RAISE_APPLICATION_ERROR(-20001, 'tpk boom');
            END;
            PROCEDURE READ_AMOUNT(P_AMOUNT IN NUMBER, P_RESULT OUT NUMBER) IS
            BEGIN
              P_RESULT := P_AMOUNT;
            END;
            PROCEDURE READ_LARGE(P_RESULT OUT CLOB) IS
            BEGIN
              DBMS_LOB.CREATETEMPORARY(P_RESULT, TRUE);
              DBMS_LOB.WRITEAPPEND(P_RESULT, 16, '0123456789abcdef');
            END;
          END ${fixturePackage};`,
          [],
          outFormat
        );
        await connection.execute(
          `CREATE PACKAGE ${lobRecordPackage} AS
            TYPE LOB_RECORD IS RECORD (NOTE CLOB);
            PROCEDURE READ_LARGE(P_RESULT OUT LOB_RECORD);
          END ${lobRecordPackage};`,
          [],
          outFormat
        );
        createdPackages.push(lobRecordPackage);
        const diagnostics = await connection.execute(
          `SELECT TYPE, LINE, POSITION, TEXT FROM USER_ERRORS
           WHERE NAME IN (:fixtureName, :lobRecordName) AND ATTRIBUTE = 'ERROR'
           ORDER BY NAME, TYPE, SEQUENCE`,
          {
            fixtureName: fixturePackage.toUpperCase(),
            lobRecordName: lobRecordPackage.toUpperCase(),
          },
          outFormat
        );
        expect(diagnostics.rows).toEqual([]);
      });
    }, 60_000);

    afterAll(async (): Promise<void> => {
      if (createdPackages.length === 0 && !isTableCreated) return;
      await withOracleConnection(requireSettings(), async (connection) => {
        try {
          for (const packageName of createdPackages) {
            await connection.execute(
              `DROP PACKAGE ${packageName}`,
              [],
              outFormat
            );
          }
        } finally {
          if (isTableCreated) {
            await connection.execute(
              `DROP TABLE ${fixtureTable} PURGE`,
              [],
              outFormat
            );
          }
        }
      });
    }, 60_000);

    it('recognizes singleton and mixed error envelopes, supports same-shaped rows and allows opt-out', async (): Promise<void> => {
      await withKit(requireSettings(), packageConfig, async (kit) => {
        await expect(
          kit.call('read_envelope', { kind: 'singleton' })
        ).rejects.toMatchObject(envelopeError);
        await expect(
          kit.call('read_envelope', { kind: 'uniform' })
        ).resolves.toEqual({
          rows: [envelopeRow, envelopeRow],
          outBinds: { out_first: [envelopeRow, envelopeRow], out_second: [] },
        });
        await expect(
          kit.call('read_envelope', { kind: 'mixed' })
        ).rejects.toMatchObject(envelopeError);
        const dataRow = { result_value: 9 };
        await expect(
          kit.call(
            'read_envelope',
            { kind: 'mixed' },
            { errorEnvelopeKeys: { errorCodeKeys: [] } }
          )
        ).resolves.toEqual({
          rows: [envelopeRow, dataRow],
          outBinds: { out_first: [envelopeRow], out_second: [dataRow] },
        });
      });
    });

    it('binds positionally or by own properties and rejects ambiguous or unsupported payloads', async (): Promise<void> => {
      await withKit(requireSettings(), packageConfig, async (kit) => {
        await expect(
          kit.call('read_amount', { amount: 1, p_amount: 2 })
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Conflicting Oracle procedure payload keys: "amount" and "p_amount"',
        });
        await expect(
          kit.call('read_amount', new InheritedAmount())
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Inherited Oracle procedure payload key "amount" for argument "p_amount": only own properties are read, so pass it as an own property, for example by copying it into a plain object',
        });
        await expect(
          kit.call('read_amount', new Map([['amount', 42]]))
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Oracle procedure payload is a Map, whose entries are not read as argument keys; pass a plain object, for example Object.fromEntries(map)',
        });
        await expect(kit.call('read_amount', { unknown: 42 })).resolves.toEqual(
          {
            rows: [],
            outBinds: { p_result: null },
          }
        );
        await expect(kit.call('read_amount', [42])).resolves.toEqual({
          rows: [],
          outBinds: { p_result: 42 },
        });
      });
    });

    it('leaves a completed procedure write committed when result inspection rejects the error envelope', async (): Promise<void> => {
      const id = 1;
      await withKit(requireSettings(), packageConfig, async (kit) => {
        await expect(kit.call('write_envelope', { id })).rejects.toMatchObject(
          envelopeError
        );
        await expectCommittedCount(id, 1);
      });
    });

    it('rolls back writes when a PL/SQL block or procedure throws', async (): Promise<void> => {
      await withKit(requireSettings(), packageConfig, async (kit) => {
        const rawId = 2;
        await expect(
          kit.callSqlTransaction(
            `BEGIN
               INSERT INTO ${fixtureTable} (id) VALUES (:id);
               RAISE_APPLICATION_ERROR(-20001, 'tpk boom');
             END;`,
            { id: rawId }
          )
        ).rejects.toThrow('ORA-20001: tpk boom');
        await expectCommittedCount(rawId, 0);

        const procedureId = 3;
        await expect(
          kit.call('fail_write', { id: procedureId })
        ).rejects.toThrow('ORA-20001: tpk boom');
        await expectCommittedCount(procedureId, 0);
      });
    });

    it('restores NLS_DATE_FORMAT on the same pooled session after execution', async (): Promise<void> => {
      await withKit(requireSettings(), { poolSize: 1 }, async (kit) => {
        const sql = `SELECT value AS format_value, SYS_CONTEXT('USERENV', 'SID') AS sid
                     FROM nls_session_parameters WHERE parameter = 'NLS_DATE_FORMAT'`;
        const [before] = await kit.callSqlTransaction<{
          format_value: string;
          sid: string;
        }>(sql);
        if (!before) throw new Error('Oracle did not return NLS_DATE_FORMAT');
        const overriddenFormat =
          before.format_value === 'DD/MM/RR' ? 'YYYY-MM-DD' : 'DD/MM/RR';
        const executionOptions = {
          optionsCommands: [
            `ALTER SESSION SET NLS_DATE_FORMAT = '${overriddenFormat}'`,
          ],
        };
        await expect(
          kit.callSqlTransaction(sql, undefined, executionOptions)
        ).resolves.toEqual([
          { sid: before.sid, format_value: overriddenFormat },
        ]);
        await expect(kit.callSqlTransaction(sql)).resolves.toEqual([before]);
        await expect(
          kit.callSqlTransaction(
            "BEGIN RAISE_APPLICATION_ERROR(-20001, 'tpk boom'); END;",
            undefined,
            executionOptions
          )
        ).rejects.toThrow('ORA-20001: tpk boom');
        await expect(kit.callSqlTransaction(sql)).resolves.toEqual([before]);
      });
    });

    it('reports the slave fallback once and executes on master when no slave is configured', async (): Promise<void> => {
      const logger = createLogger();
      await withKit(
        { ...requireSettings(), logger: { module: logger } },
        {},
        async (kit) => {
          logger.warn.mockClear();
          await expect(
            kit.callSqlTransaction('SELECT 7 AS value FROM dual', undefined, {
              mode: 'slave',
            })
          ).resolves.toEqual([{ value: 7 }]);
          expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Slave connection requested but no slave databases configured. Using master connection.'
          );
        }
      );
    });

    it('limits materialization of a supported scalar CLOB OUT bind', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        { ...packageConfig, resourceLimits: { maxLobBytes: 8 } },
        async (kit) => {
          await expect(kit.call('read_large')).rejects.toMatchObject({
            name: ServerError.name,
            message: 'Oracle LOB exceeds resourceLimits.maxLobBytes (8)',
          });
        }
      );
    });

    it('rejects a procedure RECORD with a CLOB field during metadata loading', async (): Promise<void> => {
      await expect(
        withKit(
          requireSettings(),
          {
            packagesSettings: {
              packages: [lobRecordPackage],
              procedureObjectList: {
                read_large: `${lobRecordPackage}.read_large`,
              },
            },
            resourceLimits: { maxLobBytes: 8 },
          },
          (): Promise<never> =>
            Promise.reject(
              new Error('Unsupported RECORD metadata was accepted')
            )
        )
      ).rejects.toMatchObject({
        name: ServerError.name,
        message: `Failed to fetch procedure list with arguments for package ${lobRecordPackage}: Oracle RECORD field "NOTE" uses unsupported type CLOB`,
      });
    });

    it('rejects oversized metadata and allows a healthy kit to initialize afterwards', async (): Promise<void> => {
      const limitedKit = new TypeOrmProcedureKit({
        ...requireSettings(),
        config: {
          ...requireSettings().config,
          ...packageConfig,
          resourceLimits: { maxMetadataRows: 1 },
        },
      });

      try {
        await expect(limitedKit.initDatabase()).rejects.toMatchObject({
          name: ServerError.name,
          message: `Failed to fetch procedure list with arguments for package ${fixturePackage}: Procedure metadata exceeds resourceLimits.maxMetadataRows (1)`,
        });
      } finally {
        await limitedKit.destroy();
      }

      await withKit(requireSettings(), packageConfig, async (kit) => {
        await expect(kit.call('read_amount', { amount: 9 })).resolves.toEqual({
          rows: [],
          outBinds: { p_result: 9 },
        });
      });
    });

    it('shares initialization and rejects public operations after shutdown through promises', async (): Promise<void> => {
      const kit = new TypeOrmProcedureKit(requireSettings());
      try {
        const initial = kit.initDatabase();
        const repeated = kit.initDatabase();
        expect(repeated).toBe(initial);
        await initial;
      } finally {
        await kit.destroy();
      }
      await expect(kit.call('read_amount')).rejects.toMatchObject(
        shutdownError
      );
      await expect(
        kit.callSqlTransaction('SELECT 1 FROM dual')
      ).rejects.toMatchObject(shutdownError);
      await expect(
        kit.makeNotify({ sql: 'SELECT 1 FROM dual', notifyCallback: vi.fn() })
      ).rejects.toMatchObject(shutdownError);
      await expect(kit.getEntityManager()).rejects.toMatchObject(shutdownError);
    });

    it('returns object rows without changing the driver global outFormat', async (): Promise<void> => {
      const originalOutFormat = oracledb.outFormat;
      try {
        oracledb.outFormat = oracledb.OUT_FORMAT_ARRAY;
        await withKit(requireSettings(), packageConfig, async (kit) => {
          expect(oracledb.outFormat).toBe(oracledb.OUT_FORMAT_ARRAY);
          await expect(
            kit.callSqlTransaction('SELECT 8 AS value FROM dual')
          ).resolves.toEqual([{ value: 8 }]);
          await expect(
            kit.call('read_envelope', { kind: 'uniform' })
          ).resolves.toMatchObject({ rows: [envelopeRow, envelopeRow] });
          expect(oracledb.outFormat).toBe(oracledb.OUT_FORMAT_ARRAY);
        });
      } finally {
        oracledb.outFormat = originalOutFormat;
      }
    });
  }
);
