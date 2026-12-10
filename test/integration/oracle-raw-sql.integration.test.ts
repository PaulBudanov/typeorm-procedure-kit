import { randomBytes } from 'node:crypto';

import oracledb from 'oracledb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ServerError } from '../../src/index.js';

import {
  createOracleIntegrationSettings,
  withKit,
  withOracleConnection,
} from './database-integration.helpers.js';

const settings = createOracleIntegrationSettings();
const fixtureTable = `TPK_IT_RAW_ROWS_${randomBytes(4).toString('hex').toUpperCase()}`;

/** Supplies the Oracle configuration inside the environment-gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('Oracle integration settings are missing');
  return settings;
}

describe.skipIf(!settings)(
  'Oracle raw SQL integration',
  { timeout: 60_000 },
  (): void => {
    let isFixtureCreated = false;

    beforeAll(async (): Promise<void> => {
      await withOracleConnection(requireSettings(), async (connection) => {
        await connection.execute(`
          CREATE TABLE ${fixtureTable} (
            id NUMBER(10) PRIMARY KEY,
            copy_id NUMBER(10),
            created_at TIMESTAMP
          )
        `);
        isFixtureCreated = true;
        await connection.execute(
          `INSERT ALL
             INTO ${fixtureTable} (id, created_at)
               VALUES (1, TIMESTAMP '2026-07-16 12:00:00')
             INTO ${fixtureTable} (id, created_at)
               VALUES (2, TIMESTAMP '2026-07-18 12:00:00')
           SELECT 1 FROM dual`,
          [],
          { autoCommit: true }
        );
      });
    }, 60_000);

    afterAll(async (): Promise<void> => {
      if (!isFixtureCreated) return;
      await withOracleConnection(requireSettings(), (connection) =>
        connection.execute(`DROP TABLE ${fixtureTable} PURGE`)
      );
    }, 60_000);

    it('binds mixed-case occurrences from one named value', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            'SELECT :userId AS a, :USERID AS b, :UserId AS c FROM dual',
            { userId: 7 }
          )
        ).resolves.toEqual([{ a: 7, b: 7, c: 7 }]);
      });
    });

    it('reuses a SQL bind in a nullable timestamp filter', async (): Promise<void> => {
      const sql = `
        SELECT id FROM ${fixtureTable}
        WHERE id IN (1, 2) AND (:fromDate IS NULL OR created_at >= :fromDate)
        ORDER BY id
      `;

      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(sql, { fromDate: null })
        ).resolves.toEqual([{ id: 1 }, { id: 2 }]);
        await expect(
          kit.callSqlTransaction(sql, {
            fromDate: new Date('2026-07-17T12:00:00Z'),
          })
        ).resolves.toEqual([{ id: 2 }]);
      });
    });

    it('reuses a bind in PL/SQL and commits both inserted values', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await kit.callSqlTransaction(
          `BEGIN INSERT INTO ${fixtureTable} (id, copy_id) VALUES (:id, :id); END;`,
          { id: 5 }
        );
      });
      await withOracleConnection(requireSettings(), async (connection) => {
        const result = await connection.execute(
          `SELECT id, copy_id FROM ${fixtureTable} WHERE id = :id`,
          { id: 5 },
          { outFormat: oracledb.OUT_FORMAT_OBJECT }
        );
        expect(result.rows).toEqual([{ ID: 5, COPY_ID: 5 }]);
      });
    });

    it('binds an explicitly undefined value as SQL NULL', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction("SELECT NVL(:status, 'none') AS s FROM dual", {
            status: undefined,
          })
        ).resolves.toEqual([{ s: 'none' }]);
      });
    });

    it('rejects conflicting keys and ignores undefined when resolving a case variant', async (): Promise<void> => {
      const sql = 'SELECT :id AS id FROM dual';
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(sql, { id: 1, ID: 2 })
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Raw SQL placeholder :id has more than one value in params; supplied keys that differ only in letter case: "id", "ID"',
        });
        await expect(
          kit.callSqlTransaction(sql, { id: undefined, ID: 2 })
        ).resolves.toEqual([{ id: 2 }]);
      });
    });

    it('rejects missing and inherited parameters', async (): Promise<void> => {
      const inherited: Record<string, unknown> = {};
      Object.setPrototypeOf(inherited, { id: 7 });
      const sql = 'SELECT :id AS id FROM dual';
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(sql, { user_id: 7 })
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Raw SQL placeholder :id has no value in params; supplied keys: "user_id"',
        });
        await expect(
          kit.callSqlTransaction(sql, inherited)
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Raw SQL placeholder :id has no value in params; supplied keys: none; key "id" is inherited from a prototype: only own properties are read, so copy it into a plain object',
        });
      });
    });

    it('rejects spread placeholders before passing the SQL to Oracle', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction('SELECT 1 FROM dual WHERE 1 IN (:...ids)', {
            ids: [1, 2],
          })
        ).rejects.toMatchObject({
          name: ServerError.name,
          message:
            'Raw SQL placeholder :...ids expands an array, which raw SQL does not support; bind the array to one placeholder instead, for example = ANY(:IDS) on PostgreSQL',
        });
      });
    });

    it('leaves the separator in a JSON object expression intact', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            "SELECT JSON_OBJECT('id' : 5) AS json_value FROM dual"
          )
        ).resolves.toEqual([{ json_value: '{"id":5}' }]);
      });
    });
  }
);
